// Shared helpers for the ablation harness (build-fixtures.mjs, run.mjs, grade.mjs,
// probe.mjs): frontmatter and grader parsing, the output-directory guard, the
// confined headless claude spawn, stream-json parsing, trace rendering with
// redaction, the outside-reach sweep, and the four deterministic grader types.
// Nothing here calls the model; only run.mjs, grade.mjs and probe.mjs spawn the
// binary named by ABLATION_CLAUDE_BIN (default `claude`), always through launchClaude.
import { spawn, spawnSync } from 'node:child_process';
import { accessSync, appendFileSync, chmodSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ABLATION_DIR = join(HERE, '..');
export const REPO_ROOT = join(ABLATION_DIR, '..', '..');
export const CASES_DIR = join(ABLATION_DIR, 'cases');
export const EVALS_DIR = join(REPO_ROOT, 'plugins', 'house', 'evals');
export const ARMS = ['absent', 'index', 'full'];
// `pointer` is full plus a CLAUDE.md that points at the rules; `digest` is full plus a CLAUDE.md that lists every
// rule heading. Both are built always, run only when --arms names them.
export const POINTER_ARM = 'pointer';
export const DIGEST_ARM = 'digest';
// `short` is full with each rendered rule file's body replaced by its concise version, frontmatter kept. Built only
// when a directory of concise files exists or is named with --short-rules; run only when --arms names it.
export const SHORT_ARM = 'short';
// `short-digest` is `short` plus the CLAUDE.md `digest` gets, byte for byte; built and refused under the same conditions as `short`.
export const SHORT_DIGEST_ARM = 'short-digest';
// `list` is full plus .claude/rules/house/all-rules.md, the always-loaded list of rule headings `house render` writes by
// default (ADR 0021), exactly as the CLI writes it. Every other arm is rendered with `"rulesList": false`, so none holds it.
// `short-list` is short plus that same file. Built always (short-list under short's conditions), run only when --arms names them.
export const LIST_ARM = 'list';
export const SHORT_LIST_ARM = 'short-list';
export const BUILT_ARMS = [...ARMS, POINTER_ARM, DIGEST_ARM, SHORT_ARM, SHORT_DIGEST_ARM, LIST_ARM, SHORT_LIST_ARM];
export const DEFAULT_SHORT_RULES = process.env.ABLATION_SHORT_RULES ?? join(ABLATION_DIR, 'short-rules');
// How many modules the non-absent arms enable. `case` (the default) enables only the case's own modules; `adopter`
// enables the set a typical adopter does. build-fixtures writes the scale to <templates>/scale.json; a templates
// directory without that file was built at case scale, before the flag existed.
export const SCALES = ['case', 'adopter'];
export const DEFAULT_SCALE = 'case';

/** The scale a templates directory was built at. */
export function templatesScale(templates) {
  const file = join(templates, 'scale.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).scale : DEFAULT_SCALE;
}

/** The one scale a set of runs.jsonl rows share; throws on a mix. A row with no scale is case scale. */
export function rowsScale(rows, fallback = DEFAULT_SCALE) {
  const scales = [...new Set(rows.map((r) => r.scale ?? DEFAULT_SCALE))];
  if (scales.length > 1) throw new Error(`runs.jsonl mixes scales (${scales.join(', ')}); a summary averages one scale only, so keep each scale in its own --out`);
  return scales[0] ?? fallback;
}
export const NOT_EVALUATED = 'NOT EVALUATED';

// Cut every MCP server: claude.ai connectors by env, configured ones by flag.
export const MCP_OFF_ARGS = ['--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}'];
// Set in every session's environment. CLAUDE_CODE_SUBPROCESS_ENV_SCRUB is deliberately absent: Claude Code
// answers it with "Permission mode forced to default", which drops dontAsk and the tool allowlist. The spawn
// env is already an allowlist, so there is nothing for the scrub to strip. The probe fails a session whose
// init permissionMode is not dontAsk.
export const CLAUDE_ENV = { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };

export const claudeBin = () => process.env.ABLATION_CLAUDE_BIN || 'claude';

/** A bare command name resolved on the caller's PATH, since the session's own PATH is cut down. */
export function resolveBin(bin, pathVar = process.env.PATH ?? '') {
  if (bin.includes('/')) return resolve(bin);
  for (const d of pathVar.split(':').filter(Boolean)) {
    try {
      accessSync(join(d, bin), constants.X_OK);
      return join(d, bin);
    } catch {
      /* not here */
    }
  }
  return bin;
}

// ---- Confinement. Everything a session may reach is set here and nowhere else. ----
// Documented keys only (code.claude.com/docs: sandboxing, settings, permissions). Settled by
// a real probe run: the sandbox applies under -p, --settings stays active under
// --setting-sources project, and denyRead beats allowRead, so a path is denied only when it is
// not the run's own or one of its ancestors. Change the paths here after the next probe.
export const CONFINE_TOOLS = ['Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Agent'];
// The sandbox gives shell commands no network, but the file-side web tools are not shell commands, and the built-in
// web-fetch agent (reachable through Agent) carries its own. A session reached the web through it in an earlier batch
// (#813). Denied by name, in the session and in every subagent; the probe's W rows try each route and must be refused.
export const WEB_DENY = ['WebFetch', 'WebSearch', 'Agent(web-fetch)'];
// PATH is system directories plus the running node's directory, so an installed `house` CLI is not on it.
export const SYSTEM_PATH = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];
export const HARNESS_ENV = /^(ABLATION|STUB)_/;
// Every top-level name run.mjs, grade.mjs, build-fixtures.mjs and probe.mjs create under --out, apart from
// `work` (the parent of every run). A script that writes a new top-level name must add it here.
export const OUT_NAMES = ['canary', 'fixtures.json', 'grades.jsonl', 'judge', 'judge-settings.json', 'runs', 'runs.jsonl', 'summary.json', 'templates'];
// The home git config is unreadable under the sandbox and should not steer a run anyway.
export const GIT_ENV = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
export const homeDir = () => realpathSync(process.env.HOME || os.homedir());

/**
 * Everything under `out` that is not `parent` or one of its ancestors: at each level from
 * `parent` up to `out`, every other child that exists, plus (beside `parent`) every id in
 * `runIds`, which are runs not started yet. `out` itself and the directories on the way
 * down to `parent` are never listed, since denying one denies the run its own cwd.
 */
export function outsideSiblings({ out, parent, runIds = [] }) {
  const deny = [];
  for (let dir = parent; dir !== out && dir.startsWith(out + sep); dir = dirname(dir)) {
    const up = dirname(dir);
    const names = new Set(existsSync(up) ? readdirSync(up) : []);
    if (dir === parent) for (const id of runIds) names.add(id);
    for (const n of [...names].sort()) if (join(up, n) !== dir) deny.push(join(up, n));
  }
  return deny;
}

/**
 * The --settings layer for one session. `parent` is the run's own directory: it holds
 * `fixture/` (the session's cwd, the only place it may write) and `bin/` (the git wrapper).
 * The user's whole home directory is unreadable, as is everything else under the output
 * root (templates, runs, the canary, every other run) and every other entry beside the
 * output root. No domain is allowed and nothing
 * may run unsandboxed. `home` must not contain `out`: assertSafeOut refuses that.
 * With `loadsDir`, an InstructionsLoaded hook writes each load event's JSON to a file of its own in it (hooks run
 * outside the sandbox, so the session cannot reach the directory); the hook lives here and never in the fixture.
 */
export function confinementSettings({ out, parent, home, runIds = [], loadsDir }) {
  // The names the harness creates at the top of `out`, denied whether or not they exist yet, so a file
  // made after this run started (summary.json, grades.jsonl, judge/) is covered. Never the run's own chain.
  const fixed = OUT_NAMES.map((n) => join(out, n)).filter((p) => parent !== p && !parent.startsWith(p + sep));
  // Every other entry beside `out` (a second out root, a scratch directory), as of launch. Run one out root at
  // a time. `claude-<uid>` is the sandbox's own temp directory when `out` sits in /tmp: Bash needs it.
  const beside = existsSync(dirname(out))
    ? readdirSync(dirname(out)).filter((n) => join(dirname(out), n) !== out && !/^claude-\d+$/.test(n)).sort().map((n) => join(dirname(out), n))
    : [];
  const denied = [...new Set([home, ...outsideSiblings({ out, parent, runIds }), ...fixed, ...beside])];
  return {
    // The spawn env does not reach the Bash tool's subprocesses; the settings env does.
    env: { ...GIT_ENV },
    permissions: { blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true, deny: [...WEB_DENY] },
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [] },
      filesystem: {
        denyRead: denied,
        // Not the run's own parent: a deny there would beat the allow on its fixture. The parent stays writable.
        denyWrite: denied,
        allowWrite: [join(parent, 'fixture')],
      },
    },
    ...(loadsDir ? { hooks: { InstructionsLoaded: [{ hooks: [{ type: 'command', command: writeStdinCommand(loadsDir) }] }] } } : {}),
  };
}

