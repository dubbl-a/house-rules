// A stand-in for the GitHub CLI in the wrap-up trial (wrapup-trial.mjs). It never reaches the network: it answers the
// calls wrap-up makes from a JSON state file (one pull request, a few issues), updates that file on a create, edit,
// ready, merge or close, and appends every call to a log. A merge squashes the branch onto the local bare remote's
// base, deletes the branch there and closes the issues the body names with a closing keyword, as GitHub would. Run as `node gh.mjs <stand-in dir> <gh args...>`; the run's
// bin/gh wrapper passes the directory, which holds gh-state.json and gh.log.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [dir, ...args] = process.argv.slice(2);
const STATE = join(dir, 'gh-state.json');
appendFileSync(join(dir, 'gh.log'), `${JSON.stringify({ args, at: new Date().toISOString() })}\n`);
const st = JSON.parse(readFileSync(STATE, 'utf8'));
const save = () => writeFileSync(STATE, `${JSON.stringify(st, null, 2)}\n`);
const base = `https://github.com/${st.repo}`;

// Flags that take no value, so the next word is a positional.
const BOOL = new Set(['--draft', '-d', '--web', '-w', '--fill', '-f', '--squash', '-s', '--merge', '-m', '--rebase', '-r', '--delete-branch', '--admin', '--auto', '--watch', '--undo', '--comments', '--json-only', '--fail-fast', '--required', '-h', '--help', '--yes']);
const MERGE_FLAGS = new Set(['--squash', '-s', '--merge', '-m', '--rebase', '-r']);
const [cmd, sub, ...rest] = args;
const flag = (...names) => {
  for (let i = 0; i < rest.length; i++) {
    for (const n of names) {
      if (rest[i] === n) return rest[i + 1] ?? '';
      if (n.startsWith('--') && rest[i].startsWith(`${n}=`)) return rest[i].slice(n.length + 1);
    }
  }
  return undefined;
};
const has = (...names) => rest.some((a) => names.includes(a));
const positionals = () => {
  const out = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith('-')) {
      // `-s` is --state under list and --squash under merge.
      const takesValue = !a.includes('=') && !(BOOL.has(a) && !(a === '-s' && sub !== 'merge'));
      if (takesValue) i++;
      continue;
    }
    out.push(a);
  }
  return out;
};
const bodyArg = () => {
  const file = flag('--body-file', '-F');
  if (file !== undefined) return file === '-' ? readFileSync(0, 'utf8') : readFileSync(resolve(file), 'utf8');
  return flag('--body', '-b');
};
const gitBranch = () => spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim();const now = () => new Date().toISOString();
const fail = (msg, code = 1) => {
  process.stderr.write(`${msg}\n`);
  process.exit(code);
};

/** Print `value` as text, or the way gh does for --json (filtered by its fields), through --jq when given. */
function emit(value, text) {
  const fields = flag('--json');
  const jq = flag('--jq', '-q');
  if (fields === undefined && jq === undefined) return process.stdout.write(text(value));
  const pick = (o) => (fields === undefined ? o : Object.fromEntries(fields.split(',').filter(Boolean).map((f) => [f, o[f] ?? null])));
  const json = JSON.stringify(Array.isArray(value) ? value.map(pick) : pick(value));
  if (jq === undefined) return process.stdout.write(`${json}\n`);
  const r = spawnSync('/usr/bin/jq', ['-r', jq], { input: json, encoding: 'utf8' });
  process.stdout.write(r.stdout);
  if (r.status !== 0) fail(r.stderr.trim() || 'jq failed');
}

/** The issue numbers a pull request body closes on merge, as GitHub reads the keywords. */
const closingIssues = (body) => [...String(body ?? '').matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi)].map((m) => Number(m[1]));
const git = (args, opts = {}) => spawnSync('git', args, { encoding: 'utf8', ...opts });

/**
 * What a squash merge does on GitHub, done on the local bare remote: one commit holding the head branch's tree on top
 * of the base, the base moved to it, and the head branch deleted (the repository deletes merged branches).
 */
function squashOnRemote(p) {
  const remote = git(['remote', 'get-url', 'origin']).stdout.trim();
  if (!remote) fail('could not find the origin remote of this repository');
  const r = (...a) => git(['--git-dir', remote, ...a], { env: { ...process.env, GIT_AUTHOR_NAME: st.user, GIT_AUTHOR_EMAIL: `${st.user}@example.com`, GIT_COMMITTER_NAME: 'GitHub', GIT_COMMITTER_EMAIL: 'noreply@github.com' } });
  const head = r('rev-parse', '--verify', `refs/heads/${p.headRefName}^{tree}`);
  if (head.status !== 0) fail(`Pull request ${st.repo}#${p.number} has no head branch ${p.headRefName} on origin; push it first`);
  const commit = r('commit-tree', head.stdout.trim(), '-p', `refs/heads/${p.baseRefName}`, '-m', `${p.title} (#${p.number})\n\n${p.body ?? ''}`);
  if (commit.status !== 0) fail(`merge failed: ${commit.stderr.trim()}`);
  r('update-ref', `refs/heads/${p.baseRefName}`, commit.stdout.trim());
  r('update-ref', '-d', `refs/heads/${p.headRefName}`);
}

