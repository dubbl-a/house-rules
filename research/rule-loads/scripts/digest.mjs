// Condensed, line-numbered digest of each adopter main session since a date,
// with rule-load events merged in from the InstructionsLoaded log, the owner's messages typed while a
// session was busy (stored as queued_command attachments), and the package version the repo was on.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { settings } from './lib.mjs';

const run = promisify(execFile);
// The `version` field of the repo's house.json as of a timestamp, from its git history; 'unknown' when git cannot say.
const packageVersion = async (repo, ts) => {
  try {
    const { stdout } = await run('git', ['-C', repo, 'log', '-1', `--before=${ts}`, '--format=%H', '--', 'house.json']);
    const sha = stdout.trim();
    if (!sha) return 'unknown';
    const shown = await run('git', ['-C', repo, 'show', `${sha}:house.json`]);
    return JSON.parse(shown.stdout).version ?? 'unknown';
  } catch { return 'unknown'; }
};

const { home: HOME, root: ROOT, prefix, repos: ADOPTERS, since: SINCE, out } = settings();
const LOGS = path.join(HOME, '.claude/house/instructions-loaded');
const OUT = path.join(out, 'digests');
fs.mkdirSync(OUT, { recursive: true });

// Rule-load events by session id.
const loads = new Map();
for (const f of fs.readdirSync(LOGS)) {
  for (const line of fs.readFileSync(path.join(LOGS, f), 'utf8').split('\n')) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (!o.session_id || !o.ts || o.ts < SINCE) continue;
    if (!loads.has(o.session_id)) loads.set(o.session_id, []);
    loads.get(o.session_id).push(o);
  }
}

// Distinctive body lines of each house rule file, each with its section ("<file> § <heading>"),
// to spot a rule read by hand and say which section was shown.
const ruleLines = new Map();
for (const a of ADOPTERS) {
  const dir = path.join(HOME, 'code', a, '.claude/rules/house');
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (f === 'all-rules.md') continue;
    let heading = '(before the first heading)';
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      const t = l.trim();
      if (t.startsWith('#')) heading = t.replace(/^#+\s*/, '');
      else if (t.length >= 90 && !t.startsWith('paths:')) ruleLines.set(t.slice(0, 80), `${f} § ${heading}`);
    }
  }
}
const rulesSeenIn = (text) => {
  const hit = new Set();
  if (!text.includes('.') || text.length < 90) return hit;
  for (const [k, section] of ruleLines) if (text.includes(k)) hit.add(section);
  return hit;
};

const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? `${s.slice(0, n)} …[+${s.length - n}]` : s; };
const flat = (c) => typeof c === 'string' ? c : (Array.isArray(c) ? c.map((b) => b.type === 'text' ? b.text : `[${b.type}]`).join('\n') : JSON.stringify(c ?? ''));

