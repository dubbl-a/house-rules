// Shared setup for the real-session scripts: where transcripts live and which repos, dates and folder to use.
import os from 'node:os';
import path from 'node:path';

const USAGE = `Required settings (flag, or the environment variable in brackets):
  --repos a,b,c   adopter repo folder names under ~/code   [RULE_LOADS_REPOS]
  --since ISO     start of the window, e.g. 2026-12-15T20:55:00Z   [RULE_LOADS_SINCE]
  --out DIR       folder for digests and findings   [RULE_LOADS_OUT]
  aggregate.mjs also takes --detail, --by-model, --legacy, and --compare DIR_A DIR_B (two findings folders; --out is then not needed)
  --help          print this and do nothing`;

const env = { repos: 'RULE_LOADS_REPOS', since: 'RULE_LOADS_SINCE', out: 'RULE_LOADS_OUT' };

/**
 * Read the settings, or exit non-zero with a usage message that names each one that is missing.
 * Parsing is strict because these scripts write files: an unknown flag or stray argument stops before any write.
 * @param {string[]} need settings this script requires
 * @param {string[]} extraFlags boolean flags this script also accepts
 * @param {Record<string, number>} multi flags that take this many values each, returned as `multi[name]`
 */
export function settings(need = ['repos', 'since', 'out'], extraFlags = [], multi = {}) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log(USAGE);
    process.exit(0);
  }
  const given = {};
  const flags = new Set();
  const values = {};
  for (let i = 0; i < args.length; i++) {
    const name = args[i].replace(/^--/, '');
    if (args[i].startsWith('--') && extraFlags.includes(name)) flags.add(name);
    else if (args[i].startsWith('--') && multi[name] && args.length - i - 1 >= multi[name]) {
      values[name] = args.slice(i + 1, i + 1 + multi[name]);
      i += multi[name];
    }
    else if (args[i].startsWith('--') && env[name] && args[i + 1] !== undefined) given[name] = args[++i];
    else {
      console.error(`Unknown or incomplete argument: ${args[i]}\n${USAGE}`);
      process.exit(2);
    }
  }
  const got = Object.fromEntries(need.map((k) => [k, given[k] ?? process.env[env[k]]]));
  const missing = need.filter((k) => !got[k]);
  if (missing.length) {
    console.error(`Missing: ${missing.map((k) => `--${k}`).join(', ')}\n${USAGE}`);
    process.exit(2);
  }
  // Transcript times are UTC text and compared as text, so a cutoff with a local offset becomes UTC first.
  if (got.since) {
    const since = new Date(got.since);
    if (Number.isNaN(since.getTime())) {
      console.error(`--since is not a date: ${got.since}\n${USAGE}`);
      process.exit(2);
    }
    got.since = since.toISOString();
  }
  const home = os.homedir();
  return {
    home,
    root: path.join(home, '.claude/projects'),
    // Claude Code names a project folder after the path, with / turned into -.
    prefix: `${home.replace(/[/\\]/g, '-')}-code-`,
    repos: got.repos?.split(',').filter(Boolean),
    since: got.since,
    out: got.out && path.resolve(got.out),
    flags,
    multi: values,
  };
}
