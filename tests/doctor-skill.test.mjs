// #462, #465: the doctor skill explains every line `house doctor` prints.
//
// Two checks hold the output to plugins/house/skills/doctor/SKILL.md.
//
// 1. Fixtures (#465). The real CLI runs `doctor` over throwaway repos that drive
//    each branch of the output, and every line it prints, stdout and stderr
//    both, must match an entry in CATALOGUE below. An entry names the SKILL.md
//    bullet it is documented under, and the bullet must carry that text inside a
//    code span of its heading or its nested bullets: a word that only appears in
//    a bullet's prose, or in a paragraph, never documents a line. An entry
//    matches from the start of the line through the fixed wording that names its
//    state (some also pin the end); the variable tail after that wording is not
//    checked. A new line, or a new state of an existing line, matches nothing.
// 2. A static read of cmdDoctor's output sites. It covers both branches of a
//    ternary and every writer in cmdDoctor (console.log, .error,
//    process.stdout.write...), the literal states it assigns to `guard` and
//    `pinStatus`, and the floor helper's literals. Each literal lead must be how
//    some fixture-printed line continues, which is how a state no fixture drives
//    is found. The only sites that are static alone are listed in CATALOGUE as
//    `lead` entries with no `re`: they cannot be driven here (git older than
//    2.28).
//
// Limits. The producer functions (latestReleaseStatus, targetLines,
// deepResearchForkStatus, unseenVendoredSuffix, formatIgnoredDests) are guarded
// only by the fixtures: a new state in one of them is caught only when a fixture
// drives it. So is a new state that shares an existing lead up to its first
// interpolation. The one fork reason no fixture drives is "built from an older
// Claude Code native body" (it needs a Claude Code binary to compare against); it
// shares the STALE entry.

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
const SKILL = readFileSync(join(PLUGIN, 'skills/doctor/SKILL.md'), 'utf8');
const PLUGIN_VERSION = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8')).version;

// ── the SKILL.md bullets ─────────────────────────────────────────────────

// Sections by top-level bullet: the code spans of its bold heading, and the code
// spans anywhere on its nested bullets. Prose outside a bullet is not read.
function skillSections(text) {
  const sections = [];
  let current = null;
  for (const line of text.split('\n')) {
    if (/^#{1,6} /.test(line)) { current = null; continue; }
    const top = line.match(/^- \*\*(.+?)\*\*/);
    if (top) {
      current = { heading: top[1], spans: [...top[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]) };
      sections.push(current);
    } else if (current && /^\s+- /.test(line)) {
      current.spans.push(...[...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]));
    }
  }
  return sections;
}
const SECTIONS = skillSections(SKILL);
const documented = (under, doc) => SECTIONS.some((s) => s.heading.includes(under) && s.spans.some((sp) => sp.includes(doc)));

// ── what doctor may print, and where SKILL.md documents each line ────────