const index = [];
const dirs = fs.readdirSync(ROOT).filter((d) => ADOPTERS.some((a) => d.startsWith(`${prefix}${a}`)));
for (const d of dirs) {
  for (const f of fs.readdirSync(path.join(ROOT, d)).filter((x) => x.endsWith('.jsonl'))) {
    const fp = path.join(ROOT, d, f);
    if (fs.statSync(fp).mtime.toISOString() < SINCE) continue;
    const sid = f.replace('.jsonl', '');
    const ev = []; // {ts, text}
    const models = {}; let turns = 0; let cwd = ''; let firstTs = '';
    const rl = readline.createInterface({ input: fs.createReadStream(fp) });
    for await (const line of rl) {
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.timestamp && !firstTs) firstTs = o.timestamp;
      if (!o.timestamp || o.timestamp < SINCE || o.isSidechain) continue;
      const ts = o.timestamp;
      if (o.cwd) cwd = o.cwd;
      // The owner's message typed while the session was busy: stored as an attachment, not a user entry.
      if (o.type === 'attachment' && o.attachment?.type === 'queued_command' && o.attachment.humanTurn === true) {
        ev.push({ ts, text: `USER (queued, typed while the session was busy): ${clip(o.attachment.prompt, 4000)}` });
      }
      if (o.type === 'user') {
        const c = o.message?.content;
        if (typeof c === 'string') { if (!o.isMeta) ev.push({ ts, text: `USER: ${clip(c, 4000)}` }); continue; }
        for (const b of c || []) {
          if (b.type === 'text') ev.push({ ts, text: `USER: ${clip(b.text, 4000)}` });
          if (b.type === 'tool_result') {
            const t = flat(b.content);
            const seen = [...rulesSeenIn(t)];
            ev.push({ ts, text: `  RESULT${b.is_error ? ' (error)' : ''}: ${clip(t.replace(/\n+/g, ' ⏎ '), 600)}${seen.length ? `\n  ** RULE TEXT SHOWN in this output: ${seen.join(', ')}` : ''}` });
          }
        }
      } else if (o.type === 'assistant') {
        turns++;
        const m = o.message?.model; if (m) models[m] = (models[m] || 0) + 1;
        for (const b of o.message?.content || []) {
          if (b.type === 'text' && b.text.trim()) ev.push({ ts, text: `ASSISTANT: ${clip(b.text, 3000)}` });
          if (b.type === 'tool_use') {
            const i = b.input || {};
            let s;
            if (b.name === 'Bash') s = clip(i.command, 1400);
            else if (b.name === 'Agent' || b.name === 'Task') s = `type=${i.subagent_type ?? '(none)'} model=${i.model ?? '(none)'} effort=${i.effort ?? '(none)'} isolation=${i.isolation ?? '(none)'} desc=${i.description}\n    PROMPT: ${clip(i.prompt, 2500)}`;
            else if (b.name === 'Edit' || b.name === 'Write' || b.name === 'Read') s = `${i.file_path} ${b.name === 'Write' ? clip(i.content, 300) : b.name === 'Edit' ? clip(i.new_string, 300) : ''}`;
            else s = clip(JSON.stringify(i), 700);
            ev.push({ ts, text: `TOOL ${b.name}: ${s}` });
          }
        }
      }
    }
    if (!turns) continue;
    for (const l of loads.get(sid) || []) ev.push({ ts: l.ts, text: `** RULE LOADED BY THE HARNESS: ${path.basename(path.dirname(l.file_path))}/${path.basename(l.file_path)} (${l.load_reason})` });
    ev.sort((a, b) => a.ts.localeCompare(b.ts));
    // Subagents: what model actually ran.
    const subdir = path.join(ROOT, d, sid, 'subagents');
    const subs = [];
    if (fs.existsSync(subdir)) for (const sf of fs.readdirSync(subdir).filter((x) => x.endsWith('.jsonl'))) {
      const txt = fs.readFileSync(path.join(subdir, sf), 'utf8');
      const ms = new Set([...txt.matchAll(/"model":"(claude-[a-z0-9-]+)"/g)].map((x) => x[1]));
      subs.push(`${sf.slice(0, 22)}: ${[...ms].join(',')}`);
    }
    const name = `${d.replace(prefix, '').replace('--claude-worktrees-', '~')}__${sid.slice(0, 8)}`;
    const repo = path.join(HOME, 'code', [...ADOPTERS].sort((x, y) => y.length - x.length).find((a) => d.startsWith(`${prefix}${a}`)));
    const head = [`SESSION ${name}`, `cwd: ${cwd}`, `package version: ${await packageVersion(repo, firstTs)}`,`models: ${JSON.stringify(models)}`, `assistant turns: ${turns}`, `subagent transcripts (model that ran): ${subs.join(' | ') || 'none'}`, ''];
    const body = ev.map((e, n) => `[${String(n + 1).padStart(5, '0')} ${e.ts.slice(5, 16)}] ${e.text}`);
    const text = [...head, ...body].join('\n');
    fs.writeFileSync(path.join(OUT, `${name}.txt`), text);
    index.push({ name, kb: Math.round(text.length / 1024), turns, events: ev.length, models: Object.keys(models).join(','), loads: (loads.get(sid) || []).length });
  }
}
index.sort((a, b) => b.kb - a.kb);
for (const r of index) console.log(`${String(r.kb).padStart(6)}K  events=${String(r.events).padStart(5)}  loads=${String(r.loads).padStart(3)}  ${r.models}  ${r.name}`);
console.log(`total ${index.reduce((a, r) => a + r.kb, 0)}K in ${index.length} sessions`);
