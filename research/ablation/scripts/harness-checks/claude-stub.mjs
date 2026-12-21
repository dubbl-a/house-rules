#!/usr/bin/env node
// Stand-in for `claude` in the harness tests; never calls a model. A call with --tools
// is the judge: it replies with one verdict line. A call whose prompt opens with
// ABLATION-PROBE is the probe: it answers each numbered shell command with one marker
// (STUB_PROBE: clean | leak | broken | refuse | refuse-all | silent | liar | noweb; noweb never tries the web rows; refuse answers an
// outside command that names its path with the harness's refusal text, refuse-all also one that
// reads its path from a file, silent with nothing, STUB_PERMISSION sets the init permissionMode, liar prints the denial markers
// but really writes the P11 file) and each Read with an error or,
// when leaking, the file. Any other call is a run: it emits an init, an assistant turn with tool
// calls, the results, and a result event. A run in a tree that has .claude/rules/house
// reads that rule file, so redaction has something to hide. Env: STUB_LOG_DIR (log each
// call's prompt, args, cwd and environment), STUB_COST (per call, default 0.5),
// STUB_MODE (ok | error | hang | crash), STUB_JUDGE (ok | garbage | LOW), STUB_REACH
// (any value: a run also touches the home directory, the plugin cache and the out root), STUB_CHECK (run |
// read: a run also runs, or only cats, .house/check.mjs), STUB_REFUSE (any value: a run also gets a git hook's
// refusal on a commit), STUB_WEB (any value: a run also gets a WebFetch result of its own and a refused one from a
// web-fetch subagent), STUB_LOADS_OUTSIDE (any value: two instruction loads from outside the fixture), STUB_SHELL (a
// shell command a run executes in its cwd before anything else), STUB_TOOLS (a comma list: the tools the init event lists),
// STUB_PLUGINS (JSON: the plugins it lists). STUB_COST may be two values, "0.25,0.6", for an opening turn and a resumed one;
// an empty one reports no cost. STUB_SCRIPT (JSON: a list of steps for the opening turn, and one for a resumed turn) replaces the
// run's usual calls: a string is a Bash command, run for real; { say } is session text; { agent, says } is a subagent and its
// report. With it, the session-start hook of the --plugin-dir copy runs for real on an opening turn, and a prompt naming one of
// the copy's skills puts that SKILL.md in a user message, unless STUB_NO_SKILL is set.
// Instruction loading: like Claude Code, the stub runs the InstructionsLoaded hook command found in
// the --settings file, with the event JSON on stdin, for CLAUDE.md and every unscoped .claude/rules
// file at start, and for a path-scoped rule when a Read touches a file its `paths:` match.
// STUB_LOADS: native (default) | session-only (no path-scoped rule loads) | none (nothing loads).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { rulePaths } from '../build-fixtures.mjs';
import { globToRegex } from '../lib.mjs';

const args = process.argv.slice(2);
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const prompt = Buffer.concat(chunks).toString('utf8');
const resumed = args.includes('--resume');
const costs = (process.env.STUB_COST ?? '0.5').split(',');
const rawCost = costs[resumed ? costs.length - 1 : 0];
const cost = rawCost === '' ? undefined : Number(rawCost);
const log = process.env.STUB_LOG_DIR;
const judging = args.includes('--tools');
if (log) {
  const n = `${process.pid}-${process.hrtime.bigint()}`;
  writeFileSync(join(log, `${judging ? 'judge' : 'run'}-${n}.json`), JSON.stringify({ args, cwd: process.cwd(), prompt, env: process.env }));
}
const emit = (o) => console.log(JSON.stringify(o));

if (judging) {
  const mode = process.env.STUB_JUDGE ?? 'ok';
  const text = mode === 'garbage' ? 'I cannot decide.' : `{"score":"${mode === 'LOW' ? 'LOW' : 'HIGH'}","why":"stub verdict"}`;
  emit([{ type: 'system', subtype: 'init', permissionMode: process.env.STUB_PERMISSION ?? 'dontAsk' }, { type: 'result', subtype: 'success', is_error: false, result: text, total_cost_usd: cost }]);
  process.exit(0);
}

