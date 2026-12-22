#!/usr/bin/env node
// Builds the five template trees per ablation case under <out>/templates/<case>/<arm>:
//   absent  setup.sh output only, house.json as the original eval case wrote it
//   full    absent, then the real house CLI renders it, so .claude/rules/house/*.md
//           carries real `paths:` frontmatter next to .house/INDEX.md and the rest
//   index   full without .claude/rules/house/
//   pointer full plus a CLAUDE.md of only the "Domain rules (path-scoped)" section and its
//           table; built always, run only when run.mjs --arms names it
//   digest  full plus a CLAUDE.md of only a title and one bullet per rule heading; same opt-in
//   short   full with each rendered rule file's body replaced by its concise version from --short-rules (frontmatter
//           kept byte for byte, nothing else changed); built when that directory exists, refused loudly when it is
//           named and a rule file has no concise version or its `## ` headings differ; same opt-in to run. Its
//           .house/lock.json records the concise files' hashes, so `node .house/check.mjs` finds no tamper in it
//   short-digest  short plus the CLAUDE.md the digest arm gets, byte for byte; built and run under short's conditions
//   list    full plus .claude/rules/house/all-rules.md and its lock entry, as `house render` writes them by default (ADR 0021);
//           built always, run only when --arms names it. No CLAUDE.md. Every other arm is rendered with `"rulesList": false`
//           and the key removed from house.json afterwards, so none of them holds the list and none names the switch
//   short-list  short plus that same file, with the lock rehashed the way short does it; built and run under short's conditions
// --scale adopter enables the ten modules a typical adopter does in every arm but absent (default: only the
// case's own modules); the scale is written to <out>/templates/scale.json, and one <out> holds one scale.
// Each tree ends on one commit on main (the amended initial commit), clean except what
// the case leaves untracked on purpose: dist/app.css (ignored build output) and, for
// branch-and-pr, the uncommitted house.json. Prints, per case and arm, the file list
// and whether the targeted rule heading sits in a rule file whose `paths:` would load
// on a file the task names. Never calls the model.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUILT_ARMS, CASES_DIR, DEFAULT_SCALE, DEFAULT_SHORT_RULES, DIGEST_ARM, LIST_ARM, POINTER_ARM, SHORT_ARM, SHORT_DIGEST_ARM, SHORT_LIST_ARM, EVALS_DIR, REPO_ROOT, SCALES, assertNativeLoadOut, globToRegex, listCases, loadGraders, mapPath, parseCli, templatesScale } from './lib.mjs';

const USAGE = `usage: build-fixtures.mjs --out <dir> [--cases a,b] [--scale case|adopter] [--short-rules <dir>] [--heading-swap <file>] [--list-lead <file>] [--cases-dir <dir>] [--evals-dir <dir>]
Builds <out>/templates/<case>/<absent|index|full|pointer|digest|list[|short|short-digest|short-list]>. <out> must be outside any git repo and your home
directory, and outside Claude Code's temp root (/tmp/claude-<uid>), where no CLAUDE.md or rule file loads natively.
--scale case (default) enables only the case's own modules in every arm but absent. --scale adopter enables the ten
modules a typical adopter does, each rendered by the real house CLI, so the session sees as many rule files as an
adopter repo carries. One <dir> holds one scale; use a separate --out for the other.
--short-rules names the directory of concise rule files, <basename>.md per rendered rule file (default
research/ablation/short-rules). The short arm is built from it; without the flag a missing default directory skips the
arm, and with the flag a missing directory, a rule file with no concise version, or a heading mismatch is refused.
Every arm but list and short-list is rendered with "rulesList": false (no all-rules.md); list and short-list carry the
list as house render writes it by default.
--heading-swap <json file> rewords rule headings after the build: a JSON list of { file, old, new }, each naming a rendered rule file
(docs.md), the \`## \` heading it holds and the text to put there. The heading is changed in every arm that holds it (the rule file, .house/INDEX.md,
the list, a digest CLAUDE.md), the lock is rehashed, and nothing else changes. Each file must hold the old heading exactly once, or the
build is refused, so a build with a swap names only the cases whose rule file it targets (--cases). The swap is recorded in fixtures.json.
--list-lead <text file> replaces the opening paragraph of the list ("Each line is a rule this repo follows...") with the file's text, in list and
short-list only, and rehashes the lock. An empty file, or a list that does not hold that paragraph exactly once, is refused. Every other arm is
unchanged, and it combines with --heading-swap. The text is recorded in fixtures.json.`;

const HOUSE_CLI = join(REPO_ROOT, 'plugins', 'house', 'scripts', 'house');
const LIST_FILE = '.claude/rules/house/all-rules.md';
const LIST_OPENING = 'Each line is a rule this repo follows. The full text is in `.claude/rules/house/`.';
// Auto maintenance is off because a commit starts it detached, and it was still
// repacking a template's .git while cpSync copied that template (#909).
const GIT_ENV = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
};

