// Inventory of adopter main-session transcripts since a date.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { settings } from './lib.mjs';

const { root: ROOT, prefix, repos: ADOPTERS, since: SINCE } = settings(['repos', 'since']);
const dirs = fs.readdirSync(ROOT).filter((d) => ADOPTERS.some((a) => d.startsWith(`${prefix}${a}`)));
const rows = [];
for (const d of dirs) {
  const dir = path.join(ROOT, d);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
    const fp = path.join(dir, f);
    if (fs.statSync(fp).mtime.toISOString() < SINCE) continue;
    const r = { dir: d.replace(prefix, ''), id: f.slice(0, 8), kb: Math.round(fs.statSync(fp).size / 1024), first: '', last: '', models: {}, tools: {}, turns: 0, ver: new Set(), users: 0 };
    const rl = readline.createInterface({ input: fs.createReadStream(fp) });
    for await (const line of rl) {
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (!o.timestamp || o.timestamp < SINCE) continue;
      if (!r.first) r.first = o.timestamp; r.last = o.timestamp;
      if (o.version) r.ver.add(o.version);
      if (o.type === 'user' && typeof o.message?.content === 'string' && !o.isMeta) r.users++;
      if (o.type !== 'assistant') continue;
      r.turns++;
      const m = o.message?.model; if (m) r.models[m] = (r.models[m] || 0) + 1;
      for (const b of o.message?.content || []) if (b.type === 'tool_use') r.tools[b.name] = (r.tools[b.name] || 0) + 1;
    }
    if (!r.first) continue;
    const subdir = path.join(dir, f.replace('.jsonl', ''), 'subagents');
    r.subs = fs.existsSync(subdir) ? fs.readdirSync(subdir).filter((x) => x.endsWith('.jsonl')).length : 0;
    rows.push(r);
  }
}
rows.sort((a, b) => a.first.localeCompare(b.first));
for (const r of rows) {
  const t = r.tools;
  console.log([r.dir, r.id, r.first.slice(5, 16), r.last.slice(5, 16), `${r.kb}K`, `turns=${r.turns}`, `prompts=${r.users}`,
    Object.entries(r.models).map(([k, v]) => `${k.replace('claude-', '')}:${v}`).join(','),
    `E=${(t.Edit || 0) + (t.Write || 0) + (t.MultiEdit || 0)} B=${t.Bash || 0} A=${(t.Agent || 0) + (t.Task || 0)} W=${t.Workflow || 0} S=${t.Skill || 0}`, `subs=${r.subs}`, [...r.ver].join('/')].join('\t'));
}
console.log(`\n${rows.length} sessions`);
