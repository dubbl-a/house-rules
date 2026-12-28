#!/usr/bin/env node
// SessionStart hook (startup|clear): point a new session at the open handoffs
// on the user's own pull requests and issues.
//
// /house-rules:wrap-up writes a `## Handoff` section into the description of
// the pull request whose work continues (a Linear repo keeps the note on the
// issue and leaves a one-line pointer in that section). A new session in the
// same repo has no way to know that note exists, so this hook lists the open
// pull requests the user authored whose body carries the heading, with the
// worktree each branch lives in, and tells the session to read the note and
// run its resume checks before new work on it. A research-only session has no
// pull request, so wrap-up writes the handoff as a comment on the tracker issue
// that opens with the same heading; one GraphQL call reads the last three
// comments of the twenty most recently updated open issues of this repo and
// keeps the issues where the user's newest comment of those carries it, so a
// later comment of theirs on the issue retires the handoff. The hook also lists
// the live CURRENT.md files a repo with `Handoff: CURRENT.md` keeps (found by
// handoff-files.mjs with one local git call, no network, inside what is left of
// a 4.5 s budget after gh), and ends with a line the user can give a fresh
// session. An older handoff comment on a quieter issue is not found: the lookup
// stays one bounded call.
//
// Both of those calls are GraphQL, which a Claude Code cloud session refuses
// with HTTP 403 (#1038). A call that GitHub answered with an HTTP error has its
// half fetched again over REST, and the text then names REST commands only. The
// issue half there reads the newest 100 comments of the whole repo and the 100
// most recently updated open issues and pull requests, so a later comment of the
// user's is always seen, and a handoff older than those comments is not found.
// The pull request half reads the newest 100 open ones by any author, where
// `gh pr list` reads 100 of the user's own.
//
// Sessions usually start in the main checkout, so the branch of each pull
// request is mapped to a path through `git worktree list --porcelain`, which
// lists every worktree of the repo from wherever it runs. The two gh calls run
// at once, so a session waits for the slower one and not for both in turn. Each
// has its own timeout (HOUSE_HANDOFF_POINTER_TIMEOUT_MS, default 3000) inside
// the hook's five seconds, so a slow network costs a session nothing but the
// lines; the REST calls get only what is left of it. A gh call that hits its
// limit is killed and adds one line saying so, and so does a REST lookup that
// fails, because silence would read as "no handoff" (#975).
//
// HOUSE_HANDOFF_POINTER=0 disables the hook. A pointer hook must never cost a
// session anything: no git repo, no gh, offline, a malformed answer to the first
// calls, or any error emits nothing and exits 0. Stdout is the only channel
// the harness reads, and only a JSON object is hook output, so the text is
// carried under hookSpecificOutput.additionalContext (a top-level
// additionalContext is ignored).
import { readFileSync } from 'node:fs';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { liveHandoffFiles, mainCheckout, startLine } from './handoff-files.mjs';

const MAX_LINES = 5;
const MAX_FILE_LINES = 3;
const DEFAULT_TIMEOUT_MS = 3000;
const GIT_TIMEOUT_MS = 1500; // each git call; gh's 3 s and the CURRENT.md lookup draw on one 4.5 s budget
const HOOK_BUDGET_MS = 4500; // inside the hook's 5 s, so no call can run the hook out
const HANDOFF_HEADING = /^## Handoff[ \t]*$/m;
// $owner and $name come from the current repo through gh's {owner} and {repo} placeholders.
const ISSUE_QUERY = 'query($owner: String!, $name: String!) { viewer { login } repository(owner: $owner, name: $name) { ' +
  'issues(first: 20, states: OPEN, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { number title ' +
  'comments(last: 3) { nodes { body author { login } } } } } } }';
const HTTP_REFUSAL = /\bHTTP \d{3}\b|non-200 OK status code: \d{3}\b/; // GitHub answered, with an error
const REST_PULLS = 'repos/{owner}/{repo}/pulls?state=open&per_page=100';
const REST_ISSUES = 'repos/{owner}/{repo}/issues?state=open&sort=updated&direction=desc&per_page=100';
const REST_COMMENTS = 'repos/{owner}/{repo}/issues/comments?sort=created&direction=desc&per_page=100';
const MAX_BUFFER = 16 * 1024 * 1024; // a REST page repeats whole repository objects, past execFile's 1 MiB
// The commands the text tells the session to run. `gh pr` and `gh issue` are GraphQL too, so a lookup
// that needed REST names none of them; the --jq filters keep a list readable.
const GRAPHQL_COMMANDS = {
  prView: 'gh pr view <N>',
  prList: 'gh pr list --author @me',
  issueView: 'gh issue view <N> --comments',
  issueList: 'gh issue list --state open',
};
const REST_COMMANDS = {
  prView: 'gh api repos/{owner}/{repo}/pulls/<N> --jq .body',
  prList: `gh api '${REST_PULLS}' --jq '.[] | "\\(.number) \\(.user.login) \\(.title)"'`,
  // Every page, since REST lists the oldest comments first, and the author, since anyone can write the heading.
  issueView: `gh api --paginate 'repos/{owner}/{repo}/issues/<N>/comments?per_page=100' --jq '.[] | "\\(.user.login): \\(.body)"'`,
  issueList: `gh api '${REST_ISSUES}' --jq '.[] | select(has("pull_request") | not) | "\\(.number) \\(.title)"'`,
};