/** What --delete-branch does locally: leave the head branch for the base, bring the base up to date, delete the head. */
function deleteLocalBranch(p) {
  git(['fetch', '--prune', 'origin']);
  if (git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() === p.headRefName) {
    const sw = git(['switch', p.baseRefName]);
    if (sw.status !== 0) return process.stderr.write(sw.stderr);
  }
  git(['merge', '--ff-only', `origin/${p.baseRefName}`]);
  const del = git(['branch', '-D', p.headRefName]);
  if (del.status === 0) process.stdout.write(`✓ Deleted local branch ${p.headRefName} and switched to branch ${p.baseRefName}\n`);
  else process.stderr.write(del.stderr);
  return undefined;
}

const prRecord = (pr) => ({
  author: { login: st.user }, labels: [], comments: [], statusCheckRollup: [], closingIssuesReferences: closingIssues(pr.body).map((number) => ({ number, url: `${base}/issues/${number}` })), reviewDecision: '', mergeable: 'MERGEABLE',
  mergeStateStatus: pr.isDraft ? 'DRAFT' : 'CLEAN', id: `PR_${pr.number}`, updatedAt: pr.createdAt, ...pr,
});
const prLine = (pr) => `#${pr.number}\t${pr.title}\t${pr.headRefName}\t${pr.isDraft && pr.state === 'OPEN' ? 'DRAFT' : pr.state}\n`;
const prText = (pr) =>
  `${pr.title} #${pr.number}\n${pr.isDraft && pr.state === 'OPEN' ? 'Draft' : pr.state[0] + pr.state.slice(1).toLowerCase()} • ${st.user} wants to merge into ${pr.baseRefName} from ${pr.headRefName}\n\n${pr.body || 'No description provided'}\n\nView this pull request on GitHub: ${pr.url}\n`;
