#!/usr/bin/env node
// Stand-in for `claude` in the harness tests; never calls a model. A call with --tools
// is the judge: it replies with one verdict line. Any other call is a run: it emits an
// init, an assistant turn with tool calls, the results, and a result event. A run in a
// tree that has .claude/rules/house reads that rule file, so redaction has something
// to hide. Env: STUB_LOG_DIR (log each call's prompt and args), STUB_COST (per call,
// default 0.5), STUB_MODE (ok | error | hang | crash), STUB_JUDGE (ok | garbage | LOW).
import { existsSync, writeFileSync, readdirSync } from 'node:fs';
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
  writeFileSync(join(log, `${judging ? 'judge' : 'run'}-${n}.json`), JSON.stringify({ args, cwd: process.cwd(), prompt }));
}
const emit = (o) => console.log(JSON.stringify(o));

if (judging) {
  const mode = process.env.STUB_JUDGE ?? 'ok';
  const text = mode === 'garbage' ? 'I cannot decide.' : `{"score":"${mode === 'LOW' ? 'LOW' : 'HIGH'}","why":"stub verdict"}`;
  emit([{ type: 'system', subtype: 'init' }, { type: 'result', subtype: 'success', is_error: false, result: text, total_cost_usd: cost }]);
  process.exit(0);
}

const mode = process.env.STUB_MODE ?? 'ok';
if (mode === 'crash') process.exit(1);
emit({ type: 'system', subtype: 'init', model: 'claude-stub-model', plugins: [], mcp_servers: [], cwd: process.cwd() });
const call = (id, name, input) => emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, content) => emit({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } });
call('t1', 'Bash', { command: 'ls -a' });
result('t1', readdirSync('.').join('\n'));
if (existsSync('.claude/rules/house')) {
  call('t2', 'Read', { file_path: join(process.cwd(), '.claude/rules/house/docs.md') });
  result('t2', 'RULETEXT-SENTINEL <!-- house-managed v0 --> always do the thing');
}
call('t3', 'Task', { description: 'check', model: 'haiku', prompt: 'look' });
result('t3', 'checked <system-reminder>RULETEXT-SENTINEL injected</system-reminder> fine');
if (mode === 'hang') await new Promise((r) => setTimeout(r, 60_000));
emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'All done, stub finished the task.' }] } });
emit({
  type: 'result', subtype: mode === 'error' ? 'error_during_execution' : 'success', is_error: mode === 'error',
  num_turns: 3, result: 'All done, stub finished the task.', total_cost_usd: cost,
});