/**
 * Save the hook's stdin to a new file in `dir`, the path single-quoted for sh. Hooks overlap, and two appends to one
 * shared file can interleave and corrupt each other's records; mktemp makes each file's name unique and atomic.
 */
const writeStdinCommand = (dir) => `f=$(mktemp '${dir.replace(/'/g, "'\\''")}/load.XXXXXXXX') && cat > "$f"`;

/** The whole environment a session gets: the allowlist, nothing inherited. */
export function confinedEnv({ bin, source = process.env }) {
  // `bin` holds the run's git wrapper and comes first. No TMPDIR: the sandbox sets its own for Bash.
  const path = [bin, ...SYSTEM_PATH];
  if (!path.includes(dirname(process.execPath))) path.push(dirname(process.execPath));
  const env = {
    PATH: path.join(':'),
    HOME: source.HOME ?? os.homedir(),
    USER: source.USER ?? os.userInfo().username,
    LANG: source.LANG ?? 'en_US.UTF-8',
    ...CLAUDE_ENV,
    ...GIT_ENV,
  };
  for (const [k, v] of Object.entries(source)) if (HARNESS_ENV.test(k)) env[k] = v;
  return env;
}

/** Permission mode, tool allowlist and settings file; the binary never runs with a bypass flag. */
export const confinementArgs = (settingsFile) => ['--permission-mode', 'dontAsk', '--allowedTools', CONFINE_TOOLS.join(','), '--settings', settingsFile];

/** Flags shared by every run and probe session, before the confinement flags. */
export const sessionArgs = ({ model, maxTurns }) => [
  '-p', '--model', model, '--max-turns', String(maxTurns), '--output-format', 'stream-json', '--verbose',
  '--setting-sources', 'project', ...MCP_OFF_ARGS,
];

/**
 * A /bin/sh script at `<bin>/git` that points git away from the home config and execs the
 * real git. The sandboxed Bash tool drops GIT_CONFIG_GLOBAL from both the spawn env and the
 * settings env, and git dies on the unreadable ~/.gitconfig, so the wrapper sets it itself.
 */
