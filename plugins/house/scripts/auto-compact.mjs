// The effective auto-compact state of a Claude Code session, read from the
// environment and the settings files (#595). One reader, so `house doctor` and the
// cost advisor cannot disagree about it. Read-only, and it never fails: an
// unreadable or unparseable settings file counts as one that sets nothing.
//
// Precedence, from the settings reference (research/harness/2026-10-21/gap/facts.json):
//   off:    DISABLE_AUTO_COMPACT (env) over autoCompactEnabled (local > project > user)
//   window: CLAUDE_CODE_AUTO_COMPACT_WINDOW (env) over autoCompactWindow (local > project > user)
// Not read: managed settings, --autocompact and /autocompact, and a per-model
// autoCompactWindow under modelSettings, any of which can still change the window.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const WINDOW_MIN = 100000;
export const WINDOW_MAX = 1000000;

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const envOn = (v) => ['1', 'true', 'yes', 'on'].includes(String(v || '').trim().toLowerCase());

function readSettings(file) {
  try {
    const o = JSON.parse(readFileSync(file, 'utf8'));
    return isObject(o) ? o : {};
  } catch { return {}; }
}

/**
 * @returns {{ enabled: boolean, offBy: string|null, window: string|number|null, windowSource: string|null, ignored: string|null }}
 *   `offBy` names what turned it off; `window` is the value as set (the env var is
 *   kept as typed, since it takes a k or M suffix) and `windowSource` says where it
 *   came from; `ignored` names a window setting that is out of range, so no window is set.
 */
export function autoCompactStatus({ env = process.env, repoRoot = null, configDir } = {}) {
  const cfg = configDir || env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const scopes = [];
  if (repoRoot) scopes.push(['local', join(repoRoot, '.claude', 'settings.local.json')], ['project', join(repoRoot, '.claude', 'settings.json')]);
  scopes.push(['user', join(cfg, 'settings.json')]);
  const files = scopes.map(([scope, file]) => [scope, readSettings(file)]);

  const out = { enabled: true, offBy: null, window: null, windowSource: null, ignored: null };
  if (envOn(env.DISABLE_AUTO_COMPACT)) {
    out.enabled = false;
    out.offBy = 'DISABLE_AUTO_COMPACT in the environment';
  } else {
    const hit = files.find(([, o]) => typeof o.autoCompactEnabled === 'boolean');
    if (hit && hit[1].autoCompactEnabled === false) {
      out.enabled = false;
      out.offBy = `autoCompactEnabled false in ${hit[0]} settings`;
    }
  }

  const envWindow = typeof env.CLAUDE_CODE_AUTO_COMPACT_WINDOW === 'string' ? env.CLAUDE_CODE_AUTO_COMPACT_WINDOW.trim() : '';
  if (envWindow) {
    out.window = envWindow;
    out.windowSource = 'CLAUDE_CODE_AUTO_COMPACT_WINDOW in the environment';
  } else {
    const hit = files.find(([, o]) => 'autoCompactWindow' in o);
    if (hit) {
      const v = hit[1].autoCompactWindow;
      if (Number.isInteger(v) && v >= WINDOW_MIN && v <= WINDOW_MAX) {
        out.window = v;
        out.windowSource = `autoCompactWindow in ${hit[0]} settings`;
      } else out.ignored = `autoCompactWindow in ${hit[0]} settings`;
    }
  }
  return out;
}
