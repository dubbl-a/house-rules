// Aggregate reader findings: checklist by item, by model, by rule-in-context; others; corrections.
// Flags: --detail lists every missed or partly row; --by-model tallies orchestration, repo CLAUDE.md and path-scoped rules per model.
import fs from 'node:fs';
import path from 'node:path';
import { settings } from './lib.mjs';

const { out, flags } = settings(['out'], ['detail', 'by-model']);
const DIR = path.join(out, 'findings');
const DIG = path.join(out, 'digests');
if (!fs.existsSync(DIR)) {
  console.error(`No findings folder at ${DIR}: readers write their JSON Lines files there.`);
  process.exit(2);
}
const rows = []; const bad = [];
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.jsonl')).sort()) {
  for (const [i, l] of fs.readFileSync(path.join(DIR, f), 'utf8').split('\n').entries()) {
    if (!l.trim()) continue;
    try { rows.push({ ...JSON.parse(l), batch: f }); } catch { bad.push(`${f}:${i + 1}`); }
  }
}
const modelOf = (s) => {
  const base = s.replace(/\.part\d$/, '');
  for (const cand of [`${s}.txt`, `${base}.txt`, `../all/${base}.txt`]) {
    const p = path.join(DIG, cand);
    if (fs.existsSync(p)) { const m = fs.readFileSync(p, 'utf8').slice(0, 600).match(/models: (\{.*\})/); if (m) { const o = JSON.parse(m[1]); return Object.entries(o).filter(([k]) => k.startsWith('claude')).sort((a, b) => b[1] - a[1])[0][0].replace('claude-', '').replace(/-\d.*$/, ''); } }
  }
  return '?';
};
const checks = rows.filter((r) => r.kind === 'check');
const sessions = [...new Set(checks.map((r) => r.session))];
const V = ['followed', 'partly', 'missed', 'unclear', 'na'];
const tally = (rs) => Object.fromEntries(V.map((v) => [v, rs.filter((r) => r.verdict === v).length]));

if (flags.has('by-model')) {
  const grp = (id) => (id[0] === 'O' ? 'orchestration (always loaded)' : id === 'R1' ? 'repo CLAUDE.md (always loaded)' : 'path-scoped rules');
  const t = {};
  for (const r of checks.filter((r) => ['followed', 'partly', 'missed'].includes(r.verdict))) {
    for (const k of [`${grp(r.id)} | all`, `${grp(r.id)} | ${modelOf(r.session)}`, `TOTAL | ${modelOf(r.session)}`]) {
      t[k] ??= { followed: 0, partly: 0, missed: 0 };
      t[k][r.verdict]++;
    }
  }
  for (const [k, v] of Object.entries(t).sort()) {
    const n = v.followed + v.partly + v.missed;
    console.log(k.padEnd(48), `${v.followed}/${n} followed (${Math.round(100 * v.followed / n)}%), partly ${v.partly}, missed ${v.missed}`);
  }
  const ses = [...new Set(rows.map((r) => r.session.replace(/\.part\d$/, '')))];
  const byModel = {}; for (const s of ses) byModel[modelOf(s)] = (byModel[modelOf(s)] || 0) + 1;
  console.log('sessions', ses.length, JSON.stringify(byModel));
  const bym = {}; for (const r of rows.filter((r) => r.kind === 'correction')) { const m = modelOf(r.session); bym[m] = (bym[m] || 0) + 1; }
  console.log('corrections by model', JSON.stringify(bym));
  process.exit(0);
}

console.log(`batches: ${new Set(rows.map((r) => r.batch)).size}  sessions: ${sessions.length}  check rows: ${checks.length}  unparsed: ${bad.join(',') || 'none'}`);
const IDS = ['O1', 'O2', 'O3', 'O4', 'O5', 'O6', 'G1', 'G2', 'G3', 'G4', 'D1', 'D2', 'E1', 'E2', 'E3', 'S1', 'C1', 'R1'];
const fmt = (t) => { const app = t.followed + t.partly + t.missed; return `${String(t.followed).padStart(3)} ${String(t.partly).padStart(3)} ${String(t.missed).padStart(3)} ${String(t.unclear).padStart(3)} ${String(t.na).padStart(3)}  ${app ? Math.round(100 * t.followed / app) + '%' : '-'} of ${app}`; };
console.log('\nid   fol par mis unc  na  followed/applicable   | fable | opus');
for (const id of IDS) {
  const rs = checks.filter((r) => r.id === id);
  const by = (m) => { const t = tally(rs.filter((r) => modelOf(r.session) === m)); const app = t.followed + t.partly + t.missed; return `${t.followed}/${app}`; };
  console.log(`${id}  ${fmt(tally(rs))}  | ${by('fable')} | ${by('opus')}`);
}
const all = tally(checks); console.log(`ALL ${fmt(all)}`);
console.log('\nPath-scoped items (G,D,E,S,C) by whether the rule body was in context before the moment:');
const ps = checks.filter((r) => /^[GDESC]/.test(r.id) && ['followed', 'partly', 'missed'].includes(r.verdict));
for (const c of [...new Set(ps.map((r) => r.rule_in_context))]) { const t = tally(ps.filter((r) => r.rule_in_context === c)); console.log(`  ${String(c).padEnd(16)} followed ${t.followed}  partly ${t.partly}  missed ${t.missed}`); }
if (flags.has('detail')) {
  console.log('\n== MISSED / PARTLY checklist rows');
  for (const r of checks.filter((r) => r.verdict === 'missed' || r.verdict === 'partly')) console.log(`${r.id} ${r.verdict} [${modelOf(r.session)}] ${r.session} @${r.lines} (${r.rule_in_context}): ${r.evidence}`);
  console.log('\n== OTHER');
  for (const r of rows.filter((r) => r.kind === 'other')) console.log(`${r.verdict} [${modelOf(r.session)}] ${r.session} @${r.lines} ${r.rule_file} / ${r.rule} (${r.rule_in_context}; ${r.consequence}): ${r.evidence}`);
  console.log('\n== CORRECTIONS');
  for (const r of rows.filter((r) => r.kind === 'correction')) console.log(`[${modelOf(r.session)}] ${r.session} @${r.lines}: ${r.what} || covered_by: ${r.covered_by} (${r.rule_in_context})`);
}
const oth = rows.filter((r) => r.kind === 'other'); const cor = rows.filter((r) => r.kind === 'correction');
console.log(`\nother rows: ${oth.length} (missed ${oth.filter((r) => r.verdict === 'missed').length}, misapplied ${oth.filter((r) => r.verdict === 'misapplied').length})  corrections: ${cor.length} (covered by a rule: ${cor.filter((r) => r.covered_by && r.covered_by !== 'none').length})`);
