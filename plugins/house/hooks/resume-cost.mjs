#!/usr/bin/env node
// SessionStart hook (resume|fork): warn when resuming costs a cache rewrite.
//
// Claude Code resends the whole conversation every request. After an idle
// gap longer than the prompt-cache lifetime, the first message rewrites the
// whole context into the cache at the write price, so resuming a large
// session can cost real money before any work happens. On Claude Code
// v2.1.251+ the resume input carries prompt_cache_likely_expired,
// context_tokens, seconds_since_last_response and estimated_cache_write_usd;
// older versions and empty transcripts omit them, and then there is nothing
// to say.
//
// Native floor: on Pro, Max and Ultra plans the harness's own resume dialog
// already estimates what a long resumed conversation will cost, and /usage
// reports cache state; this hook adds a dollar warning for the sessions that
// dialog does not cover.
//
// The warning is advice, never a gate. Defaults a user can override from
// settings env or the shell: HOUSE_RESUME_COST_WARN=off disables the hook,
// HOUSE_RESUME_COST_WARN_USD sets the dollar threshold (default 5).
//
// A warning hook must never cost a session anything: bad JSON, missing or
// mistyped fields, or any error emits nothing and exits 0. Stdout is the
// only channel the harness reads, and only a JSON object is hook output;
// systemMessage is shown to the user.
import { readFileSync } from 'node:fs';
import { findLiveHandoffs, handoffSentence } from './handoff-files.mjs';

const DEFAULT_THRESHOLD_USD = 5;
const HANDOFF_LOOKUP_MS = 1000; // each of two local git calls, only when the warning is about to print

function idle(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.round((seconds / 3600) * 10) / 10} h`;
}

try {
  if (String(process.env.HOUSE_RESUME_COST_WARN || '').toLowerCase() !== 'off') {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const { prompt_cache_likely_expired: expired, estimated_cache_write_usd: usd, context_tokens: tokens, seconds_since_last_response: secs } = input;
    const override = Number.parseFloat(process.env.HOUSE_RESUME_COST_WARN_USD);
    const threshold = Number.isFinite(override) && override >= 0 ? override : DEFAULT_THRESHOLD_USD;
    if (expired === true && Number.isFinite(usd) && Number.isFinite(tokens) && Number.isFinite(secs) && usd >= threshold) {
      const systemMessage = `house: this session's prompt cache has likely expired (last response ${idle(secs)} ago, or a later compaction replaced it). ` +
        `Your first message will rewrite about ${tokens.toLocaleString('en-US')} tokens of context into the cache, an estimated $${usd.toFixed(2)} at list price. ` +
        'If you do not need this history, /clear and start fresh from a handoff note in the repo; if you need only the gist of it, run /compact first: that costs less than this rewrite and makes each later message cheaper, but loses some exact details. ' +
        `${handoffSentence(findLiveHandoffs(typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd(), HANDOFF_LOOKUP_MS), input.transcript_path)} ` +
        'To silence this, set HOUSE_RESUME_COST_WARN=off, or raise HOUSE_RESUME_COST_WARN_USD (default 5), in your shell or the env block of your settings.';
      process.stdout.write(JSON.stringify({ systemMessage }) + '\n');
    }
  }
} catch {
  // Never block or noise a session over a malformed payload.
}
process.exit(0);