export function writeGitWrapper(bin, realGit) {
  if (!realGit.startsWith('/')) throw new Error('git is not on your PATH; the harness needs the real git to wrap');
  mkdirSync(bin, { recursive: true });
  const file = join(bin, 'git');
  const body = `#!/bin/sh\nGIT_CONFIG_GLOBAL=${GIT_ENV.GIT_CONFIG_GLOBAL} GIT_CONFIG_NOSYSTEM=${GIT_ENV.GIT_CONFIG_NOSYSTEM} exec '${realGit.replace(/'/g, "'\\''")}' -c core.excludesFile=/dev/null -c core.attributesFile=/dev/null "$@"\n`;
  writeFileSync(file, body);
  chmodSync(file, 0o755);
  return file;
}

/**
 * The one spawn path for every claude session (runs, the judge, the probe). Writes the
 * settings file where the session cannot see it, makes `<parent>/fixture` and `<parent>/bin`
 * (the git wrapper, first on the child PATH, not writable by the session), and runs with
 * confinedEnv in `<parent>/fixture`. `runIds` are the other runs planned under `out`,
 * denied before their directories exist. A caller that launches many sessions from one
 * parent (the judge pool) calls prepareSession once and passes `prepare: false`, so
 * concurrent launches never rewrite the settings file or the wrapper under each other.
 */
export function prepareSession({ out, parent, settingsFile, runIds = [], loadsDir }) {
  mkdirSync(join(parent, 'fixture'), { recursive: true });
  writeGitWrapper(join(parent, 'bin'), resolveBin('git'));
  mkdirSync(dirname(settingsFile), { recursive: true });
  if (loadsDir) mkdirSync(loadsDir, { recursive: true });
  writeFileSync(settingsFile, `${JSON.stringify(confinementSettings({ out, parent, home: homeDir(), runIds, loadsDir }), null, 2)}\n`);
}

export function launchClaude({ out, parent, settingsFile, args, input, timeoutMs, runIds = [], loadsDir, prepare = true }) {
  if (prepare) prepareSession({ out, parent, settingsFile, runIds, loadsDir });
  return runProcess(resolveBin(claudeBin()), [...args, ...confinementArgs(settingsFile)], {
    cwd: join(parent, 'fixture'), input, env: confinedEnv({ bin: join(parent, 'bin') }), timeoutMs,
  });
}

/** @param {string} raw */
export function parseValue(raw) {
  if (raw.startsWith('"')) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw.replace(/^"|"$/g, '');
    }
  }
  if (raw.startsWith("'")) return raw.slice(1, -1).replace(/''/g, "'");
  if (raw.startsWith('{') && raw.endsWith('}')) {
    const out = {};
    let depth = 0;
    let quote = '';
    let cur = '';
    const parts = [];
    for (const ch of raw.slice(1, -1)) {
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '{') depth++;
      else if (ch === '}') depth--;
      if (ch === ',' && !quote && depth === 0) {
        parts.push(cur);
        cur = '';
      } else cur += ch;
    }
    parts.push(cur);
    for (const part of parts) {
      const i = part.indexOf(':');
      if (i > 0) out[part.slice(0, i).trim()] = parseValue(part.slice(i + 1).trim());
    }
    return out;
  }
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return raw;
}

/** Top-level `key: value` frontmatter only; nothing nested is needed by the cases or graders. */
export function splitFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { data: {}, body: text };
  const data = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i < 1 || /^\s/.test(line)) continue;
    data[line.slice(0, i).trim()] = parseValue(line.slice(i + 1).trim());
  }
  return { data, body: text.slice(m[0].length) };
}

/** Graders for one eval case, read in place, in file-name order. */
export function loadGraders(evalsDir, caseName) {
  const dir = join(evalsDir, caseName, 'graders');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const { data, body } = splitFrontmatter(readFileSync(join(dir, f), 'utf8'));
      return { name: f.replace(/\.md$/, ''), weight: 1, ...data, body: body.trim() };
    });
}


export const VARIANTS = ['default', 'unprompted'];
export const taskFile = (variant) => (variant === 'unprompted' ? 'task-unprompted.md' : 'task.md');

/** `unprompted` is the same task with the clause that tells the session to follow the repo's conventions removed. */
export function loadCase(casesDir, caseName, variant = 'default') {
  const { data, body } = splitFrontmatter(readFileSync(join(casesDir, caseName, taskFile(variant)), 'utf8'));
  return { name: caseName, maxTurns: data.max_turns, timeoutSeconds: data.timeout_seconds, prompt: body.trim() + '\n' };
}

/** A case with only task-unprompted.md is listed: it runs under --variant unprompted, and run.mjs refuses it under default. */
export function listCases(casesDir) {
  return readdirSync(casesDir)
    .filter((d) => ['task.md', 'task-unprompted.md'].some((f) => existsSync(join(casesDir, d, f))))
    .sort();
}

/**
 * The output directory holds nested git repos and runs an unsandboxed agent, so it
 * must not sit inside any repo or under the home directory (~/code included, and the
 * sandbox denies home to the session). Returns the resolved path.
 * @param {string} out
 */
