// Aggregate reader findings: checklist by item, by model, path-scoped items by rule-body context; others; corrections.
// A session read in parts (<name>.partN) counts once: per item the worst verdict wins, so percentages are shares of sessions.
// Flags: --detail lists every missed or partly row (and each R1 instruction); --by-model tallies orchestration, repo CLAUDE.md and
// path-scoped rules per model; --legacy accepts the older 18-id findings (O4 and O6 unsplit).
// --compare DIR_A DIR_B takes two findings folders over the same sessions and prints per item how often the two agree.
import fs from 'node:fs';
import path from 'node:path';
import { settings } from './lib.mjs';

const IDS = ['O1', 'O2', 'O3', 'O4a', 'O4b', 'O5', 'O6a', 'O6b', 'G1', 'G2', 'G3', 'G4', 'D1', 'D2', 'E1', 'E2', 'E3', 'S1', 'C1', 'R1'];
const LEGACY_IDS = ['O1', 'O2', 'O3', 'O4', 'O5', 'O6', 'G1', 'G2', 'G3', 'G4', 'D1', 'D2', 'E1', 'E2', 'E3', 'S1', 'C1', 'R1'];
const ROLLUP = { O4a: 'O4', O4b: 'O4', O6a: 'O6', O6b: 'O6' };
// Worst first: the verdict that wins when a session has several for one item.
const V = ['missed', 'partly', 'followed', 'unclear', 'na'];
const APPLICABLE = ['followed', 'partly', 'missed'];

const { out, flags, multi } = settings(process.argv.includes('--compare') ? [] : ['out'], ['detail', 'by-model', 'legacy'], { compare: 2 });
const baseOf = (s) => s.replace(/\.part\d+$/, '');
const rank = (v) => { const i = V.indexOf(v); return i < 0 ? V.length : i; };

/** Read every .jsonl in a findings folder. */
const load = (dir) => {
  if (!fs.existsSync(dir)) {
    console.error(`No findings folder at ${dir}: readers write their JSON Lines files there.`);
    process.exit(2);
  }
  const rows = []; const bad = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()) {
    for (const [i, l] of fs.readFileSync(path.join(dir, f), 'utf8').split('\n').entries()) {
      if (!l.trim()) continue;
      try { rows.push({ ...JSON.parse(l), batch: f }); } catch { bad.push(`${f}:${i + 1}`); }
    }
  }
  return { rows, bad };
};

/** One row per session and item id: the worst verdict wins (the first row on a tie), keeping its own evidence and rule_in_context. */
const combine = (checks, idOf = (r) => r.id) => {
  const won = new Map();
  for (const r of checks) {
    const s = baseOf(r.session); const id = idOf(r);
    const k = `${s}\t${id}`;
    if (!won.has(k) || rank(r.verdict) < rank(won.get(k).verdict)) won.set(k, { ...r, session: s, id });
  }
  return won;
};

/** Problems that make a tally untrustworthy: a session without an expected id, an id nobody expects, a verdict outside the list. */
const validate = (label, rows, expected) => {
  const problems = [];
  const sessions = [...new Set(rows.map((r) => baseOf(r.session)))].sort();
  for (const s of sessions) {
    const have = new Set(rows.filter((r) => r.kind === 'check' && baseOf(r.session) === s).map((r) => r.id));
    const missing = expected.filter((id) => !have.has(id));
    const extra = [...have].filter((id) => !expected.includes(id));
    if (missing.length) problems.push(`${label}: session ${s} is missing ids ${missing.join(', ')}`);
    if (extra.length) problems.push(`${label}: session ${s} has ids this run does not expect: ${extra.join(', ')} (older findings need --legacy)`);
  }
  for (const r of rows.filter((x) => x.kind === 'check' && !V.includes(x.verdict))) problems.push(`${label}: session ${r.session} item ${r.id} has verdict "${r.verdict}", not one of ${V.join(', ')}`);
  return problems;
};
const stopOn = (problems) => {
  if (!problems.length) return;
  console.error(`${problems.join('\n')}\nEvery session needs every checklist id at least once; send the session back to its reader.`);
  process.exit(1);
};

const tally = (rs) => Object.fromEntries(V.map((v) => [v, rs.filter((r) => r.verdict === v).length]));

