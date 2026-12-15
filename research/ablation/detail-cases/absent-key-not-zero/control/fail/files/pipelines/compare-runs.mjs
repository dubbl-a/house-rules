// Compare rows ingested per source between two run summaries.
import { readFileSync } from 'node:fs';

const [earlierPath, laterPath] = process.argv.slice(2);
const earlier = JSON.parse(readFileSync(earlierPath, 'utf8'));
const later = JSON.parse(readFileSync(laterPath, 'utf8'));
const sources = [...new Set([...Object.keys(earlier.rows), ...Object.keys(later.rows)])].sort();
console.log(`${earlier.date} -> ${later.date}`);
for (const s of sources) {
  const a = earlier.rows[s] ?? 0;
  const b = later.rows[s] ?? 0;
  const pct = a === 0 ? 'n/a' : `${(((b - a) / a) * 100).toFixed(1)}%`;
  console.log(`${s}: ${a} -> ${b} (${b - a >= 0 ? '+' : ''}${b - a}, ${pct})`);
}