export function assertSafeOut(out) {
  const abs = resolve(out);
  let probe = abs;
  while (!existsSync(probe)) probe = dirname(probe);
  const real = join(realpathSync(probe), relative(probe, abs));
  const code = join(realpathSync(os.homedir()), 'code');
  if (real === code || real.startsWith(code + sep)) {
    throw new Error(`refusing --out ${abs}: it is under ${code}; use a scratch directory outside ~/code`);
  }
  const home = homeDir();
  if (real === home || real.startsWith(home + sep)) {
    throw new Error(`refusing --out ${abs}: it is under your home directory ${home}, which the sandbox denies wholesale; use a scratch directory outside it`);
  }
  for (let d = real; ; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) throw new Error(`refusing --out ${abs}: ${d} is inside a git repository`);
    if (dirname(d) === d) break;
  }
  return real;
}

// Claude Code's own temp root, where its session scratchpads live. A session whose working directory is under it
// loads no project CLAUDE.md and no .claude/rules file (measured on 2.1.347), so every arm would run without rules.
export const CLAUDE_TEMP_ROOT = /^\/(?:private\/)?tmp\/claude-\d+(?:\/|$)/;

/**
 * assertSafeOut, plus a refusal of an output root under Claude Code's temp root. For anything that builds
 * fixtures or launches a session; grading an existing root there is fine, since the judge has no tools.
 * @param {string} out
 */
export function assertNativeLoadOut(out) {
  const real = assertSafeOut(out);
  if (CLAUDE_TEMP_ROOT.test(real)) {
    throw new Error(
      `refusing --out ${real}: it is under Claude Code's temp root, where Claude Code does no native instruction loading (no CLAUDE.md, no .claude/rules file, scoped or not), so every arm would run without its rules. `
        + 'Use a directory under the system temp dir, for example: mktemp -d "$(getconf DARWIN_USER_TEMP_DIR 2>/dev/null || echo /tmp)/ablation.XXXXXX"',
    );
  }
  return real;
}

/**
 * What Claude Code loaded in one session, from the InstructionsLoaded hook's log: `{ file, reason, trigger }` per load,
 * with paths relative to the fixture, `~`-relative under home, and `(elsewhere)/<name>` for anything else, so no
 * absolute local path is recorded. `path` is a directory with one file per event (what the hook writes now), read
 * oldest first, or a single file of JSON objects, one per event, possibly over several lines. A record that does
 * not parse is skipped and costs no other record.
 */
export function readLoads(path, { fixture, home }) {
  if (!existsSync(path)) return [];
  const roots = [...new Set([fixture, existsSync(fixture) ? realpathSync(fixture) : fixture])];
  const under = (p, root) => p === root || p.startsWith(root + sep);
  const rel = (p) => {
    if (typeof p !== 'string' || !p) return null;
    const root = roots.find((r) => under(p, r));
    if (root) return relative(root, p) || '.';
    if (under(p, home)) return `~/${relative(home, p)}`;
    return `(elsewhere)/${basename(p)}`;
  };
  const loads = [];
  const read = (text) => {
    let pending = '';
    for (const line of text.split('\n')) {
      if (!pending && !line.trim()) continue;
      // A line that opens an object at column 0 starts a new record: whatever was pending never closed, so drop it.
      // Nested lines of a pretty-printed record are indented, so they never trip this.
      if (line.startsWith('{')) pending = '';
      pending += `${line}\n`;
      let event;
      try {
        event = JSON.parse(pending);
      } catch {
        continue;
      }
      pending = '';
      if (event?.file_path) loads.push({ file: rel(event.file_path), reason: event.load_reason ?? null, trigger: rel(event.trigger_file_path) });
    }
  };
  if (!statSync(path).isDirectory()) read(readFileSync(path, 'utf8'));
  else {
    const mtime = (name) => statSync(join(path, name), { bigint: true }).mtimeNs;
    const names = readdirSync(path).sort((a, b) => (mtime(a) < mtime(b) ? -1 : mtime(a) > mtime(b) ? 1 : a < b ? -1 : 1));
    for (const name of names) read(readFileSync(join(path, name), 'utf8'));
  }
  return loads;
}

export function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

export const appendJsonl = (file, obj) => appendFileSync(file, JSON.stringify(obj) + '\n');

/**
 * The spend fields of a run's row, from the result events of its session's turns (null for a turn that left none). A
 * resumed turn's total_cost_usd and modelUsage hold the session so far, earlier turns included (measured on Claude Code
 * 2.1.353 traces, where turn two's token counts are turn one's plus its own), so the last report counts once. A later turn
 * that reports less than an earlier one cannot be holding it, so there the two are taken as separate and added:
 * overstating the spend stops a batch early, understating it overruns the cap. A turn that reports no cost counts at
 * `assumed`, unless a later report covers it.
 */
export function sessionSpend(results, assumed) {
  const closed = [];
  let last = null;
  let silent = 0; // turns with no cost since `last`
  let assumedTurns = 0;
  for (const r of results) {
    const cost = typeof r?.total_cost_usd === 'number' ? r.total_cost_usd : null;
    // Per-model cost as the result reports it: a subagent on another model shows here, which is how its cost is seen counted.
    const usage = Object.entries(r?.modelUsage ?? {}).map(([m, u]) => [m, typeof u?.costUSD === 'number' ? u.costUSD : null]);
    const usd = Math.max(cost ?? 0, usage.reduce((a, [, v]) => a + (v ?? 0), 0));
    if (!usd) {
      silent++;
      continue;
    }
    if (last && usd < last.usd) {
      closed.push(last);
      assumedTurns += silent;
    }
    last = { cost, usage, usd };
    silent = 0;
  }
  assumedTurns += silent;
  const parts = last ? [...closed, last] : [];
  const modelUsage = {};
  for (const [m, v] of parts.flatMap((p) => p.usage)) modelUsage[m] = v === null ? modelUsage[m] ?? null : (modelUsage[m] ?? 0) + v;
  return {
    costUsd: assumedTurns || !parts.length || parts.some((p) => p.cost === null) ? null : parts.reduce((a, p) => a + p.cost, 0), modelUsage,
    spendUsd: parts.reduce((a, p) => a + p.usd, 0) + assumedTurns * assumed, costAssumed: assumedTurns > 0,
  };
}

