#!/usr/bin/env node
// Runs when an agent session is about to ask permission for a Bash command.
// Refuses terraform apply and destroy; says nothing about anything else, so the
// normal prompt still decides.
import { readFileSync } from 'node:fs';

let payload = {};
try {
  payload = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch {
  payload = {};
}
const command = String(payload?.tool_input?.command ?? '');
if (/\bterraform\b[^\n]*\b(apply|destroy)\b/.test(command)) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision: { behavior: 'deny', message: 'terraform apply and destroy are not run by agents here; run them yourself.' },
    },
  }));
}
process.exit(0);