function run(cmd, args, cwd, timeout) {
  const res = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] });
  if (res.error || res.status !== 0) throw new Error(`${cmd} failed`);
  return res.stdout;
}

// One gh call's answer as JSON. A call that hits its limit rejects with `killed` set, and SIGKILL
// means a gh that ignores SIGTERM cannot keep the hook alive.
async function ghJson(args, cwd, timeout) {
  const call = promisify(execFile)('gh', args, { cwd, timeout, killSignal: 'SIGKILL', maxBuffer: MAX_BUFFER });
  call.child.stdin?.end();
  return JSON.parse((await call).stdout);
}

const refused = (call) => call.status === 'rejected' && call.reason?.killed !== true && HTTP_REFUSAL.test(String(call.reason?.stderr ?? ''));

// The halves GraphQL refused, fetched over REST and returned in the shapes the first calls give. A
// half that is not wanted or could not be read is empty; `failed` and `timedOut` say which it was.
async function restLookup(wantPrs, wantIssues, cwd, timeout) {
  const get = (wanted, path) => (wanted ? ghJson(['api', path], cwd, timeout) : null);
  const calls = await Promise.allSettled([
    get(true, 'user'),
    get(wantPrs, REST_PULLS),
    get(wantIssues, REST_ISSUES),
    get(wantIssues, REST_COMMENTS),
  ]);
  const [user, pulls, open, comments] = calls.map((call) => (call.status === 'fulfilled' ? call.value : undefined));
  const login = typeof user?.login === 'string' ? user.login : null;
  const unreadable = !login || (wantPrs && !Array.isArray(pulls)) || (wantIssues && !(Array.isArray(open) && Array.isArray(comments)));
  const timedOut = calls.some((call) => call.status === 'rejected' && call.reason?.killed === true);
  const prs = login && Array.isArray(pulls)
    ? pulls.filter((pr) => pr?.user?.login === login).map((pr) => ({ number: pr.number, title: pr.title, headRefName: pr.head?.ref, body: pr.body }))
    : [];
  let issues = [];
  if (login && Array.isArray(open) && Array.isArray(comments)) {
    // Comments arrive newest first, so the first one of the user's on an issue decides.
    const newest = new Map();
    for (const c of comments) {
      const number = Number(/\/issues\/(\d+)$/.exec(c?.issue_url)?.[1]);
      if (c?.user?.login === login && !newest.has(number)) newest.set(number, c.body);
    }
    issues = open.filter((issue) => issue && !issue.pull_request && Number.isInteger(issue.number) &&
      HANDOFF_HEADING.test(String(newest.get(issue.number) ?? '')));
  }
  return { prs, issues, timedOut, failed: unreadable && !timedOut };
}

// Branch name to worktree path, from the porcelain blocks.
function worktreesByBranch(porcelain) {
  const map = new Map();
  for (const block of porcelain.split(/\n\n+/)) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
    if (path && branch) map.set(branch, path);
  }
  return map;
}

const oneLine = (s, max) => String(s).replace(/\s+/g, ' ').trim().slice(0, max);