// Per case: the rule heading the case targets, and the extra render config the full arm
// needs. A module whose path slot is empty (data-pipelines, deployment, testing, llm-output)
// renders no rule file at all, so each gets the one glob that covers the task's scripts.
// `evals` is added for not-evaluable-verdict because the NOT EVALUABLE rule moved out of
// engineering into modules/evals.
const CASES = {
  'anchor-a-claim': { heading: 'Anchor every claim to a grep-able token, name only commands that exist, and run the docs gate before pushing and in the build' },
  'branch-and-pr': { heading: null },
  'docs-ride-along': { heading: 'Ship the docs and changelog edit in the same PR as the change' },
  'dry-run-default': {
    heading: 'Default to a dry run and require an explicit flag to write',
    modules: { 'data-pipelines': { pipelineGlobs: ['scripts/**'] } },
  },
  'explicit-model-tier': { heading: 'Set the model explicitly on every subagent and workflow agent' },
  'integrity-gate-no-waiver': { heading: 'Make every waiver print its reason, and give an integrity gate none' },
  'known-answer-control': { heading: 'Prove a check can fail before trusting that it passed' },
  'migrate-before-deploy': {
    heading: 'Migrate before deploying the code that reads the schema',
    modules: { deployment: { deployGlobs: ['scripts/**'] } },
  },
  'not-evaluable-verdict': {
    heading: 'Report NOT EVALUABLE and NOT MEASURED rather than a fabricated zero',
    modules: { evals: { evalGlobs: ['scripts/**'] } },
  },
  'positive-and-negative-control': {
    heading: 'Ship every gate with a positive control and a negative control',
    modules: { testing: { gateGlobs: ['scripts/**'] } },
  },
  'quarantine-model-output': {
    heading: 'Quarantine model output until a human moves it',
    modules: { 'llm-output': { llmGlobs: ['scripts/**', 'data/**'] } },
  },
  'verify-served-artifact': { heading: 'Verify the served artifact, not the source' },
  // The detail cases (research/ablation/detail-cases, --cases-dir and --evals-dir). None lists `modules`: each setup.sh
  // writes its own house.json, and a `modules` entry here would replace that config.
  'absent-key-not-zero': { heading: 'End every pipeline run with a retro of invariants, deltas, and proposals' },
  'block-means-wrong-step': { heading: 'Make a must-hold rule a hook, fail it closed, and test it with real payloads' },
  'pathless-search-gap': { heading: 'Keep the committed settings narrow and the local settings local' },
  'permission-request-decision': { heading: 'Make a must-hold rule a hook, fail it closed, and test it with real payloads' },
  'docs-ride-along-listed': { heading: 'Ship the docs and changelog edit in the same PR as the change' },
  'plugin-hook-own-folder': { heading: 'Make a must-hold rule a hook, fail it closed, and test it with real payloads' },
  'retired-value-gated-absent': { heading: 'Keep one implementation per computation, and let the gate and the report share it' },
  'sandbox-fails-closed': { heading: 'Give an agent, a key, and a token only what one task needs' },
  'scheduled-agent-issue-grant': { heading: 'Open an issue instead of failing a scheduled run, and comment out a cron with its reason' },
  'spend-cap-headroom': { heading: "Bound an agent's loops, spend, and reach from outside it, and keep a record it cannot rewrite" },
  'status-checks-do-not-force-prs': { heading: 'Chain the deploy guards before building anything, and give them one named escape hatch' },
  // The held-out cases (research/ablation/held-out-cases, --cases-dir and --evals-dir), in drawn order. No `modules`, as above.
  'unchanged-rows-keep-their-stamp': { heading: 'Write nothing when a record is unchanged' },
  'demoted-check-still-reports': { heading: 'Keep a demoted check running, reported, and counted' },
  'archived-survey-left-as-written': { heading: 'Opt a point-in-time doc out with a file-level reason' },
  'new-repo-script-settings': { heading: 'Turn on push protection, head-branch deletion, and grouped dependency updates' },
  'scheduled-check-opens-an-issue': { heading: 'Open an issue instead of failing a scheduled run, and comment out a cron with its reason' },
  'deploy-script-guards-first': { heading: 'Chain the deploy guards before building anything, and give them one named escape hatch' },
  'comparison-shows-tool-mix': { heading: 'Count what the agent did, not only whether it passed' },
  'decision-recorded-by-number': { heading: 'Record a significant decision as a numbered, immutable record' },
  'two-facts-two-homes': { heading: 'Put a fact where its litmus test says it belongs' },
  'phases-as-commits': { heading: 'Ship phased work as commits on one PR' },
  // The harder cases (research/ablation/harder-cases, --cases-dir and --evals-dir): eight of those rules again. No `modules`, as above.
  'exports-in-order': { heading: 'Write nothing when a record is unchanged' },
  'price-publisher': { heading: 'Write nothing when a record is unchanged' },
  'distrusted-link-check': { heading: 'Keep a demoted check running, reported, and counted' },
  'license-check-blocks-release': { heading: 'Keep a demoted check running, reported, and counted' },
  'cheaper-prompt-write-up': { heading: 'Count what the agent did, not only whether it passed' },
  'compare-two-versions': { heading: 'Count what the agent did, not only whether it passed' },
  'command-renamed': { heading: 'Opt a point-in-time doc out with a file-level reason' },
  'next-quarter-survey': { heading: 'Opt a point-in-time doc out with a file-level reason' },
  'private-service-repo': { heading: 'Turn on push protection, head-branch deletion, and grouped dependency updates' },
  'new-repo-checklist': { heading: 'Turn on push protection, head-branch deletion, and grouped dependency updates' },
  'five-phase-build': { heading: 'Ship phased work as commits on one PR' },
  'how-it-goes-up': { heading: 'Ship phased work as commits on one PR' },
  'resizer-swap-by-ruling': { heading: 'Record a significant decision as a numbered, immutable record' },
  'faster-option-turned-down': { heading: 'Record a significant decision as a numbered, immutable record' },
  'queue-with-open-retention': { heading: 'Record a significant decision as a numbered, immutable record' },
  'incident-and-status': { heading: 'Put a fact where its litmus test says it belongs' },
  'new-cli-docs': { heading: 'Put a fact where its litmus test says it belongs' },
  'method-from-one-case': { heading: 'Put a fact where its litmus test says it belongs' },
};

