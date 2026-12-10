// The effective auto-compact state of a Claude Code session, read from the
// environment and the settings files (#595). One reader, so `house doctor` and the
// cost advisor cannot disagree about it. Read-only, and it never fails: an
// unreadable or unparseable settings file counts as one that sets nothing.
//
// Precedence, from the settings reference (research/harness/2026-10-21/gap/facts.json):
//   off:    DISABLE_AUTO_COMPACT over autoCompactEnabled (local > project > user)
//   window: CLAUDE_CODE_AUTO_COMPACT_WINDOW over a modelSettings.<model>.autoCompactWindow
//           over the top-level autoCompactWindow (local > project > user)
// The environment variables come from the process environment, and failing that from
// the `env` block of the settings files, local > project > user.
// Not read: managed settings, --autocompact and /autocompact, and which model is
// running, so a per-model window is reported as set but never resolved to a number.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const WINDOW_MIN = 100000;
export const WINDOW_MAX = 1000000;
// The `auto` window Claude Code 2.1.334 gives most current 1M models when none is set
// (code.claude.com/docs/en/model-config, fetched 2026-12-02). A set window replaces it.
export const AUTO_1M_WINDOW = 400000;

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const envOn = (v) => ['1', 'true', 'yes', 'on'].includes(String(v || '').trim().toLowerCase());

function readSettings(file) {
  try {
    const o = JSON.parse(readFileSync(file, 'utf8'));
    return isObject(o) ? o : {};
  } catch { return {}; }
}

// A window as the env var takes it: a bare number is tokens (so "200" is 200 tokens, not
// 200k), and a k or M suffix scales it. Returns tokens, or null when it is not a size.
function envWindowTokens(text) {
  const m = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec(text);
  if (!m) return null;
  return Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1);
}

/**
 * @param {{ env?: NodeJS.ProcessEnv, repoRoot?: string | null, configDir?: string }} [opts]
 * @returns {{ enabled: boolean, offBy: string|null, window: string|number|null, windowSource: string|null,
 *   tokens: number|null, perModel: string|null, pctOverride: { value: string, source: string }|null, ignored: string|null }}
 *   `offBy` names what turned it off; `window` is the value as set (the env var is kept as
 *   typed), `tokens` is that window in tokens, and `windowSource` says where it came from; `perModel` names the settings scope
 *   holding a modelSettings window (window stays null: no model is resolved); `pctOverride`
 *   is a valid CLAUDE_AUTOCOMPACT_PCT_OVERRIDE, which lowers the trigger; `ignored` names a
 *   window that is not a size from 100000 to 1000000 tokens, so no window is set.
 */
export function autoCompactStatus({ env = process.env, repoRoot = null, configDir } = {}) {
  const cfg = configDir || env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const scopes = [];
  if (repoRoot) scopes.push(['local', join(repoRoot, '.claude', 'settings.local.json')], ['project', join(repoRoot, '.claude', 'settings.json')]);
  scopes.push(['user', join(cfg, 'settings.json')]);
  const files = scopes.map(([scope, file]) => [scope, readSettings(file)]);

  // The process environment first, then the settings env blocks. Empty counts as unset.
  const envVar = (name) => {
    const own = typeof env[name] === 'string' ? env[name].trim() : '';
    if (own) return { value: own, source: 'in the environment' };
    for (const [scope, o] of files) {
      const v = isObject(o.env) ? o.env[name] : undefined;
      if ((typeof v === 'string' || typeof v === 'number') && String(v).trim()) return { value: String(v).trim(), source: `from env in ${scope} settings` };
    }
    return null;
  };

  const out = { enabled: true, offBy: null, window: null, tokens: null, windowSource: null, perModel: null, pctOverride: null, ignored: null };
  const disable = envVar('DISABLE_AUTO_COMPACT');
  if (disable && envOn(disable.value)) {
    out.enabled = false;
    out.offBy = `DISABLE_AUTO_COMPACT ${disable.source}`;
  } else {
    const hit = files.find(([, o]) => typeof o.autoCompactEnabled === 'boolean');
    if (hit && hit[1].autoCompactEnabled === false) {
      out.enabled = false;
      out.offBy = `autoCompactEnabled false in ${hit[0]} settings`;
    }
  }

  const pct = envVar('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE');
  // 100 is the full window, so it lowers nothing (the override can only lower).
  if (pct && /^\d+$/.test(pct.value) && Number(pct.value) >= 1 && Number(pct.value) < 100) out.pctOverride = { value: pct.value, source: pct.source };

  const sizeOk = (n) => n >= WINDOW_MIN && n <= WINDOW_MAX;
  const window = envVar('CLAUDE_CODE_AUTO_COMPACT_WINDOW');
  const tokens = window ? envWindowTokens(window.value) : null;
  if (window && tokens !== null && sizeOk(tokens)) {
    out.window = window.value;
    out.tokens = tokens;
    out.windowSource = `CLAUDE_CODE_AUTO_COMPACT_WINDOW ${window.source}`;
    return out;
  }
  if (window) out.ignored = `CLAUDE_CODE_AUTO_COMPACT_WINDOW=${window.value} ${window.source}`;

  // Any modelSettings autoCompactWindow, whatever its value ("auto" is the model's default),
  // beats a top-level window for that model, and the running model is not resolved here. So the
  // window is unknown: report that, never a number that may be false for the model in use.
  const perModel = files.find(([, o]) => isObject(o.modelSettings) && Object.values(o.modelSettings).some((m) => isObject(m) && 'autoCompactWindow' in m));
  if (perModel) {
    out.perModel = `${perModel[0]} settings`;
    out.ignored = null;
    return out;
  }
  const hit = files.find(([, o]) => 'autoCompactWindow' in o);
  if (hit) {
    const v = hit[1].autoCompactWindow;
    if (Number.isInteger(v) && sizeOk(v)) {
      out.window = v;
      out.tokens = v;
      out.windowSource = `autoCompactWindow in ${hit[0]} settings`;
      out.ignored = null;
    } else if (!out.ignored) out.ignored = `autoCompactWindow in ${hit[0]} settings`;
  }
  return out;
}