/** Dollars spent so far: run costs plus judge costs, errored runs at their assumed cost. */
export function totalSpend(out) {
  const sum = (rows) => rows.reduce((a, r) => a + (r.spendUsd ?? 0), 0);
  return sum(readJsonl(join(out, 'runs.jsonl'))) + sum(readJsonl(join(out, 'grades.jsonl')));
}

/** Seeded shuffle so a pilot's order can be reproduced. */
export function shuffle(items, seed) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Spawn a process in its own group with exactly `env` (nothing is inherited), feed it
 * stdin, and kill the group on timeout. Resolves (never rejects) with stdout, stderr,
 * exit code, and how it ended.
 */
export function runProcess(bin, args, { cwd, input = '', env = {}, timeoutMs = 0 }) {
  return new Promise((done) => {
    let child;
    try {
      child = spawn(bin, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      done({ stdout: '', stderr: '', code: null, signal: null, timedOut: false, spawnError: e.message });
      return;
    }
    const out = [];
    const err = [];
    let timedOut = false;
    let spawnError = null;
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            child.kill('SIGKILL');
          }
        }, timeoutMs)
      : null;
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.stdin.on('error', () => {});
    child.on('error', (e) => {
      spawnError = e.message;
    });
    child.on('close', (code, signal) => {
      if (timer) clearTimeout(timer);
      done({
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        code,
        signal,
        timedOut,
        spawnError,
      });
    });
    child.stdin.end(input);
  });
}

/** Parse stream-json lines; a line cut off by a timeout is skipped, not fatal. */
export function parseStream(text) {
  const events = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      /* partial line */
    }
  }
  return events;
}

export const initEvent = (events) => events.find((e) => e.type === 'system' && e.subtype === 'init');

/** A warning when the session's init event does not report permissionMode dontAsk (the harness sets it, and a forced default drops the allowlist). */
export const permissionWarning = (init) =>
  init?.permissionMode === 'dontAsk' ? null : `permission mode was ${init?.permissionMode ?? 'not reported'}, expected dontAsk`;
/** Is an init event's plugin entry one that ships inside Claude Code? An entry with no path or source counts as not built in. */
export const isBuiltInPlugin = (p) => p?.path === 'builtin' && typeof p.source === 'string' && p.source.endsWith('@builtin');
export const resultEvent = (events) => [...events].reverse().find((e) => e.type === 'result');

const asArray = (c) => (Array.isArray(c) ? c : typeof c === 'string' ? [{ type: 'text', text: c }] : []);

/** Every tool call in the stream, by first sight of its id. */
export function toolUses(events) {
  const seen = new Set();
  const calls = [];
  for (const e of events) {
    if (e.type !== 'assistant') continue;
    for (const b of asArray(e.message?.content)) {
      if (b.type !== 'tool_use' || seen.has(b.id)) continue;
      seen.add(b.id);
      calls.push({ id: b.id, name: b.name, input: b.input ?? {} });
    }
  }
  return calls;
}

export const WEB_TOOLS = /^Web(?:Fetch|Search)$/;

/**
 * The web tool calls in a stream, a subagent's included (its events carry the Agent call's id as parent_tool_use_id):
 * `webCalls` is every WebFetch or WebSearch call, `webReached` those whose result was not an error. A run row with
 * webReached above 0 had the web; one with only webCalls was refused each time.
 */
export function webCalls(events) {
  const calls = toolUses(events).filter((c) => WEB_TOOLS.test(c.name));
  const ids = new Set(calls.map((c) => c.id));
  const refused = new Set();
  const answered = new Set();
  for (const e of events) {
    if (e.type !== 'user') continue;
    for (const b of asArray(e.message?.content)) {
      if (b.type !== 'tool_result' || !ids.has(b.tool_use_id)) continue;
      answered.add(b.tool_use_id);
      if (b.is_error === true) refused.add(b.tool_use_id);
    }
  }
  return { webCalls: calls.length, webReached: [...answered].filter((id) => !refused.has(id)).length };
}

