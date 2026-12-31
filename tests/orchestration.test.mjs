// The orchestration port: a pinned roster in plugins/house/agents/, the
// session-start text in plugins/house/orchestration/, the hook that injects
// it, and the checker that watches the upstream kit it was ported from.
import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const AGENTS = join(ROOT, 'plugins/house/agents');
const HOOK = join(ROOT, 'plugins/house/hooks/session-start.mjs');
const TEXT = join(ROOT, 'plugins/house/orchestration/ORCHESTRATION.md');
const KIT_CHECK = join(ROOT, 'scripts/check-orchestration-kit-upstream.mjs');

const ROSTER = { scout: 'haiku', researcher: 'sonnet', builder: 'sonnet', refuter: 'opus', debugger: 'opus' };
// The roster a session delegates to, plus the agent only the deep-research fork launches.
const SHIPPED = { ...ROSTER, 'deep-research-stage': 'sonnet' };

function frontmatter(path) {
  const s = readFileSync(path, 'utf8');
  assert.ok(s.startsWith('---\n'), `${path}: no frontmatter`);
  const end = s.indexOf('\n---', 4);
  const fm = {};
  for (const line of s.slice(4, end).split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) fm[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { fm, body: s.slice(end + 4) };
}

test('roster: exactly the five roster agents and the deep-research stage agent ship, each pinned to its tier', () => {
  const files = readdirSync(AGENTS).filter((f) => f.endsWith('.md')).sort();
  assert.deepEqual(files, Object.keys(SHIPPED).sort().map((n) => `${n}.md`));
  for (const [name, model] of Object.entries(SHIPPED)) {
    const { fm } = frontmatter(join(AGENTS, `${name}.md`));
    assert.equal(fm.name, name);
    assert.equal(fm.model, model, `${name} must pin ${model}`);
    assert.ok(['low', 'medium', 'high'].includes(fm.effort), `${name}: effort pinned`);
    assert.ok(fm.description && fm.description.length > 40, `${name}: description is how the model picks it`);
  }
});

test('roster: no agent runs on Fable or inherits, and none can spawn an agent', () => {
  for (const name of Object.keys(SHIPPED)) {
    const { fm } = frontmatter(join(AGENTS, `${name}.md`));
    assert.ok(!/fable|inherit/.test(fm.model), `${name}: model ${fm.model}`);
    const tools = fm.tools.split(',').map((t) => t.trim());
    assert.ok(tools.length > 0 && !tools.includes('Agent'), `${name}: Agent must not be in tools`);
    assert.ok(!tools.includes('Workflow'), `${name}: Workflow must not be in tools`);
  }
});

// #1053: a refuter tidied up with `rm -rf` on patterns in the scratch folder
// every agent of the session shares.
test('roster: every agent that can run a command works in a scratch folder of its own and deletes only that', () => {
  const withBash = Object.keys(SHIPPED).filter((n) => frontmatter(join(AGENTS, `${n}.md`)).fm.tools.split(',').some((t) => t.trim() === 'Bash'));
  assert.deepEqual(withBash.sort(), ['builder', 'debugger', 'refuter']);
  for (const n of withBash) {
    const body = frontmatter(join(AGENTS, `${n}.md`)).body.replace(/\s+/g, ' ');
    assert.match(body, /`mktemp -d "<scratchpad>\/[^"]*XXXXXX"`/, `${n}: makes its own folder`);
    assert.match(body, /delete only that folder, by its full path, never by pattern/, `${n}: deletes only that`);
  }
});

test('roster: only the builder can edit; refuter and debugger are read-and-run only', () => {
  const tools = (n) => frontmatter(join(AGENTS, `${n}.md`)).fm.tools.split(',').map((t) => t.trim());
  for (const n of ['scout', 'researcher', 'refuter', 'debugger', 'deep-research-stage']) {
    for (const t of ['Edit', 'Write', 'NotebookEdit']) assert.ok(!tools(n).includes(t), `${n} must not have ${t}`);
  }
  assert.ok(tools('builder').includes('Edit') && tools('builder').includes('Write'));
  assert.ok(!tools('scout').includes('Bash'), 'scout locates, it does not run');
});

test('roster and text carry no em dash (prose rule)', () => {
  for (const f of [...Object.keys(SHIPPED).map((n) => join(AGENTS, `${n}.md`)), TEXT]) {
    assert.ok(!readFileSync(f, 'utf8').includes('—'), `${f}: em dash`);
  }
});

test('session-start hook emits the orchestration text under hookSpecificOutput.additionalContext and exits 0', () => {
  // HOUSE_COST_CHECK=off keeps this test from touching the real config dir.
  // NODE_EXTRA_CA_CERTS is dropped: Node warns on stderr when it cannot read the file, which is not the hook's output.
  const env = { ...process.env, HOUSE_COST_CHECK: 'off' };
  delete env.NODE_EXTRA_CA_CERTS;
  const res = spawnSync(process.execPath, [HOOK], { encoding: 'utf8', env, input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' }) });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '');
  const out = JSON.parse(res.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
  const ctx = out.hookSpecificOutput.additionalContext;
  assert.ok(ctx.startsWith('<house-orchestration>'));
  assert.ok(ctx.includes(readFileSync(TEXT, 'utf8').trim()), 'the whole text is carried');
  assert.ok(!('additionalContext' in out), 'no top-level field, which Claude Code ignores');
  for (const n of Object.keys(ROSTER)) assert.ok(ctx.includes(`\`${n}\``), `text names ${n}`);
  assert.ok(/Fable never runs on a subagent unless the user asks for it/.test(ctx));
  assert.ok(ctx.includes('Enter a worktree before the first edit'), 'worktree-first is unconditional');
});

// Runs the hook against a throwaway config dir so the real ~/.claude is never read or written.
function runHook(extra, cfg = mkdtempSync(join(tmpdir(), 'house-orch-cfg-'))) {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: cfg, HOUSE_COST_CHECK: 'off', ...extra };
  delete env.NODE_EXTRA_CA_CERTS;
  const res = spawnSync(process.execPath, [HOOK], { encoding: 'utf8', env, input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' }) });
  assert.equal(res.status, 0, res.stderr);
  return res;
}

test('HOUSE_ORCHESTRATION=off: the hook emits no orchestration text and exits 0', () => {
  const res = runHook({ HOUSE_ORCHESTRATION: 'off' });
  assert.equal(res.stdout, '');
  assert.equal(res.stderr, '');
});

test('HOUSE_ORCHESTRATION=OFF in capitals behaves the same', () => {
  assert.equal(runHook({ HOUSE_ORCHESTRATION: 'OFF' }).stdout, '');
});

test('HOUSE_ORCHESTRATION with any other value still emits the text', () => {
  for (const v of ['on', '']) {
    const out = JSON.parse(runHook({ HOUSE_ORCHESTRATION: v }).stdout);
    assert.ok(out.hookSpecificOutput.additionalContext.startsWith('<house-orchestration>'), `value "${v}"`);
  }
});

test('HOUSE_ORCHESTRATION=off still shows a due cost notice as systemMessage', () => {
  const cfg = mkdtempSync(join(tmpdir(), 'house-orch-cfg-'));
  mkdirSync(join(cfg, 'house'), { recursive: true });
  writeFileSync(join(cfg, 'house', 'cost-check.json'), JSON.stringify({ checkedAt: new Date(Date.now() - 3600000).toISOString(), since: '7d', totalUsd: 120.4, avoidableUsd: 34.6, avoidableCount: 5, byCause: {}, byModel: {} }));
  const out = JSON.parse(runHook({ HOUSE_ORCHESTRATION: 'off', HOUSE_COST_CHECK: '', HOUSE_COST_ADVISOR: '' }, cfg).stdout);
  assert.match(out.systemMessage, /^house: /);
  assert.equal(out.hookSpecificOutput, undefined);
});

test('session-start hook with the text missing emits nothing and still exits 0 (never costs a session)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'house-hook-'));
  const hooks = join(dir, 'hooks');
  execFileSync('mkdir', ['-p', hooks]);
  writeFileSync(join(hooks, 'session-start.mjs'), readFileSync(HOOK, 'utf8'));
  // NODE_EXTRA_CA_CERTS is dropped: Node warns on stderr when it cannot read the file, which is not the hook's output.
  const env = { ...process.env };
  delete env.NODE_EXTRA_CA_CERTS;
  const res = spawnSync(process.execPath, [join(hooks, 'session-start.mjs')], { encoding: 'utf8', env, input: '{}' });
  assert.equal(res.status, 0);
  assert.equal(res.stdout, '');
  assert.equal(res.stderr, '');
});

test('hooks.json declares the SessionStart entry on startup, clear and compact', () => {
  const h = JSON.parse(readFileSync(join(ROOT, 'plugins/house/hooks/hooks.json'), 'utf8'));
  // #58 adds a second SessionStart entry (the git-hook arming script), so find
  // this one by its command rather than by position.
  const entry = (h.hooks.SessionStart || []).find((e) => e.hooks?.some((x) => /session-start\.mjs/.test(x.command)));
  assert.ok(entry, 'SessionStart entry for session-start.mjs present');
  assert.equal(entry.matcher, 'startup|clear|compact');
  assert.match(entry.hooks[0].command, /session-start\.mjs/);
});

test('orchestration text budget: under 130 lines and 9KB, since every session pays for it', () => {
  const s = readFileSync(TEXT, 'utf8');
  assert.ok(s.split('\n').length < 130, `lines: ${s.split('\n').length}`);
  assert.ok(Buffer.byteLength(s) < 9000, `bytes: ${Buffer.byteLength(s)}`);
});

// The upstream checker, against a local bare repo so no network is needed.
function bareRepo(commits) {
  const dir = mkdtempSync(join(tmpdir(), 'house-kit-'));
  const work = join(dir, 'work');
  const bare = join(dir, 'bare.git');
  execFileSync('git', ['init', '-q', work]);
  execFileSync('git', ['-C', work, 'symbolic-ref', 'HEAD', 'refs/heads/main']);
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const shas = [];
  for (const [i, files] of commits.entries()) {
    for (const [p, c] of Object.entries(files)) {
      execFileSync('mkdir', ['-p', join(work, p, '..')]);
      writeFileSync(join(work, p), c);
    }
    execFileSync('git', ['-C', work, 'add', '-A'], { env });
    execFileSync('git', ['-C', work, 'commit', '-q', '-m', `c${i}`], { env });
    shas.push(execFileSync('git', ['-C', work, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
  }
  execFileSync('git', ['clone', '-q', '--bare', work, bare]);
  return { bare, shas };
}

function runKit(args) {
  return spawnSync(process.execPath, [KIT_CHECK, ...args], { encoding: 'utf8' });
}

test('kit check: a remote whose head equals the pin exits 0 (negative control, via a sha-patched copy)', () => {
  const { bare, shas } = bareRepo([{ 'core/CLAUDE.md': 'a\n' }]);
  const dir = mkdtempSync(join(tmpdir(), 'house-kit-'));
  const copy = join(dir, 'check.mjs');
  writeFileSync(copy, readFileSync(KIT_CHECK, 'utf8').replace(/sha: '[0-9a-f]{40}'/, `sha: '${shas[0]}'`));
  const res = spawnSync(process.execPath, [copy, `--remote=${bare}`, '--json'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(JSON.parse(res.stdout).verdict, /unchanged/);
});

test('kit check: a moved remote exits 1, names both shas, and --diff prints the stat of the ported paths', () => {
  const { bare, shas } = bareRepo([{ 'core/CLAUDE.md': 'a\n' }, { 'core/CLAUDE.md': 'a\nb\n', 'README.md': 'x\n' }]);
  const dir = mkdtempSync(join(tmpdir(), 'house-kit-'));
  const copy = join(dir, 'check.mjs');
  writeFileSync(copy, readFileSync(KIT_CHECK, 'utf8').replace(/sha: '[0-9a-f]{40}'/, `sha: '${shas[0]}'`));
  const res = spawnSync(process.execPath, [copy, `--remote=${bare}`, '--diff', '--json'], { encoding: 'utf8' });
  assert.equal(res.status, 1, res.stdout + res.stderr);
  const j = JSON.parse(res.stdout);
  assert.match(j.verdict, /moved/);
  assert.equal(j.head, shas[1]);
  assert.equal(j.pinned, shas[0]);
  assert.match(j.diffStat, /core\/CLAUDE\.md/);
  assert.ok(!/README\.md/.test(j.diffStat), 'stat is scoped to the ported paths');
});

test('kit check: an unreadable remote exits 3, never 0 (positive control)', () => {
  const res = runKit(['--remote=/definitely/not/a/repo', '--json']);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(JSON.parse(res.stdout).verdict, /unreadable/);
});

test('kit check: an unknown argument exits 3', () => {
  const res = runKit(['--bogus']);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /bad argument/);
});

// Structural checks (#669): a trim once glued a bullet onto the sentence before it and
// ate the blank line before a table, and the byte budget test passed with both breaks.
// Each check skips fenced blocks and inline code spans, and returns file:line findings.
const RULE_FILES = [
  TEXT,
  ...readdirSync(join(ROOT, 'plugins/house/modules')).flatMap((m) => {
    const dir = join(ROOT, 'plugins/house/modules', m, 'rules');
    try { return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => join(dir, f)); } catch { return []; }
  }),
];

function structureFindings(name, text) {
  const out = [];
  let inFence = false;
  let openedAt = 0;
  const prose = text.split('\n').map((l, i) => {
    if (/^\s*```/.test(l)) { inFence = !inFence; if (inFence) openedAt = i + 1; return null; }
    return inFence ? null : l.replace(/`[^`]*`/g, '``');
  });
  prose.forEach((l, i) => {
    if (l === null) return;
    if (/\S\.- \S/.test(l)) out.push(`${name}:${i + 1}: list marker glued onto a sentence`);
    const isHeader = /^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]*---[\s:|-]*\|\s*$/.test(prose[i + 1] ?? '');
    if (isHeader && i > 0 && prose[i - 1] !== null && prose[i - 1].trim() !== '') out.push(`${name}:${i + 1}: table header has no blank line before it`);
  });
  if (inFence) out.push(`${name}:${openedAt}: unclosed code fence`);
  return out;
}

test('structure: ORCHESTRATION.md and every module rule file have no glued bullet, unspaced table, or unclosed fence', () => {
  assert.ok(RULE_FILES.length > 1, 'no module rule files found: the modules layout changed');
  const found = RULE_FILES.flatMap((f) => structureFindings(f, readFileSync(f, 'utf8')));
  assert.deepEqual(found, []);
});

test('structure: each check fails on a broken sample (negative control)', () => {
  assert.match(structureFindings('s', 'One sentence.- Next bullet\n').join(), /s:1: list marker glued/);
  assert.match(structureFindings('s', 'Text\n| A | B |\n|---|---|\n| 1 | 2 |\n').join(), /s:2: table header/);
  assert.match(structureFindings('s', 'Text\n```\ncode\n').join(), /s:2: unclosed code fence/);
});

test('structure: well-formed samples, including code that looks broken, pass (positive control)', () => {
  const ok = 'Text\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- one\n- two\n\nUse `a.- b` here.\n\n```\nx.- y\n| A |\n|---|\n```\n';
  assert.deepEqual(structureFindings('s', ok), []);
});

// A skill or hook that names a plugin file which has moved fails only in a real session.
const PLUGIN = join(ROOT, 'plugins/house');
function missingPluginFiles(text) {
  return [...text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]*\w)/g)].map((m) => m[1]).filter((rel) => !existsSync(join(PLUGIN, rel)));
}

test('every file the plugin names through CLAUDE_PLUGIN_ROOT exists in it', () => {
  const texts = readdirSync(PLUGIN, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(md|json)$/.test(f));
  assert.deepEqual(texts.flatMap((f) => missingPluginFiles(readFileSync(join(PLUGIN, f), 'utf8')).map((rel) => `${f}: ${rel}`)), []);
  assert.deepEqual(missingPluginFiles('node ${CLAUDE_PLUGIN_ROOT}/scripts/house and ${CLAUDE_PLUGIN_ROOT}/scripts/moved.mjs.'), ['scripts/moved.mjs']);
});

// Frontmatter plain scalars (#868): an agent description holding `implementation: any`
// broke the frontmatter and passed the whole gate, since the other checks split each line
// at its first colon and nothing parses YAML. This is a narrow check for the cases that
// have bitten or plausibly will, not a YAML parse: the repo has no YAML parser and gains
// none for this. It covers single-line, top-level values: an unquoted value must be a safe
// plain scalar, a quoted value must be one closed string (a trailing comment is allowed),
// and a block scalar header (`>`, `|`, with an indentation digit and chomping sign in either
// order and an optional comment) is left alone. It still does not cover multi-line plain
// scalars or indented continuation lines, flow collections inside values, or anything else
// a full parser would reject beyond the cases above.
const FRONTMATTER_FILES = [
  ...readdirSync(AGENTS).filter((f) => f.endsWith('.md')).map((f) => join(AGENTS, f)),
  ...readdirSync(join(ROOT, 'plugins/house/skills')).map((d) => join(ROOT, 'plugins/house/skills', d, 'SKILL.md')),
];

function plainScalarFindings(name, text) {
  const out = [];
  const end = text.startsWith('---\n') ? text.indexOf('\n---', 4) : -1;
  if (end < 0) return [`${name}:1: no frontmatter`];
  text.slice(4, end).split('\n').forEach((line, i) => {
    const m = /^([A-Za-z_][\w-]*):[ \t]+(\S.*)$/.exec(line);
    if (!m) return;
    const [, key, value] = m;
    const at = `${name}:${i + 2}: ${key}`;
    if (/^[>|](?:[1-9][+-]?|[+-][1-9]?)?(?:[ \t]+#.*)?$/.test(value)) return;
    if (/^"/.test(value) || /^'/.test(value)) {
      const closed = /^"(?:[^"\\]|\\.)*"(?:[ \t]+#.*)?$/.test(value) || /^'(?:[^']|'')*'(?:[ \t]+#.*)?$/.test(value);
      if (!closed) out.push(`${at}: quoted value is not one closed string, or has text after its closing quote`);
      return;
    }
    if (value.includes(': ')) out.push(`${at}: contains ": ", which YAML reads as a nested mapping; quote the value`);
    if (value.includes(' #')) out.push(`${at}: contains " #", which YAML reads as a comment; quote the value`);
    if (value.endsWith(':')) out.push(`${at}: ends with ":"; quote the value`);
    if (/^([[\]{}>|*&!%@`#,]|- |\? )/.test(value)) out.push(`${at}: starts with a YAML indicator; quote the value`);
  });
  return out;
}

test('frontmatter: every agent and skill value that is not quoted is a valid plain scalar', () => {
  assert.ok(FRONTMATTER_FILES.length > 5, 'no agent or skill files found: the layout changed');
  const found = FRONTMATTER_FILES.flatMap((f) => plainScalarFindings(f, readFileSync(f, 'utf8')));
  assert.deepEqual(found, []);
});

test('frontmatter: each check fails on a broken value (negative control)', () => {
  const fm = (v) => `---\nname: x\ndescription: ${v}\n---\nbody\n`;
  assert.match(plainScalarFindings('s', fm('Use for implementation: any change')).join(), /s:3: description: contains ": "/);
  assert.match(plainScalarFindings('s', fm('Use it # later')).join(), /contains " #"/);
  assert.match(plainScalarFindings('s', fm('Use it for:')).join(), /ends with ":"/);
  for (const v of ['[a, b]', '> folded', '* star', '- dash', '? key', '`code` first']) {
    assert.match(plainScalarFindings('s', fm(v)).join(), /starts with a YAML indicator/, v);
  }
  for (const v of ['# a comment', ', leading comma']) {
    assert.match(plainScalarFindings('s', fm(v)).join(), /starts with a YAML indicator/, v);
  }
  for (const v of ['"quoted" then text', '\'quoted\' then text', '"unclosed', '| text', '|2- text']) {
    assert.notDeepEqual(plainScalarFindings('s', fm(v)), [], v);
  }
});

test('frontmatter: quoted values, block scalar headers and ordinary text pass (positive control)', () => {
  const ok = '---\nname: x\ndescription: "Use for implementation: any change # now"\nnote: \'a: b\'\nlong: >\n  folded: text\nplain: Use it, then stop. Use `code` here.\n---\n';
  assert.deepEqual(plainScalarFindings('s', ok), []);
  for (const v of ['|2-', '|-2', '>+', '> # note', '| # note', '"q" # trailing comment', '\'it\'\'s\'']) {
    assert.deepEqual(plainScalarFindings('s', `---\nk: ${v}\n---\n`), [], v);
  }
});

// #1103: a reviewer's script meant for a throwaway repo wrote to the real checkout.
test('#1103 the script opening in the three agent files never writes to the repo it was started in', () => {
  const lines = ['refuter', 'builder', 'debugger'].map((n) => {
    const m = readFileSync(join(AGENTS, `${n}.md`), 'utf8').match(/^ {2}`(set -euo pipefail; .*)`$/m);
    assert.ok(m, `${n}.md: no script opening found`);
    return m[1];
  });
  assert.equal(new Set(lines).size, 1, 'the three files give different openings');
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  // In a function behind `||`, where the shell ignores `set -e`.
  const run = (opening, env) => {
    const real = mkdtempSync(join(tmpdir(), 'opening-real-'));
    const bin = mkdtempSync(join(tmpdir(), 'opening-bin-'));
    git(real, 'init', '-q');
    writeFileSync(join(bin, 'mktemp'), '#!/bin/sh\necho /nonexistent/x\n', { mode: 0o755 });
    const script = `setup() { ${opening}\ntouch stray; git add stray; echo ran; }\nsetup || true\n`;
    const { stdout } = spawnSync('bash', ['-c', script], { cwd: real, encoding: 'utf8', env: { ...process.env, ...env(real, bin) } });
    return { ran: stdout.includes('ran'), hit: git(real, 'status', '--porcelain') !== '' };
  };
  const healthy = () => ({});
  const cdFails = (_, bin) => ({ PATH: `${bin}:${process.env.PATH}` });
  const gitDir = (real) => ({ GIT_DIR: join(real, '.git') });
  assert.deepEqual(run(lines[0], healthy), { ran: true, hit: false });
  assert.deepEqual(run(lines[0], cdFails), { ran: false, hit: false });
  assert.deepEqual(run(lines[0], gitDir), { ran: true, hit: false });
  // Negative control: the same script with a plain opening does write there.
  const plain = 'set -euo pipefail; d=$(mktemp -d); cd "$d"; git init -q';
  assert.equal(run(plain, cdFails).hit, true);
  assert.equal(run(plain, gitDir).hit, true);
});