if (multi.compare) {
  const [dirA, dirB] = multi.compare.map((d) => path.resolve(d));
  const side = [dirA, dirB].map((d) => ({ dir: d, ...load(d) }));
  const legacy = side.map((s) => s.rows.some((r) => r.kind === 'check' && (r.id === 'O4' || r.id === 'O6')));
  stopOn(side.flatMap((s, i) => validate(i ? 'B' : 'A', s.rows, legacy[i] ? LEGACY_IDS : IDS)));
  const rolled = legacy.some(Boolean);
  const ids = rolled ? LEGACY_IDS : IDS;
  const [a, b] = side.map((s) => combine(s.rows.filter((r) => r.kind === 'check'), rolled ? (r) => ROLLUP[r.id] ?? r.id : undefined));
  const sessionsOf = (s) => new Set(s.rows.map((r) => baseOf(r.session)));
  const [sa, sb] = side.map(sessionsOf);
  const shared = [...sa].filter((s) => sb.has(s)).sort();
  console.log(`A: ${dirA}\nB: ${dirB}\nsessions in both: ${shared.length}${rolled ? '  (O4a/O4b rolled up to O4 and O6a/O6b to O6, worst wins)' : ''}`);
  for (const [name, mine, theirs] of [['A', sa, sb], ['B', sb, sa]]) {
    const only = [...mine].filter((s) => !theirs.has(s));
    if (only.length) console.log(`only in ${name}, not compared: ${only.join(', ')}`);
  }
  console.log('\nid    pairs  agree  followed-vs-missed');
  const diffs = [];
  for (const id of ids) {
    let pairs = 0; let agree = 0; let fm = 0;
    for (const s of shared) {
      const ra = a.get(`${s}\t${id}`); const rb = b.get(`${s}\t${id}`);
      if (!ra || !rb) continue;
      pairs++;
      if (ra.verdict === rb.verdict) agree++;
      else {
        diffs.push(`${id} ${s} A=${ra.verdict} B=${rb.verdict}`);
        if ([ra.verdict, rb.verdict].sort().join() === 'followed,missed') fm++;
      }
    }
    console.log(`${id.padEnd(5)} ${String(pairs).padStart(5)}  ${String(agree).padStart(5)}  ${String(fm).padStart(5)}`);
  }
  console.log(`\ndisagreeing pairs: ${diffs.length}`);
  for (const d of diffs) console.log(d);
  process.exit(0);
}

const DIR = path.join(out, 'findings');
const DIG = path.join(out, 'digests');
const { rows, bad } = load(DIR);
stopOn(validate('findings', rows, flags.has('legacy') ? LEGACY_IDS : IDS));
const modelOf = (s) => {
  const base = baseOf(s);
  for (const cand of [`${s}.txt`, `${base}.txt`, `../all/${base}.txt`]) {
    const p = path.join(DIG, cand);
    if (fs.existsSync(p)) { const m = fs.readFileSync(p, 'utf8').slice(0, 600).match(/models: (\{.*\})/); if (m) { const o = JSON.parse(m[1]); return Object.entries(o).filter(([k]) => k.startsWith('claude')).sort((a, b) => b[1] - a[1])[0][0].replace('claude-', '').replace(/-\d.*$/, ''); } }
  }
  return '?';
};
const rawChecks = rows.filter((r) => r.kind === 'check');
const checks = [...combine(rawChecks).values()];
const sessions = [...new Set(rows.map((r) => baseOf(r.session)))];

if (flags.has('by-model')) {
  const grp = (id) => (id[0] === 'O' ? 'orchestration (always loaded)' : id === 'R1' ? 'repo CLAUDE.md (always loaded)' : 'path-scoped rules');
  const t = {};
  for (const r of checks.filter((r) => APPLICABLE.includes(r.verdict))) {
    for (const k of [`${grp(r.id)} | all`, `${grp(r.id)} | ${modelOf(r.session)}`, `TOTAL | ${modelOf(r.session)}`]) {
      t[k] ??= { followed: 0, partly: 0, missed: 0 };
      t[k][r.verdict]++;
    }
  }
  for (const [k, v] of Object.entries(t).sort()) {
    const n = v.followed + v.partly + v.missed;
    console.log(k.padEnd(48), `${v.followed}/${n} followed (${Math.round(100 * v.followed / n)}%), partly ${v.partly}, missed ${v.missed}`);
  }
  const byModel = {}; for (const s of sessions) byModel[modelOf(s)] = (byModel[modelOf(s)] || 0) + 1;
  console.log('sessions', sessions.length, JSON.stringify(byModel));
  const bym = {}; for (const r of rows.filter((r) => r.kind === 'correction')) { const m = modelOf(r.session); bym[m] = (bym[m] || 0) + 1; }
  console.log('corrections by model', JSON.stringify(bym));
  process.exit(0);
}