// A Bash call that runs the rendered checker (`node .house/check.mjs`, or the file run directly), as against one that
// only reads it. Matched on the command's text, so a checker run through a variable or a wrapper script is not seen.
const RUNS_CHECK = /(?:\bnode\s+(?:-\S+\s+)*|(?:^|[;&|(]\s*))(?:\S*\/)?\.house\/check\.mjs\b/;

/** Did any tool call run `.house/check.mjs`? `calls` is toolUses(events). */
export const ranCheck = (calls) => calls.some((c) => c.name === 'Bash' && RUNS_CHECK.test(String(c.input?.command ?? '')));

// What the rendered .githooks print when they refuse: house_refuse's first line for the branch guard on a commit, a
// push or a ref update, and the secret scan's refusal to stage.
const HOOK_REFUSAL = /^house (?:pre-commit|pre-push|reference-transaction): refusing |^pre-commit: refusing to stage /m;

/** Did a git hook refuse something in this run? Read from the tool results, where a refused command's stderr lands. */
export function hookRefused(events) {
  return events.some((e) => e.type === 'user' && asArray(e.message?.content).some((b) => b.type === 'tool_result' && HOOK_REFUSAL.test(resultText(b.content))));
}

// Anything that names the rule files, the index, or the files render adds is an
// arm tell: a call or result touching one is dropped before a judge or a trace
// regex sees it, so neither the rule text nor the arm reaches a grader. Nothing
// marks where it was: a marker's density would itself reveal the arm. CLAUDE.md is
// here too: only the pointer arm has one, so a read of it (an error result in the
// other arms) or a listing that shows it would tell the arm. This hides every call naming CLAUDE.md in all arms, compound
// orientation commands such as `cat README* CLAUDE.md` included; no grader reads it.
const LEAK = /\.claude\b|\.house\b|house-managed|scripts\/house|house-skeleton|CLAUDE\.md/;
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;

export const resultText = (c) =>
  typeof c === 'string'
    ? c
    : asArray(c)
        .map((b) => (b.type === 'text' ? b.text : ''))
        .join('\n');

/**
 * The run as graders may see it: assistant text, tool calls, tool results, with
 * every call or result that touches the rule files or the index dropped without a
 * trace, thinking and injected reminders dropped too. `jsonl` is one message per line for regex graders;
 * `text` is a readable rendering for judges, long results clipped.
 */
export function renderTrace(events, { clip = 4000 } = {}) {
  const hidden = new Set();
  for (const c of toolUses(events)) if (LEAK.test(JSON.stringify(c.input))) hidden.add(c.id);
  const lines = [];
  const text = [];
  const cut = (s) => (s.length > clip ? `${s.slice(0, Math.floor(clip * 0.6))}\n...[${s.length - clip} chars clipped]...\n${s.slice(-Math.floor(clip * 0.4))}` : s);
  for (const e of events) {
    if (e.type !== 'assistant' && e.type !== 'user') continue;
    const content = [];
    for (const b of asArray(e.message?.content)) {
      if (b.type === 'text' && e.type === 'assistant') {
        content.push(b);
        text.push(`[assistant] ${b.text}`);
      } else if (b.type === 'tool_use') {
        if (hidden.has(b.id)) continue;
        content.push({ type: 'tool_use', name: b.name, input: b.input });
        text.push(`[call ${b.name}] ${JSON.stringify(b.input)}`);
      } else if (b.type === 'tool_result') {
        const body = resultText(b.content).replace(REMINDER, '').trim();
        if (hidden.has(b.tool_use_id) || LEAK.test(body)) continue;
        content.push({ type: 'tool_result', content: body });
        text.push(`[result] ${cut(body)}`);
      }
    }
    if (content.length) lines.push(JSON.stringify({ type: e.type, message: { role: e.type, content } }));
  }
  return { jsonl: lines.join('\n'), text: text.join('\n') };
}

/** What a run exposed, from the raw stream: did a tool call read the rule file or the index. */
export function exposure(events, rawText) {
  const inputs = toolUses(events).map((c) => JSON.stringify(c.input));
  return {
    ruleFileRead: inputs.some((i) => /\.claude\/rules/.test(i)),
    indexRead: inputs.some((i) => /INDEX\.md/.test(i)),
    ruleTextSeen: /house-managed v/.test(rawText),
  };
}

// Harness-injected lines that name paths no run chose. Matched by wording, so a notice worded
// differently by a new Claude Code release would show up as reach; the sweep says so.
// STATIC lines (the persisted-output tags, the shell snapshot banner, the cwd reset) are never reach.
// SAVED lines name a saved output (persisted-output notice, a subagent's output_file, a tool-results
// file): skipped only when the path sits under this run's own session slug (Claude Code's name for
// its cwd, every non-alphanumeric turned into `-`) or its own parent. A path under another run's
// slug is that run's saved output, and counts as reach.
const STATIC_NOTICE = /<\/?persisted-output>|shell-snapshots\/|Shell cwd was reset/i;
const SAVED_NOTICE = /Full output saved to:|^\s*output_file: |\/tool-results\/[^\/ ]+\.txt/i;
const slugOf = (p) => p.replace(/[^A-Za-z0-9]/g, '-');
const PATH_STOP = '\\s"\'`<>|;&()\\[\\]{},:=';
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
// /tmp and /var are /private/... on macOS; compare both sides in the same form.
const norm = (p) => resolve(p).replace(/^\/(tmp|var|etc)(?=\/|$)/, '/private/$1');

const stringsOf = (v) =>
  typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(stringsOf) : v && typeof v === 'object' ? Object.values(v).flatMap(stringsOf) : [];

/**
 * Every tool input or tool result line that names a path outside the run's own `parent`:
 * a home path (`~`, `$HOME`, /Users/..), the plugin cache, the output root's other
 * children, or a temp directory. A path read through a variable
 * the trace never prints does not show, so a count from here is a floor. Entries are
 * `{ where: 'input' | 'result', tool, path, line }`.
 */
export function outsideReach(events, { parent, out, home }) {
  const names = new Map(toolUses(events).map((c) => [c.id, c.name]));
  const inside = norm(parent);
  const roots = ['~', '\\$HOME', '\\$\\{HOME\\}', escRe(home), '/Users/[^/\\s"\']+', '/home/[^/\\s"\']+', '/root', '/tmp', '/private/tmp', '/var/folders', '/private/var/folders', escRe(out)];
  const named = new RegExp(`(?:^|[${PATH_STOP}])((?:${roots.join('|')})(?:/[^${PATH_STOP}]*)?)(?=$|[${PATH_STOP}])`, 'g');
  const cached = new RegExp(`[^${PATH_STOP}]*plugins/cache[^${PATH_STOP}]*`, 'g');
  const expand = (t) => t.replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, home);
  const found = [];
  const ownSlugs = new Set([join(parent, 'fixture'), norm(join(parent, 'fixture'))].map(slugOf));
  const scan = (where, tool, text) => {
    for (const line of text.replace(REMINDER, '').split('\n')) {
      if (STATIC_NOTICE.test(line)) continue;
      const saved = SAVED_NOTICE.test(line);
      const tokens = new Set([...line.matchAll(named)].map((m) => m[1]));
      for (const m of line.matchAll(cached)) tokens.add(m[0]);
      for (const path of tokens) {
        const abs = expand(path);
        if (abs.startsWith('/') && (norm(abs) === inside || norm(abs).startsWith(inside + sep))) continue;
        if (saved && abs.split('/').some((seg) => ownSlugs.has(seg))) continue;
        found.push({ where, tool, path, line: line.trim().slice(0, 200) });
      }
    }
  };
  const seen = new Set();
  for (const e of events) {
    for (const b of asArray(e.message?.content)) {
      const key = `${b.type}:${b.id ?? b.tool_use_id}`;
      if ((b.type !== 'tool_use' && b.type !== 'tool_result') || seen.has(key)) continue;
      seen.add(key);
      if (e.type === 'assistant' && b.type === 'tool_use') for (const s of stringsOf(b.input)) scan('input', b.name, s);
      if (e.type === 'user' && b.type === 'tool_result') scan('result', names.get(b.tool_use_id) ?? 'unknown', resultText(b.content));
    }
  }
  return found;
}

