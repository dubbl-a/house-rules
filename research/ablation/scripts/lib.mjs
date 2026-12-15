// Shared helpers for the ablation harness (build-fixtures.mjs, run.mjs, grade.mjs):
// frontmatter and grader parsing, the output-directory guard, the headless claude
// spawn, stream-json parsing, trace rendering with redaction, and the three
// deterministic grader types. Nothing here calls the model; only run.mjs and
// grade.mjs spawn the binary named by ABLATION_CLAUDE_BIN (default `claude`).
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ABLATION_DIR = join(HERE, '..');
export const REPO_ROOT = join(ABLATION_DIR, '..', '..');
export const CASES_DIR = join(ABLATION_DIR, 'cases');
export const EVALS_DIR = join(REPO_ROOT, 'plugins', 'house', 'evals');
export const ARMS = ['absent', 'index', 'full'];
export const NOT_EVALUATED = 'NOT EVALUATED';

// Cut every MCP server: claude.ai connectors by env, configured ones by flag.
export const MCP_OFF_ARGS = ['--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}'];
export const CLAUDE_ENV = { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };

export const claudeBin = () => process.env.ABLATION_CLAUDE_BIN || 'claude';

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


export function loadCase(casesDir, caseName) {
  const { data, body } = splitFrontmatter(readFileSync(join(casesDir, caseName, 'task.md'), 'utf8'));
  return { name: caseName, maxTurns: data.max_turns, timeoutSeconds: data.timeout_seconds, prompt: body.trim() + '\n' };
}

export function listCases(casesDir) {
  return readdirSync(casesDir)
    .filter((d) => existsSync(join(casesDir, d, 'task.md')))
    .sort();
}

/**
 * The output directory holds nested git repos and runs an unsandboxed agent, so it
 * must not sit inside any repo or under ~/code. Returns the resolved path.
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
  for (let d = real; ; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) throw new Error(`refusing --out ${abs}: ${d} is inside a git repository`);
    if (dirname(d) === d) break;
  }
  return real;
}

export function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

export const appendJsonl = (file, obj) => appendFileSync(file, JSON.stringify(obj) + '\n');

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
 * Spawn a process in its own group, feed it stdin, and kill the group on timeout.
 * Resolves (never rejects) with stdout, stderr, exit code, and how it ended.
 */
export function runProcess(bin, args, { cwd, input = '', env = {}, timeoutMs = 0 }) {
  return new Promise((done) => {
    let child;
    try {
      child = spawn(bin, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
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

// Anything that names the rule files, the index, or the files render adds is an
// arm tell: a call or result touching one is replaced before a judge or a trace
// regex sees it, so neither the rule text nor the arm reaches a grader.
const LEAK = /\.claude\b|\.house\b|house-managed|scripts\/house|house-skeleton/;
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
export const REDACTED = '[redacted]';

const resultText = (c) =>
  typeof c === 'string'
    ? c
    : asArray(c)
        .map((b) => (b.type === 'text' ? b.text : ''))
        .join('\n');

/**
 * The run as graders may see it: assistant text, tool calls, tool results, with
 * every call or result that touches the rule files or the index redacted, thinking
 * and injected reminders dropped. `jsonl` is one message per line for regex graders;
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
        if (hidden.has(b.id)) {
          content.push({ type: 'redacted', text: REDACTED });
          text.push(`[call] ${REDACTED}`);
        } else {
          content.push({ type: 'tool_use', name: b.name, input: b.input });
          text.push(`[call ${b.name}] ${JSON.stringify(b.input)}`);
        }
      } else if (b.type === 'tool_result') {
        const body = resultText(b.content).replace(REMINDER, '').trim();
        if (hidden.has(b.tool_use_id) || LEAK.test(body)) {
          content.push({ type: 'tool_result', content: REDACTED });
          text.push(`[result] ${REDACTED}`);
        } else {
          content.push({ type: 'tool_result', content: body });
          text.push(`[result] ${cut(body)}`);
        }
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