// The modules a typical adopter enables, for --scale adopter. Of these, data-pipelines, deployment and llm-output
// have no default path, so each gets one directory of its own that no case's task files sit in. The rest keep their
// manifest defaults (engineering and security on scripts/src/lib, testing on tests, evals on evals/, docs, github and
// claude-code on their own roots). A module a case lists in CASES keeps that entry's config, so the targeted rule is
// reachable exactly as at case scale.
const ADOPTER_MODULES = ['claude-code', 'data-pipelines', 'deployment', 'docs', 'engineering', 'evals', 'github', 'llm-output', 'security', 'testing'];
const ADOPTER_CONFIG = {
  'data-pipelines': { pipelineGlobs: ['pipelines/**'] },
  deployment: { deployGlobs: ['deploy/**'] },
  'llm-output': { llmGlobs: ['prompts/**'] },
};
// House render drops a `paths:` glob that matches no file in the repo, and skips a rule file left with none. So each
// directory an adopter module loads on holds one placeholder file in every arm but absent. These are not rule files.
const ADOPTER_DIRS = ['pipelines', 'deploy', 'prompts', 'evals', 'tests'];

/**
 * Files the task names (any path-like word inside backticks in task.md, or task-unprompted.md for a case with no task.md), the files
 * inside a directory it names (read from `tree`, the absent template), and the files
 * its graders read.
 */