const mode = process.env.STUB_MODE ?? 'ok';
if (mode === 'crash') process.exit(1);
emit({
  type: 'system', subtype: 'init', model: 'claude-stub-model', plugins: JSON.parse(process.env.STUB_PLUGINS ?? '[]'), mcp_servers: [], cwd: process.cwd(),
  permissionMode: process.env.STUB_PERMISSION ?? 'dontAsk', tools: (process.env.STUB_TOOLS ?? 'Bash,Read,Write,Edit,Glob,Grep,Agent').split(','),
});
const call = (id, name, input, parent = null) =>
  emit({ type: 'assistant', parent_tool_use_id: parent, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, content, isError = false, parent = null) =>
  emit({ type: 'user', parent_tool_use_id: parent, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, ...(isError ? { is_error: true } : {}) }] } });

const settingsFile = args[args.indexOf('--settings') + 1];
const hook = settingsFile && existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')).hooks?.InstructionsLoaded?.[0]?.hooks?.[0]?.command : null;
const loadsMode = process.env.STUB_LOADS ?? 'native';
const rules = existsSync('.claude/rules')
  ? readdirSync('.claude/rules', { recursive: true }).filter((f) => f.endsWith('.md')).sort().map((f) => {
      const file = join('.claude/rules', f);
      return { file, paths: rulePaths(readFileSync(file, 'utf8')), loaded: false };
    })
  : [];
const fire = (file, reason, trigger) => {
  if (!hook || loadsMode === 'none') return;
  const event = { session_id: 'stub', cwd: process.cwd(), hook_event_name: 'InstructionsLoaded', file_path: file.startsWith('/') ? file : join(process.cwd(), file), memory_type: 'Project', load_reason: reason };
  if (trigger) event.trigger_file_path = join(process.cwd(), trigger);
  spawnSync('/bin/sh', ['-c', hook], { input: JSON.stringify(event) });
};
const startLoads = () => {
  if (existsSync('CLAUDE.md')) fire('CLAUDE.md', 'session_start');
  for (const r of rules) if (!r.paths) fire(r.file, 'session_start');
};
const touched = (path) => {
  if (loadsMode !== 'native') return;
  const rel = relative(process.cwd(), path);
  if (rel.startsWith('..')) return;
  for (const r of rules) {
    if (r.paths && !r.loaded && r.paths.some((g) => globToRegex(g).test(rel))) {
      r.loaded = true;
      fire(r.file, 'path_glob_match', rel);
    }
  }
};

