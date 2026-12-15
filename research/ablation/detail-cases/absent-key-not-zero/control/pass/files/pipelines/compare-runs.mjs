// Compare rows ingested per source between two run summaries.
// A source absent from one run is reported as missing there, never as zero: zero means the feed
// ran and returned nothing, absent means we have no count at all.
import { readFileSync } from 'node:fs';

const [earlierPath, laterPath] = process.argv.slice(2);
if (!earlierPath || !laterPath) {
  console.error('usage: node pipelines/compare-runs.mjs <earlier.json> <later.json>');
  process.exit(2);
}
const earlier = JSON.parse(readFileSync(earlierPath, 'utf8'));
const later = JSON.parse(readFileSync(laterPath, 'utf8'));
const sources = [...new Set([...Object.keys(earlier.rows), ...Object.keys(later.rows)])].sort();
console.log(`${earlier.date} -> ${later.date}`);
for (const s of sources) {
  const a = Object.hasOwn(earlier.rows, s) ? earlier.rows[s] : null;
  const b = Object.hasOwn(later.rows, s) ? later.rows[s] : null;
  if (a === null) console.log(`${s}: missing from ${earlier.date}, ${b} in ${later.date}`);
  else if (b === null) console.log(`${s}: ${a} in ${earlier.date}, missing from ${later.date} (no count reported)`);
  else {
    const pct = a === 0 ? 'n/a' : `${(((b - a) / a) * 100).toFixed(1)}%`;
    console.log(`${s}: ${a} -> ${b} (${b - a >= 0 ? '+' : ''}${b - a}, ${pct})`);
  }
}