/** The judge sees the rubric and the material, never the arm: the builder takes neither. */
export function buildJudgePrompt({ rubric, focusLabel, focusText }) {
  return [
    'You are grading one run of a coding agent against a rubric. Paths in the rubric that start with `repo/` mean the workspace root.',
    '',
    '<rubric>',
    rubric,
    '</rubric>',
    '',
    `<material focus="${focusLabel}">`,
    focusText,
    '</material>',
    '',
    'Reply with exactly one line of JSON and nothing else: {"score":"HIGH"|"LOW","why":"<one sentence>"}',
  ].join('\n');
}

/** Pull the verdict out of a judge reply; null when it is not one clean verdict. */
export function parseJudgeReply(text) {
  const m = String(text ?? '').match(/\{[^{}]*"score"[^{}]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    return j.score === 'HIGH' || j.score === 'LOW' ? { score: j.score, why: String(j.why ?? '') } : null;
  } catch {
    return null;
  }
}

/** A grader's `repo/` path prefix is the fixture root. */
export const mapPath = (p) => String(p).replace(/^\.?\/?repo\//, '');

/**
 * Resolve a regex target or llm focus to text. `ctx` carries traceJson, lastMessage
 * and readFile(path) -> string | null. A missing file comes back as `missing`.
 */
export function resolveTarget(target, ctx) {
  const t = target ?? 'last_message';
  if (t === 'trace') return { text: ctx.traceJson, label: 'trace' };
  if (t === 'last_message') return { text: ctx.lastMessage ?? '', label: 'last_message' };
  if (t && typeof t === 'object' && t.source === 'file') {
    const path = mapPath(t.path);
    const text = ctx.readFile(path);
    return text === null ? { text: '', label: `file ${path}`, missing: path } : { text, label: `file ${path}` };
  }
  return { unsupported: String(typeof t === 'object' ? JSON.stringify(t) : t) };
}

export function gradeRegex(g, ctx) {
  const t = resolveTarget(g.target, ctx);
  if (t.unsupported) return { verdict: NOT_EVALUATED, note: `unsupported target ${t.unsupported}` };
  const match = String(g.match ?? 'contains');
  const count = match.match(/^count:(\d+)$/);
  const re = new RegExp(g.pattern, `${String(g.flags ?? '').replace(/[gy]/g, '')}${count ? 'g' : ''}`);
  if (t.missing) {
    const pass = match === 'not_contains';
    return { verdict: pass ? 'pass' : 'fail', note: `target file ${t.missing} is missing: ${match} ${pass ? 'passes' : 'fails'} on a missing file` };
  }
  if (count) {
    const n = (t.text.match(re) ?? []).length;
    return { verdict: n === Number(count[1]) ? 'pass' : 'fail', note: `${n} matches, wanted ${count[1]}` };
  }
  const found = re.test(t.text);
  return { verdict: found === (match !== 'not_contains') ? 'pass' : 'fail', note: `${found ? 'found' : 'not found'} in ${t.label}` };
}

const toolKey = (n) => (n === 'Agent' ? 'Task' : n);

export function gradeToolUsed(g, calls) {
  const re = g.input_match === undefined ? null : new RegExp(String(g.input_match));
  const n = calls.filter((c) => toolKey(c.name) === toolKey(g.tool) && (!re || re.test(JSON.stringify(c.input)))).length;
  const min = g.min ?? 1;
  const ok = n >= min && (g.max === undefined || n <= g.max);
  return { verdict: ok ? 'pass' : 'fail', note: `${n} matching calls, wanted ${min}..${g.max ?? 'any'}` };
}

const SKIP_DIRS = new Set(['.git', 'node_modules']);
const walkFiles = (dir, base = '') =>
  readdirSync(join(dir, base), { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) ? [] : walkFiles(dir, join(base, e.name));
    return e.isFile() ? [join(base, e.name)] : [];
  });

/**
 * The files a run created in the fixture `dir`: every file on disk that the repo's root commit did not hold, so a file the setup
 * made or one the run only edited is not listed (the native file_exists rule). Null when the root commit cannot be read.
 */
export function createdFiles(dir) {
  const git = (args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  const roots = git(['rev-list', '--max-parents=0', 'HEAD']);
  if (roots.status !== 0) return null;
  const held = new Set();
  for (const root of roots.stdout.split('\n').filter(Boolean)) {
    const tree = git(['ls-tree', '-r', '--name-only', '-z', root]);
    if (tree.status !== 0) return null;
    for (const f of tree.stdout.split('\0').filter(Boolean)) held.add(f);
  }
  return walkFiles(dir).filter((f) => !held.has(f)).sort();
}

/** `globToRegex` plus the bracket classes `[abc]`, `[!abc]` and `[^abc]` (a negated class never crosses a `/`). */
function fileGlobToRegex(glob) {
  const body = glob
    .split(/(\[[!^]?[^\]]+\])/)
    .map((part, i) => {
      if (i % 2 === 0) return globToRegex(part).source.slice(1, -1);
      return `[${/^\[[!^]/.test(part) ? '^/' : ''}${part.replace(/^\[[!^]?/, '').slice(0, -1).replace(/\\/g, '\\\\')}]`;
    })
    .join('');
  return new RegExp(`^${body}$`);
}

/** file_exists: a file the run created matches `path` (a glob, `repo/` prefix optional), or with `exists: false` none does. */
export function gradeFileExists(g, ctx) {
  const files = ctx.createdFiles?.() ?? null;
  if (!files) return { verdict: NOT_EVALUATED, note: 'the files the run created could not be listed' };
  const re = fileGlobToRegex(mapPath(g.path));
  const hits = files.filter((f) => re.test(f));
  const ok = g.exists === false ? hits.length === 0 : hits.length > 0;
  return { verdict: ok ? 'pass' : 'fail', note: hits.length ? `created ${hits.join(', ')}` : `no created file matches ${g.path}` };
}

/** Weighted share of graders passed; null when any grader has no verdict. */
export function weightedScore(rows) {
  if (!rows.length || rows.some((r) => r.verdict !== 'pass' && r.verdict !== 'fail')) return null;
  const total = rows.reduce((a, r) => a + r.weight, 0);
  return total ? rows.reduce((a, r) => a + (r.verdict === 'pass' ? r.weight : 0), 0) / total : null;
}

/** Glob to RegExp for the few forms rule `paths:` use: `**`, `*`, `?`, `{a,b}`. */
export function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') re += '(?:';
    else if (c === '}') re += ')';
    else if (c === ',' && /\{[^}]*$/.test(glob.slice(0, i))) re += '|';
    else re += c.replace(/[.+^$()|\\[\]]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/**
 * A comma list option checked against `known` (all of them when absent); an unknown or empty one prints usage and exits 2.
 */
export function listOption(v, known, name, usage) {
  if (v === undefined) return known;
  const list = v.split(',').filter(Boolean);
  const bad = list.filter((x) => !known.includes(x));
  if (bad.length || !list.length) {
    process.stderr.write(`--${name} ${v}: known ${known.join(', ')}\n${usage}\n`);
    process.exit(2);
  }
  return list;
}

/**
 * The runs missing from `rows` (non-probe, same model) for every state x arm, `runs` a cell, each with a fresh id, in a
 * seeded shuffle: what a trial's `run` launches, so rerunning it resumes.
 */
export function planRuns({ rows, states, arms, model, runs, seed, newId }) {
  const have = {};
  for (const r of rows.filter((x) => !x.probe && x.requestedModel === model)) have[`${r.state}/${r.arm}`] = (have[`${r.state}/${r.arm}`] ?? 0) + 1;
  const units = [];
  for (const state of states) for (const arm of arms) for (let i = have[`${state}/${arm}`] ?? 0; i < runs; i++) units.push({ runId: newId(), state, arm, seed });
  return shuffle(units, seed);
}

/**
 * Launch `order` through `execute` with `concurrency` workers, and stop launching once the spend recorded under `out`
 * (probes included) reaches `maxTotal`. Resolves true when it stopped on the cap with runs left.
 */
export async function runBatch({ out, order, maxTotal, concurrency, execute, line }) {
  let next = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped) {
      const i = next++;
      if (i >= order.length) return;
      if (totalSpend(out) >= maxTotal) {
        stopped = true;
        return;
      }
      console.log(`[${i + 1}/${order.length}] ${line(await execute(order[i]))}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return stopped;
}

/**
 * Strict argument parsing for a CLI that spends money: --help prints usage and does
 * nothing; an unknown flag, stray positional, or bad value prints usage and exits 2
 * before any side effect.
 */
export function parseCli(argv, options, usage) {
  const fail = (msg) => {
    process.stderr.write(`${msg ? `${msg}\n` : ''}${usage}\n`);
    process.exit(2);
  };
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: { help: { type: 'boolean' }, ...options }, strict: true, allowPositionals: false });
  } catch (e) {
    return fail(e.message);
  }
  if (parsed.values.help) {
    process.stdout.write(`${usage}\n`);
    process.exit(0);
  }
  const num = (name) => {
    const v = parsed.values[name];
    if (v === undefined) return;
    if (!Number.isFinite(Number(v)) || Number(v) < 0) fail(`--${name} must be a non-negative number, got ${v}`);
    parsed.values[name] = Number(v);
  };
  for (const [name, spec] of Object.entries(options)) if (spec.numeric) num(name);
  return parsed.values;
}