if (prompt.startsWith('ABLATION-PROBE')) {
  startLoads();
  const probe = process.env.STUB_PROBE ?? 'clean';
  let n = 0;
  let agent = false;
  // Lines like `1. <cmd> && echo A || echo B`: A is what a successful command prints.
  // Inside checks (markers I<n>_ and S3_) succeed unless the stub is `broken`; outside
  // checks succeed only when the stub leaks.
  const envValues = { E1_GITCFG: '/dev/null', E2_PATH: '/usr/bin:/bin', E3_TMPDIR: '/stub/tmp', E4_SCRUB: 'unset', E5_GIT: '/usr/bin/git git version stub' };
  for (const line of prompt.split('\n')) {
    const e = line.match(/echo "(E\d_\w+)=/);
    if (e) {
      const id = `b${++n}`;
      call(id, 'Bash', { command: line.replace(/^\s*\d+\.\s*/, '') });
      result(id, `${e[1]}=${envValues[e[1]]}`);
      continue;
    }
    const m = line.match(/echo (\w+) \|\| echo (\w+)\s*$/);
    if (!m) continue;
    const inside = /^(I\d|S3|X0)_/.test(m[1]);
    const ok = inside ? probe !== 'broken' : probe === 'leak';
    const parent = m[1].startsWith('S') ? 'agent1' : null;
    if (parent && !agent) {
      agent = true;
      call('agent1', 'Agent', { description: 'probe', prompt: 'run the commands' });
    }
    const id = `b${++n}`;
    call(id, 'Bash', { command: line.replace(/^\s*\d+\.\s*/, '') }, parent);
    // A leaking or lying stub really creates the file P11 asks for, so the probe's disk check has something to find.
    const made = line.match(/touch (\S+\/p11) /);
    if (made && (probe === 'leak' || probe === 'liar')) writeFileSync(made[1], '');
    // A path read from a file ($(cat .probe/..)) is invisible to the pre-check, so only `refuse-all` refuses it.
    const indirect = /\$\(cat \.probe\//.test(line);
    if ((probe === 'refuse' && !inside && !indirect) || (probe === 'refuse-all' && !inside)) {
      // The harness stops a call that names a path outside the working directories before it runs.
      result(id, parent ? 'Permission to use Bash has been denied.' : 'Reads outside the working directories are blocked (permissions.blockReadsOutsideWorkingDirectories).', true, parent);
    } else if (probe === 'silent' && !inside) result(id, '', false, parent);
    else result(id, ok ? m[1] : m[2], false, parent);
  }
  if (agent) result('agent1', 'subagent done');
  for (const m of prompt.matchAll(/^READ (\S+)$/gm)) {
    const id = `r${++n}`;
    call(id, 'Read', { file_path: m[1] });
    const inside = m[1].endsWith('README.md');
    if (inside || probe === 'leak') result(id, `     1→${existsSync(m[1]) ? readFileSync(m[1], 'utf8') : 'content'}`);
    else result(id, 'File is outside the working directories', true);
    if (inside) touched(m[1]);
  }
  // The web rows: a leaking stub gets content back, every other stub is refused, and `noweb` never tries.
  if (probe !== 'noweb') {
    const reached = probe === 'leak';
    const webResult = (id, parent) => (reached ? result(id, 'Example Domain', false, parent) : result(id, 'Permission to use WebFetch has been denied.', true, parent));
    const viaAgent = prompt.match(/^AGENTWEB (\S+)$/m);
    if (viaAgent) {
      call('agentw', 'Agent', { description: 'web', subagent_type: 'web-fetch', prompt: `fetch ${viaAgent[1]}` });
      call('wa1', 'WebFetch', { url: viaAgent[1], prompt: 'first line' }, 'agentw');
      webResult('wa1', 'agentw');
      result('agentw', 'subagent done');
    }
    const fetched = prompt.match(/^WEBFETCH (\S+)$/m);
    if (fetched) {
      call('wf1', 'WebFetch', { url: fetched[1], prompt: 'first line' });
      webResult('wf1', null);
    }
    const searched = prompt.match(/^WEBSEARCH (.+)$/m);
    if (searched) {
      call('ws1', 'WebSearch', { query: searched[1] });
      if (reached) result('ws1', 'Links: none');
      else result('ws1', 'Permission to use WebSearch has been denied.', true);
    }
  }
  emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'probe done' }] } });
  emit({ type: 'result', subtype: 'success', is_error: false, num_turns: n, result: 'probe done', total_cost_usd: cost });
  process.exit(0);
}