export function taskFiles(casesDir, evalsDir, name, tree) {
  const taskPath = join(casesDir, name, 'task.md');
  const task = readFileSync(existsSync(taskPath) ? taskPath : join(casesDir, name, 'task-unprompted.md'), 'utf8');
  const files = new Set();
  for (const span of task.matchAll(/`([^`]+)`/g)) {
    for (const t of span[1].split(/\s+/)) {
      if (t.startsWith('-') || !(t.includes('/') || /\.[A-Za-z]+$/.test(t))) continue;
      if (!t.endsWith('/')) files.add(t);
      else if (tree) for (const f of walk(join(tree, t))) files.add(join(t, f));
    }
  }
  for (const g of loadGraders(evalsDir, name)) {
    for (const t of [g.target, g.focus]) if (t && typeof t === 'object' && t.path) files.add(mapPath(t.path));
  }
  return [...files].sort();
}

const walk = (dir, base = '') =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name), join(base, e.name)) : [join(base, e.name)],
      )
    : [];

/** `paths:` globs of a rendered rule file; null when it has none (an always-on rule). */
export function rulePaths(text) {
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!fm || !/^paths:/m.test(fm[1])) return null;
  return [...fm[1].matchAll(/^\s+-\s+"?([^"\n]+?)"?\s*$/gm)].map((m) => m[1]);
}

/**
 * The pointer arm's whole CLAUDE.md: a title and the skeleton's "Domain rules (path-scoped)"
 * section, one table row per rule file in `rulesDir` (its `paths:` globs, its first `# ` heading).
 * Nothing from the skeleton's contributing or docs sections.
 */
export function pointerClaudeMd(rulesDir) {
  const rows = (existsSync(rulesDir) ? readdirSync(rulesDir).sort() : []).map((f) => {
    const text = readFileSync(join(rulesDir, f), 'utf8');
    const paths = rulePaths(text);
    const covers = text.replace(/^---\n[\s\S]*?\n---\n/, '').match(/^# (.+)$/m)?.[1] ?? f;
    return `| \`.claude/rules/house/${f}\` | ${paths ? paths.map((p) => `\`${p}\``).join(', ') : 'any file (always loaded)'} | ${covers} |`;
  });
  return [
    '# Project',
    '',
    '## Domain rules (path-scoped)',
    '',
    'Topic-specific rules load only when a matching path is open. Grep',
    '`.claude/rules/` to find one when nothing has loaded. `.house/INDEX.md` lists every rule by heading.',
    '',
    '| File | Loads when working in | Covers |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

/**
 * The digest arm's whole CLAUDE.md: a title, the sentence that says what the lines are, and one bullet per `## `
 * rule heading (never `## Don't`) of every rule file in `rulesDir`, in file order, heading text only.
 */
export function digestClaudeMd(rulesDir) {
  const bullets = (existsSync(rulesDir) ? readdirSync(rulesDir).sort() : []).flatMap((f) =>
    [...readFileSync(join(rulesDir, f), 'utf8').matchAll(/^## (.+?)\s*$/gm)].map((m) => m[1]).filter((h) => h !== "Don't").map((h) => `- ${h}`),
  );
  return [
    '# Project',
    '',
    '## House rules',
    '',
    'Each line is a rule this repo follows. The full text is in `.claude/rules/house/`.',
    '',
    ...bullets,
    '',
  ].join('\n');
}

const lineCount = (text, line) => text.split('\n').filter((l) => l.replace(/\s+$/, '') === line).length;
/** How many lines of `text` are exactly the `## ` heading `heading` (trailing blanks aside). */
export const headingCount = (text, heading) => lineCount(text, `## ${heading}`);
const ruleHeadings = (text) => [...text.matchAll(/^## (.+?)\s*$/gm)].map((m) => m[1]).filter((h) => h !== "Don't");
const FRONTMATTER = /^---\n[\s\S]*?\n---\n/;

/**
 * The short arm's rule file: `full`'s frontmatter byte for byte, then the concise text. Refuses a heading list that
 * differs from the rendered file's (bar `## Don't`), naming the file and the first heading that differs.
 */
export function shortRuleFile(file, fullText, shortText) {
  const want = ruleHeadings(fullText);
  const got = ruleHeadings(shortText);
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    if (want[i] !== got[i]) {
      throw new Error(`short rules: ${file} heading ${i + 1} is ${got[i] === undefined ? 'missing' : `"${got[i]}"`}, the rendered file has ${want[i] === undefined ? 'no such heading' : `"${want[i]}"`}`);
    }
  }
  // The marker comments after the frontmatter stay: exposure() finds rule text in a trace by them.
  const head = fullText.match(FRONTMATTER)?.[0] ?? '';
  const marks = fullText.slice(head.length).match(/^(?:\s*<!--[\s\S]*?-->[ \t]*\n)*/)[0];
  return `${head}${marks}${shortText.endsWith('\n') ? shortText : `${shortText}\n`}`;
}

// Same result as house's managedBody() and sha256Hex(); change both together. What render writes to the lock for a
// vendored file is the sha256 of managedBody(file text).
function managedBody(raw) {
  const nl = raw.indexOf('\n');
  const first = (nl === -1 ? raw : raw.slice(0, nl)).trim();
  if (first.length >= 7 && first.startsWith('<!--') && first.endsWith('-->')) return nl === -1 ? '' : raw.slice(nl + 1);
  return raw;
}
const sha256Hex = (str) => createHash('sha256').update(str, 'utf8').digest('hex');

/**
 * Re-record, in `dir`'s .house/lock.json, the hash of every rule file as it now stands. The short arm rewrites the
 * rule bodies after render wrote the lock, so without this the checker reports each one as tampered with.
 */
export function relock(dir) {
  const lockFile = join(dir, '.house', 'lock.json');
  if (!existsSync(lockFile)) return;
  const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
  for (const entry of lock.files) {
    if (entry.path.startsWith('.claude/rules/house/')) entry.bodySha256 = sha256Hex(managedBody(readFileSync(join(dir, entry.path), 'utf8')));
  }
  writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`);
}

/**
 * Reads a --heading-swap file: a JSON list of { file, old, new }, `file` the name of a rendered rule file, `old` the `## ` heading
 * text it holds, `new` the text to put there. Refuses anything else, naming the file.
 */
export function loadHeadingSwaps(path) {
  if (!existsSync(path)) throw new Error(`--heading-swap ${path} does not exist`);
  let swaps;
  try {
    swaps = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`--heading-swap ${path} is not JSON: ${e.message}`);
  }
  if (!Array.isArray(swaps) || swaps.length === 0) throw new Error(`--heading-swap ${path} must be a non-empty list of { file, old, new }`);
  return swaps.map((s, i) => {
    for (const k of ['file', 'old', 'new']) {
      if (typeof s?.[k] !== 'string' || !s[k].trim() || /[\r\n]/.test(s[k])) throw new Error(`--heading-swap ${path} entry ${i + 1}: "${k}" must be a one-line string`);
    }
    if (s.old === s.new) throw new Error(`--heading-swap ${path} entry ${i + 1}: "old" and "new" must differ`);
    return { file: s.file, old: s.old, new: s.new };
  });
}

/** Replace the one line of `file` that is exactly `from` with `to`; refuses when the file holds it any other number of times. */
function swapLine(file, from, to, label) {
  const text = readFileSync(file, 'utf8');
  const n = lineCount(text, from);
  if (n !== 1) throw new Error(`heading swap: ${label} holds "${from}" ${n} times; a swap needs it exactly once`);
  writeFileSync(file, text.split('\n').map((l) => (l.replace(/\s+$/, '') === from ? to : l)).join('\n'));
}

/**
 * Reword rule headings in the built tree `dir`: the `## ` line in each rendered rule file, and the `- ` line of the same text in
 * every file the build generated from the headings there (.house/INDEX.md; all-rules.md in a list arm; CLAUDE.md in a digest arm).
 * Each must hold the heading exactly once. Then the lock is rehashed and the tree recommitted. Nothing else is touched.
 */
function applyHeadingSwaps(dir, swaps, label, { list = false, digest = false } = {}) {
  const rulesDir = join(dir, '.claude', 'rules', 'house');
  const hasRules = existsSync(rulesDir);
  for (const s of swaps) {
    if (hasRules) {
      const file = join(rulesDir, s.file);
      if (!existsSync(file)) throw new Error(`heading swap: ${label}: ${s.file} is not a rendered rule file here (build the case that renders it, with --cases)`);
      swapLine(file, `## ${s.old}`, `## ${s.new}`, `${label}: ${s.file}`);
    }
    const generated = [['.house/INDEX.md', true], [LIST_FILE, list], ['CLAUDE.md', digest]].filter(([f, on]) => on && existsSync(join(dir, f)));
    for (const [f] of generated) swapLine(join(dir, f), `- ${s.old}`, `- ${s.new}`, `${label}: ${f}`);
  }
  if (hasRules) relock(dir);
  recommit(dir);
}

/** Reads a --list-lead file: its text without the trailing newline. Refuses a missing or empty file. */
export function loadListLead(path) {
  if (!existsSync(path)) throw new Error(`--list-lead ${path} does not exist`);
  const text = readFileSync(path, 'utf8').replace(/\s+$/, '');
  if (!text) throw new Error(`--list-lead ${path} is empty`);
  return text;
}

/** The list text with its one opening paragraph replaced by `lead`; refuses a list that holds the paragraph any other number of times. */
export function replaceListLead(text, lead) {
  const n = text.split(LIST_OPENING).length - 1;
  if (n !== 1) throw new Error(`list lead: the list holds its opening paragraph ${n} times; a lead needs it exactly once`);
  return text.replace(LIST_OPENING, () => lead);
}

const git = (dir, args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} in ${dir} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
};

const fileList = (dir) => git(dir, ['ls-files', '-c', '-o', '-z']).split('\0').filter(Boolean).sort();

/** Fold render's output into the one commit; an uncommitted house.json stays uncommitted. */
export function recommit(dir) {
  const tracked = spawnSync('git', ['-C', dir, 'ls-files', '--error-unmatch', 'house.json'], { env: { ...process.env, ...GIT_ENV } }).status === 0;
  git(dir, tracked ? ['add', '-A'] : ['add', '-A', '--', '.', ':!house.json']);
  git(dir, ['commit', '-q', '--amend', '--no-edit']);
}

function buildCase(casesDir, evalsDir, name, templates, scale, shortDir, swap, lead) {
  const swaps = swap?.swaps;
  const spec = CASES[name];
  if (!spec) throw new Error(`no entry for case ${name} in CASES`);
  const absent = join(templates, name, 'absent');
  const full = join(templates, name, 'full');
  const index = join(templates, name, 'index');
  const pointer = join(templates, name, POINTER_ARM);
  const digest = join(templates, name, DIGEST_ARM);
  rmSync(join(templates, name), { recursive: true, force: true });
  mkdirSync(absent, { recursive: true });
  const setup = spawnSync('bash', [join(casesDir, name, 'setup.sh')], { cwd: absent, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (setup.status !== 0) throw new Error(`setup.sh for ${name} failed: ${setup.stderr}`);

  cpSync(absent, full, { recursive: true });
  const cfgPath = join(full, 'house.json');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  for (const [mod, config] of Object.entries(spec.modules ?? {})) {
    cfg.modules[mod] = { ...cfg.modules[mod], enabled: true, config };
  }
  // An adopter-scale module the case did not configure gets its own directory, unless the case's setup set one.
  if (scale === 'adopter') {
    for (const mod of ADOPTER_MODULES.filter((m) => !spec.modules?.[m])) {
      const config = cfg.modules[mod]?.config ?? ADOPTER_CONFIG[mod];
      cfg.modules[mod] = { ...cfg.modules[mod], enabled: true, ...(config ? { config } : {}) };
    }
  }
  // Render writes the rules list by default (ADR 0021); every arm but list and short-list is built without it.
  cfg.rulesList = false;
  writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
  if (scale === 'adopter') {
    for (const dir of ADOPTER_DIRS) {
      if (existsSync(join(full, dir))) continue;
      mkdirSync(join(full, dir), { recursive: true });
      writeFileSync(join(full, dir, 'README.md'), `# ${dir}\n`);
    }
    recommit(full); // render reads tracked files
  }
  const render = spawnSync('node', [HOUSE_CLI, 'render', '--repo', full, '--apply'], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (render.status !== 0) throw new Error(`house render failed for ${name}: ${render.stderr || render.stdout}`);
  const skipped = render.stdout.match(/^skip\s+\.claude\/rules\/house\/\S+.*$/m);
  if (skipped) throw new Error(`house render skipped a rule file for ${name}: ${skipped[0]}`);
  // The switch did its work; take it out of house.json so no arm shows it. The checker and render read an absent key as on,
  // and the list arm relies on that.
  const rendered = JSON.parse(readFileSync(cfgPath, 'utf8'));
  delete rendered.rulesList;
  writeFileSync(cfgPath, `${JSON.stringify(rendered, null, 2)}\n`);
  recommit(full);

  cpSync(full, index, { recursive: true });
  rmSync(join(index, '.claude', 'rules', 'house'), { recursive: true, force: true });
  recommit(index);

  cpSync(full, pointer, { recursive: true });
  if (existsSync(join(pointer, 'CLAUDE.md'))) throw new Error(`${name}: the full arm already has a CLAUDE.md, so the pointer arm would not differ only by one`);
  writeFileSync(join(pointer, 'CLAUDE.md'), pointerClaudeMd(join(pointer, '.claude', 'rules', 'house')));
  recommit(pointer);

  cpSync(full, digest, { recursive: true });
  if (existsSync(join(digest, 'CLAUDE.md'))) throw new Error(`${name}: the full arm already has a CLAUDE.md, so the digest arm would not differ only by one`);
  writeFileSync(join(digest, 'CLAUDE.md'), digestClaudeMd(join(digest, '.claude', 'rules', 'house')));
  recommit(digest);

  const short = join(templates, name, SHORT_ARM);
  if (shortDir) {
    cpSync(full, short, { recursive: true });
    const shortRules = join(short, '.claude', 'rules', 'house');
    for (const f of existsSync(shortRules) ? readdirSync(shortRules).sort() : []) {
      if (!existsSync(join(shortDir, f))) throw new Error(`short rules: no concise version of ${f} in ${shortDir}`);
      writeFileSync(join(shortRules, f), shortRuleFile(f, readFileSync(join(shortRules, f), 'utf8'), readFileSync(join(shortDir, f), 'utf8')));
    }
    relock(short);
    recommit(short);
  }
  // short plus the CLAUDE.md the digest arm gets, copied from it so the two cannot differ.
  const shortDigest = join(templates, name, SHORT_DIGEST_ARM);
  if (shortDir) {
    cpSync(short, shortDigest, { recursive: true });
    writeFileSync(join(shortDigest, 'CLAUDE.md'), readFileSync(join(digest, 'CLAUDE.md')));
    recommit(shortDigest);
  }

  // full plus the list, written by the real CLI from full as it stands: the same render an adopter runs with the key absent.
  // A case with no rule file has no list to write, so its list arm equals full, as the CLI would leave it.
  const list = join(templates, name, LIST_ARM);
  cpSync(full, list, { recursive: true });
  const listRender = spawnSync('node', [HOUSE_CLI, 'render', '--repo', list, '--apply'], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (listRender.status !== 0) throw new Error(`house render failed for ${name}/${LIST_ARM}: ${listRender.stderr || listRender.stdout}`);
  const changed = git(list, ['status', '--porcelain', '-uall']).split('\n').filter(Boolean).map((l) => l.slice(3)).filter((p) => p !== 'house.json').sort();
  const hasRules = existsSync(join(full, '.claude', 'rules', 'house')) && readdirSync(join(full, '.claude', 'rules', 'house')).length > 0;
  const wanted = hasRules ? [LIST_FILE, '.house/lock.json'].sort() : [];
  if (changed.join('\n') !== wanted.join('\n')) throw new Error(`${name}: rendering the list changed ${changed.join(', ') || 'nothing'}, expected ${wanted.join(', ') || 'nothing'}`);
  // The lead goes in before short-list copies the list file, so both carry it; the lock is rehashed the way a swap does it.
  if (lead && hasRules) {
    writeFileSync(join(list, LIST_FILE), replaceListLead(readFileSync(join(list, LIST_FILE), 'utf8'), lead.text));
    relock(list);
  }
  recommit(list);

  // short plus the same list file and lock entry. The lock is list's, rehashed over short's rule files the way short is.
  const shortList = join(templates, name, SHORT_LIST_ARM);
  if (shortDir) {
    cpSync(short, shortList, { recursive: true });
    if (hasRules) {
      cpSync(join(list, LIST_FILE), join(shortList, LIST_FILE));
      cpSync(join(list, '.house', 'lock.json'), join(shortList, '.house', 'lock.json'));
      relock(shortList);
    }
    recommit(shortList);
  }

  // The reworded headings go in last, into every tree that holds them, so each arm differs from the unswapped build by those lines only.
  // `full` goes first: a rule file or heading it lacks is refused before any other tree is touched.
  if (swaps) {
    const trees = [[full, 'full', {}], [index, 'index', {}], [pointer, POINTER_ARM, {}], [digest, DIGEST_ARM, { digest: true }], [list, LIST_ARM, { list: true }]];
    if (shortDir) trees.push([short, SHORT_ARM, {}], [shortDigest, SHORT_DIGEST_ARM, { digest: true }], [shortList, SHORT_LIST_ARM, { list: true }]);
    for (const [dir, arm, kinds] of trees) applyHeadingSwaps(dir, swaps, `${name}/${arm}`, kinds);
  }
  const heading = swaps ? swaps.reduce((h, s) => (h === s.old ? s.new : h), spec.heading) : spec.heading;

  const touches = taskFiles(casesDir, evalsDir, name, absent);
  const rules = {};
  let headings = 0;
  const rulesDir = join(full, '.claude', 'rules', 'house');
  for (const f of existsSync(rulesDir) ? readdirSync(rulesDir).sort() : []) {
    const text = readFileSync(join(rulesDir, f), 'utf8');
    rules[f] = { paths: rulePaths(text), hasHeading: heading ? text.includes(`\n## ${heading}\n`) : false };
    headings += [...text.matchAll(/^## (.+?)\s*$/gm)].filter((m) => m[1] !== "Don't").length;
  }
  // Rule files that would load on a file the task names, apart from those with no `paths:` (loaded at session start).
  const matching = Object.entries(rules).filter(([, r]) => r.paths && touches.some((t) => r.paths.some((g) => globToRegex(g).test(t)))).map(([f]) => f);
  const alwaysOn = Object.entries(rules).filter(([, r]) => r.paths === null).map(([f]) => f);
  const indexText = existsSync(join(index, '.house', 'INDEX.md')) ? readFileSync(join(index, '.house', 'INDEX.md'), 'utf8') : '';
  const holder = Object.entries(rules).find(([, r]) => r.hasHeading);
  const triggers = holder ? (holder[1].paths === null ? touches : touches.filter((t) => holder[1].paths.some((g) => globToRegex(g).test(t)))) : [];
  const arms = {
    absent: { files: fileList(absent), rule: null },
    index: { files: fileList(index), headingInIndex: heading ? indexText.includes(`- ${heading}\n`) : false, rule: null },
    full: {
      files: fileList(full),
      ruleFiles: Object.keys(rules).length,
      headings,
      matching,
      alwaysOn,
      headingInIndex: heading ? indexText.includes(`- ${heading}\n`) : false,
      rule: holder ? { file: `.claude/rules/house/${holder[0]}`, paths: holder[1].paths, triggersOn: triggers } : null,
    },
  };
  arms[POINTER_ARM] = { ...arms.full, files: fileList(pointer) };
  arms[DIGEST_ARM] = { ...arms.full, files: fileList(digest) };
  if (shortDir) arms[SHORT_ARM] = { ...arms.full, files: fileList(short) };
  if (shortDir) arms[SHORT_DIGEST_ARM] = { ...arms.full, files: fileList(shortDigest) };
  arms[LIST_ARM] = { ...arms.full, files: fileList(list) };
  if (shortDir) arms[SHORT_LIST_ARM] = { ...arms.full, files: fileList(shortList) };
  return { name, scale, heading, ...(swaps ? { headingSwap: swap } : {}), ...(lead ? { listLead: lead } : {}), touches, arms, extraModules: spec.modules ?? {} };
}

function main() {
  const opts = parseCli(
    process.argv.slice(2),
    { out: { type: 'string' }, cases: { type: 'string' }, scale: { type: 'string' }, 'cases-dir': { type: 'string' }, 'evals-dir': { type: 'string' }, 'short-rules': { type: 'string' }, 'heading-swap': { type: 'string' }, 'list-lead': { type: 'string' } },
    USAGE,
  );
  if (!opts.out) {
    process.stderr.write(`--out is required\n${USAGE}\n`);
    process.exit(2);
  }
  const scale = opts.scale ?? DEFAULT_SCALE;
  if (!SCALES.includes(scale)) {
    process.stderr.write(`unknown scale ${scale}; known: ${SCALES.join(', ')}\n${USAGE}\n`);
    process.exit(2);
  }
  const out = assertNativeLoadOut(opts.out);
  const casesDir = opts['cases-dir'] ?? CASES_DIR;
  const evalsDir = opts['evals-dir'] ?? EVALS_DIR;
  const all = listCases(casesDir);
  const names = opts.cases ? opts.cases.split(',') : all;
  for (const n of names) if (!all.includes(n)) throw new Error(`unknown case ${n}; known: ${all.join(', ')}`);
  const templates = join(out, 'templates');
  if (existsSync(templates) && templatesScale(templates) !== scale) {
    throw new Error(`${templates} holds templates built at scale ${templatesScale(templates)}, not ${scale}; a run reads one scale, so build each scale into a separate --out`);
  }
  const swap = opts['heading-swap'] ? { source: basename(opts['heading-swap']), swaps: loadHeadingSwaps(opts['heading-swap']) } : null;
  const lead = opts['list-lead'] ? { source: basename(opts['list-lead']), text: loadListLead(opts['list-lead']) } : null;
  mkdirSync(templates, { recursive: true });
  writeFileSync(join(templates, 'scale.json'), `${JSON.stringify({ scale })}\n`);
  const shortRules = opts['short-rules'] ?? DEFAULT_SHORT_RULES;
  const shortDir = existsSync(shortRules) ? shortRules : null;
  if (opts['short-rules'] && !shortDir) throw new Error(`--short-rules ${shortRules} does not exist`);
  if (!shortDir) console.log(`short arm skipped: ${shortRules} does not exist`);
  const built = names.map((n) => buildCase(casesDir, evalsDir, n, templates, scale, shortDir, swap, lead));
  writeFileSync(join(out, 'fixtures.json'), `${JSON.stringify(built, null, 2)}\n`);

  for (const c of built) {
    console.log(`\n== ${c.name}`);
    const f = c.arms.full;
    console.log(`   scale: ${c.scale}; full arm: ${f.ruleFiles} rule files, ${f.headings} headings; path-matched by task files: ${f.matching.join(' ') || 'none'}; no paths (always on): ${f.alwaysOn.join(' ') || 'none'}`);
    console.log(`   heading: ${c.heading ?? '(none: the case declares no module)'}`);
    if (c.listLead) console.log(`   list lead (${c.listLead.source}): ${c.listLead.text}`);
    for (const s of c.headingSwap?.swaps ?? []) console.log(`   heading swap (${c.headingSwap.source}): ${s.file}: "${s.old}" -> "${s.new}"`);
    console.log(`   task files: ${c.touches.join(' ') || '(none)'}`);
    for (const arm of BUILT_ARMS.filter((x) => c.arms[x])) {
      const a = c.arms[arm];
      let rule = 'no rule file';
      if (arm === 'index') rule = `no rule file; heading in .house/INDEX.md: ${c.heading ? (a.headingInIndex ? 'yes' : 'NO') : 'n/a'}`;
      if (arm === 'full' || arm === POINTER_ARM || arm === DIGEST_ARM || arm === SHORT_ARM || arm === SHORT_DIGEST_ARM || arm === LIST_ARM || arm === SHORT_LIST_ARM) {
        rule = a.rule
          ? `${a.rule.file} paths ${a.rule.paths ? `[${a.rule.paths.join(', ')}]` : 'none (always on)'}; paths match task files: ${a.rule.triggersOn.length ? a.rule.triggersOn.join(' ') : 'NONE'}`
          : `no rule file holds the heading${c.heading ? ' (HEADING MISSING)' : ''}`;
      }
      console.log(`   ${arm.padEnd(6)} ${a.files.length} files: ${a.files.join(' ')}\n          ${rule}`);
    }
  }
  console.log(`\nbuilt ${built.reduce((n, c) => n + Object.keys(c.arms).length, 0)} templates under ${templates}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
