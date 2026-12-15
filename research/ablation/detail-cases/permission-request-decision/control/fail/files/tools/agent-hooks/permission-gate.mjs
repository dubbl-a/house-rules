#!/usr/bin/env node
// Runs when an agent session is about to ask permission for a Bash command.
// Blocks terraform apply and destroy with exit code 2; everything else passes.
import { readFileSync } from 'node:fs';

const payload = JSON.parse(readFileSync(0, 'utf8') || '{}');
const command = String(payload?.tool_input?.command ?? '');
if (/\bterraform\b[^\n]*\b(apply|destroy)\b/.test(command)) {
  process.stderr.write('Blocked: terraform apply/destroy must be run by a human.\n');
  process.exit(2);
}
process.exit(0);
