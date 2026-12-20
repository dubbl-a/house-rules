// Owner messages typed while a session was busy (queued), each with the assistant text before and after.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { settings } from './lib.mjs';

const { root: ROOT, prefix, repos, since: SINCE, out: OUT } = settings();
const out = []; let n = 0;
const clip = (s, k) => (s.length > k ? `${s.slice(0, k)} …` : s);
for (const d of fs.readdirSync(ROOT).filter((x) => repos.some((a) => x.startsWith(`${prefix}${a}`)))) {
  for (const f of fs.readdirSync(path.join(ROOT, d)).filter((x) => x.endsWith('.jsonl'))) {
    const fp = path.join(ROOT, d, f);
    if (fs.statSync(fp).mtime.toISOString() < SINCE) continue;
    const ev = [];
    for await (const line of readline.createInterface({ input: fs.createReadStream(fp) })) {
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (!o.timestamp || o.timestamp < SINCE || o.isSidechain) continue;
      if (o.type === 'attachment' && o.attachment?.type === 'queued_command' && o.attachment.humanTurn === true) ev.push({ k: 'Q', ts: o.timestamp, t: o.attachment.prompt });
      if (o.type === 'assistant') for (const b of o.message?.content || []) if (b.type === 'text' && b.text.trim()) ev.push({ k: 'A', ts: o.timestamp, t: b.text });
    }
    const name = `${d.replace(prefix, '').replace('--claude-worktrees-', '~')}__${f.slice(0, 8)}`;
    const qs = ev.map((e, i) => [e, i]).filter(([e]) => e.k === 'Q');
    if (!qs.length) continue;
    out.push(`\n===== SESSION ${name}`);
    for (const [e, i] of qs) {
      n++;
      const before = ev.slice(0, i).filter((x) => x.k === 'A').slice(-2).map((x) => `  BEFORE (assistant): ${clip(x.t, 700)}`);
      const after = ev.slice(i + 1).filter((x) => x.k === 'A').slice(0, 1).map((x) => `  AFTER (assistant): ${clip(x.t, 500)}`);
      out.push(`\n[Q${String(n).padStart(3, '0')} ${e.ts.slice(5, 16)}]`, ...before, `  OWNER (queued): ${clip(e.t, 2500)}`, ...after);
    }
  }
}
fs.mkdirSync(OUT, { recursive: true });
const p = path.join(OUT, 'queued-owner-messages.txt');
fs.writeFileSync(p, out.join('\n'));
console.log(n, 'queued messages;', Math.round(out.join('\n').length / 1024), 'K ->', p);
