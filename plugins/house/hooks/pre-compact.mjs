#!/usr/bin/env node
// PreCompact hook: steer the compaction summary toward the wrap-up handoff's fields.
//
// Claude Code documents PreCompact stdout as instructions for the compaction
// summary (code.claude.com/docs/en/hooks), cut at 10,000 characters. The
// default summary keeps the gist and drops exact values, so this text asks it
// to keep what a handoff keeps: the fields in skills/wrap-up/SKILL.md, step 9.
// No matcher is set, so it fires for manual /compact and for auto-compact and
// idle compaction alike.
//
// It must never block or delay compaction: no decision field, no exit 2, no
// network, no transcript read, no file write. Bad or empty stdin still prints
// the fixed text and exits 0. Only the trigger's two documented values are
// named in the text; anything else is ignored rather than echoed.
import { readFileSync } from 'node:fs';

const INSTRUCTIONS = [
  'When you write the compaction summary, keep these verbatim and do not paraphrase them: exact file paths, IDs, SHAs, pull request and issue numbers, commands, and error text. Never keep a secret, token, or password verbatim; write [redacted] in its place.',
  'State the goal and the current state: what works, what is broken, and the exact error text of anything failing.',
  'Keep every finding the work established that a re-run would not cheaply reproduce, each with its source.',
  'Keep the approaches tried and rejected, and why each was rejected, so they are not repeated.',
  'Keep the decisions made, and where each is recorded.',
  'End with the one next step.',
  'Say in the summary that a compaction happened, so a later wrap-up checks the current state against the repo, the pull request and the tracker before trusting this summary, and carries the findings and rejected approaches forward from it.',
  'Where the user gave their own /compact instructions, those take precedence over these.',
].join('\n');

let trigger = '';
try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  if (input && (input.trigger === 'manual' || input.trigger === 'auto')) trigger = input.trigger;
} catch {
  // Bad or empty stdin: the fixed text still goes out.
}
process.stdout.write(INSTRUCTIONS + (trigger ? `\nThis compaction was triggered by: ${trigger}.` : '') + '\n');
process.exit(0);