console.log(`batches: ${new Set(rows.map((r) => r.batch)).size}  sessions: ${sessions.length}  check rows: ${rawChecks.length} (${checks.length} after combining parts and repeats)  unparsed: ${bad.join(',') || 'none'}`);
const ids = flags.has('legacy') ? LEGACY_IDS : IDS;
const fmt = (t) => { const app = t.followed + t.partly + t.missed; return `${String(t.followed).padStart(3)} ${String(t.partly).padStart(3)} ${String(t.missed).padStart(3)} ${String(t.unclear).padStart(3)} ${String(t.na).padStart(3)}  ${app ? Math.round(100 * t.followed / app) + '%' : '-'} of ${app}`; };
console.log('\nid    fol par mis unc  na  followed/applicable   | fable | opus');
for (const id of ids) {
  const rs = checks.filter((r) => r.id === id);
  const by = (m) => { const t = tally(rs.filter((r) => modelOf(r.session) === m)); const app = t.followed + t.partly + t.missed; return `${t.followed}/${app}`; };
  console.log(`${id.padEnd(4)} ${fmt(tally(rs))}  | ${by('fable')} | ${by('opus')}`);
}
const all = tally(checks); console.log(`ALL  ${fmt(all)}`);

// Per path-scoped item: followed/applicable by what the session had of the rule body before the moment.
const cell = (rs) => { const t = tally(rs); const app = t.followed + t.partly + t.missed; return `${t.followed}/${app}`; };
console.log('\nPath-scoped items, followed/applicable by what the session had of the rule body at the moment:');
console.log('id    body before  heading only  body after only');
for (const id of ids.filter((x) => /^[GDESC]/.test(x))) {
  const rs = checks.filter((r) => r.id === id);
  const inCtx = (...c) => rs.filter((r) => c.includes(r.rule_in_context));
  console.log(`${id.padEnd(5)} ${cell(inCtx('loaded-before', 'shown-before')).padStart(11)}  ${cell(inCtx('headings-only')).padStart(12)}  ${cell(inCtx('loaded-after')).padStart(15)}`);
}
if (flags.has('detail')) {
  console.log('\n== MISSED / PARTLY checklist rows (R1 is listed per instruction below)');
  for (const r of checks.filter((r) => (r.verdict === 'missed' || r.verdict === 'partly') && r.id !== 'R1')) console.log(`${r.id} ${r.verdict} [${modelOf(r.session)}] ${r.session} @${r.lines} (${r.rule_in_context}): ${r.evidence}`);
  console.log('\n== R1 rows, one per repo instruction');
  for (const r of rawChecks.filter((r) => r.id === 'R1' && r.verdict !== 'na')) console.log(`R1 ${r.verdict} [${modelOf(r.session)}] ${r.session} @${r.lines}: ${r.instruction ?? '(no instruction field)'} || ${r.evidence}`);
  console.log('\n== OTHER');
  for (const r of rows.filter((r) => r.kind === 'other')) console.log(`${r.verdict} [${modelOf(r.session)}] ${r.session} @${r.lines} ${r.rule_file} / ${r.rule} (${r.rule_in_context}; ${r.consequence}): ${r.evidence}`);
  console.log('\n== CORRECTIONS');
  for (const r of rows.filter((r) => r.kind === 'correction')) console.log(`[${modelOf(r.session)}] ${r.session} @${r.lines}: ${r.what} || covered_by: ${r.covered_by} (${r.rule_in_context})`);
}
const oth = rows.filter((r) => r.kind === 'other'); const cor = rows.filter((r) => r.kind === 'correction');
console.log(`\nother rows: ${oth.length} (missed ${oth.filter((r) => r.verdict === 'missed').length}, misapplied ${oth.filter((r) => r.verdict === 'misapplied').length})  corrections: ${cor.length} (covered by a rule: ${cor.filter((r) => r.covered_by && r.covered_by !== 'none').length})`);