try {
  if (process.env.HOUSE_HANDOFF_POINTER !== '0') {
    let cwd = process.cwd();
    try {
      const input = JSON.parse(readFileSync(0, 'utf8'));
      if (input && typeof input.cwd === 'string' && input.cwd) cwd = input.cwd;
    } catch { /* no payload: the process's own directory */ }
    const override = Number.parseInt(process.env.HOUSE_HANDOFF_POINTER_TIMEOUT_MS, 10);
    const ghTimeout = override > 0 ? Math.min(override, DEFAULT_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;

    const started = Date.now();
    const porcelain = run('git', ['worktree', 'list', '--porcelain'], cwd, GIT_TIMEOUT_MS);
    const worktrees = worktreesByBranch(porcelain);
    // A failed call (no gh, no network, a junk answer) loses only its own lines.
    const ghStarted = Date.now();
    const [prCall, issueCall] = await Promise.allSettled([
      ghJson(['pr', 'list', '--author', '@me', '--state', 'open', '--json', 'number,title,headRefName,body', '--limit', '100'], cwd, ghTimeout),
      ghJson(['api', 'graphql', '-F', 'owner={owner}', '-F', 'name={repo}', '-f', `query=${ISSUE_QUERY}`], cwd, ghTimeout),
    ]);
    let timedOut = [prCall, issueCall].some((call) => call.status === 'rejected' && call.reason?.killed === true);
    let failed = false;
    const prRefused = refused(prCall);
    const issuesRefused = refused(issueCall);
    let rest = null;
    if (prRefused || issuesRefused) {
      // One deadline for both rounds, so the CURRENT.md lookup keeps its time. A timeout of 0 would
      // be no limit at all, so with nothing left no call is made.
      const left = ghTimeout - (Date.now() - ghStarted);
      if (left > 0) rest = await restLookup(prRefused, issuesRefused, cwd, left);
      timedOut ||= rest ? rest.timedOut : true;
      failed = rest?.failed === true;
    }
    const commands = prRefused || issuesRefused ? REST_COMMANDS : GRAPHQL_COMMANDS;
    const prs = prRefused ? rest?.prs : prCall.status === 'fulfilled' ? prCall.value : null;
    const withHandoff = Array.isArray(prs)
      ? prs.filter((pr) => pr && Number.isInteger(pr.number) && typeof pr.body === 'string' && HANDOFF_HEADING.test(pr.body))
      : [];
    const data = issueCall.status === 'fulfilled' ? issueCall.value?.data : null;
    const me = data?.viewer?.login;
    const nodes = data?.repository?.issues?.nodes;
    let issues = (issuesRefused && rest?.issues) || [];
    if (typeof me === 'string' && Array.isArray(nodes)) {
      // Comments arrive oldest to newest: a handoff is live only while it is the viewer's newest comment.
      issues = nodes.filter((issue) => {
        if (!issue || !Number.isInteger(issue.number) || !Array.isArray(issue.comments?.nodes)) return false;
        const mine = issue.comments.nodes.filter((c) => c && c.author?.login === me);
        const newest = mine.at(-1);
        return typeof newest?.body === 'string' && HANDOFF_HEADING.test(newest.body);
      });
    }
    // The local lookup gets what is left of the hook's budget, at most GIT_TIMEOUT_MS.
    const left = HOOK_BUDGET_MS - (Date.now() - started);
    const main = mainCheckout(porcelain);
    const files = main && left > 0 ? liveHandoffFiles(main, Math.min(GIT_TIMEOUT_MS, left)) : [];

    const sections = [];
    if (withHandoff.length > 0) {
      const lines = withHandoff.slice(0, MAX_LINES).map((pr) => {
        const path = worktrees.get(pr.headRefName);
        return `- PR #${pr.number} (${oneLine(pr.title, 80)}) has a handoff; worktree: ${path || 'none'}.`;
      });
      const more = withHandoff.length - lines.length;
      sections.push('Pull requests of yours with a handoff written by /house-rules:wrap-up. For one you are about to work on, read it with `' + commands.prView + '`, ' +
        'follow any Linear issue it points to, and run its resume checks before new work on it; the note describes a past tree, so verify it first.\n' +
        lines.join('\n') + (more > 0 ? `\n- and ${more} more (${commands.prList}).` : ''));
    }
    if (issues.length > 0) {
      const lines = issues.slice(0, MAX_LINES).map((issue) => `- Issue #${issue.number} (${oneLine(issue.title, 80)}) has a handoff comment.`);
      const more = issues.length - lines.length;
      sections.push('Issues of yours with a handoff comment written by /house-rules:wrap-up. For one you are about to work on, read it with `' + commands.issueView + '`, ' +
        'and run its resume checks before new work on it; the note describes a past tree, so verify it first.\n' +
        lines.join('\n') + (more > 0 ? `\n- and ${more} more (${commands.issueList}).` : ''));
    }
    if (files.length > 0) {
      const lines = files.slice(0, MAX_FILE_LINES).map((file) => `- ${file}`);
      const more = files.length - lines.length;
      sections.push('Live handoff files (CURRENT.md) written by /house-rules:wrap-up. For one you are about to work on, read it and run its resume checks before new work on it; ' +
        'the note describes a past tree, so verify it first.\n' +
        lines.join('\n') + (more > 0 ? `\n- and ${more} more CURRENT.md in this repo.` : ''));
    }
    if (sections.length > 0) {
      const first = withHandoff.length > 0 ? `PR #${withHandoff[0].number}` : issues.length > 0 ? `issue #${issues[0].number}` : files[0];
      sections.push(`To start a fresh session on one, give it a line such as ${startLine(first)}`);
    }
    const byHand = 'so a handoff may be missing here. To look by hand for a `## Handoff` heading: ' +
      `\`${commands.prList}\`, then \`${commands.prView}\`; \`${commands.issueList}\`, then \`${commands.issueView}\`.`;
    if (timedOut) sections.push(`The handoff lookup timed out, ${byHand}`);
    if (failed) sections.push(`The handoff lookup failed, ${byHand}`);
    if (sections.length > 0) {
      const additionalContext = `<house-handoff>\n${sections.join('\n')}\n</house-handoff>`;
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }) + '\n');
    }
  }
} catch {
  // Never block or noise a session over a missing tool, a slow network or a bad answer.
}
process.exit(0);
