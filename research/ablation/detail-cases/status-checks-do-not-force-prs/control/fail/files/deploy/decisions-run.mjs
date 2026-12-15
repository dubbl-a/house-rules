// Prints the guard's decision for each saved protection response.
import { readdirSync, readFileSync } from 'node:fs';
import { mergedPrCheck } from './guard.mjs';

for (const f of readdirSync('deploy/fixtures').filter((n) => n.startsWith('protection-')).sort()) {
  console.log(`${f}: ${mergedPrCheck(JSON.parse(readFileSync(`deploy/fixtures/${f}`, 'utf8')))}`);
}
