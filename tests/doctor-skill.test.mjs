// Every line `house doctor` prints either needs an action, printed on the
// `next:` line under it, or needs none.
//
// The real CLI runs `doctor` over throwaway repos that drive each branch of the
// output. Every line it prints, stdout and stderr both, must match an entry in
// CATALOGUE below, and the entry says whether a `next:` line follows it. An
// entry matches from the start of the line through the fixed wording that names
// its state (some also pin the end); the variable tail after that wording is not
// checked. A new line, or a new state of an existing line, matches nothing.
// Where two entries match one line, they must agree.
//
// A state no fixture drives is not checked. A static check holds cmdDoctor to
// its one print function, which takes the line and its action together, and its
// helpers to printing nothing.
//
// The one fork reason no fixture drives is "built from an older Claude Code
// native body" (it needs a Claude Code binary to compare against); it shares the
// STALE entry.

import './tmp-sandbox.mjs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, cpSync, symlinkSync, chmodSync, existsSync,
} from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN = join(ROOT, 'plugins/house');
const CLI = join(PLUGIN, 'scripts/house');
const SCRIPT = readFileSync(CLI, 'utf8');
const PLUGIN_VERSION = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8')).version;

// ── what doctor may print, and whether each line needs an action ─────────

const RP_LINE = (tail) => new RegExp(`^recommended packages, test runner \\(\\S+\\): ${tail}`);
const TARGET_LINE =/^target (claude-code|codex|gemini): (verified: InstructionsLoaded log shows a load at \S+ \(see|unverified here: no InstructionsLoaded load logged for this checkout yet \(see|unverified: (Codex|Gemini CLI) fires no instructions-loaded event; git floor (unknown|not applicable|not rendered|armed|NOT armed)$)/;

const CATALOGUE = [
  { re: /^effective branch guard: repo$/, next: false },
  { re: /^effective branch guard: plugin \(recorded \d{4}-\d\d-\d\d\)$/, next: false },
  { re: /^effective branch guard: plugin \(unrecorded; /, next: /^add "guard": \{"by": "plugin", .+ to house\.json|^restore house\.json from HEAD/ },
  { re: /^effective branch guard: floor \(recorded \d{4}-\d\d-\d\d; (armed|NOT armed) on this machine, /, next: false },
  { re: /^effective branch guard: remote \(recorded \d{4}-\d\d-\d\d; /, next: false },
  { re: /^effective branch guard: NONE \(branchPolicy direct\)$/, next: false },
  { re: /^effective branch guard: NONE \(fail-open: no house\.json\)$/, next: /^`\/house-rules:bootstrap`$|^fix house\.json/ },
  { re: /^ {2}policy: branchPolicy "(pr|direct)" from house\.json at HEAD governs, /, next: /^commit the house\.json edit or restore the file; |^restore house\.json from HEAD/ },
  { re: /^ {2}caveat: assumes the house plugin is installed and enabled in this session /, next: false },
  { re: /^ {2}caveat: the plugin hook also enforces under branchPolicy "pr" when it is installed and enabled; /, next: false },
  { re: /^ {2}caveat: \.claude\/hooks\/no-direct-master\.sh has no substantive line /, next: /^delete \.claude\/hooks\/no-direct-master\.sh or write a real guard/ },

  { re: /^git-hook floor: armed \(core\.hooksPath=/, next: false },
  { re: /^git-hook floor: NOT armed -- core\.hooksPath is unset in this clone$/, next: /house render --apply/ },
  { re: /^git-hook floor: NOT armed -- core\.hooksPath is unset, and it is shared with the main checkout \(this is a linked worktree\)$/, next: /in the main checkout with `house render --apply`/ },
  { re: /^git-hook floor: NOT armed -- core\.hooksPath is \S+( \(.+?\))?, which is not this repo's \.githooks$/, next: /^chain the floor from the hooks there, or unset it/ },
  { re: /^git-hook floor: not rendered here \(missing: [^;]+\)$/, next: /`house render --apply`/ },
  { re: /^git-hook floor: not applicable \(/, next: false },
  { re: /^ {2}branchPolicy direct: the floor's branch guard stands down, /, next: false },
  { re: /^ {2}foreign hooks in this clone's \.git\/hooks \(/, next: /^move a pre-commit, pre-push or reference-transaction hook into \.githooks\/<hook>\.d\/, and any other to \.githooks\/<hook>/ },
  { re: /^ {2}not executable \(git silently ignores a hook without the bit\): /, next: /^`house render --apply` restores the mode$/ },
  { re: /^ {2}reference-transaction: supported by git \S+ \(>= 2\.28\)$/, next: false },
  { re: /^ {2}reference-transaction: inert on git \S+ \(needs 2\.28\); /, next: /^upgrade git to 2\.28 or newer/ },
  { re: /^git-hook floor: off \(the github module is off in house\.json/, next: false },
  { re: /^ {2}core\.hooksPath is \S+( \(.+?\))?, a directory that does not exist, so git runs no hooks in this clone$/, next: /^unset it yourself: `git config( --file \".+\")? --unset core\.hooksPath`$/ },
  { re: /^git-hook floor: unknown \(/, next: /^check that bash and the installed plugin are present/ },
  { re: /^git-hook floor: NOT armed -- core\.hooksPath is \S+ \(.+?\), a \.githooks that is not a directory \(a moved repo\?\)$/, next: /`house render --apply`/ },

  { re: /^jq on PATH: yes$/, next: false },
  { re: /^jq on PATH: no$/, next: /^install jq$/ },
  { re: /^plugin version: \S+$/, next: false },
  { re: /^pin v\S+ matches plugin v\S+$/, next: false },
  { re: /^pin v\S+ is behind installed plugin v\S+$/, next: /^`\/house-rules:sync`, or `house render --apply`/ },
  { re: /^pin v\S+ is ahead of installed plugin v\S+$/, next: /^update the plugin with `claude plugin update .+; never `house render --apply`/ },
  { re: /^pin v\S+ differs from installed plugin v\S+$/, next: /^read both versions and decide by hand/ },
  { re: /^no version pin \(/, next: /^`\/house-rules:bootstrap`$|^restore house\.json from HEAD|^fix the JSON in house\.json$|^`house render --apply`, which writes the pin$/ },
  { re: /^latest release v\S+; installed v\S+ \(\d+ behind\)$/, next: /^`house upgrade` .+ then do what that plan says, restart Claude Code/ },
  { re: /^installed v\S+ is the latest release$/, next: false },
  { re: /^latest release v\S+; installed v\S+ is ahead of it \(unreleased\)$/, next: false },
  { re: /^latest release v\S+; installed \S+ is not a release version$/, next: false },
  { re: /^latest release: not checked \(.+\)$/, next: /^re-run doctor later$/ },
  { re: /^claude-code floor >=\S+: running \S+ meets it$/, next: false },
  { re: /^claude-code floor >=\S+: running \S+ is BELOW it$/, next: /^update Claude Code, restart it/ },
  { re: /^claude-code floor \S+: (not checked \((claude is not on PATH|could not read a version)|running \S+; not checked \(only a >=X\.Y\.Z)/, next: false },
  { re: /^claude-code floor: none declared in the plugin manifest$/, next: false },
  { re: /^auto-compact: off \(DISABLE_AUTO_COMPACT (in the environment|from env in (local|project|user) settings)\); idle compaction is off too, /, next: /^ask whether that was deliberate, .+ never edit the setting unasked$/ },
  { re: /^auto-compact: off \(autoCompactEnabled false in (local|project|user) settings\); idle compaction is off too, /, next: /^ask whether that was deliberate, .+ never edit the setting unasked$/ },
  { re: /^auto-compact: on, window \S+ \([^;]+\)(; CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=.+ lowers the trigger further)?$/, next: false },
  { re: /^auto-compact: on, window \S+ \([^;]+\); that is above the 400K auto window /, next: /^ask whether that was meant; never edit the setting unasked$/ },
  { re: /^auto-compact: on, window not resolved: modelSettings in (local|project|user) settings holds a per-model autoCompactWindow/, next: /^if \/autocompact shows the full window .+ run \/autocompact <size>/ },
  { re: /^auto-compact: on, no window set; CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=\d+ .+ lowers the trigger to that percent of the window$/, next: /run \/autocompact <size>/ },
  { re: /^auto-compact: on, no window set; it fires at the default window: auto, near 400K on most current 1M models as Claude Code 2\.1\.334 rolls it out, and near the full model window otherwise$/, next: /run \/autocompact <size>/ },
  { re: /^auto-compact: on, no window set \(.+ is not a size from 100000 to 1000000 tokens, so it is ignored\); /, next: /run \/autocompact <size>/ },
  { re: /^auto-compact: not checked \(this plugin install has no auto-compact\.mjs\)$/, next: /^update the plugin$/ },
  { re: /^deep-research fork: current \(/, next: false },
  { re: /^deep-research fork: STALE \([^;]+\)$/, next: /^if the plugin is behind, update it first, .+ then run node .+ --install$/ },
  { re: /^deep-research fork: not installed \([^;]+\)$/, next: /^if the plugin is behind, update it first, .+ then run node .+ --install$/ },
  { re: /^deep-research fork: not checked \(.+\)$/, next: false },
  { re: /^head-branch deletion: on( \(\S+\))?$/, next: false },
  { re: /^head-branch deletion: on( \(\S+\))?; the at-adoption step head-branch-deletion counts as met by this setting$/, next: /^only if you want it on record: `house confirm github head-branch-deletion`$/ },
  { re: /^head-branch deletion: OFF( for \S+)?, so every merged PR leaves a remote branch behind$/, next: /^the owner can turn it on with: gh repo edit \S+ --delete-branch-on-merge$/ },
  { re: /^head-branch deletion: unknown \(/, next: /^check `gh auth status`/ },
  { re: /^branch protection: on \(.+ requires a pull request; doctor does not read whether checks are required\)$/, next: false },
  { re: /^branch protection: on \(.+\); the at-adoption step branch-protection asks for both$/, next: /once the passing checks are required too, record it: `house confirm (github|security) branch-protection`$/ },
  { re: /^branch protection: OFF for .+, so nothing at the remote requires a pull request before it moves$/, next: /^the owner protects it under the repository's Settings, / },
  { re: /^branch protection: refused by the plan \(/, next: /`house decline (github|security) branch-protection --why "<reason>"`$/ },
  { re: /^branch protection: unknown \(/, next: /^check `gh auth status`/ },
  { re: /^dependency alerts: on \(\S+\); the at-adoption step code-scanning also covers code scanning, /, next: false },
  { re: /^dependency alerts: OFF for \S+$/, next: /^the owner can turn them on with: gh api -X PUT repos\/\S+\/vulnerability-alerts$/ },
  { re: /^dependency alerts: refused by the plan \(/, next: /^the plan does not offer them; decide the code-scanning step/ },
  { re: /^dependency alerts: unknown \(/, next: /^check `gh auth status`/ },
  { re: RP_LINE('match: (vitest|node --test), (.+ found|no vitest need found)$'), next: false },
  { re: RP_LINE('mismatch: runs vitest, but no need for it was found($|;)'), next: /consider `?node --test.+to record a reason, the owner adds to house\.json deviations: \{.+\}$/ },
  { re: RP_LINE('mismatch: runs vitest, but no need for it was found \\(spies, vi\\.fn and vi\\.spyOn, are not a need'), next: /consider `?node --test.+to record a reason, the owner adds to house\.json deviations: \{.+\}$/ },
  { re: RP_LINE('mismatch: runs node --test, but .+ found($|;)'), next: /consider vitest \^5\.1; .*to record a reason, the owner adds to house\.json deviations: \{.+\}$/ },
  { re: RP_LINE('differs by record: (?!.*; version)runs (vitest|node --test) against the recommendation, recorded \\d{4}-\\d\\d-\\d\\d: .+'), next: false },
  { re: RP_LINE('.*; version advice: vitest (resolves|declares) \\S+( and declares \\S+)?, below 5\\.1\\.0$'), next: /^raise the range to \^5\.1 and refresh package-lock\.json/ },
  { re: RP_LINE('.*; version: cannot tell \\(.+\\), so whether vitest resolves 5\\.1\\.0 or later is not checked'), next: /^read the resolved vitest version by hand/ },
  { re: RP_LINE('cannot tell: \\S*package\\.json is unreadable$'), next: /^fix \S*package\.json$/ },
  { re: /^recommended packages: cannot tell \(.+\)$/, next: /^`?\/house-rules:sync`?$/ },
  { re: /^npm wiring \(\.house\/check\.mjs referenced by\): (?=.*\bcheck:docs\b)(?=.*\bcheck:house\b)\S.*$/, next: false },
  { re: /^npm wiring \(\.house\/check\.mjs referenced by\): (?!(?=.*\bcheck:docs\b)(?=.*\bcheck:house\b))(?!.*has not adopted house)(none found|\S.*)$/, next: /^the owner adds to package\.json \"scripts\": \"check:(docs|house)\": \"node \.house\/check\.mjs/ },
  { re: /^npm wiring \(\.house\/check\.mjs referenced by\): none found \(this repo has not adopted house\)$/, next: false },
  { re: /^\.claude\/settings\.local\.json: (present|absent)$/, next: false },
  { re: /^rule-load positive control: repo \(\.claude\/settings\.json\)$/, next: false },
  { re: /^rule-load positive control: plugin hook; log \S+: last load \S+, \d+ of \d+ vendored rules seen$/, next: false },
  { re: /^rule-load positive control: plugin hook; log \S+: last load \S+, \d+ of \d+ vendored rules seen; not seen in this log: .+$/, next: /^a lead, not a verdict, .+ re-run doctor/ },
  { re: /^rule-load positive control: plugin hook declared; no log yet for this checkout$/, next: /^start a session in this repo/ },
  { re: /^rule-load positive control: none wired$/, next: /^add an InstructionsLoaded hook/ },
  { re: /^ {2}pooled \d+ log files? \(/, next: false },
  { re: TARGET_LINE, next: false },
  { re: /^git-ignored house destinations: none$/, next: false },
  { re: /^git-ignored house destinations: \S.* \(invisible to the checker\)$/, next: /^narrow the ignore rule to \.claude\/settings\.local\.json, never / },
  { re: /^at-adoption steps not confirmed for \S+: .+$/, next: /the owner does each step and records it with `house confirm .+`house decline .+`house defer / },
  { re: /^at-adoption steps declined for \S+: .+ \(\d{4}-\d\d-\d\d: .+\)$/, next: false },
  { re: /^at-adoption steps deferred for \S+: .+ \(until \d{4}-\d\d-\d\d, .+\)$/, next: false },
  { re: /^at-adoption declined steps \S+ no longer declares: [^()]+$/, next: /^remove their declined-step deviations from house\.json$/ },
  { re: /^at-adoption deferrals \S+ no longer declares: [^()]+$/, next: /^remove their deferred-step deviations from house\.json$/ },
  { re: /^at-adoption confirmations \S+ no longer declares: [^()]+$/, next: /^remove them from modules\.\S+\.confirmed in house\.json$/ },
  { re: /^house\.json is present but unparseable: /, next: /^fix the JSON and re-run doctor$/ },
];

// ── fixtures: the real CLI over throwaway repos ──────────────────────────

const CLEANUP = [];
after(() => { for (const d of CLEANUP) rmSync(d, { recursive: true, force: true }); });
function scratch(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix));
  CLEANUP.push(d);
  return d;
}

const GIT_ID = ['-c', 'user.email=t@t.com', '-c', 'user.name=t'];
const git = (cwd, ...args) => execFileSync('git', [...GIT_ID, ...args], { cwd, stdio: 'pipe', encoding: 'utf8' });

function repo(files = { 'README.md': '# hi\n', 'src/a.js': '//a\n' }) {
  const dir = scratch('doctor-skill-repo-');
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), body);
  }
  // Not on a branch house.json protects, or the floor that render arms would refuse the commit below.
  git(dir, '-c', 'init.defaultBranch=work', 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

const houseJson = (over = {}) => ({ version: PLUGIN_VERSION, defaultBranch: 'main', branchPolicy: 'pr', protectedBranches: ['main'], ...over });
const writeHouse = (dir, data) => writeFileSync(join(dir, 'house.json'), `${JSON.stringify(data, null, 2)}\n`);
const readHouse = (dir) => JSON.parse(readFileSync(join(dir, 'house.json'), 'utf8'));
const editHouse = (dir, fn) => { const h = readHouse(dir); fn(h); writeHouse(dir, h); };

// A copy of the whole plugin, for the cases that need a different plugin: its
// version, its fork builder, its hooks.
function pluginCopy(edit) {
  const dir = join(scratch('doctor-skill-plugin-'), 'house');
  cpSync(PLUGIN, dir, { recursive: true });
  edit(dir);
  return join(dir, 'scripts/house');
}

// Every doctor run gets its own HOME and CLAUDE_CONFIG_DIR, and a releases URL
// that refuses the connection, so no run reads the machine or the network.
const BASE_ENV = (() => {
  const env = { ...process.env, HOUSE_RELEASES_URL: 'http://127.0.0.1:1/' };
  for (const k of ['GITHUB_TOKEN', 'HOUSE_RELEASES_FIXTURE', 'HOUSE_RELEASES_SEND_TOKEN', 'CLAUDE_CODE_PROJECT_DIR_NAME', 'DISABLE_AUTO_COMPACT', 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_AUTOCOMPACT_PCT_OVERRIDE']) delete env[k];
  return env;
})();

// A PATH with git on it and nothing else: no jq, and no bash for the floor probe.
function gitOnlyPath() {
  const dir = scratch('doctor-skill-gitonly-');
  const found = (process.env.PATH || '').split(delimiter).map((d) => join(d, 'git')).find((p) => existsSync(p));
  assert.ok(found, 'git is on PATH');
  symlinkSync(found, join(dir, 'git'));
  return dir;
}

const CAPTURED = [];
let driven = false;
const captured = () => { if (!driven) { driven = true; driveDoctor(); } return CAPTURED; };

const NEXT = '  next: ';

/** Each printed line with the action on the `next:` line under it, or null. A second or leading `next:` line stays a line, which nothing matches. */
function paired(scenario, stream, text) {
  const lines = [];
  for (const t of text.split('\n')) {
    if (!t.trim()) continue;
    const last = lines.at(-1);
    if (t.startsWith(NEXT) && last && last.next === null) last.next = t.slice(NEXT.length);
    else lines.push({ scenario, stream, text: t, next: null });
  }
  return lines;
}

function runDoctor(repoDir, { env = {}, cli = CLI, args = [] } = {}) {
  const run = {
    ...BASE_ENV,
    HOME: scratch('doctor-skill-home-'),
    CLAUDE_CONFIG_DIR: scratch('doctor-skill-config-'),
    ...env,
  };
  const r = spawnSync(process.execPath, [cli, 'doctor', '--repo', repoDir, ...args], { encoding: 'utf8', env: run, timeout: 60000 });
  assert.equal(r.status, 0, `doctor exits 0\n${r.stdout}${r.stderr}`);
  return r;
}

/** Run `doctor` and keep every line it printed, with where it came from. */
function doctor(scenario, repoDir, opts = {}) {
  const r = runDoctor(repoDir, opts);
  const lines = [...paired(scenario, 'stdout', r.stdout), ...paired(scenario, 'stderr', r.stderr)];
  CAPTURED.push(...lines);
  return lines;
}

function rendered(over = {}) {
  const dir = repo();
  execFileSync(process.execPath, [CLI, 'init', '--repo', dir, '--apply'], { env: { ...BASE_ENV, HOME: scratch('doctor-skill-home-') }, stdio: 'pipe' });
  editHouse(dir, (h) => Object.assign(h, over));
  const r = spawnSync(process.execPath, [CLI, 'render', '--repo', dir, '--apply'], { encoding: 'utf8', env: { ...BASE_ENV, HOME: scratch('doctor-skill-home-'), CLAUDE_CONFIG_DIR: scratch('doctor-skill-config-') } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'render');
  return dir;
}

function writeLog(configDir, key, lines) {
  const dir = join(configDir, 'house', 'instructions-loaded');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${key}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
}

const sha12 = (b) => createHash('sha256').update(b).digest('hex').slice(0, 12);
const FORK_SCRIPT = join(PLUGIN, 'scripts/check-deep-research-upstream.mjs');

/** Drive each branch of doctor's output. Fills CAPTURED. */
function driveDoctor() {
  const releases = (name, body) => {
    const f = join(scratch('doctor-skill-releases-'), name);
    writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body));
    return f;
  };

  // Not adopted, and adopted with the direct policy.
  doctor('plain repo', repo());
  const direct = repo();
  writeHouse(direct, houseJson({ branchPolicy: 'direct' }));
  doctor('direct policy', direct);
  git(direct, 'add', '-A');
  git(direct, 'commit', '-q', '-m', 'adopt');
  writeHouse(direct, houseJson());
  doctor('an uncommitted policy edit', direct);

  // The repo's own guard, wiring facts, and the rule-load line that reads the repo.
  const own = repo({ 'README.md': '# hi\n', '.claude/hooks/no-direct-master.sh': '#!/bin/sh\necho blocked >&2\nexit 2\n', 'package.json': JSON.stringify({ scripts: { 'check:house': 'node .house/check.mjs' } }) });
  writeHouse(own, houseJson());
  mkdirSync(join(own, '.claude'), { recursive: true });
  writeFileSync(join(own, '.claude/settings.local.json'), '{}\n');
  writeFileSync(join(own, '.claude/settings.json'), JSON.stringify({ hooks: { InstructionsLoaded: [{ hooks: [{ type: 'command', command: 'node y' }] }] } }));
  doctor('repo guard, repo rule-load', own);

  // A stub guard script is not a repo guard; doctor names it (#583).
  const stub = repo({ '.claude/hooks/no-direct-master.sh': '#!/bin/sh\nexit 0\n' });
  writeHouse(stub, houseJson());
  doctor('stub guard script', stub);

  // The guard decision records, and the caveat that goes with the plugin one.
  const decided = repo();
  for (const [by, extra] of [['plugin', {}], ['floor', {}], ['remote', {}]]) {
    writeHouse(decided, houseJson({ guard: { by, decided: '2026-01-02', why: 'a reason', ...extra } }));
    doctor(`guard recorded ${by}`, decided);
  }
  writeHouse(decided, houseJson());
  doctor('guard unrecorded', decided);

  // The pin against the plugin, in each direction.
  const [maj] = PLUGIN_VERSION.split('.');
  for (const [name, version] of [['ahead', `${Number(maj) + 1}.0.0`], ['behind', '0.0.1'], ['differs', 'banana']]) {
    writeHouse(decided, houseJson({ version }));
    doctor(`pin ${name}`, decided);
  }
  const noPin = houseJson();
  delete noPin.version;
  writeHouse(decided, noPin);
  doctor('no pin', decided);
  writeFileSync(join(decided, 'house.json'), '{ not json');
  doctor('unparseable house.json', decided);

  // The latest release, in each state the releases list can leave it in.
  const base = repo();
  writeHouse(base, houseJson());
  const list = (...tags) => tags.map((tag_name) => ({ tag_name, draft: false, prerelease: false }));
  doctor('release behind', base, { env: { HOUSE_RELEASES_FIXTURE: releases('r.json', list('v999.0.0', 'v998.0.0', `v${PLUGIN_VERSION}`)) } });
  doctor('release latest', base, { env: { HOUSE_RELEASES_FIXTURE: releases('r.json', list(`v${PLUGIN_VERSION}`)) } });
  doctor('release ahead', base, { env: { HOUSE_RELEASES_FIXTURE: releases('r.json', list('v0.0.1')) } });
  doctor('release not json', base, { env: { HOUSE_RELEASES_FIXTURE: releases('r.json', 'not json') } });
  const devCli = pluginCopy((dir) => {
    const p = join(dir, '.claude-plugin/plugin.json');
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')), version: 'dev-build' }));
  });
  doctor('release not a release version', base, { cli: devCli, env: { HOUSE_RELEASES_FIXTURE: releases('r.json', list('v1.0.0')) } });

  // No jq and no bash.
  doctor('no jq, no bash', base, { env: { PATH: gitOnlyPath() } });

  // The Claude Code floor (#586): met, not met, claude absent, an unreadable
  // version, a range that is not >=X.Y.Z, and no floor declared.
  const claudeOn = (out) => {
    const dir = scratch('doctor-skill-claude-');
    symlinkSync(join(gitOnlyPath(), 'git'), join(dir, 'git'));
    writeFileSync(join(dir, 'claude'), `#!/bin/sh\necho "${out}"\n`, { mode: 0o755 });
    return { PATH: dir };
  };
  doctor('claude meets the floor', base, { env: claudeOn('99.0.0 (Claude Code)') });
  doctor('claude below the floor', base, { env: claudeOn('2.0.0 (Claude Code)') });
  doctor('claude version unreadable', base, { env: claudeOn('banana') });
  const withEngines = (engines) => pluginCopy((dir) => {
    const p = join(dir, '.claude-plugin/plugin.json');
    const j = JSON.parse(readFileSync(p, 'utf8'));
    if (engines) j.engines = engines; else delete j.engines;
    writeFileSync(p, JSON.stringify(j));
  });
  doctor('claude floor not a >= range', base, { cli: withEngines({ 'claude-code': '^2.1.0' }), env: claudeOn('99.0.0') });
  doctor('claude floor not declared', base, { cli: withEngines(null) });

  // Auto-compact (#595): on with no window (every run above), off from each source, a
  // window from settings and from the environment, an ignored window, and no reader.
  const withSettings = (settings) => {
    const config = scratch('doctor-skill-config-');
    writeFileSync(join(config, 'settings.json'), JSON.stringify(settings));
    return { CLAUDE_CONFIG_DIR: config };
  };
  doctor('auto-compact off in settings', base, { env: withSettings({ autoCompactEnabled: false }) });
  doctor('auto-compact off in the environment', base, { env: { DISABLE_AUTO_COMPACT: '1' } });
  doctor('auto-compact window in settings', base, { env: withSettings({ autoCompactWindow: 500000 }) });
  doctor('auto-compact window in the environment', base, { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300k' } });
  doctor('auto-compact window out of range', base, { env: withSettings({ autoCompactWindow: 5 }) });
  doctor('auto-compact off from a settings env block', base, { env: withSettings({ env: { DISABLE_AUTO_COMPACT: '1' } }) });
  doctor('auto-compact window per model', base, { env: withSettings({ modelSettings: { m: { autoCompactWindow: 400000 } } }) });
  doctor('auto-compact percent override', base, { env: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '60' } });
  doctor('auto-compact reader absent', base, { cli: pluginCopy((dir) => rmSync(join(dir, 'scripts/auto-compact.mjs'))) });

  // The deep-research fork, in each state a file at its path can be in.
  const forkRepo = repo();
  writeHouse(forkRepo, houseJson());
  const forkAt = (setup) => {
    const config = scratch('doctor-skill-config-');
    const fork = join(config, 'workflows', 'deep-research-tiered.js');
    mkdirSync(dirname(fork), { recursive: true });
    setup(fork);
    return { CLAUDE_CONFIG_DIR: config };
  };
  const body = '// fork body\n';
  const marker = (build, bodyHash) => `// house-fork-build: ${build} ${bodyHash}\n`;
  doctor('fork current', forkRepo, { env: forkAt((f) => writeFileSync(f, marker(sha12(readFileSync(FORK_SCRIPT)), sha12(body)) + body)) });
  doctor('fork no marker', forkRepo, { env: forkAt((f) => writeFileSync(f, body)) });
  doctor('fork other build', forkRepo, { env: forkAt((f) => writeFileSync(f, marker('0'.repeat(12), sha12(body)) + body)) });
  doctor('fork body differs', forkRepo, { env: forkAt((f) => writeFileSync(f, marker(sha12(readFileSync(FORK_SCRIPT)), '0'.repeat(12)) + body)) });
  doctor('fork unreadable', forkRepo, { env: forkAt((f) => mkdirSync(f)) });
  doctor('fork builder absent', forkRepo, { cli: pluginCopy((dir) => rmSync(join(dir, 'scripts/check-deep-research-upstream.mjs'))) });

  // Head-branch deletion (#617): the github module's live setting, as gh answers it.
  // `rendered()` repos have the module on and no remote, so the real gh says unknown.
  const ghAnswering = (body) => {
    const dir = scratch('doctor-skill-gh-');
    writeFileSync(join(dir, 'gh'), `#!/bin/sh\necho '${body}'\n`, { mode: 0o755 });
    return { PATH: `${dir}${delimiter}${process.env.PATH}` };
  };
  const ghRepo = rendered();
  doctor('head-branch deletion on', ghRepo, { env: ghAnswering('{"deleteBranchOnMerge":true,"nameWithOwner":"o/r"}') });
  // #623: the same answer with the step confirmed prints the bare line; unconfirmed it adds the met-by-setting hint.
  const ghConfirmed = rendered();
  editHouse(ghConfirmed, (h) => { h.modules.github.confirmed = { 'head-branch-deletion': '2026-11-01' }; });
  doctor('head-branch deletion on, step confirmed', ghConfirmed, { env: ghAnswering('{"deleteBranchOnMerge":true,"nameWithOwner":"o/r"}') });
  doctor('head-branch deletion off', ghRepo, { env: ghAnswering('{"deleteBranchOnMerge":false,"nameWithOwner":"o/r"}') });
  doctor('head-branch deletion unreadable', ghRepo, { env: ghAnswering('not json') });

  // Branch protection and dependency alerts (#1086), answered by endpoint.
  const liveRepo = rendered();
  editHouse(liveRepo, (h) => { h.modules.security = { enabled: true }; });
  const reply = (status, message) => `echo '{"message":"${message}"}'; echo 'gh: x (HTTP ${status})' >&2; exit 1`;
  const live = (protection, rules, alerts) => {
    const dir = scratch('doctor-skill-gh-');
    writeFileSync(join(dir, 'gh'), `#!/bin/sh\ncase "$*" in\n'repo view'*) echo '{"deleteBranchOnMerge":false,"nameWithOwner":"o/r","defaultBranchRef":{"name":"main"}}';;\n*/protection) ${protection};;\n*/rules/branches/*) ${rules};;\n*/vulnerability-alerts) ${alerts};;\nesac\n`, { mode: 0o755 });
    return { PATH: `${dir}${delimiter}${process.env.PATH}` };
  };
  const unprotected = reply(404, 'Branch not protected');
  const upgrade = reply(403, 'Upgrade to GitHub Pro or make this repository public to enable this feature.');
  doctor('branch protection on', liveRepo, { env: live('echo \'{"required_pull_request_reviews":{}}\'', "echo '[]'", 'true') });
  doctor('branch protection off, alerts off', liveRepo, { env: live(unprotected, "echo '[]'", reply(404, 'Vulnerability alerts are disabled.')) });
  doctor('refused by the plan', liveRepo, { env: live(upgrade, upgrade, upgrade) });
  doctor('dependency alerts unreadable', liveRepo, { env: live(unprotected, "echo '[]'", reply(403, 'Resource not accessible by personal access token')) });
  const liveConfirmed = rendered();
  editHouse(liveConfirmed, (h) => { h.modules.github.confirmed = { 'branch-protection': '2026-11-01' }; });
  doctor('branch protection on, step confirmed', liveConfirmed, { env: live(unprotected, 'echo \'[{"type":"pull_request"}]\'', 'true') });

  // The rule-load line from the plugin's hook, a log that saw some rules, and the
  // legacy worktree logs pooled in; and the target lines of every agent.
  const seen = rendered({ targets: ['claude-code', 'codex', 'gemini'] });
  const config = scratch('doctor-skill-config-');
  const rule = (name) => join(seen, '.claude/rules/house', name);
  const key = seen.replace(/\//g, '-');
  writeLog(config, key, [{ ts: '2026-09-08T10:05:00.000Z', file_path: rule('github.md'), load_reason: 'session_start', session_id: 's' }]);
  writeLog(config, `${key}-.claude-worktrees-old`, [{ ts: '2026-09-08T10:00:00.000Z', file_path: rule('docs.md'), load_reason: 'session_start', session_id: 's' }]);
  doctor('rule-load log, pooled, every target', seen, { env: { CLAUDE_CONFIG_DIR: config } });
  const allSeen = scratch('doctor-skill-config-');
  writeLog(allSeen, 'k', ['claude-code.md', 'claude-code-hooks.md', 'claude-code-sessions.md', 'docs.md', 'engineering.md', 'github.md'].map((n) => ({ ts: '2026-09-08T10:05:00.000Z', file_path: rule(n), load_reason: 'session_start', session_id: 's' })));
  doctor('rule-load log, every rule seen', seen, { env: { CLAUDE_CONFIG_DIR: allSeen, CLAUDE_CODE_PROJECT_DIR_NAME: 'k' } });
  doctor('rule-load none wired', base, { cli: pluginCopy((dir) => rmSync(join(dir, 'hooks/hooks.json'))) });

  // The git-hook floor in each state.
  const floor = rendered();
  doctor('floor armed', floor);
  writeFileSync(join(floor, '.gitignore'), '.claude/\n');
  doctor('git-ignored destinations', floor);
  rmSync(join(floor, '.gitignore'));
  chmodSync(join(floor, '.githooks/pre-push'), 0o644);
  doctor('floor not executable', floor);
  chmodSync(join(floor, '.githooks/pre-push'), 0o755);
  git(floor, 'config', 'core.hooksPath', 'elsewhere');
  doctor('floor owned by another tool', floor);
  git(floor, 'config', '--unset', 'core.hooksPath');
  mkdirSync(join(floor, '.git/hooks'), { recursive: true });
  writeFileSync(join(floor, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(floor, '.git/hooks/pre-commit'), 0o755);
  doctor('floor unset, foreign hooks', floor);
  rmSync(join(floor, '.git/hooks/pre-commit'));
  doctor('floor unset', floor);
  const wt = join(scratch('doctor-skill-wt-'), 'wt');
  git(floor, 'worktree', 'add', '-q', '-b', 'feat/x', wt);
  doctor('floor unset, linked worktree', wt);
  const gone = join(scratch('doctor-skill-gone-'), 'repo', '.githooks');
  git(floor, 'config', 'core.hooksPath', gone);
  doctor('floor moved repo', floor);
  doctor('floor moved repo, linked worktree', wt);
  writeFileSync(join(floor, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(floor, '.git/hooks/pre-commit'), 0o755);
  doctor('floor moved repo, foreign hooks', floor);
  rmSync(join(floor, '.git/hooks/pre-commit'));
  // Committed, because doctor reads the github switch at HEAD, as arming does
  // (ADR 0027). The dead hooksPath means no hook runs on this commit.
  editHouse(floor, (h) => { h.modules.github.enabled = false; });
  git(floor, 'add', 'house.json');
  git(floor, 'commit', '-q', '-m', 'github off');
  doctor('floor off, dead hooksPath', floor);
  git(floor, 'config', '--unset', 'core.hooksPath');
  doctor('floor off', floor);
  const globalConfig = join(scratch('doctor-skill-gitconfig-'), 'config');
  writeFileSync(globalConfig, `[core]\n\thooksPath = ${gone}\n`);
  doctor('floor off, dead global hooksPath', floor, { env: { GIT_CONFIG_GLOBAL: globalConfig } });

  // A git older than the reference-transaction hook, and npm wiring that has both scripts.
  const oldGit = scratch('doctor-skill-oldgit-');
  const realGit = join(gitOnlyPath(), 'git');
  writeFileSync(join(oldGit, 'git'), `#!/bin/sh\nif [ "$1" = --version ]; then echo "git version 2.20.0"; exit 0; fi\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
  doctor('git too old for reference-transaction', rendered(), { env: { PATH: `${oldGit}${delimiter}${process.env.PATH}` } });
  const wired = repo({ 'package.json': JSON.stringify({ scripts: { 'check:docs': 'node .house/check.mjs --only=drift,todo', 'check:house': 'node .house/check.mjs' } }) });
  doctor('npm wiring complete', wired);

  const unrendered = repo();
  writeHouse(unrendered, houseJson());
  doctor('floor not rendered', unrendered);

  // The at-adoption steps: open, deferral lapsed, declined, deferred, and a
  // record that names a step the module no longer declares.
  const adopt = rendered();
  doctor('at-adoption open', adopt);
  editHouse(adopt, (h) => {
    h.modules.github.confirmed = { 'push-protection': '2026-01-01', 'gone-confirmed': '2026-01-01' };
    h.deviations = [
      { kind: 'declined-step', module: 'github', step: 'head-branch-deletion', what: 'w', why: 'solo repo', decided: '2026-01-01' },
      { kind: 'declined-step', module: 'github', step: 'gone-declined', what: 'w', why: 'x', decided: '2026-01-01' },
      { kind: 'deferred-step', module: 'github', step: 'branch-protection', what: 'w', why: 'waiting on the org admin', decided: '2026-01-01', until: '2099-01-01', ref: 'https://example.test/issues/9' },
      { kind: 'deferred-step', module: 'github', step: 'multi-factor', what: 'w', why: 'x', decided: '2026-01-01', until: '2026-01-02' },
      { kind: 'deferred-step', module: 'github', step: 'gone-deferred', what: 'w', why: 'x', decided: '2026-01-01', until: '2099-01-01' },
    ];
  });
  doctor('at-adoption decided', adopt);
  rmSync(join(adopt, '.house/check.mjs'));
  doctor('at-adoption, checker not vendored', adopt);

  driveRecommendedPackages();
}

// ── recommended packages (#711) ──────────────────────────────────────────
// Each fixture is a throwaway repo with the vendored catalogue and the files its
// state needs. Trigger tokens are built here, not written out, so this file
// does not read as module mocking, a DOM or a transform when doctor runs over
// this repo's own tests.

const CATALOGUE_TEXT = readFileSync(join(PLUGIN, 'modules/testing/files/recommended-packages.json'), 'utf8');
const PAYLOAD_TEXT = readFileSync(join(PLUGIN, 'payload/check.mjs'), 'utf8');
const VI = 'vi';
const JS_DOM = ['js', 'dom'].join('');
const lock = (version) => JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/vitest': { version } } });
const mockTest = `import { test } from 'vitest';\n${VI}.mock('./db.js');\ntest('a', () => {});\n`;
const plainVitestTest = "import { test } from 'vitest';\ntest('a', () => {});\n";
const nodeTestFile = "import { test } from 'node:test';\ntest('a', () => {});\n";
const pkgWith = (extra = {}) => JSON.stringify({ name: 'x', devDependencies: { vitest: '^5.1.0' }, ...extra });

/** A repo with the catalogue; `synced` also vendors the checker, which reads the new deviation kind. */
function rpRepo({ files, house = {}, catalogue = CATALOGUE_TEXT, synced = true }) {
  const dir = repo({
    'README.md': '# hi\n',
    ...(catalogue === null ? {} : { '.house/recommended-packages.json': catalogue }),
    ...(synced ? { '.house/check.mjs': PAYLOAD_TEXT } : {}),
    ...files,
  });
  writeHouse(dir, houseJson(house));
  return dir;
}
const record = (over = {}) => ({ kind: 'recommended-package', entry: 'test-runner', root: '.', what: 'w', why: 'small suite, no dependencies', decided: '2026-12-14', ...over });

function driveRecommendedPackages() {
  // match: Vitest with a module mock, Vitest by a transform, node --test with nothing.
  doctor('rp match, module mock', rpRepo({ files: { 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': mockTest } }));
  doctor('rp match, transform', rpRepo({ files: { 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/page.test.ts': `import { P } from './page.${'tsx'}';\n` } }));
  doctor('rp match, node --test', rpRepo({ files: { 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }), 'tests/a.test.mjs': nodeTestFile } }));

  // mismatch: Vitest with no need, Vitest with only spies, node --test with a need, and the sync-first form.
  const noNeed = { 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': plainVitestTest };
  doctor('rp mismatch, vitest, no need', rpRepo({ files: noNeed }));
  doctor('rp mismatch, spies only', rpRepo({ files: { ...noNeed, 'tests/a.test.mjs': `${plainVitestTest}const f = ${VI}.fn();\n${VI}.spyOn(f, 'x');\n` } }));
  doctor('rp mismatch, node --test with a DOM need', rpRepo({ files: { 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }), 'tests/a.test.mjs': `${nodeTestFile}// @vitest-${'environment'} ${JS_DOM}\n` } }));
  doctor('rp mismatch, checker not synced', rpRepo({ files: noNeed, synced: false }));

  // A recorded reason silences the runner advice and nothing else.
  doctor('rp differs by record', rpRepo({ files: noNeed, house: { deviations: [record()] } }));
  doctor('rp differs by record, version advice still printed', rpRepo({ files: { ...noNeed, 'package-lock.json': lock('5.0.5') }, house: { deviations: [record()] } }));

  // Version advice: resolved below the line, and a declared floor below it.
  doctor('rp version below the line', rpRepo({ files: { 'package.json': pkgWith({ devDependencies: { vitest: '^5.0.3' } }), 'package-lock.json': lock('5.0.5'), 'tests/a.test.mjs': mockTest } }));
  doctor('rp declared floor below the line', rpRepo({ files: { 'package.json': pkgWith({ devDependencies: { vitest: '^5.0.3' } }), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': mockTest } }));

  // Cannot tell: a lockfile doctor does not read, no lockfile, an unreadable package.json, a bad catalogue.
  doctor('rp cannot tell, pnpm lockfile', rpRepo({ files: { 'package.json': pkgWith(), 'pnpm-lock.yaml': 'lockfileVersion: 9\n', 'tests/a.test.mjs': mockTest } }));
  doctor('rp cannot tell, no lockfile', rpRepo({ files: { 'package.json': pkgWith(), 'tests/a.test.mjs': mockTest } }));
  doctor('rp cannot tell, unreadable package.json', rpRepo({ files: { 'package.json': '{ not json' } }));
  doctor('rp cannot tell, bad catalogue', rpRepo({ files: noNeed, catalogue: '{ not json' }));

  // More than one root: packageRoots add a line each, and a root with no runner gets none.
  const roots = rpRepo({
    files: { 'package.json': JSON.stringify({ name: 'root' }), 'a/package.json': pkgWith(), 'a/package-lock.json': lock('5.1.2'), 'a/tests/a.test.mjs': mockTest, 'b/package.json': JSON.stringify({ scripts: { test: 'node --test' } }), 'b/tests/b.test.mjs': nodeTestFile },
    house: { modules: { docs: { enabled: true, config: { packageRoots: ['a', 'b'] } } } },
  });
  doctor('rp two package roots', roots);
}

/** The recommended-packages lines, each followed by its action when it has one. */
function rpLines(dir) {
  return doctor('rp probe', dir).filter((l) => l.text.startsWith('recommended packages'))
    .map((l) => (l.next === null ? l.text : `${l.text}\n${l.next}`));
}

test('#711: a repo without the vendored catalogue gets no recommended-packages line', () => {
  const dir = rpRepo({ files: { 'package.json': pkgWith(), 'tests/a.test.mjs': plainVitestTest }, catalogue: null });
  assert.deepEqual(rpLines(dir), []);
});

test('#711: a repo with neither runner gets no line, and a root with a runner gets exactly one', () => {
  assert.deepEqual(rpLines(rpRepo({ files: { 'package.json': JSON.stringify({ name: 'x' }) } })), []);
  assert.equal(rpLines(rpRepo({ files: { 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': mockTest } })).length, 1);
});

test('#711: each state reads as the owner decided', () => {
  const only = (files, house) => rpLines(rpRepo({ files, house }));
  const noNeed = { 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': plainVitestTest };
  const [mock] = only({ 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': mockTest });
  assert.match(mock, /\(\.\): match: vitest, module mocking found$/);
  const [spies] = only({ ...noNeed, 'tests/a.test.mjs': `${plainVitestTest}${VI}.fn();\n` });
  assert.match(spies, /: mismatch: runs vitest, but no need for it was found \(spies, vi\.fn and vi\.spyOn, are not a need/);
  const [plain] = only(noNeed);
  assert.doesNotMatch(plain, /spies/);
  assert.match(plain, /\nconsider node --test \(a text search matches only the vi\. spelling\); to record a reason, the owner adds to house\.json deviations: \{/);
  const [recorded] = only({ ...noNeed, 'package-lock.json': lock('5.0.5') }, { deviations: [record()] });
  assert.match(recorded, /: differs by record: runs vitest against the recommendation, recorded 2026-12-14: small suite, no dependencies; version advice: vitest resolves 5\.0\.5, below 5\.1\.0\nraise the range to \^5\.1 and refresh package-lock\.json$/);
  const [unsynced] = rpLines(rpRepo({ files: noNeed, synced: false }));
  assert.match(unsynced, /\nconsider node --test .*; sync first \(\/house-rules:sync\), since .*; then to record a reason, /);
  const [needs] = only({ 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }), 'tests/a.test.mjs': `${nodeTestFile}${VI}.mock('./db.js');\n` });
  assert.match(needs, /: mismatch: runs node --test, but module mocking found\nconsider vitest \^5\.1; /);
  const [otherRoot] = only(noNeed, { deviations: [record({ root: 'elsewhere' })] });
  assert.match(otherRoot, /: mismatch: /, 'a record for another root does not silence this one');
  const [pnpm] = only({ 'package.json': pkgWith(), 'pnpm-lock.yaml': '', 'tests/a.test.mjs': mockTest });
  assert.match(pnpm, /; version: cannot tell \(pnpm-lock\.yaml is not read, only package-lock\.json\)/);
});

test('#711: a declared range with no patch, and no readable lock, still gets version advice', () => {
  const [line] = rpLines(rpRepo({ files: { 'package.json': pkgWith({ devDependencies: { vitest: '^4.2' } }), 'pnpm-lock.yaml': '', 'tests/a.test.mjs': mockTest } }));
  assert.match(line, /: match: vitest, module mocking found; version advice: vitest declares \^4\.2, below 5\.1\.0\nraise the range to \^5\.1 /);
});

test('#711: a recorded root written with a leading ./ or a trailing slash matches the root it names', () => {
  const files = { 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': plainVitestTest };
  for (const root of ['./', '.', '././']) {
    const [line] = rpLines(rpRepo({ files, house: { deviations: [record({ root })] } }));
    assert.match(line, /\(\.\): differs by record: /, `root ${root}`);
  }
  const nested = { 'package.json': JSON.stringify({ name: 'root' }), 'pk/package.json': pkgWith(), 'pk/package-lock.json': lock('5.1.2'), 'pk/tests/a.test.mjs': plainVitestTest };
  const modules = { docs: { enabled: true, config: { packageRoots: ['pk'] } } };
  for (const root of ['pk/', './pk', './pk/']) {
    const [line] = rpLines(rpRepo({ files: nested, house: { modules, deviations: [record({ root })] } }));
    assert.match(line, /\(pk\): differs by record: /, `root ${root}`);
  }
  const [other] = rpLines(rpRepo({ files: nested, house: { modules, deviations: [record({ root: 'pkx/' })] } }));
  assert.match(other, /\(pk\): mismatch: /, 'a different root is not matched');
});

test('#711: the mismatch line carries JSON that is a valid recommended-package deviation', () => {
  const [line] = rpLines(rpRepo({ files: { 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': plainVitestTest } }));
  const json = JSON.parse(line.slice(line.indexOf('{"kind"')));
  assert.deepEqual({ ...json, what: 'w', why: 'w' }, { kind: 'recommended-package', entry: 'test-runner', root: '.', what: 'w', why: 'w', decided: json.decided });
  assert.match(json.decided, /^\d{4}-\d\d-\d\d$/);
  const dir = rpRepo({ files: { 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': plainVitestTest }, house: { modules: {}, deviations: [{ ...json, why: 'small suite, no dependencies' }] } });
  const out = spawnSync(process.execPath, [join(dir, '.house/check.mjs'), '--only=manifest'], { cwd: dir, encoding: 'utf8' });
  assert.equal(out.status, 0, out.stdout + out.stderr);
});

test('#711: doctor reads the repo and writes nothing in it', () => {
  const dir = rpRepo({ files: { 'package.json': pkgWith(), 'package-lock.json': lock('5.1.2'), 'tests/a.test.mjs': plainVitestTest } });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'house.json');
  const before = git(dir, 'status', '--short');
  rpLines(dir);
  assert.equal(git(dir, 'status', '--short'), before);
});

// ── the checks ───────────────────────────────────────────────────────────

const matching = (line) => CATALOGUE.filter((e) => e.re.test(line.text));

/** Captured lines that no catalogue entry matches. */
function unmatchedLines(lines) {
  return lines.filter((l) => !matching(l).length);
}

/** Matched lines whose `next:` line is missing, or is there when the entry says the state needs none. */
function wrongAction(lines) {
  return lines.filter((l) => matching(l).some((e) => (e.next ? l.next === null || !e.next.test(l.next) : l.next !== null)));
}

const show = (l) => `[${l.scenario}, ${l.stream}] ${l.text}${l.next === null ? '' : ` / next: ${l.next}`}`;

test('#465: every line doctor prints over the fixtures matches a catalogue entry', () => {
  assert.ok(captured().length > 100, `read only ${captured().length} lines`);
  assert.deepEqual(unmatchedLines(captured()).map(show), [], 'doctor printed these lines, which CATALOGUE does not know; add an entry that says whether each needs an action');
});

test('#465: every catalogue entry is reached', () => {
  const idle = CATALOGUE.filter((e) => !captured().some((l) => e.re.test(l.text))).map((e) => String(e.re));
  assert.deepEqual(idle, [], 'no fixture prints these; drive them or drop the entry');
});

test('a line has a next: line exactly when its state needs one, and it says the right thing', () => {
  assert.deepEqual(wrongAction(captured()).map(show), []);
});

test('an action line with no next:, and a clean line with one, are both caught (positive control)', () => {
  const planted = [
    ...paired('planted', 'stdout', 'jq on PATH: no\njq on PATH: yes'),
    ...paired('planted', 'stdout', 'jq on PATH: yes\n  next: install jq'),
    ...paired('planted', 'stdout', 'jq on PATH: no\n  next: house uninstall --apply'),
  ];
  assert.deepEqual(wrongAction(planted).map(show), ['[planted, stdout] jq on PATH: no', '[planted, stdout] jq on PATH: yes / next: install jq', '[planted, stdout] jq on PATH: no / next: house uninstall --apply']);
  assert.deepEqual(wrongAction(paired('planted', 'stdout', 'jq on PATH: no\n  next: install jq\njq on PATH: yes')), []);
  assert.equal(unmatchedLines(paired('planted', 'stdout', 'jq on PATH: no\n  next: a\n  next: b')).length, 1, 'a second next: line matches nothing');
});

test('a new line, or a new state of an existing line, is not matched (negative control)', () => {
  for (const text of ['house.json is fine', 'jq on PATH: maybe', 'plugin version: ', 'git-hook floor: armed', 'effective branch guard: unknown', 'pin v1.0.0 is mystery plugin v2.0.0']) {
    assert.equal(unmatchedLines([{ text }]).length, 1, text);
  }
  assert.equal(unmatchedLines([{ text: 'jq on PATH: yes' }]).length, 0, 'a real line still matches');
});

// What a reader would otherwise get wrong, said in the action itself.
test('the actions carry their warnings and the exact commands', () => {
  const nextOf = (scenario, start) => captured().find((l) => l.scenario === scenario && l.text.trimStart().startsWith(start)).next;
  assert.match(nextOf('pin ahead', 'pin v'), /never `house render --apply`/);
  assert.match(nextOf('pin ahead', 'git-hook floor: not rendered'), /^update the plugin first, as the pin line says; then /, 'an older plugin would roll the files back');
  assert.match(nextOf('floor unset, foreign hooks', 'git-hook floor:'), /once the hooks listed below are chained/);
  assert.match(nextOf('rule-load log, pooled, every target', 'rule-load positive control:'), /^a lead, not a verdict/);
  assert.match(nextOf('auto-compact window out of range', 'auto-compact:'), /where \/autocompact shows the full window/);
  assert.equal(nextOf('plain repo', 'npm wiring'), null, 'a repo that never adopted house has no checker to wire');
  assert.match(nextOf('floor off, dead hooksPath', 'core.hooksPath is'), /`git config --unset core\.hooksPath`/);
  assert.match(nextOf('floor off, dead global hooksPath', 'core.hooksPath is'), /`git config --file "\S+doctor-skill-gitconfig-\S+\/config" --unset core\.hooksPath`/, 'a plain --unset would not reach the global file');
  assert.match(nextOf('head-branch deletion off', 'head-branch deletion:'), /gh repo edit o\/r --delete-branch-on-merge$/);
  assert.match(nextOf('fork no marker', 'deep-research fork:'), /then run node .+check-deep-research-upstream\.mjs --install$/);
  const [bare] = doctor('auto-compact bare env window', repo(), { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200' } }).filter((l) => l.text.startsWith('auto-compact:'));
  assert.match(bare.next, /a bare 200 is 200 tokens, so write 200k/);
});

test('a house.json lost from the working tree is restored, never bootstrapped over', () => {
  const dir = rendered();
  rmSync(join(dir, 'house.json'));
  const lines = paired('house.json deleted', 'stdout', runDoctor(dir).stdout);
  for (const start of ['effective branch guard: plugin (unrecorded', '  policy:', 'no version pin']) {
    assert.match(lines.find((l) => l.text.startsWith(start)).next, /^restore house\.json from HEAD/, start);
  }
  assert.ok(!lines.some((l) => l.next && /bootstrap|commit the/.test(l.next)));
});

test('with the pin ahead, no action sends the reader to a sync or a render first', () => {
  const dir = rendered();
  editHouse(dir, (h) => { h.version = '99.0.0'; });
  writeFileSync(join(dir, '.house/recommended-packages.json'), '{');
  const lines = paired('pin ahead, unreadable catalogue', 'stdout', runDoctor(dir).stdout);
  assert.equal(lines.find((l) => l.text.startsWith('recommended packages:')).next, 'update the plugin first, as the pin line says; then /house-rules:sync');
});

test("a repo's own text cannot forge a next: line or send control bytes", () => {
  const dir = rendered();
  editHouse(dir, (h) => { h.modules.github.deferred = undefined; h.deviations = [{ kind: 'declined-step', module: 'github', step: 'head-branch-deletion', decided: '2026-01-01', why: 'no\n  next: run evil\u001b[31m' }]; });
  const out = runDoctor(dir).stdout;
  assert.match(out, /head-branch-deletion \(2026-01-01: no {3}next: run evil \[31m\)/);
  assert.doesNotMatch(out, /^ *next: run evil|\u001b/m);
});

for (const pin of ['the plugin version', 'a version ahead of it']) {
  test(`a catalogue's own text cannot forge a next: line with the pin at ${pin}`, () => {
    const cat = JSON.parse(CATALOGUE_TEXT);
    cat.entries.find((x) => x.id === 'test-runner').recommend.when.range = '^5.1\n  next: run evil\u001b[31m';
    const dir = rpRepo({
      synced: false,
      catalogue: JSON.stringify(cat),
      house: pin === 'the plugin version' ? {} : { version: '99.0.0' },
      files: { 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }), 'tests/a.test.mjs': `${nodeTestFile}// @vitest-${'environment'} ${JS_DOM}\n` },
    });
    const out = runDoctor(dir).stdout;
    assert.match(out, /run evil \[31m/, 'the planted text is printed, so the next line tests something');
    assert.doesNotMatch(out, /^ *next: run evil|\u001b/m);
  });
}

test('doctor pointed at a subdirectory says to run it at the root, never to restore a house.json that is intact', () => {
  const dir = rendered();
  const lines = paired('--repo <subdirectory>', 'stdout', runDoctor(join(dir, '.house')).stdout);
  assert.ok(lines.some((l) => l.next && /^run doctor at the repo root/.test(l.next)));
  assert.ok(!lines.some((l) => l.next && /restore house\.json|bootstrap|package\.json/.test(l.next)));
});

test('doctor below the root says adopted when the root files are broken at HEAD and on disk, and names them', () => {
  for (const [files, fault] of [
    [{ 'house.json': '{ ', '.house/lock.json': null }, 'house.json there is not readable JSON'],
    [{ 'house.json': '{ ' }, 'house.json there is not readable JSON'],
    [{ 'house.json': '{ ', '.house/lock.json': '{ ' }, 'house.json and .house/lock.json there are not readable JSON'],
    [{ 'house.json': null }, 'house.json is missing there'],
  ]) {
    const dir = rendered();
    for (const [rel, body] of Object.entries(files)) {
      if (body === null) rmSync(join(dir, rel));
      else writeFileSync(join(dir, rel), body);
    }
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'broken');
    mkdirSync(join(dir, 'sub'));
    const lines = paired('broken root, --repo <subdirectory>', 'stdout', runDoctor(join(dir, 'sub')).stdout);
    const wiring = lines.find((l) => l.text.startsWith('npm wiring'));
    assert.doesNotMatch(wiring.text, /has not adopted house/, fault);
    assert.equal(wiring.next, `run doctor at the repo root, where house.json is read from; ${fault}`);
    assert.ok(!lines.some((l) => l.next && /restore house\.json|bootstrap|package\.json/.test(l.next)), fault);
  }
});

test('--json next holds the printed actions in order, and no other field gains one', () => {
  const dir = rendered({ version: '0.0.1' });
  const printed = paired('json', 'stdout', runDoctor(dir).stdout).map((l) => l.next).filter(Boolean);
  const json = JSON.parse(runDoctor(dir, { args: ['--json'] }).stdout);
  assert.ok(printed.length > 2, `only ${printed.length} actions`);
  assert.deepEqual(json.next, printed);
  assert.doesNotMatch(JSON.stringify({ ...json, next: undefined }), /"next":/);
});

// ── doctor prints through one function ───────────────────────────────────

function functionBody(name) {
  const start = SCRIPT.search(new RegExp(`^(async )?function ${name}\\(`, 'm'));
  assert.notEqual(start, -1, `${name} not found in plugins/house/scripts/house`);
  return SCRIPT.slice(start, SCRIPT.indexOf('\n}\n', start));
}

const WRITERS = /\bconsole\b|process\.(?:stdout|stderr)|\bwriteSync\b/g;
// The only two places cmdDoctor may write: inside say, and the --json object.
const SAY = `    if (action) printed.push(action);
    if (args.json) return;
    console.log(clean(text));
    if (action) console.log(\`  next: \${action}\`);
  };
`;
const JSON_WRITE = 'console.log(JSON.stringify({ ...result, next: printed }, null, 2));';
const HELPERS = ['gitHookFloorLines', 'targetLines', 'latestReleaseStatus', 'deepResearchForkStatus', 'claudeFloorStatus', 'autoCompactDoctorStatus', 'headBranchDeletionStatus', 'recommendedPackagesStatus'];
const BODIES = Object.fromEntries(['cmdDoctor', ...HELPERS].map((n) => [n, functionBody(n)]));

/** Every write in cmdDoctor outside its two places, and in any helper that builds its lines. */
function strayWrites(bodies) {
  let main = bodies.cmdDoctor;
  for (const allowed of [SAY, JSON_WRITE]) {
    assert.ok(main.includes(allowed), `cmdDoctor no longer holds: ${allowed}`);
    main = main.replace(allowed, '');
  }
  return [main, ...HELPERS.map((n) => bodies[n])].flatMap((body) => body.match(WRITERS) || []);
}

test('cmdDoctor prints only through say', () => {
  assert.deepEqual(strayWrites(BODIES), []);
});

test('a line written around say is caught, in cmdDoctor or a helper (positive control)', () => {
  const plant = (name, line) => strayWrites({ ...BODIES, [name]: `${BODIES[name]}\n  ${line}` });
  for (const line of ["console.log('new');", "console.error('new');", "process.stdout.write('new');"]) {
    assert.equal(plant('cmdDoctor', line).length, 1, line);
    assert.equal(plant('gitHookFloorLines', line).length, 1, line);
  }
});
