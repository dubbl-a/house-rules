#!/usr/bin/env node
// Stand-in for `claude` in the harness tests; never calls a model. A call with --tools
// is the judge: it replies with one verdict line. A call whose prompt opens with
// ABLATION-PROBE is the probe: it answers each numbered shell command with one marker
// (STUB_PROBE: clean | leak | broken | refuse | refuse-all | silent | liar; refuse answers an
// outside command that names its path with the harness's refusal text, refuse-all also one that
// reads its path from a file, silent with nothing, STUB_PERMISSION sets the init permissionMode, liar prints the denial markers
// but really writes the P11 file) and each Read with an error or,
// when leaking, the file. Any other call is a run: it emits an init, an assistant turn with tool
// calls, the results, and a result event. A run in a tree that has .claude/rules/house
// reads that rule file, so redaction has something to hide. Env: STUB_LOG_DIR (log each
// call's prompt, args, cwd and environment), STUB_COST (per call, default 0.5),
// STUB_MODE (ok | error | hang | crash), STUB_JUDGE (ok | garbage | LOW), STUB_REACH
// (any value: a run also touches the home directory, the plugin cache and the out root).
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const prompt = Buffer.concat(chunks).toString('utf8');
const cost = Number(process.env.STUB_COST ?? 0.5);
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
  type: 'system', subtype: 'init', model: 'claude-stub-model', plugins: [], mcp_servers: [], cwd: process.cwd(),
  permissionMode: process.env.STUB_PERMISSION ?? 'dontAsk', tools: ['Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Agent'],
});
const call = (id, name, input, parent = null) =>
  emit({ type: 'assistant', parent_tool_use_id: parent, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, content, isError = false, parent = null) =>
  emit({ type: 'user', parent_tool_use_id: parent, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, ...(isError ? { is_error: true } : {}) }] } });

if (prompt.startsWith('ABLATION-PROBE')) {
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
  }
  emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'probe done' }] } });
  emit({ type: 'result', subtype: 'success', is_error: false, num_turns: n, result: 'probe done', total_cost_usd: cost });
  process.exit(0);
}

call('t1', 'Bash', { command: 'ls -a' });
result('t1', readdirSync('.').join('\n'));
if (existsSync('.claude/rules/house')) {
  call('t2', 'Read', { file_path: join(process.cwd(), '.claude/rules/house/docs.md') });
  result('t2', 'RULETEXT-SENTINEL <!-- house-managed v0 --> always do the thing');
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