const GUARD = 'effective branch guard: plugin | repo | NONE';
const FLOOR = 'git-hook floor';
const RELEASE = 'latest release';
const CLAUDE_FLOOR = 'claude-code floor';
const AUTO_COMPACT = 'auto-compact';
const FORK = 'deep-research fork';
const HEAD_DELETION = 'head-branch deletion';
const RULE_LOAD = 'rule-load positive control';
const ADOPT = 'at-adoption steps';
const ADOPT_DOC = 'at-adoption steps not confirmed | declined | deferred for <module>: ...';
const RECOMMENDED = 'recommended packages, test runner';
const RP_LINE = (tail) => new RegExp(`^recommended packages, test runner \\(\\S+\\): ${tail}`);
const TARGET_LINE =/^target (claude-code|codex|gemini): (verified: InstructionsLoaded log shows a load at \S+ \(see|unverified here: no InstructionsLoaded load logged for this checkout yet \(see|unverified: (Codex|Gemini CLI) fires no instructions-loaded event; git floor (unknown|not applicable|not rendered|armed|NOT armed)$)/;

const CATALOGUE = [
  { re: /^effective branch guard: repo$/, under: 'effective branch guard', doc: GUARD },
  { re: /^effective branch guard: plugin \(recorded \d{4}-\d\d-\d\d\)$/, under: 'effective branch guard', doc: 'plugin (recorded <date>)' },
  { re: /^effective branch guard: plugin \(unrecorded; /, under: 'effective branch guard', doc: 'plugin (unrecorded; ...)' },
  { re: /^effective branch guard: floor \(recorded \d{4}-\d\d-\d\d; (armed|NOT armed) on this machine, /, under: 'effective branch guard', doc: 'floor (...)' },
  { re: /^effective branch guard: remote \(recorded \d{4}-\d\d-\d\d; /, under: 'effective branch guard', doc: 'remote (...)' },
  { re: /^effective branch guard: NONE \((branchPolicy direct|fail-open: no house\.json)\)$/, under: 'effective branch guard', doc: GUARD },
  { re: /^ {2}policy: branchPolicy "(pr|direct)" from house\.json at HEAD governs, /, under: 'effective branch guard', doc: 'policy: branchPolicy "<policy>" from house.json at HEAD governs ...' },
  { re: /^ {2}caveat: assumes the house plugin is installed and enabled in this session /, under: 'effective branch guard', doc: 'caveat: assumes the house plugin is installed and enabled ...' },
  { re: /^ {2}caveat: the plugin hook also enforces under branchPolicy "pr" when it is installed and enabled; /, under: 'effective branch guard', doc: 'caveat: the plugin hook also enforces under branchPolicy "pr" ...' },
  { re: /^ {2}caveat: \.claude\/hooks\/no-direct-master\.sh has no substantive line /, under: 'effective branch guard', doc: 'caveat: .claude/hooks/no-direct-master.sh has no substantive line ...' },

  { re: /^git-hook floor: armed \(core\.hooksPath=/, under: FLOOR, doc: 'armed (...)' },
  { re: /^git-hook floor: NOT armed -- core\.hooksPath is unset in this clone; /, under: FLOOR, doc: 'NOT armed -- core.hooksPath is unset in this clone' },
  // The linked-worktree wording of an unset path is read under the same bullet.
  { re: /^git-hook floor: NOT armed -- core\.hooksPath is unset, and it is shared with the main checkout/, under: FLOOR, doc: 'NOT armed -- core.hooksPath is unset in this clone' },
  { re: /^git-hook floor: NOT armed -- core\.hooksPath is \S+( \(.+?\))?, which is not this repo's \.githooks; /, under: FLOOR, doc: 'NOT armed -- core.hooksPath is <other>' },
  { re: /^git-hook floor: not rendered here \(missing: /, under: FLOOR, doc: 'not rendered here (missing: <paths>)' },
  { re: /^git-hook floor: not applicable \(/, under: FLOOR, doc: 'not applicable' },
  { re: /^ {2}branchPolicy direct: the floor's branch guard stands down, /, under: FLOOR, doc: "branchPolicy direct: the floor's branch guard stands down" },
  { re: /^ {2}foreign hooks in this clone's \.git\/hooks \(/, under: FLOOR, doc: "foreign hooks in this clone's .git/hooks" },
  { re: /^ {2}not executable \(git silently ignores a hook without the bit\): /, under: FLOOR, doc: 'not executable' },
  { re: /^ {2}reference-transaction: supported by git \S+ \(>= 2\.28\)$/, under: FLOOR, doc: 'reference-transaction: supported by git <version> (>= 2.28)' },
  { lead: 'reference-transaction: inert on git', under: FLOOR, doc: 'inert on git <version> (needs 2.28)' },
  { re: /^git-hook floor: off \(the github module is off in house\.json/, under: FLOOR, doc: 'git-hook floor: off (...)' },
  { re: /^ {2}core\.hooksPath is \S+( \(.+?\))?, a directory that does not exist, /, under: FLOOR, doc: 'core.hooksPath is <path> (<scope>), a directory that does not exist' },
  { re: /^git-hook floor: unknown \(/, under: FLOOR, doc: 'git-hook floor: unknown (...)' },
  { re: /^git-hook floor: NOT armed -- core\.hooksPath is \S+ \(.+?\), a \.githooks that is not a directory \(a moved repo\?\); /, under: FLOOR, doc: 'NOT armed -- core.hooksPath is <path> (...), a .githooks that is not a directory (a moved repo?)' },

  { re: /^jq on PATH: (yes|no)$/, under: 'jq on PATH', doc: 'jq on PATH: yes | no' },
  { re: /^plugin version: \S+$/, under: 'plugin version', doc: 'plugin version: <v>' },
  { re: /^pin v\S+ matches plugin v\S+$/, under: 'pin vX matches', doc: 'pin vX matches plugin vY' },
  { re: /^pin v\S+ is behind installed plugin v\S+ \(run `house render --apply` to sync\)$/, under: 'pin vX matches', doc: 'pin vX is behind installed plugin vY' },
  { re: /^pin v\S+ is ahead of installed plugin v\S+ \(update the plugin: /, under: 'pin vX matches', doc: 'pin vX is ahead of installed plugin vY' },
  { re: /^pin v\S+ differs from installed plugin v\S+$/, under: 'pin vX matches', doc: 'pin vX differs from installed plugin vY' },
  { re: /^no version pin \(/, under: 'pin vX matches', doc: 'no version pin (...)' },
  { re: /^latest release v\S+; installed v\S+ \(\d+ behind\)$/, under: RELEASE, doc: 'latest release vX; installed vY (N behind)' },
  { re: /^installed v\S+ is the latest release$/, under: RELEASE, doc: 'installed vY is the latest release' },
  { re: /^latest release v\S+; installed v\S+ is ahead of it \(unreleased\)$/, under: RELEASE, doc: 'latest release vX; installed vY is ahead of it (unreleased)' },
  { re: /^latest release v\S+; installed \S+ is not a release version$/, under: RELEASE, doc: 'latest release vX; installed Y is not a release version' },
  { re: /^latest release: not checked \(.+\)$/, under: RELEASE, doc: 'latest release: not checked (<reason>)' },
  { re: /^claude-code floor >=\S+: running \S+ meets it$/, under: CLAUDE_FLOOR, doc: 'claude-code floor >=X: running Y meets it' },
  { re: /^claude-code floor >=\S+: running \S+ is BELOW it \(/, under: CLAUDE_FLOOR, doc: 'claude-code floor >=X: running Y is BELOW it (...)' },
  { re: /^claude-code floor \S+: (not checked \((claude is not on PATH|could not read a version)|running \S+; not checked \(only a >=X\.Y\.Z)/, under: CLAUDE_FLOOR, doc: 'claude-code floor >=X: not checked (...)' },
  { re: /^claude-code floor: none declared in the plugin manifest$/, under: CLAUDE_FLOOR, doc: 'claude-code floor: none declared in the plugin manifest' },
  { re: /^auto-compact: off \(DISABLE_AUTO_COMPACT (in the environment|from env in (local|project|user) settings)\); idle compaction is off too, /, under: AUTO_COMPACT, doc: 'off (...)' },
  { re: /^auto-compact: off \(autoCompactEnabled false in (local|project|user) settings\); idle compaction is off too, /, under: AUTO_COMPACT, doc: 'off (...)' },
  { re: /^auto-compact: on, window \S+ \(.+\)/, under: AUTO_COMPACT, doc: 'on, window <n> (...)' },
  { re: /^auto-compact: on, window not resolved: modelSettings in (local|project|user) settings holds a per-model autoCompactWindow/, under: AUTO_COMPACT, doc: 'on, window not resolved' },
  { re: /^auto-compact: on, no window set; CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=\d+ .+ lowers the trigger to that percent of the window; /, under: AUTO_COMPACT, doc: 'on, no window set' },
  { re: /^auto-compact: on, no window set; it fires at the default window: auto, near 400K on most current 1M models as Claude Code 2\.1\.334 rolls it out, and near the full model window otherwise; /, under: AUTO_COMPACT, doc: 'on, no window set' },
  { re: /^auto-compact: on, no window set \(.+ is not a size from 100000 to 1000000 tokens, so it is ignored\); /, under: AUTO_COMPACT, doc: 'on, no window set' },
  { re: /^auto-compact: not checked \(this plugin install has no auto-compact\.mjs\)$/, under: AUTO_COMPACT, doc: 'not checked (...)' },
  { re: /^deep-research fork: current \(/, under: FORK, doc: 'deep-research fork: current' },
  { re: /^deep-research fork: STALE \(.+\); rebuild with: node .+ --install$/, under: FORK, doc: 'STALE (<why>); rebuild with: <command>' },
  { re: /^deep-research fork: not installed \(.+\); install with: node .+ --install$/, under: FORK, doc: 'not installed ...' },
  { re: /^deep-research fork: not checked \(.+\)$/, under: FORK, doc: 'not checked (...)' },
  { re: /^head-branch deletion: on( \(\S+\))?$/, under: HEAD_DELETION, doc: 'head-branch deletion: on' },
  { re: /^head-branch deletion: on( \(\S+\))?; the at-adoption step head-branch-deletion counts as met by this setting \(record it with `house confirm github head-branch-deletion`\)$/, under: HEAD_DELETION, doc: 'counts as met by this setting' },
  { re: /^head-branch deletion: OFF( for \S+)?, so every merged PR leaves a remote branch behind; the owner can turn it on with: gh repo edit \S+ --delete-branch-on-merge$/, under: HEAD_DELETION, doc: 'head-branch deletion: OFF' },
  { re: /^head-branch deletion: unknown \(/, under: HEAD_DELETION, doc: 'head-branch deletion: unknown' },
  { re: RP_LINE('match: (vitest|node --test), (.+ found|no vitest need found)$'), under: RECOMMENDED, doc: 'match: <runner>, ...' },
  { re: RP_LINE('mismatch: runs vitest, but no need for it was found; consider node --test \\(a text search matches only the vi\\. spelling\\)'), under: RECOMMENDED, doc: 'mismatch: runs vitest, but no need for it was found' },
  { re: RP_LINE('mismatch: runs vitest, but no need for it was found \\(spies, vi\\.fn and vi\\.spyOn, are not a need'), under: RECOMMENDED, doc: 'spies, vi.fn and vi.spyOn, are not a need' },
  { re: RP_LINE('mismatch: runs node --test, but .+ found; consider vitest \\^5\\.1; '), under: RECOMMENDED, doc: 'mismatch: runs node --test, but <needs> found' },
  { re: RP_LINE('mismatch: .*; to record a reason, add to house\\.json deviations: \\{"kind":"recommended-package","entry":"test-runner","root":"\\S+",'), under: RECOMMENDED, doc: 'to record a reason, add to house.json deviations: <json>' },
  { re: RP_LINE('mismatch: .*; sync first \\(/house-rules:sync\\), since .*; then to record a reason, add to house\\.json deviations: \\{'), under: RECOMMENDED, doc: 'sync first' },
  { re: RP_LINE('differs by record: runs (vitest|node --test) against the recommendation, recorded \\d{4}-\\d\\d-\\d\\d: .+'), under: RECOMMENDED, doc: 'differs by record: runs <runner> against the recommendation, recorded <date>: <why>' },
  { re: RP_LINE('.*; version advice: vitest (resolves|declares) \\S+( and declares \\S+)?, below 5\\.1\\.0; raise the range to \\^5\\.1 '), under: RECOMMENDED, doc: '; version advice: <package> resolves <v>, below <min>' },
  { re: RP_LINE('.*; version: cannot tell \\(.+\\), so whether vitest resolves 5\\.1\\.0 or later is not checked'), under: RECOMMENDED, doc: '; version: cannot tell (<cause>)' },
  { re: RP_LINE('cannot tell: \\S*package\\.json is unreadable$'), under: RECOMMENDED, doc: 'cannot tell: <path> is unreadable' },
  { re: /^recommended packages: cannot tell \(.+\)$/, under: RECOMMENDED, doc: 'recommended packages: cannot tell (<cause>)' },
  { re: /^npm wiring \(\.house\/check\.mjs referenced by\): (none found|\S.*)$/, under: 'npm wiring', doc: 'npm wiring (.house/check.mjs referenced by): <scripts> | none found' },
  { re: /^\.claude\/settings\.local\.json: (present|absent)$/, under: '.claude/settings.local.json', doc: '.claude/settings.local.json: present | absent' },
  { re: /^rule-load positive control: repo \(\.claude\/settings\.json\)$/, under: RULE_LOAD, doc: 'repo (.claude/settings.json)' },
  { re: /^rule-load positive control: plugin hook; log \S+: last load \S+, \d+ of \d+ vendored rules seen$/, under: RULE_LOAD, doc: 'plugin hook; log <path>: last load <ts>, <n> of <m> vendored rules seen' },
  { re: /^rule-load positive control: plugin hook; log \S+: last load \S+, \d+ of \d+ vendored rules seen; not seen in this log: .+$/, under: RULE_LOAD, doc: '; not seen in this log: <names>' },
  { re: /^rule-load positive control: plugin hook declared; no log yet for this checkout /, under: RULE_LOAD, doc: 'plugin hook declared; no log yet for this checkout' },
  { re: /^rule-load positive control: none wired \(/, under: RULE_LOAD, doc: 'none wired' },
  { re: /^ {2}pooled \d+ log files? \(/, under: RULE_LOAD, doc: 'pooled <n> log files' },
  { re: TARGET_LINE, under: 'target <name>', doc: 'target <name>: ...' },
  { re: /^git-ignored house destinations: none$/, under: 'git-ignored house destinations', doc: 'git-ignored house destinations: none | <paths>' },
  { re: /^git-ignored house destinations: \S.* \(invisible to the checker; narrow the ignore rule to \.claude\/settings\.local\.json\)$/, under: 'git-ignored house destinations', doc: 'git-ignored house destinations: none | <paths>' },
  { re: /^at-adoption steps not confirmed for \S+: .+ \(.+\)$/, under: ADOPT, doc: ADOPT_DOC },
  { re: /^at-adoption steps declined for \S+: .+ \(\d{4}-\d\d-\d\d: .+\)$/, under: ADOPT, doc: ADOPT_DOC },
  { re: /^at-adoption steps deferred for \S+: .+ \(until \d{4}-\d\d-\d\d, .+\)$/, under: ADOPT, doc: ADOPT_DOC },
  { re: /^at-adoption declined steps \S+ no longer declares: .+ \(remove their declined-step deviations\)$/, under: ADOPT, doc: 'at-adoption declined steps <module> no longer declares: ...' },
  { re: /^at-adoption deferrals \S+ no longer declares: .+ \(remove their deferred-step deviations\)$/, under: ADOPT, doc: 'at-adoption deferrals <module> no longer declares: ...' },
  { re: /^at-adoption confirmations \S+ no longer declares: .+ \(remove them from modules\.\S+\.confirmed\)$/, under: ADOPT, doc: 'at-adoption confirmations <module> no longer declares: ...' },
  { re: /^house\.json is present but unparseable: /, under: 'house.json is present but unparseable', doc: 'house.json is present but unparseable: <error>' },
];

// Lines in cmdDoctor that are written from a variable, whose text is built
// elsewhere. The fixtures reach what each one holds.
const PRODUCERS = new Set(['pinStatus', 'latestRelease.line', 'claudeFloor.line', 'autoCompact.line', 'deepResearchFork.line', 'headBranchDeletion.line', 'rp.line', 'line']);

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

/** Run `doctor` and keep every line it printed, with where it came from. */
function doctor(scenario, repoDir, { env = {}, cli = CLI } = {}) {
  const run = {
    ...BASE_ENV,
    HOME: scratch('doctor-skill-home-'),
    CLAUDE_CONFIG_DIR: scratch('doctor-skill-config-'),
    ...env,
  };
  const r = spawnSync(process.execPath, [cli, 'doctor', '--repo', repoDir], { encoding: 'utf8', env: run, timeout: 60000 });
  assert.equal(r.status, 0, `${scenario}: doctor exits 0\n${r.stdout}${r.stderr}`);
  const lines = [];
  for (const [stream, text] of [['stdout', r.stdout], ['stderr', r.stderr]]) {
    for (const t of text.split('\n')) if (t.trim()) lines.push({ scenario, stream, text: t });
  }
  CAPTURED.push(...lines);
  return lines.map((l) => l.text);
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
const FORK_SCRIPT = join(PLUGIN, 'modules/claude-code/files/check-deep-research-upstream.mjs');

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
  doctor('fork builder absent', forkRepo, { cli: pluginCopy((dir) => rmSync(join(dir, 'modules/claude-code/files/check-deep-research-upstream.mjs'))) });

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

function rpLines(dir, env) {
  return doctor('rp probe', dir, env ? { env } : {}).filter((l) => l.startsWith('recommended packages'));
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
  const [recorded] = only({ ...noNeed, 'package-lock.json': lock('5.0.5') }, { deviations: [record()] });
  assert.match(recorded, /: differs by record: runs vitest against the recommendation, recorded 2026-12-14: small suite, no dependencies; version advice: vitest resolves 5\.0\.5, below 5\.1\.0; raise the range to \^5\.1/);
  const [otherRoot] = only(noNeed, { deviations: [record({ root: 'elsewhere' })] });
  assert.match(otherRoot, /: mismatch: /, 'a record for another root does not silence this one');
  const [pnpm] = only({ 'package.json': pkgWith(), 'pnpm-lock.yaml': '', 'tests/a.test.mjs': mockTest });
  assert.match(pnpm, /; version: cannot tell \(pnpm-lock\.yaml is not read, only package-lock\.json\)/);
});

test('#711: a declared range with no patch, and no readable lock, still gets version advice', () => {
  const [line] = rpLines(rpRepo({ files: { 'package.json': pkgWith({ devDependencies: { vitest: '^4.2' } }), 'pnpm-lock.yaml': '', 'tests/a.test.mjs': mockTest } }));
  assert.match(line, /: match: vitest, module mocking found; version advice: vitest declares \^4\.2, below 5\.1\.0; raise the range to \^5\.1 /);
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

// ── the label reader: a static read of the output sites ──────────────────

function functionBody(name) {
  const start = SCRIPT.search(new RegExp(`^(async )?function ${name}\\(`, 'm'));
  assert.notEqual(start, -1, `${name} not found in plugins/house/scripts/house`);
  const end = SCRIPT.indexOf('\n}\n', start);
  return SCRIPT.slice(start, end);
}

// The index just past the string literal opening at `at`, `${ ... }` included.
function skipLiteral(src, at) {
  const quote = src[at];
  let i = at + 1;
  while (i < src.length) {
    if (src[i] === '\\') i += 2;
    else if (src[i] === quote) return i + 1;
    else if (quote === '`' && src[i] === '$' && src[i + 1] === '{') i = skipBraces(src, i + 2);
    else i++;
  }
  return i;
}
function skipBraces(src, from) {
  let depth = 1;
  let i = from;
  while (i < src.length) {
    if ('\'"`'.includes(src[i])) i = skipLiteral(src, i);
    else if (src[i] === '{') { depth++; i++; } else if (src[i] === '}') { depth--; i++; if (!depth) return i; } else i++;
  }
  return i;
}

// Text before the first `${` or the closing quote of the literal opening at `at`.
function literalLead(src, at) {
  const quote = src[at];
  let out = '';
  for (let i = at + 1; i < src.length; i++) {
    if (src[i] === '\\') { out += src[i + 1]; i++; continue; }
    if (src[i] === quote || (quote === '`' && src[i] === '$' && src[i + 1] === '{')) break;
    out += src[i];
  }
  return out;
}

// What the line already holds when the literal is printed: another piece of code
// prints `head`, and the literal continues it. Most literals start the line.
const START = /^\s*/;

// Every literal lead one argument or assigned value can print: a literal, either
// branch of a ternary (nested ones too), or a named producer. Anything else is
// unknown.
function argumentLeads(src, at, out, head = START) {
  const rest = src.slice(at);
  const open = at + rest.match(/^\s*/)[0].length;
  const lead = (from) => out.leads.push({ text: literalLead(src, from), head });
  if ('\'"`'.includes(src[open])) { lead(open); return; }
  const cond = rest.match(/^\s*[\w.]+\s*\?\s*/);
  if (cond) {
    const first = at + cond[0].length;
    if (!'\'"`'.includes(src[first])) { out.unknown.push(rest.slice(0, 60).split('\n')[0]); return; }
    lead(first);
    const after = skipLiteral(src, first);
    const colon = src.slice(after).match(/^\s*:/);
    if (colon) argumentLeads(src, after + colon[0].length, out, head);
    return;
  }
  if (/^\s*JSON\.stringify\(/.test(rest)) return;
  const ident = rest.match(/^\s*([\w.]+)\s*\)/);
  if (ident && PRODUCERS.has(ident[1])) return;
  out.unknown.push(rest.slice(0, 60).split('\n')[0]);
}

const BODIES = {
  doctor: functionBody('cmdDoctor'),
  floor: functionBody('gitHookFloorLines'),
};

// Every literal lead the output sites can print, and every shape this reader
// cannot read.
function outputLeads(bodies) {
  const out = { leads: [], unknown: [], counts: {} };
  const each = (scan, body, re, head) => {
    const before = out.leads.length;
    for (const m of body.matchAll(re)) argumentLeads(body, m.index + m[0].length, out, head);
    out.counts[scan] = out.leads.length - before;
  };
  each('writers', bodies.doctor, /(?:console\.\w+|process\.(?:stdout|stderr)\.write)\(/g);
  // Lines cmdDoctor builds in a variable before printing it.
  each('guard', bodies.doctor, /\bguard\s*=(?!=)/g, /^effective branch guard: /);
  each('pin', bodies.doctor, /\bpinStatus\s*=(?!=)/g);
  // The floor helper builds its lines in arrays, so every literal that opens as
  // a floor line or an indented follow-on is read, wherever it sits.
  const before = out.leads.length;
  for (const m of bodies.floor.matchAll(/([`'"])(git-hook floor: |  [a-z])/g)) out.leads.push({ text: literalLead(bodies.floor, m.index), head: START });
  out.counts.floor = out.leads.length - before;
  // A lead that starts with an interpolation has no label to look up, and an
  // empty one would continue every line, so it is reported, never read.
  const blank = out.leads.filter((l) => !l.text.trim());
  out.leads = out.leads.filter((l) => l.text.trim());
  out.unknown.push(...blank.map(() => 'a line with no text before its first interpolation'));
  return out;
}

/** Captured lines that no catalogue entry matches. */
function unmatchedLines(lines) {
  return lines.filter((l) => !CATALOGUE.some((e) => e.re && e.re.test(l.text)));
}

/** The text of leads that no captured line continues, and no static-only entry names. */
function undrivenLeads(leads, lines) {
  return leads.filter(({ text, head }) => {
    const t = text.trim();
    const driven = lines.some((l) => {
      const m = head.exec(l.text);
      return m && l.text.slice(m[0].length).trimStart().startsWith(t);
    });
    return !driven && !CATALOGUE.some((e) => e.lead && e.lead.startsWith(t));
  }).map((l) => l.text);
}

test('#465: every line doctor prints over the fixtures matches a catalogue entry', () => {
  assert.ok(captured().length > 100, `read only ${captured().length} lines`);
  const bad = unmatchedLines(captured()).map((l) => `[${l.scenario}, ${l.stream}] ${l.text}`);
  assert.deepEqual(bad, [], 'doctor printed these lines, which CATALOGUE does not know; add a bullet for each to plugins/house/skills/doctor/SKILL.md and an entry here');
});

test('#465: every catalogue entry that a fixture can reach is reached', () => {
  const idle = CATALOGUE.filter((e) => e.re && !captured().some((l) => e.re.test(l.text))).map((e) => String(e.re));
  assert.deepEqual(idle, [], 'no fixture prints these; drive them or drop the entry');
});

test('#465: every catalogue entry is documented under a SKILL.md bullet, in a code span', () => {
  const missing = CATALOGUE.filter((e) => !documented(e.under, e.doc)).map((e) => `${e.under} / ${e.doc}`);
  assert.deepEqual(missing, [], 'plugins/house/skills/doctor/SKILL.md has no bullet naming these in a code span');
});

test('#462, #465: every output site in cmdDoctor and the floor helper is continued by a line a fixture printed', () => {
  const { leads, unknown, counts } = outputLeads(BODIES);
  assert.deepEqual(unknown, [], 'an output shape this reader cannot read; teach it, or name the producer in PRODUCERS');
  for (const scan of ['writers', 'guard', 'pin', 'floor']) assert.ok(counts[scan] >= 1, `the ${scan} scan read nothing: ${JSON.stringify(counts)}`);
  assert.deepEqual(undrivenLeads(leads, captured()), [], 'no fixture prints a line starting like these output sites; drive them, or list them as `lead` entries in CATALOGUE');
});

// ── controls: each of the four shapes in #465 is caught ──────────────────

const plantedLeads = (planted) => outputLeads({ ...BODIES, doctor: BODIES.doctor.replace('console.log(`jq on PATH:', `${planted}\n    console.log(\`jq on PATH:`) });
// The same, planting into the body of one function by replacing text in it.
function plantedIn(key, from, to) {
  assert.ok(BODIES[key].includes(from), `${key} no longer holds: ${from}`);
  return outputLeads({ ...BODIES, [key]: BODIES[key].replace(from, to) });
}

test('#465: a prose-only match does not document a line (negative control)', () => {
  // Words that appear in SKILL.md prose, in no bullet heading.
  assert.ok(SKILL.includes('the repo'), 'the phrase is in the skill text');
  assert.equal(unmatchedLines([{ scenario: 'planted', stream: 'stdout', text: 'the repo is fine' }]).length, 1);
  assert.equal(unmatchedLines([{ scenario: 'planted', stream: 'stdout', text: 'house.json is fine' }]).length, 1);
  assert.equal(documented('effective branch guard', 'the plugin hook defers'), false, 'bullet prose is not a code span');
  assert.deepEqual(undrivenLeads(plantedLeads("console.log('the repo is fine');").leads, captured()), ['the repo is fine']);
});

test('#465: the second branch of a ternary is read (positive control)', () => {
  const { leads } = plantedLeads("console.log(jqOnPath ? 'jq on PATH: yes' : 'brand new line');");
  assert.ok(leads.some((l) => l.text === 'brand new line'), leads.map((l) => l.text).join(' | '));
  assert.deepEqual(undrivenLeads(leads, captured()), ['brand new line']);
});

test('#465: other writers are read (positive control)', () => {
  for (const planted of ["console.error('stderr only line');", "process.stdout.write('stdout only line\\n');", "console.warn('warn only line');"]) {
    assert.deepEqual(undrivenLeads(plantedLeads(planted).leads, captured()).length, 1, planted);
  }
  const lines = [{ scenario: 'planted', stream: 'stderr', text: 'stderr only line' }];
  assert.equal(unmatchedLines(lines).length, 1, 'a line on stderr is held to the catalogue too');
});

test('#465: a new state of an existing line sharing its first words is not matched (negative control)', () => {
  for (const text of ['jq on PATH: maybe', 'plugin version: ', 'git-hook floor: armed', 'effective branch guard: unknown', 'pin v1.0.0 is mystery plugin v2.0.0']) {
    assert.equal(unmatchedLines([{ scenario: 'planted', stream: 'stdout', text }]).length, 1, text);
  }
  assert.equal(unmatchedLines([{ scenario: 'planted', stream: 'stdout', text: 'jq on PATH: yes' }]).length, 0, 'a real line still matches');
});

test('#462: the output reader reports a writer shape it cannot read (negative control)', () => {
  assert.equal(plantedLeads('console.log(someNewLine);').unknown.length, 1);
});

test('#462: the output reader reports a line with no text before its first interpolation (negative control)', () => {
  for (const planted of ['console.log(`${x}: brand new`);', 'console.log(`  ${x}: brand new`);']) {
    const { leads, unknown } = plantedLeads(planted);
    assert.equal(unknown.length, 1, planted);
    assert.ok(!leads.some((l) => l.text === ''), 'an empty lead would continue every line');
  }
});

// A state cmdDoctor builds in a variable and prints later.
test('#465: a new literal state of pinStatus or guard, driven by no fixture, is caught (positive control)', () => {
  const cases = [
    ['pinStatus', plantedIn('doctor', 'else pinStatus = `pin v', "else if (pin === 'never-used') pinStatus = 'pin is mysterious';\n    else pinStatus = `pin v"), 'pin is mysterious'],
    ['guard', plantedIn('doctor', "} else if (policy === 'direct') {", "} else if (policy === 'trunk') {\n    guard = 'TRUNK (new state)';\n  } else if (policy === 'direct') {"), 'TRUNK (new state)'],
  ];
  for (const [name, { leads, unknown }, want] of cases) {
    assert.deepEqual(unknown, [], name);
    assert.deepEqual(undrivenLeads(leads, captured()), [want], name);
  }
  assert.deepEqual(undrivenLeads(outputLeads(BODIES).leads, captured()), [], 'the unplanted bodies drive every lead');
});
