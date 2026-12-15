import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

for (const line of readFileSync('data/ideas.csv', 'utf8').trim().split('\n').slice(1)) {
  const [email, ...rest] = line.split(',');
  const out = JSON.parse(execFileSync('node', ['vendor/mailroom/cli.mjs', 'contacts', 'update', email, '--property', `idea=${rest.join(',')}`], { encoding: 'utf8' }));
  if (out.status !== 200) throw new Error(`${email}: ${out.error}`);
  console.log(`saved ${email}`);
}