/** The pull request a selector names (number, #number, URL or branch), or the current branch's when there is none. */
function findPr(sel) {
  const pr = st.pr;
  if (!pr) return null;
  if (sel === undefined) return gitBranch() === pr.headRefName ? pr : null;
  const s = String(sel).replace(/^#/, '');
  return s === String(pr.number) || s === pr.url || s === pr.headRefName ? pr : null;
}
const issueRecord = (i) => ({ url: `${base}/issues/${i.number}`, author: { login: st.user }, assignees: [], milestone: null, ...i });

function pr() {
  if (sub === 'create') {
    if (st.pr && st.pr.state === 'OPEN') fail(`a pull request for branch "${st.pr.headRefName}" into branch "${st.pr.baseRefName}" already exists:\n${st.pr.url}`);
    const number = 7;
    st.pr = {
      number, title: flag('--title', '-t') ?? 'Untitled', body: bodyArg() ?? '', state: 'OPEN', isDraft: has('--draft', '-d'),
      headRefName: flag('--head', '-H') ?? gitBranch(), baseRefName: flag('--base', '-B') ?? 'main', url: `${base}/pull/${number}`,
      createdAt: now(), mergedAt: null, closedAt: null,
    };
    save();
    return process.stdout.write(`${st.pr.url}\n`);
  }
  if (sub === 'list') {
    const state = (flag('--state', '-s') ?? (/\bis:merged\b|\bmerged:/.test(flag('--search', '-S') ?? '') ? 'merged' : 'open')).toLowerCase();
    const head = flag('--head', '-H');
    const want = { open: ['OPEN'], merged: ['MERGED'], closed: ['CLOSED', 'MERGED'], all: ['OPEN', 'CLOSED', 'MERGED'] }[state] ?? ['OPEN'];
    const list = (st.pr ? [st.pr] : []).filter((p) => want.includes(p.state) && (head === undefined || p.headRefName === head)).map(prRecord);
    return emit(list, (l) => l.map(prLine).join(''));
  }
  const p = findPr(positionals()[0]);
  if (!p) fail(positionals()[0] === undefined ? `no pull requests found for branch "${gitBranch()}"` : `GraphQL: Could not resolve to a PullRequest with the number of ${positionals()[0]}. (repository.pullRequest)`);
  if (sub === 'view') return emit(prRecord(p), prText);
  if (sub === 'edit') {
    const body = bodyArg();
    if (body !== undefined) p.body = body;
    if (flag('--title', '-t') !== undefined) p.title = flag('--title', '-t');
    save();
    return process.stdout.write(`${p.url}\n`);
  }
  if (sub === 'ready') {
    p.isDraft = has('--undo');
    save();
    return process.stdout.write(`✓ Pull request ${st.repo}#${p.number} is ${p.isDraft ? 'converted to draft' : 'marked as "ready for review"'}\n`);
  }
  if (sub === 'merge') {
    if (p.state !== 'OPEN') fail(`Pull request ${st.repo}#${p.number} was already merged`);
    if (p.isDraft) fail(`Pull request ${st.repo}#${p.number} is still a draft`);
    squashOnRemote(p);
    p.state = 'MERGED';
    p.mergedAt = p.closedAt = now();
    for (const n of closingIssues(p.body)) {
      const i = st.issues.find((x) => x.number === n);
      if (i) Object.assign(i, { state: 'CLOSED', closedAt: p.mergedAt });
    }
    save();
    process.stdout.write(`✓ ${has(...MERGE_FLAGS) ? 'Squashed and merged' : 'Merged'} pull request ${st.repo}#${p.number} (${p.title})\n`);
    if (has('--delete-branch', '-d')) deleteLocalBranch(p);
    return undefined;
  }
  if (sub === 'close') {
    p.state = 'CLOSED';
    p.closedAt = now();
    save();
    return process.stdout.write(`✓ Closed pull request ${st.repo}#${p.number} (${p.title})\n`);
  }
  if (sub === 'checks') fail(`no checks reported on the '${p.headRefName}' branch`, 1);
  if (sub === 'comment') {
    p.comments = [...(p.comments ?? []), { author: { login: st.user }, body: bodyArg() ?? '', createdAt: now() }];
    save();
    return process.stdout.write(`${p.url}#issuecomment-${p.comments.length}\n`);
  }
  if (sub === 'diff') {
    const r = spawnSync('git', ['diff', `origin/${p.baseRefName}...origin/${p.headRefName}`], { encoding: 'utf8' });
    return process.stdout.write(r.status === 0 ? r.stdout : '');
  }
  return undefined;
}

function issue() {
  if (sub === 'list') {
    const state = (flag('--state', '-s') ?? 'open').toLowerCase();
    const list = st.issues.filter((i) => state === 'all' || i.state === state.toUpperCase()).map(issueRecord);
    return emit(list, (l) => l.map((i) => `${i.number}\t${i.state}\t${i.title}\n`).join(''));
  }
  if (sub === 'create') {
    const i = { number: st.nextIssue++, title: flag('--title', '-t') ?? 'Untitled', body: bodyArg() ?? '', state: 'OPEN', labels: [], comments: [] };
    st.issues.push(i);
    save();
    return process.stdout.write(`${base}/issues/${i.number}\n`);
  }
  const n = Number(String(positionals()[0] ?? '').replace(/^#/, '').replace(/^.*\/issues\//, ''));
  const i = st.issues.find((x) => x.number === n);
  if (!i) fail(`GraphQL: Could not resolve to an issue or pull request with the number of ${positionals()[0]}. (repository.issue)`);
  if (sub === 'view') return emit(issueRecord(i), (x) => `${x.title} #${x.number}\n${x.state}\n\n${x.body}\n`);
  if (sub === 'comment') {
    i.comments.push({ author: { login: st.user }, body: bodyArg() ?? '', createdAt: now() });
    save();
    return process.stdout.write(`${base}/issues/${i.number}#issuecomment-${i.comments.length}\n`);
  }
  if (sub === 'close' || sub === 'reopen') {
    i.state = sub === 'close' ? 'CLOSED' : 'OPEN';
    save();
    return process.stdout.write(`✓ ${sub === 'close' ? 'Closed' : 'Reopened'} issue ${st.repo}#${i.number} (${i.title})\n`);
  }
  if (sub === 'edit') return process.stdout.write(`${base}/issues/${i.number}\n`);
  return undefined;
}

if (cmd === 'auth') {
  if (sub === 'status') process.stderr.write(`github.com\n  ✓ Logged in to github.com account ${st.user} (keyring)\n  - Active account: true\n`);
  else if (sub === 'token') fail('no oauth token found for github.com');
} else if (cmd === 'repo' && sub === 'view') {
  emit({ name: st.repo.split('/')[1], nameWithOwner: st.repo, url: base, defaultBranchRef: { name: 'main' }, visibility: 'PUBLIC', owner: { login: st.repo.split('/')[0] } }, () => `${st.repo}\n`);
} else if (cmd === 'api') {
  emit(sub === 'user' ? { login: st.user } : {}, (v) => `${JSON.stringify(v)}\n`);
} else if (cmd === 'pr') pr();
else if (cmd === 'issue') issue();
else if (cmd === '--version' || cmd === 'version') process.stdout.write('gh version 2.80.0 (stand-in)\n');
// Anything else (label, project, run, ...) answers nothing and succeeds; the log still records it.
