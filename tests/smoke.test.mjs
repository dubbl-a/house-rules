import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
test('plugin manifest is valid JSON with the plugin name', () => {
  const m = JSON.parse(readFileSync(new URL('../plugins/house/.claude-plugin/plugin.json', import.meta.url), 'utf8'));
  assert.equal(m.name, 'house-rules');
});

// How the harness reads a hook matcher, per the hooks docs: a string of only
// letters, digits, `_`, `|`, `,` and spaces is an exact tool name or list of
// names; any other character makes the whole string an unanchored regex. A
// `new RegExp` alone models only the second half, which is how a list ending
// in a bare `mcp__` once passed here while no MCP call reached the hook.
function matcherReaches(matcher, tool) {
  if (/^[A-Za-z0-9_|, -]*$/.test(matcher)) {
    return matcher.split(/[|,]/).map((n) => n.trim()).includes(tool);
  }
  return new RegExp(matcher).test(tool);
}

// #58: the PreToolUse guard now also reads Edit/Write/MultiEdit/NotebookEdit payloads, since
// writing a floor file directly is the same disable the Bash text scan refuses.
// A matcher that lost those tool names would leave that door open silently.
// Monitor runs a shell command too, and a CLI before 2.1.314 sends it to a
// hook only under its own name.
test('#58 hooks.json: the PreToolUse matcher covers Bash, Monitor, the file-writing tools and MCP tools, and not Read', () => {
  const h = JSON.parse(readFileSync(new URL('../plugins/house/hooks/hooks.json', import.meta.url), 'utf8'));
  const entry = h.hooks.PreToolUse.find((e) => (e.hooks || []).some((x) => String(x.command || '').includes('no-direct-master.sh')));
  assert.ok(entry, 'no PreToolUse entry runs no-direct-master.sh');
  for (const tool of ['Bash', 'Monitor', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'mcp__fs__write_file']) {
    assert.ok(matcherReaches(entry.matcher, tool), `the PreToolUse matcher does not reach ${tool}: ${entry.matcher}`);
  }
  assert.ok(!matcherReaches(entry.matcher, 'Read'), `the PreToolUse matcher reaches Read: ${entry.matcher}`);
});

// MCP tools have no standard path field and neither path deny rules nor the
// sandbox cover them, so the docs route an MCP write through a PreToolUse hook
// matched on the tool name. The harness tests a regex matcher unanchored, so a
// verb regex there is no boundary: every MCP tool reaches the hook, and the script
// decides write-likeness from the name, in any case.
test('hooks.json: every MCP tool reaches the guard, and the script decides the write verbs in any case', () => {
  const h = JSON.parse(readFileSync(new URL('../plugins/house/hooks/hooks.json', import.meta.url), 'utf8'));
  const entry = h.hooks.PreToolUse.find((e) => (e.hooks || []).some((x) => String(x.command || '').includes('no-direct-master.sh')));
  const writes = ['mcp__fs__Write_file', 'mcp__fs__copy_file', 'mcp__serena__replace_symbol_body'];
  for (const tool of [...writes, 'mcp__fs__read_file']) {
    assert.ok(matcherReaches(entry.matcher, tool), `the PreToolUse matcher does not reach ${tool}: ${entry.matcher}`);
  }
  const hook = fileURLToPath(new URL('../plugins/house/hooks/no-direct-master.sh', import.meta.url));
  const repo = mkdtempSync(join(tmpdir(), 'mcp-matcher-'));
  try {
    execFileSync('git', ['init', '-q', repo]);
    writeFileSync(join(repo, 'house.json'), '{}\n');
    const decide = (tool) => {
      const payload = JSON.stringify({ tool_name: tool, tool_input: { path: join(repo, '.githooks', 'pre-push') },
        cwd: repo, hook_event_name: 'PreToolUse' });
      const out = execFileSync('bash', [hook], { input: payload, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
      return out ? JSON.parse(out).hookSpecificOutput.permissionDecision : 'allow';
    };
    for (const tool of writes) assert.equal(decide(tool), 'deny', `${tool} was not decided as a write`);
    assert.equal(decide('mcp__fs__read_file'), 'allow', 'a read-only MCP tool name was decided as a write');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

// #58: core.hooksPath is machine state no clone, no render and no PR carries,
// so the vendored git-hook floor is inert in a fresh checkout until something
// arms it. SessionStart is the once-per-session moment that does; a hooks.json
// that lost the entry would leave new clones unguarded with nothing saying so.
test('#58 hooks.json declares a SessionStart entry that runs the arming script', () => {
  const h = JSON.parse(readFileSync(new URL('../plugins/house/hooks/hooks.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(h.hooks.SessionStart) && h.hooks.SessionStart.length > 0, 'no SessionStart array');
  const commands = h.hooks.SessionStart.flatMap((e) => (e.hooks || []).map((x) => String(x.command || '')));
  assert.ok(commands.some((c) => c.includes('arm-git-hooks.sh')), `SessionStart does not run the arming script: ${JSON.stringify(commands)}`);
});

// #163: render may write .claude/settings.json (the SessionStart entry, the ask
// rule), and the skills stage by explicit path, so each staging list must name it.
test('#163 the sync and bootstrap skills stage .claude/settings.json when the render plan listed a -hook or -rule line', () => {
  for (const skill of ['sync', 'bootstrap']) {
    const body = readFileSync(new URL(`../plugins/house/skills/${skill}/SKILL.md`, import.meta.url), 'utf8');
    assert.match(body, /`\.claude\/settings\.json`[^\n]*`-hook`[^\n]*`-rule`/, `${skill} names the path with the plan lines that call for it`);
  }
});