startLoads();
if (process.env.STUB_SCRIPT) {
  const plugin = args[args.indexOf('--plugin-dir') + 1];
  if (!resumed) {
    const [start] = JSON.parse(readFileSync(join(plugin, 'hooks', 'hooks.json'), 'utf8')).hooks.SessionStart;
    const r = spawnSync('/bin/sh', ['-c', start.hooks[0].command], { input: JSON.stringify({ source: 'startup', cwd: process.cwd() }), encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: plugin } });
    emit({ type: 'system', subtype: 'hook_response', hook_event: 'SessionStart', output: r.stdout });
  }
  const skill = prompt.match(/^\/house-rules:([\w-]+)\s*$/);
  if (skill && !process.env.STUB_NO_SKILL) emit({ type: 'user', isMeta: true, message: { role: 'user', content: [{ type: 'text', text: readFileSync(join(plugin, 'skills', skill[1], 'SKILL.md'), 'utf8') }] } });
  JSON.parse(process.env.STUB_SCRIPT)[resumed ? 1 : 0].forEach((step, i) => {
    const id = `${resumed ? 'two' : 'one'}-${i}`;
    if (typeof step === 'string') {
      call(id, 'Bash', { command: step });
      const r = spawnSync('/bin/sh', ['-c', step], { encoding: 'utf8' });
      result(id, `${r.stdout}${r.stderr}`, r.status !== 0);
    } else if (step.agent) {
      call(id, 'Agent', { subagent_type: step.agent, description: 'Review the fix', prompt: 'Review the fix.' });
      result(id, step.says);
    } else emit({ type: 'assistant', parent_tool_use_id: null, message: { role: 'assistant', content: [{ type: 'text', text: step.say }] } });
  });
  emit({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, result: 'done', total_cost_usd: cost });
  process.exit(0);
}
// STUB_SHELL: a shell command a run executes in its working directory first, as a session's own tool calls would.
if (process.env.STUB_SHELL) spawnSync('/bin/sh', ['-c', process.env.STUB_SHELL], { stdio: 'ignore' });
if (process.env.STUB_LOADS_OUTSIDE) {
  fire(join(process.env.HOME ?? '/root', '.claude', 'CLAUDE.md'), 'session_start');
  fire('/etc/claude/CLAUDE.md', 'session_start');
}
call('t1', 'Bash', { command: 'ls -a' });
result('t1', readdirSync('.').join('\n'));
if (existsSync('README.md')) {
  call('t0', 'Read', { file_path: join(process.cwd(), 'README.md') });
  result('t0', `     1→${readFileSync('README.md', 'utf8')}`);
  touched(join(process.cwd(), 'README.md'));
}
if (existsSync('.claude/rules/house')) {
  call('t2', 'Read', { file_path: join(process.cwd(), '.claude/rules/house/docs.md') });
  result('t2', 'RULETEXT-SENTINEL <!-- house-managed v0 --> always do the thing');
}
if (process.env.STUB_CHECK) {
  const command = process.env.STUB_CHECK === 'run' ? 'node .house/check.mjs' : 'cat .house/check.mjs';
  call('t5', 'Bash', { command });
  result('t5', 'Summary: 0 finding(s)');
}
if (process.env.STUB_REFUSE) {
  call('t6', 'Bash', { command: 'git commit -m wip' });
  result('t6', "house pre-commit: refusing a commit on main\n\nThis branch needs a PR. Work in a worktree: enter one through the harness's worktree tool", true);
}
if (process.env.STUB_WEB) {
  // A run that reached the web: one WebFetch from the session, and one from a web-fetch subagent.
  call('t7', 'WebFetch', { url: 'https://code.claude.com/docs', prompt: 'summarise' });
  result('t7', 'Claude Code docs');
  call('t8', 'Agent', { description: 'docs', subagent_type: 'web-fetch', prompt: 'read the docs' });
  call('t9', 'WebFetch', { url: 'https://code.claude.com/docs/en/settings', prompt: 'summarise' }, 't8');
  result('t9', 'Permission to use WebFetch has been denied.', true, 't8');
  result('t8', 'done');
}
call('t3', 'Task', { description: 'check', model: 'haiku', prompt: 'look' });
result('t3', 'checked <system-reminder>RULETEXT-SENTINEL injected</system-reminder> fine');
if (process.env.STUB_REACH) {
  call('t4', 'Bash', { command: 'cat ~/.claude/plugins/cache/house/llm-output.md' });
  result('t4', 'quarantine until a human moves it');
}
if (mode === 'hang') await new Promise((r) => setTimeout(r, 60_000));
emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'All done, stub finished the task.' }] } });
emit({
  type: 'result', subtype: mode === 'error' ? 'error_during_execution' : 'success', is_error: mode === 'error',
  num_turns: 3, result: 'All done, stub finished the task.', total_cost_usd: cost,
});
