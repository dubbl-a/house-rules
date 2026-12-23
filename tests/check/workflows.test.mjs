import '../tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { sandbox, run, houseJson, writeUntracked, addFiles, CHECK_SRC } from './helpers.mjs';
import { spawnCpuSync } from '../spawn-cpu.mjs';
// #134: the workflows and agent-config families. unpinned-uses, no-permissions,
// event-in-run, pr-target-checkout and agent-settings are findings and exit 1;
// the rest are warnings and exit 0. Each test pairs a well-formed fixture with
// a planted violation of one check. `warns` returns both, so a test reads one
// list per family.

const SHA = 'a'.repeat(40);
const DIGEST = 'b'.repeat(64);

const CLEAN_WORKFLOW = `name: ci
on:
  pull_request:
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${SHA} # v4.2.2
      - uses: ./.github/actions/setup
      - uses: docker://alpine@sha256:${DIGEST}
      - name: greet
        if: \${{ github.event.pull_request.head.ref != 'main' }}
        env:
          TITLE: \${{ github.event.pull_request.title }}
          HEAD: \${{ github.head_ref }}
        run: echo "$TITLE $HEAD"
      - uses: some/agent-action@${SHA}
        with:
          prompt: Review the diff.
          context: \${{ github.event.pull_request.body }}
      - run: npm ci
      - run: npm ls --all
`;

function repo(overrides = {}) {
  const files = {
    '.github/workflows/ci.yml': CLEAN_WORKFLOW,
    '.github/CODEOWNERS': '# owners\n/.github/workflows/ @owner\n',
    '.github/dependabot.yml': 'version: 2\nupdates:\n  - package-ecosystem: npm\n    directory: /\n    schedule: { interval: weekly }\n    cooldown:\n      default-days: 7\n',
    'SECURITY.md': '# Security\n',
    'package-lock.json': '{}\n',
    ...overrides,
  };
  for (const [k, v] of Object.entries(files)) if (v === null) delete files[k];
  return sandbox(files);
}

function warns(dir, fam = 'workflows') {
  const r = run(dir, [`--only=${fam}`, '--json']);
  const fails = r.json.findings.filter((w) => w.family === fam);
  assert.equal(r.code, fails.length ? 1 : 0, r.out);
  const promoted = new Set(['unpinned-uses', 'no-permissions', 'event-in-run', 'pr-target-checkout', 'agent-settings']);
  for (const f of fails) assert.ok(promoted.has(f.kind), `${f.kind} must not be a finding: ${r.out}`);
  for (const w of r.json.warnings.filter((x) => x.family === fam)) assert.ok(!promoted.has(w.kind), `${w.kind} must be a finding, not a warning: ${r.out}`);
  return [...fails, ...r.json.warnings.filter((w) => w.family === fam)];
}
const kinds = (ws) => ws.map((w) => w.kind).sort();

function withWorkflow(body) {
  return repo({ '.github/workflows/ci.yml': body });
}

test('workflows: the well-formed fixture is warning-free, including a local action, a digest-pinned container, a SHA pin with a version comment, and event data in env, if, and a non-prompt input', () => {
  assert.deepEqual(warns(repo()), []);
});

test('workflows: a repo with no .github/workflows/ yields no workflows warnings', () => {
  const dir = sandbox({ 'README.md': '# x\n', 'tool.exe': 'MZ' });
  assert.deepEqual(warns(dir), []);
});

test('workflows: the family stays silent when the github module is off', () => {
  const dir = repo({ 'SECURITY.md': null, 'house.json': houseJson({ modules: { github: { enabled: false } } }) });
  assert.deepEqual(warns(dir), []);
});

// 1
test('unpinned-uses: a tag-pinned action fails at its line', () => {
  const ws = warns(withWorkflow(CLEAN_WORKFLOW.replace(`actions/checkout@${SHA} # v4.2.2`, 'actions/checkout@v4')));
  assert.deepEqual(kinds(ws), ['unpinned-uses']);
  assert.equal(ws[0].path, '.github/workflows/ci.yml');
  assert.equal(ws[0].line, 10);
  assert.doesNotMatch(ws[0].message, /later release/);
  assert.match(ws[0].message, /waivers/);
});

test('unpinned-uses: a tag-pinned container and a branch-pinned reusable workflow each warn', () => {
  const body = CLEAN_WORKFLOW
    .replace(`docker://alpine@sha256:${DIGEST}`, 'docker://alpine:3.20')
    + '  reuse:\n    uses: org/repo/.github/workflows/build.yml@main\n';
  assert.deepEqual(kinds(warns(withWorkflow(body))), ['unpinned-uses', 'unpinned-uses']);
});

// The package's own templates, copied into an adopter, must pass the checks
// they exist to model, whichever npm lockfile the adopter commits, or none.
// CODEOWNERS and SECURITY.md are the adopter's to write, so those two are
// not counted.
function templateRepo(lockfiles) {
  const dir = join(dirname(CHECK_SRC), '..', 'templates');
  const files = { 'package.json': '{"name":"x"}\n' };
  for (const l of lockfiles) files[l] = '{}\n';
  for (const name of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
    files[name.startsWith('dependabot.') ? `.github/${name}` : `.github/workflows/${name}`] = readFileSync(join(dir, name), 'utf8');
  }
  assert.ok(Object.keys(files).some((p) => p.startsWith('.github/workflows/')), 'at least one workflow template is copied');
  return sandbox(files);
}
for (const locks of [['package-lock.json'], [], ['npm-shrinkwrap.json'], ['package-lock.json', 'npm-shrinkwrap.json'], ['site/package-lock.json'], ['package-lock.json', 'site/package-lock.json']]) {
  test(`templates: every workflow and dependabot template the package ships is clean with ${locks.length ? locks.join(' and ') : 'no lockfile'}`, () => {
    const ws = warns(templateRepo(locks)).filter((w) => !['codeowners', 'security-policy'].includes(w.kind));
    assert.deepEqual(ws.map((w) => `${w.kind} ${w.path}:${w.line}`), []);
  });
}

// 2
test('no-permissions: job-level permissions alone do not count as the top-level key', () => {
  const body = CLEAN_WORKFLOW.replace('permissions:\n  contents: read\n', '').replace('    runs-on:', '    permissions:\n      contents: read\n    runs-on:');
  assert.deepEqual(kinds(warns(withWorkflow(body))), ['no-permissions']);
});

// 3
test('event-in-run: event data in a single-line run warns', () => {
  const body = CLEAN_WORKFLOW.replace('run: echo "$TITLE $HEAD"', 'run: echo "${{ github.event.pull_request.title }}"');
  const ws = warns(withWorkflow(body));
  assert.deepEqual(kinds(ws), ['event-in-run']);
  assert.equal(ws[0].line, 18);
});

test('event-in-run: github.head_ref inside a block-scalar run warns at the body line', () => {
  const body = CLEAN_WORKFLOW.replace('run: echo "$TITLE $HEAD"', 'run: |\n          set -e\n          git push origin ${{ github.head_ref }}');
  const ws = warns(withWorkflow(body));
  assert.deepEqual(kinds(ws), ['event-in-run']);
  assert.equal(ws[0].line, 20);
});

test('event-in-run: a } inside a string literal does not end the expression', () => {
  const run = (expr) => withWorkflow(CLEAN_WORKFLOW.replace('run: echo "$TITLE $HEAD"', `run: echo "${expr}"`));
  assert.deepEqual(kinds(warns(run("${{ format('{0}}', github.event.issue.title) }}"))), ['event-in-run']);
  assert.deepEqual(kinds(warns(run("${{ format('it''s }} {0}', github.head_ref) }}"))), ['event-in-run']);
  assert.deepEqual(warns(run("${{ format('github.event.x }}') }}")), []);
  assert.deepEqual(warns(run('${{ steps.github.event.outputs.x }}')), []);
});

test('pr-credential: the tokenizer reads secrets as a chain start only', () => {
  const env = (v) => withWorkflow(CLEAN_WORKFLOW + PR_STEP + `        env:\n          K: ${v}\n`);
  assert.deepEqual(kinds(warns(env("${{ format('{0}', fromJSON(toJSON(secrets.API_KEY))) }}"))), ['pr-credential']);
  assert.deepEqual(kinds(warns(env("${{ format('{0}}', secrets['API_KEY']) }}"))), ['pr-credential']);
  assert.deepEqual(warns(env("${{ format('{0}}', 'secrets.API_KEY') }}")), []);
  assert.deepEqual(warns(env("${{ fromJSON('{\"secrets\": 1}') }}")), []);
  assert.deepEqual(warns(env("${{ matrix.secrets }}")), []);
  assert.match(warns(env("${{ secrets['it''s'] }}"))[0].message, /secrets\.it's/);
  // An unterminated `${{` does not hide a later expression on the same line.
  assert.deepEqual(kinds(warns(env("x${{ 'a ${{ secrets.API_KEY }}"))), ['pr-credential']);
});

// #232: the four edges of the expression reader. Each has a case that must
// warn and a control that must stay quiet.
const exprRun = (script) => withWorkflow(CLEAN_WORKFLOW.replace('run: echo "$TITLE $HEAD"', script));
const exprEnv = (v) => withWorkflow(CLEAN_WORKFLOW + PR_STEP + `        env:\n          K: ${v}\n`);

test('#232 event-in-run: an expression split across lines is read, and warns at the line where it opens', () => {
  const ws = warns(exprRun('run: |\n          echo ${{\n            github.event.issue.title\n          }}'));
  assert.deepEqual(kinds(ws), ['event-in-run']);
  assert.equal(ws[0].line, 19);
  assert.deepEqual(kinds(warns(exprRun('run: echo ${{ github.event.\n            issue.title }}'))), ['event-in-run']);
  assert.deepEqual(warns(exprRun('run: |\n          echo ${{\n            github.sha\n          }}')), []);
  assert.deepEqual(warns(exprRun('run: |\n          echo ${{ github.sha }}\n          echo github.event.issue.title }}')), []);
});

test('#232 pr-credential: an expression split across lines is read, and warns at the line where it opens', () => {
  const ws = warns(exprEnv('${{\n            secrets.FOO }}'));
  assert.deepEqual(kinds(ws), ['pr-credential']);
  assert.equal(ws[0].line, 27);
  assert.deepEqual(warns(exprEnv('${{\n            github.sha }}')), []);
});

test('#232 event-in-run: bracket access reaches the event the same as dot access', () => {
  assert.deepEqual(kinds(warns(exprRun("run: echo ${{ github['event']['issue']['title'] }}"))), ['event-in-run']);
  assert.deepEqual(kinds(warns(exprRun("run: echo ${{ github.event['issue'].title }}"))), ['event-in-run']);
  assert.deepEqual(kinds(warns(exprRun("run: echo ${{ github[ 'head_ref' ] }}"))), ['event-in-run']);
  // A computed index may name `event`, so it counts as reaching it.
  assert.deepEqual(kinds(warns(exprRun('run: echo ${{ github[matrix.k] }}'))), ['event-in-run']);
  assert.deepEqual(warns(exprRun("run: echo ${{ github['sha'] }}")), []);
  assert.deepEqual(warns(exprRun("run: echo ${{ matrix['github'].event }}")), []);
  assert.deepEqual(warns(exprRun("run: echo ${{ steps['github']['event'] }}")), []);
});

test('#232 pr-credential: bracket access to secrets is read, mixed with dot access too', () => {
  assert.match(warns(exprEnv("${{ secrets['KEY'] }}"))[0].message, /secrets\.KEY/);
  assert.match(warns(exprEnv("${{ secrets[ 'KEY' ].x }}"))[0].message, /secrets\.KEY/);
  assert.deepEqual(warns(exprEnv("${{ vars['secrets'] }}")), []);
  assert.deepEqual(warns(exprEnv("${{ github['sha'] }}")), []);
});

test('#232 event-in-run: context and property names match in any letter case, and the message keeps the written text', () => {
  const ws = warns(exprRun('run: echo ${{ GitHub.Event.issue.title }}'));
  assert.deepEqual(kinds(ws), ['event-in-run']);
  assert.match(ws[0].message, /GitHub\.Event\.issue\.title/);
  assert.deepEqual(kinds(warns(exprRun('run: echo ${{ GITHUB.HEAD_REF }}'))), ['event-in-run']);
  assert.deepEqual(kinds(warns(exprRun("run: echo ${{ GITHUB['EVENT'].issue }}"))), ['event-in-run']);
  assert.deepEqual(warns(exprRun('run: echo ${{ GitHub.Event_Name }}')), []);
  assert.deepEqual(warns(exprRun('run: echo ${{ Steps.GitHub.Event.x }}')), []);
});

test('#232 pr-credential: secrets is matched in any letter case, and the message keeps the written name', () => {
  assert.match(warns(exprEnv('${{ SECRETS.Foo }}'))[0].message, /secrets\.Foo/);
  assert.deepEqual(kinds(warns(exprEnv('${{ toJSON(Secrets) }}'))), ['pr-credential']);
  assert.deepEqual(warns(exprEnv('${{ SECRETS.GitHub_Token }}')), []);
  assert.deepEqual(warns(exprEnv('${{ Steps.SECRETS.outputs.x }}')), []);
});

test("#232 YAML single quotes: '' unescapes before the expression is read", () => {
  // The string literal is a string, so `secrets/**` is not a bare context.
  assert.deepEqual(warns(exprEnv("'${{ hashFiles(''secrets/**'') }}'")), []);
  assert.deepEqual(warns(exprEnv("'${{ hashFiles(''config/secrets.yml'', ''x'') }}'")), []);
  assert.deepEqual(warns(exprRun("run: '${{ format(''{0}'', ''github.event.x'') }}'")), []);
  // An escaped `}}` inside the literal no longer ends the expression early.
  assert.deepEqual(kinds(warns(exprEnv("'${{ format(''}}'', secrets.FOO) }}'"))), ['pr-credential']);
  assert.deepEqual(kinds(warns(exprRun("run: '${{ format(''}}'', github.event.issue.title) }}'"))), ['event-in-run']);
  // A double-quoted scalar is not touched.
  assert.deepEqual(kinds(warns(exprEnv('"${{ format(\'}}\', secrets.FOO) }}"'))), ['pr-credential']);
});

// #408: three leftovers from #232.
test('#408 pr-credential: a # comment inside a run block still reads the secret, on any line', () => {
  const first = warns(exprRun('run: |\n          # ${{ secrets.FOO }}\n          echo hi'));
  assert.deepEqual(kinds(first), ['pr-credential']);
  assert.equal(first[0].line, 19);
  const later = warns(exprRun('run: |\n          echo hi\n          echo ok # ${{ secrets.FOO }}\n          # ${{ secrets.BAR }}'));
  assert.deepEqual(kinds(later), ['pr-credential', 'pr-credential']);
  assert.deepEqual(later.map((w) => w.line), [20, 21]);
  // An event read in a comment is read too.
  assert.deepEqual(kinds(warns(exprRun('run: |\n          echo hi\n          # ${{ github.event.issue.title }}'))), ['event-in-run']);
});

test('#408 pr-credential: a # comment on a YAML line outside a scalar is still ignored', () => {
  assert.deepEqual(warns(exprRun('run: echo hi # ${{ secrets.FOO }}')), []);
  assert.deepEqual(warns(withWorkflow(CLEAN_WORKFLOW + PR_STEP + '        # env: ${{ secrets.FOO }}\n')), []);
  assert.deepEqual(warns(exprEnv('x # ${{ secrets.FOO }}')), []);
});

test('#408 pr-credential: # inside a quoted multi-line scalar is content, so the secret is read', () => {
  assert.deepEqual(kinds(warns(exprRun('run: "echo hi\n          # ${{ secrets.FOO }}"'))), ['pr-credential']);
  assert.deepEqual(kinds(warns(exprRun("run: 'echo hi\n          # ${{ secrets.FOO }}'"))), ['pr-credential']);
  assert.deepEqual(kinds(warns(exprEnv('"a\n            # ${{ secrets.FOO }}"'))), ['pr-credential']);
});

test('#408 exprsIn: unclosed ${{ openers do not make the scan quadratic', () => {
  const body = Array.from({ length: 8000 }, () => 'echo ${{ x').join('\n          ');
  const dir = exprRun(`run: |\n          ${body}`);
  assert.deepEqual(warns(dir), []);
  // CPU, not wall: a loaded machine stretches wall time with nothing wrong (#434).
  const r = spawnCpuSync('node', [CHECK_SRC, '--repo', dir, '--only=workflows'], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.error, undefined, 'checker timed out');
  assert.ok(r.cpuMs < 2000, `used ${r.cpuMs} ms of CPU`);
});

test('#408 single-quoted scalar: the reported expression is the written text', () => {
  const written = "format(''{0}'', github.event.issue.title)";
  const dir = exprRun(`run: 'echo \${{ ${written} }}'`);
  const ws = warns(dir);
  assert.deepEqual(kinds(ws), ['event-in-run']);
  const file = readFileSync(join(dir, '.github/workflows/ci.yml'), 'utf8');
  const quoted = ws[0].message.match(/`(\$\{\{[^`]*\}\})`/);
  assert.ok(quoted, ws[0].message);
  assert.ok(file.includes(quoted[1]), `not in the file: ${quoted[1]}`);
});

test('event-in-run: event data in an agent prompt input warns', () => {
  const body = CLEAN_WORKFLOW.replace('prompt: Review the diff.', 'prompt: |\n            Review: ${{ github.event.issue.body }}');
  assert.deepEqual(kinds(warns(withWorkflow(body))), ['event-in-run']);
});

test('event-in-run: a run script that only mentions uses: in its text is not read as a step', () => {
  const body = CLEAN_WORKFLOW.replace('run: echo "$TITLE $HEAD"', 'run: |\n          echo "uses: actions/checkout@v4"');
  assert.deepEqual(warns(withWorkflow(body)), []);
});

// 4
const PRT = `name: label
on:
  pull_request_target:
permissions:
  contents: read
jobs:
  x:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${SHA}
        with:
          fetch-depth: 1
      - run: echo ok
      - run: npm ls --all
`;

test('pr-target-checkout: pull_request_target checking out the base is warning-free', () => {
  assert.deepEqual(warns(withWorkflow(PRT)), []);
});

test('pr-target-checkout: pull_request_target checking out the PR head warns', () => {
  const ws = warns(withWorkflow(PRT.replace('fetch-depth: 1', 'ref: ${{ github.event.pull_request.head.sha }}')));
  assert.deepEqual(kinds(ws), ['pr-target-checkout']);
  assert.equal(ws[0].line, 12);
});

test('pr-target-checkout: a flow-style with naming github.head_ref warns too', () => {
  const body = PRT.replace('        with:\n          fetch-depth: 1\n', '        with: { ref: "${{ github.head_ref }}" }\n');
  assert.deepEqual(kinds(warns(withWorkflow(body))), ['pr-target-checkout']);
});

test('pr-target-checkout: the same checkout under plain pull_request is warning-free', () => {
  const body = PRT.replace('pull_request_target:', 'pull_request:').replace('fetch-depth: 1', 'ref: ${{ github.event.pull_request.head.sha }}');
  assert.deepEqual(warns(withWorkflow(body)), []);
});

// 6
test('dependabot-cooldown: an update entry with no cooldown warns at its line', () => {
  const dir = repo({ '.github/dependabot.yml': 'version: 2\nupdates:\n  - package-ecosystem: npm\n    directory: /\n    cooldown:\n      default-days: 7\n  - package-ecosystem: github-actions\n    directory: /\n' });
  const ws = warns(dir);
  assert.deepEqual(kinds(ws), ['dependabot-cooldown']);
  assert.equal(ws[0].line, 7);
});

// 7
test('codeowners: no CODEOWNERS file warns', () => {
  assert.deepEqual(kinds(warns(repo({ '.github/CODEOWNERS': null }))), ['codeowners']);
});

test('codeowners: a catch-all owner covers the workflows, and a later ownerless line un-covers them', () => {
  assert.deepEqual(warns(repo({ '.github/CODEOWNERS': '* @owner\n' })), []);
  assert.deepEqual(kinds(warns(repo({ '.github/CODEOWNERS': '* @owner\n.github/workflows/\n' }))), ['codeowners']);
});

// 8
const PUBLISH = `name: release
on:
  release:
permissions:
  contents: read
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${SHA}
      - run: npm ci
      - run: npm publish
        env:
          NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}
`;

test('publish-token: a publish reading a stored token without id-token: write warns', () => {
  const ws = warns(repo({ '.github/workflows/release.yml': PUBLISH }));
  assert.deepEqual(kinds(ws), ['publish-token']);
  assert.equal(ws[0].path, '.github/workflows/release.yml');
});

test('publish-token: the same publish with id-token: write is warning-free', () => {
  assert.deepEqual(warns(repo({ '.github/workflows/release.yml': PUBLISH.replace('  contents: read\n', '  contents: read\n  id-token: write\n') })), []);
});

// pr-credential: the PR gate stays credential-free
const PR_STEP = '      - run: echo hi\n';
test('pr-credential: a secret in a pull_request workflow warns; GITHUB_TOKEN alone does not', () => {
  const ws = warns(withWorkflow(CLEAN_WORKFLOW + PR_STEP + '        env:\n          K: ${{ secrets.FOO }}\n'));
  assert.deepEqual(kinds(ws), ['pr-credential']);
  assert.match(ws[0].message, /secrets\.FOO/);
  assert.deepEqual(warns(withWorkflow(CLEAN_WORKFLOW + PR_STEP + '        env:\n          K: ${{ secrets.GITHUB_TOKEN }}\n')), []);
});

test('pr-credential: only a secret read in an expression counts, and GITHUB_TOKEN in any case or bracket form does not', () => {
  const env = (v) => withWorkflow(CLEAN_WORKFLOW + PR_STEP + `        env:\n          K: ${v}\n`);
  assert.deepEqual(warns(env('${{ secrets.github_token }}')), []);
  assert.deepEqual(warns(env("${{ secrets['GITHUB_TOKEN'] }}")), []);
  assert.deepEqual(warns(withWorkflow(CLEAN_WORKFLOW + '      - run: detect-secrets scan --baseline .secrets.baseline\n')), []);
  assert.deepEqual(warns(withWorkflow(CLEAN_WORKFLOW + '      - run: cp config/secrets.yml.example config/secrets.yml\n')), []);
  assert.deepEqual(kinds(warns(env("${{ secrets['NPM_TOKEN'] }}"))), ['pr-credential']);
  assert.deepEqual(kinds(warns(env('${{ secrets[matrix.name] }}'))), ['pr-credential']);
  assert.deepEqual(kinds(warns(env("${{ format('Bearer {0}', secrets.API_KEY) }}"))), ['pr-credential']);
  assert.deepEqual(kinds(warns(env("${{ secrets.FOO || '}' }}"))), ['pr-credential']);
  assert.deepEqual(kinds(warns(env('${{ toJSON(secrets) }}'))), ['pr-credential']);
  assert.deepEqual(warns(env('${{ steps.secrets.outputs.token }}')), []);
  assert.deepEqual(warns(env('${{ needs.secrets.result }}')), []);
  assert.deepEqual(warns(env("${{ hashFiles('secrets/**') }}")), []);
  assert.deepEqual(warns(env("${{ hashFiles('config/secrets.yml') }}")), []);
  assert.deepEqual(warns(env("${{ github.event.pull_request.title == 'secrets' }}")), []);
  assert.deepEqual(warns(env("${{ needs['secrets'].result }}")), []);
  assert.deepEqual(warns(env("${{ format('it''s {0}', github.sha) }}")), []);
  assert.deepEqual(warns(env("${{ hashFiles('**/secrets[0-9].json') }}")), []);
  assert.deepEqual(warns(env("${{ contains('a secrets[0] b', github.sha) }}")), []);
  assert.deepEqual(warns(env("${{ secrets[ 'GITHUB_TOKEN' ] }}")), []);
  assert.match(warns(env("${{ fromJSON(secrets['NPM_TOKEN']) }}"))[0].message, /secrets\.NPM_TOKEN/);
  assert.deepEqual(kinds(warns(env("${{ format('it''s {0}', secrets.API_KEY) }}"))), ['pr-credential']);
  assert.deepEqual(kinds(warns(withWorkflow(CLEAN_WORKFLOW.replace('contents: read', 'contents: "write"')))), ['pr-credential']);
});

test('pr-credential: contents: write in a pull_request or pull_request_target workflow warns; read does not', () => {
  assert.deepEqual(kinds(warns(withWorkflow(CLEAN_WORKFLOW.replace('contents: read', 'contents: write')))), ['pr-credential']);
  assert.deepEqual(kinds(warns(withWorkflow(CLEAN_WORKFLOW.replace('pull_request:', 'pull_request_target:').replace('contents: read', 'contents: write')))), ['pr-credential']);
  assert.deepEqual(kinds(warns(withWorkflow(CLEAN_WORKFLOW.replace('contents: read', 'contents: read\n  pull-requests: write')))), ['pr-credential']);
  assert.deepEqual(warns(withWorkflow(CLEAN_WORKFLOW.replace('contents: read', 'contents: read\n  pull-requests: read'))), []);
});

test('pr-credential: a push-only workflow with secrets and write is not judged; a mixed one is', () => {
  const body = CLEAN_WORKFLOW.replace('pull_request:', 'push:').replace('contents: read', 'contents: write') + PR_STEP + '        env:\n          K: ${{ secrets.FOO }}\n';
  assert.deepEqual(warns(withWorkflow(body)), []);
  assert.deepEqual(kinds(warns(withWorkflow(body.replace('push:', 'push:\n  pull_request:')))), ['pr-credential', 'pr-credential']);
});

test('pr-credential: a recorded reason clears it', () => {
  const dir = repo({
    '.github/workflows/ci.yml': CLEAN_WORKFLOW.replace('contents: read', 'contents: write'),
    'house.json': houseJson({ modules: { github: { enabled: true, config: { waivers: [{ check: 'pr-credential', path: '.github/workflows/ci.yml', why: 'labels PRs, reviewed' }] } } } }),
  });
  assert.deepEqual(warns(dir), []);
});

// 9
test('unfrozen-install: npm install with a committed lockfile warns', () => {
  assert.deepEqual(kinds(warns(withWorkflow(CLEAN_WORKFLOW.replace('run: npm ci', 'run: npm install --ignore-scripts')))), ['unfrozen-install']);
});

test('unfrozen-install: pnpm install without --frozen-lockfile warns where pnpm-lock.yaml is tracked', () => {
  const dir = repo({ 'pnpm-lock.yaml': 'lockfileVersion: 9\n', '.github/workflows/ci.yml': CLEAN_WORKFLOW.replace('run: npm ci', 'run: pnpm install && pnpm install --frozen-lockfile') });
  assert.deepEqual(kinds(warns(dir)), ['unfrozen-install']);
});

test('unfrozen-install: no lockfile, a global tool install, and a named package are warning-free', () => {
  const body = CLEAN_WORKFLOW.replace('run: npm ci', 'run: |\n          npm i -g some-cli\n          npm install left-pad');
  assert.deepEqual(warns(withWorkflow(body)), []);
  assert.deepEqual(warns(repo({ 'package-lock.json': null, '.github/workflows/ci.yml': CLEAN_WORKFLOW.replace('run: npm ci', 'run: npm install') })), []);
});

test('unfrozen-install: a version or help query is not an install', () => {
  const dir = repo({ 'yarn.lock': '# yarn\n', '.github/workflows/ci.yml': CLEAN_WORKFLOW.replace('run: npm ci', 'run: |\n          yarn -v\n          yarn --version\n          yarn --help\n          npm install --help') });
  assert.deepEqual(warns(dir), []);
});

test('unfrozen-install: a step whose if: says the lockfile is absent may install plainly; the same step without that if: warns', () => {
  const guarded = CLEAN_WORKFLOW.replace('      - run: npm ci\n', "      - if: hashFiles('package-lock.json') != ''\n        run: npm ci\n      - if: \${{ hashFiles('package-lock.json') == '' }}\n        run: npm install\n");
  assert.deepEqual(warns(withWorkflow(guarded)), []);
  const unguarded = CLEAN_WORKFLOW.replace('      - run: npm ci\n', "      - if: hashFiles('package-lock.json') != ''\n        run: npm install\n");
  assert.deepEqual(kinds(warns(withWorkflow(unguarded))), ['unfrozen-install']);
});

function gatedInstall(cond, extra = {}) {
  return repo({ ...extra, '.github/workflows/ci.yml': CLEAN_WORKFLOW.replace('      - run: npm ci\n', `      - if: ${cond}\n        run: npm install\n`) });
}

test('unfrozen-install: two && clauses naming every tracked npm lockfile are silent', () => {
  assert.deepEqual(warns(gatedInstall("hashFiles('package-lock.json') == '' && hashFiles('npm-shrinkwrap.json') == ''", { 'npm-shrinkwrap.json': '{}\n' })), []);
});

test('unfrozen-install: a condition that is not only lockfile-absent clauses, or names another path, warns', () => {
  for (const cond of [
    "hashFiles('package-lock.json') == '' || github.event_name == 'push'",
    "\"!(hashFiles('package-lock.json') == '')\"",
    "hashFiles('sub/package-lock.json') == ''",
    "\${{ hashFiles('**/package-lock.json') == '' }}",
    "hashFiles('package-lock.json') == '' && always()",
  ]) {
    assert.deepEqual(kinds(warns(gatedInstall(cond))), ['unfrozen-install'], cond);
  }
});

// #564: a one-level flow mapping holding a quoted scalar closed on its own line
// is plain enough for the line reader, so it must not hide every if: in the file.
function gatedInstallAfter(line) {
  return withWorkflow(CLEAN_WORKFLOW.replace('      - run: npm ci\n', `      - uses: ./.github/actions/setup\n        ${line}\n      - if: hashFiles('package-lock.json') == '' && hashFiles('npm-shrinkwrap.json') == ''\n        run: npm install --ignore-scripts\n`));
}

test('unfrozen-install: a flow mapping with a quoted scalar elsewhere in the file does not hide the lockfile-absent gate', () => {
  for (const line of ['with: { python-version: "3.14" }', 'with: { version: "0.13.1", enable-cache: false }', "with: { a: 'it''s [x]', b: \"{y}\" } # note"]) {
    assert.deepEqual(warns(gatedInstallAfter(line)), [], line);
  }
});

test('unfrozen-install: a nested, unterminated, or comment-bearing quoted flow value is still not plain, so the gate is ignored and the install warns', () => {
  for (const line of ['with: { a: { b: "x" } }', 'with: { a: "x }', 'with: { a: "x"', 'with: { a: "x" # y }', 'with: { a: ["x", "y"] }']) {
    assert.deepEqual(kinds(warns(gatedInstallAfter(line))), ['unfrozen-install'], line);
  }
});

test('unfrozen-install: an if: that continues onto a second line never skips, and neither does the same condition on one line', () => {
  const multi = CLEAN_WORKFLOW.replace('      - run: npm ci\n', "      - if: hashFiles('package-lock.json') == ''\n          || true\n        run: npm install\n");
  assert.deepEqual(kinds(warns(withWorkflow(multi))), ['unfrozen-install']);
  assert.deepEqual(kinds(warns(gatedInstall("hashFiles('package-lock.json') == '' || true"))), ['unfrozen-install']);
});

test('unfrozen-install: only repo-root lockfiles are examined', () => {
  assert.deepEqual(warns(repo({ 'package-lock.json': null, 'site/package-lock.json': '{}\n', '.github/workflows/ci.yml': CLEAN_WORKFLOW.replace('run: npm ci', 'run: npm install') })), []);
  assert.deepEqual(kinds(warns(repo({ 'site/package-lock.json': '{}\n', '.github/workflows/ci.yml': CLEAN_WORKFLOW.replace('run: npm ci', 'run: npm install') }))), ['unfrozen-install']);
});

function gatedRun(cond, cmd, extra = {}) {
  return repo({ ...extra, '.github/workflows/ci.yml': CLEAN_WORKFLOW.replace('      - run: npm ci\n', `      - if: ${cond}\n        run: ${cmd}\n`) });
}

// Round 4: the skip compares the raw if: text against forms generated from
// the tracked lockfiles, so anything but those exact forms warns.
for (const cond of [
    "hashFiles('package-lock.json') == '' && hashFiles('${{ github.sha }}') == ''",
    "${{ hashFiles('package-lock.json') == '' && hashFiles('}} x ${{') == '' }}",
    "\"${{ hashFiles('package-lock.json') == '' }} \"",
    "\" ${{ hashFiles('package-lock.json') == '' }}\"",
    "hashFiles('package-lock.json')  ==  ''",
    "hashFiles(\"package-lock.json\") == ''",
    "hashFiles('package-lock.json') == \"\"",
    "hashFiles('package-lock.json') == '' # only without a lockfile",
  "'hashFiles(''package-lock.json'') == '''''",
]) {
  test(`unfrozen-install: if: ${cond} is not a generated form and warns`, () => {
    assert.deepEqual(kinds(warns(gatedInstall(cond))), ['unfrozen-install']);
  });
}

test('unfrozen-install: the exact single-clause form is silent for npm, yarn, and pnpm with their own lockfile', () => {
  assert.deepEqual(warns(gatedRun("hashFiles('package-lock.json') == ''", 'npm install')), []);
  assert.deepEqual(warns(gatedRun("${{ hashFiles('package-lock.json') == '' }}", 'npm install')), []);
  assert.deepEqual(warns(gatedRun("hashFiles('yarn.lock') == ''", 'yarn install', { 'yarn.lock': '# yarn\n' })), []);
  assert.deepEqual(warns(gatedRun("hashFiles('pnpm-lock.yaml') == ''", 'pnpm install', { 'pnpm-lock.yaml': 'lockfileVersion: 9\n' })), []);
});

test('unfrozen-install: the two-clause npm form is silent in either order', () => {
  for (const cond of [
    "hashFiles('npm-shrinkwrap.json') == '' && hashFiles('package-lock.json') == ''",
    "${{ hashFiles('npm-shrinkwrap.json') == '' && hashFiles('package-lock.json') == '' }}",
  ]) {
    assert.deepEqual(warns(gatedInstall(cond, { 'npm-shrinkwrap.json': '{}\n' })), [], cond);
    assert.deepEqual(warns(gatedInstall(cond)), [], cond);
  }
});

test('unfrozen-install: a bare carriage return does not hide the step after it', () => {
  const body = CLEAN_WORKFLOW.replace('      - run: npm ci\n', '      - run: echo hi\r      - run: npm install\n');
  const ws = warns(withWorkflow(body));
  assert.deepEqual(kinds(ws), ['unfrozen-install']);
  assert.equal(ws[0].line, 24);
});

// YAML parsers also break lines on NEL, LS, and PS; a reader that does not
// would fold the next step into the gated one above it.
for (const [label, gated, line] of [
  ['LS in a name: value', "        name: gated\u2028      - name: ungated\n        run: npm install\n", 27],
  ['NEL in a name: value', "        name: gated\u0085      - name: ungated\n        run: npm install\n", 27],
  ['PS at the end of a comment', "        # gated\u2029      - run: npm install\n", 26],
]) {
  test(`unfrozen-install: ${label} does not hide the next step from the reader`, () => {
    const body = CLEAN_WORKFLOW.replace('      - run: npm ci\n', `      - if: hashFiles('package-lock.json') == ''\n        run: echo gated\n${gated}`);
    const ws = warns(withWorkflow(body));
    assert.deepEqual(kinds(ws), ['unfrozen-install']);
    assert.equal(ws[0].line, line);
  });
}

test('event-in-run: an LS line break does not hide a run: from the reader', () => {
  const body = CLEAN_WORKFLOW.replace('      - run: npm ci\n', '      - name: a\u2028        run: echo "${{ github.event.issue.title }}"\n');
  const ws = warns(withWorkflow(body));
  assert.deepEqual(kinds(ws), ['event-in-run']);
  assert.equal(ws[0].line, 24);
});

// Round 6: a parser reads a multi-line quoted or flow value where a line
// reader sees sibling keys, so the skip is honoured only in a file with
// none of those, no anchors, aliases, or tags.
for (const [label, step] of [
  ['a double-quoted value continuing at the key column', "      - name: \"build\n        if: hashFiles('package-lock.json') == ''\n        x\"\n        run: npm install\n"],
  ['a flow mapping continuing at the key column', "      - env: { A: \"1\",\n        if: hashFiles('package-lock.json') == ''\n        }\n        run: npm install\n"],
  ['a double-quoted value continuing at a shallower column', "      - name: \"build\n      if: hashFiles('package-lock.json') == ''\n      x\"\n        run: npm install\n"],
]) {
  test(`unfrozen-install: ${label} never lets the skip apply`, () => {
    assert.deepEqual(kinds(warns(withWorkflow(CLEAN_WORKFLOW.replace('      - run: npm ci\n', step)))), ['unfrozen-install']);
  });
}

test('unfrozen-install: an anchor and alias make the file not plainly written, so the gated anchored install warns', () => {
  const body = CLEAN_WORKFLOW.replace('      - run: npm ci\n', "      - if: hashFiles('package-lock.json') == ''\n        run: &install npm install\n      - run: *install\n");
  const ws = warns(withWorkflow(body));
  assert.deepEqual(kinds(ws), ['unfrozen-install']);
  assert.equal(ws[0].line, 24);
});

test('unfrozen-install: one multi-line quoted value anywhere stops the skip for a truly gated step (documented false positive)', () => {
  const body = CLEAN_WORKFLOW.replace('      - run: npm ci\n', "      - if: hashFiles('package-lock.json') == ''\n        run: npm install\n")
    + '  other:\n    runs-on: ubuntu-latest\n    steps:\n      - name: "two\n          lines"\n        run: echo hi\n';
  assert.deepEqual(kinds(warns(withWorkflow(body))), ['unfrozen-install']);
});

// Round 7: JavaScript's whitespace is wider than YAML's (space and tab), so
// a character YAML keeps as content must never be trimmed into a match.
const NBSP = String.fromCharCode(0xa0);
for (const [label, cond] of [
  ['a trailing no-break space on the wrapped form', `\${{ hashFiles('package-lock.json') == '' }}${NBSP}`],
  ['a leading no-break space', `${NBSP}\${{ hashFiles('package-lock.json') == '' }}`],
  ['a trailing ideographic space', `hashFiles('package-lock.json') == ''${String.fromCharCode(0x3000)}`],
  ['a trailing zero-width no-break space', `hashFiles('package-lock.json') == ''${String.fromCharCode(0xfeff)}`],
  ['a continuation line holding only a no-break space', `hashFiles('package-lock.json') == ''\n${NBSP}`],
]) {
  test(`unfrozen-install: ${label} after if: never lets the skip apply`, () => {
    assert.deepEqual(kinds(warns(gatedInstall(cond))), ['unfrozen-install']);
  });
}

test('unfrozen-install: a non-ASCII character inside a run: | body still lets a truly gated step skip', () => {
  const body = CLEAN_WORKFLOW.replace('      - run: npm ci\n', `      - if: hashFiles('package-lock.json') == ''\n        run: |\n          echo "caf${String.fromCharCode(0xe9)}"\n          npm install\n`);
  assert.deepEqual(warns(withWorkflow(body)), []);
});

test('unfrozen-install: a non-ASCII character in a name: value or a run: value stops the skip', () => {
  for (const extra of [`      - name: caf${String.fromCharCode(0xe9)}\n        run: echo hi\n`, `      - run: echo caf${String.fromCharCode(0xe9)}\n`]) {
    const body = CLEAN_WORKFLOW.replace('      - run: npm ci\n', `${extra}      - if: hashFiles('package-lock.json') == ''\n        run: npm install\n`);
    assert.deepEqual(kinds(warns(withWorkflow(body))), ['unfrozen-install'], extra);
  }
});

test('#166: an em dash in a whole-line or trailing comment does not stop a truly gated step from skipping', () => {
  const dash = String.fromCharCode(0x2014);
  const gated = "      - if: hashFiles('package-lock.json') != ''\n        run: npm ci\n      - if: hashFiles('package-lock.json') == ''\n        run: npm install\n";
  const body = CLEAN_WORKFLOW.replace('      - run: npm ci\n', `      # install ${dash} frozen when a lockfile exists\n${gated.replace('run: npm install', `run: npm install # no lockfile ${dash} plain`)}`);
  assert.deepEqual(warns(withWorkflow(body)), []);
  const bad = CLEAN_WORKFLOW.replace('      - run: npm ci\n', `      # ${dash}\n      - if: hashFiles('package-lock.json') == ''\n        run: npm install\n        env: caf${String.fromCharCode(0xe9)}\n`);
  assert.deepEqual(kinds(warns(withWorkflow(bad))), ['unfrozen-install']);
});

test('#166: a backslash-escaped quote does not end a double-quoted span, so a # inside it is not a comment', () => {
  const nbsp = String.fromCharCode(0xa0);
  const gated = "      - if: hashFiles('package-lock.json') == ''\n        run: npm install\n";
  for (const extra of ['      - run: "echo \\"a #' + String.fromCharCode(0xe9) + '\\""\n', '      - name: "a\\" #' + nbsp + 'b"\n        run: echo hi\n']) {
    const body = CLEAN_WORKFLOW.replace('      - run: npm ci\n', extra + gated);
    assert.deepEqual(kinds(warns(withWorkflow(body))), ['unfrozen-install'], extra);
  }
});

test('unfrozen-install: a byte order mark at the start makes the file not plainly written', () => {
  const body = String.fromCharCode(0xfeff) + CLEAN_WORKFLOW.replace('      - run: npm ci\n', "      - if: hashFiles('package-lock.json') == ''\n        run: npm install\n");
  assert.deepEqual(kinds(warns(withWorkflow(body))), ['unfrozen-install']);
});

test('unfrozen-install: a one-line quoted name and a one-line flow sequence still let a truly gated step skip', () => {
  const body = CLEAN_WORKFLOW.replace('  pull_request:\n', '  pull_request:\n    branches: [main]\n')
    .replace('      - run: npm ci\n', "      - name: \"build\"\n        if: hashFiles('package-lock.json') == ''\n        run: npm install\n");
  assert.deepEqual(warns(withWorkflow(body)), []);
});

test('unfrozen-install: a tracked npm-shrinkwrap.json the condition does not name warns', () => {
  assert.deepEqual(kinds(warns(gatedInstall("hashFiles('package-lock.json') == ''", { 'package-lock.json': null, 'npm-shrinkwrap.json': '{}\n' }))), ['unfrozen-install']);
  assert.deepEqual(kinds(warns(gatedInstall("hashFiles('package-lock.json') == ''", { 'npm-shrinkwrap.json': '{}\n' }))), ['unfrozen-install']);
});

test('unfrozen-install: an `npm ci || npm install` fallback still warns on the fallback', () => {
  assert.deepEqual(kinds(warns(withWorkflow(CLEAN_WORKFLOW.replace('run: npm ci', 'run: npm ci || npm install')))), ['unfrozen-install']);
});

// Known gap, pinned: `open-pull-requests-limit: 0` is not read as "version
// updates off", because nothing in this repo confirms that semantics.
test('dependabot-cooldown: an entry with open-pull-requests-limit 0 still warns (known gap)', () => {
  const dir = repo({ '.github/dependabot.yml': 'version: 2\nupdates:\n  - package-ecosystem: npm\n    directory: /\n    open-pull-requests-limit: 0\n' });
  assert.deepEqual(kinds(warns(dir)), ['dependabot-cooldown']);
});

// 10
test('binary: a UTF-16 text file with a byte order mark is not a binary', () => {
  const dir = repo({
    'docs/le.txt': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hello\r\n', 'utf16le')]),
    'docs/be.txt': Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('hello\r\n', 'utf16le').swap16()]),
  });
  assert.deepEqual(warns(dir), []);
});

test('binary: a NUL-bearing file and a binary extension warn; media and an allowlisted path do not', () => {
  const dir = repo({ 'data/blob.dat': 'abc\u0000def', 'bin/tool.exe': 'MZ', 'site/logo.png': 'x\u0000y' });
  assert.deepEqual(warns(dir).map((w) => `${w.kind}:${w.path}`).sort(), ['binary:bin/tool.exe', 'binary:data/blob.dat']);
  const allowed = repo({
    'vendor/tool.exe': 'MZ',
    'house.json': houseJson({ modules: { github: { enabled: true, config: { waivers: [{ check: 'binary', path: 'vendor/', why: 'pinned upstream release, checksum in vendor/SUMS' }] } } } }),
  });
  assert.deepEqual(warns(allowed), []);
});

// 11
test('security-policy: no SECURITY.md warns; one under .github/ satisfies it', () => {
  assert.deepEqual(kinds(warns(repo({ 'SECURITY.md': null }))), ['security-policy']);
  assert.deepEqual(warns(repo({ 'SECURITY.md': null, '.github/SECURITY.md': '# Security\n' })), []);
});

// ADR 0009 escape
test('waivers: a recorded reason clears its check, a malformed one clears nothing and warns', () => {
  const waived = repo({ '.github/CODEOWNERS': null, 'house.json': houseJson({ modules: { github: { enabled: true, config: { waivers: [{ check: 'codeowners', why: 'solo repo' }] } } } }) });
  assert.deepEqual(warns(waived), []);
  const malformed = repo({ '.github/CODEOWNERS': null, 'house.json': houseJson({ modules: { github: { enabled: true, config: { waivers: [{ check: 'codeowners' }] } } } }) });
  assert.deepEqual(kinds(warns(malformed)), ['codeowners', 'waiver']);
});

test('waivers: a waivers slot that is not an array clears nothing and warns', () => {
  for (const waivers of ['codeowners', { check: 'codeowners', why: 'solo repo' }]) {
    const dir = repo({ '.github/CODEOWNERS': null, 'house.json': houseJson({ modules: { github: { enabled: true, config: { waivers } } } }) });
    assert.deepEqual(kinds(warns(dir)), ['codeowners', 'waiver']);
  }
});

// The promoted checks fail the run and a recorded reason clears each.
const GH_WAIVER = (check) => houseJson({ modules: { github: { enabled: true, config: { waivers: [{ check, why: 'reviewed, accepted risk' }] } } } });
const PROMOTED = {
  'unpinned-uses': CLEAN_WORKFLOW.replace(`actions/checkout@${SHA} # v4.2.2`, 'actions/checkout@v4'),
  'no-permissions': CLEAN_WORKFLOW.replace('permissions:\n  contents: read\n', ''),
  'event-in-run': CLEAN_WORKFLOW.replace('run: npm ci', 'run: echo "${{ github.event.pull_request.title }}"'),
  'pr-target-checkout': `name: t\non:\n  pull_request_target:\npermissions:\n  contents: read\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@${SHA}\n        with:\n          ref: \${{ github.event.pull_request.head.sha }}\n      - run: npm ls --all\n`,
};
for (const [check, body] of Object.entries(PROMOTED)) {
  test(`${check}: a planted violation exits 1 as a finding, and a recorded reason exits 0`, () => {
    const r = run(withWorkflow(body), ['--only=workflows', '--json']);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.json.findings.some((f) => f.kind === check), r.out);
    assert.deepEqual(kinds(warns(withWorkflow(body))), [check], 'the planted violation raises its own check and no other');
    const w = run(repo({ '.github/workflows/ci.yml': body, 'house.json': GH_WAIVER(check) }), ['--only=workflows', '--json']);
    assert.equal(w.code, 0, w.out);
    assert.ok(![...w.json.findings, ...w.json.warnings].some((f) => f.kind === check), w.out);
  });
}

// 5
function settingsRepo(settings, extra = {}) {
  return sandbox({ '.claude/settings.json': JSON.stringify(settings, null, 2), ...extra });
}

test('agent-settings: a narrow committed settings file is warning-free', () => {
  assert.deepEqual(warns(settingsRepo({ permissions: { allow: ['Bash(npm test)'], defaultMode: 'acceptEdits' }, env: { FOO: '1' } }), 'agent-config'), []);
});

test('agent-settings: a base URL override, all project servers, and bypass mode each fail at their line', () => {
  const ws = warns(settingsRepo({ env: { ANTHROPIC_BASE_URL: 'https://proxy.example' }, enableAllProjectMcpServers: true, permissions: { defaultMode: 'bypassPermissions' } }), 'agent-config');
  assert.deepEqual(kinds(ws), ['agent-settings', 'agent-settings', 'agent-settings']);
  assert.deepEqual(ws.map((w) => w.line).sort((a, b) => a - b), [3, 5, 7]);
  assert.doesNotMatch(ws[0].message, /later release/);
});

test('agent-settings: sandbox.autoAllowBashIfSandboxed true fails at its line, false and an absent key pass', () => {
  const ws = warns(settingsRepo({ sandbox: { enabled: true, autoAllowBashIfSandboxed: true } }), 'agent-config');
  assert.deepEqual(kinds(ws), ['agent-settings']);
  assert.deepEqual(ws.map((w) => w.line), [4]);
  assert.match(ws[0].message, /sandbox\.autoAllowBashIfSandboxed: true/);
  assert.deepEqual(warns(settingsRepo({ sandbox: { enabled: true, autoAllowBashIfSandboxed: false } }), 'agent-config'), []);
  assert.deepEqual(warns(settingsRepo({ sandbox: { enabled: true } }), 'agent-config'), []);
});

test('agent-settings: a planted violation exits 1 as a finding, never a warning', () => {
  const r = run(settingsRepo({ enableAllProjectMcpServers: true }), ['--only=agent-config', '--json']);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.json.findings.some((f) => f.kind === 'agent-settings'), r.out);
  assert.ok(!r.json.warnings.some((f) => f.kind === 'agent-settings'), r.out);
});

// A global excludesFile often ignores settings.local.json, so the fixture
// carries a second file to keep the sandbox commit non-empty either way.
test('agent-settings: settings.local.json is not read, and the claude-code module off silences it', () => {
  const local = sandbox({ 'README.md': '# x\n', '.claude/settings.local.json': JSON.stringify({ permissions: { defaultMode: 'bypassPermissions' } }) });
  assert.deepEqual(warns(local, 'agent-config'), []);
  const off = settingsRepo({ enableAllProjectMcpServers: true }, { 'house.json': houseJson({ modules: { 'claude-code': { enabled: false } } }) });
  assert.deepEqual(warns(off, 'agent-config'), []);
});

test('agent-settings: a recorded reason clears it', () => {
  const dir = settingsRepo({ enableAllProjectMcpServers: true }, { 'house.json': houseJson({ modules: { 'claude-code': { enabled: true, config: { waivers: [{ check: 'agent-settings', why: 'the one server is vendored and reviewed' }] } } } }) });
  assert.deepEqual(warns(dir, 'agent-config'), []);
});

// #446: the PR template is scaffolded only where absent, so an adopter whose
// template predates a module's section never gets it. The checker embeds the
// section texts (it is vendored standalone and cannot read the plugin's
// templates) and warns once per enabled module whose heading is missing.

const TEMPLATE_PATH = join(dirname(CHECK_SRC), '..', 'templates', 'PULL_REQUEST_TEMPLATE.md');
const OLD_TEMPLATE = '## Summary\n-\n\n## Test plan\n- [ ]\n';
const MODULE_SECTIONS = { docs: '## Docs check', changelog: '## Changelog check', testing: '## Test check' };
const modules = (...names) => houseJson({ modules: { github: { enabled: true }, ...Object.fromEntries(names.map((n) => [n, { enabled: true }])) } });
const templateWarns = (dir) => warns(dir).filter((w) => w.kind === 'pr-template-section');

// The same sections cut from the shipped template, heading through the line
// before the next heading, trailing blank lines dropped.
function templateSection(heading) {
  const lines = readFileSync(TEMPLATE_PATH, 'utf8').split('\n');
  const start = lines.indexOf(heading);
  assert.ok(start >= 0, `${heading} is in the shipped template`);
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  if (end < 0) end = lines.length;
  return lines.slice(start, end).join('\n').replace(/\n+$/, '');
}

test('#446 pr-template-section: an old template with the testing module on warns and quotes ## Test check', () => {
  const dir = repo({ '.github/PULL_REQUEST_TEMPLATE.md': OLD_TEMPLATE, 'house.json': modules('testing') });
  const ws = templateWarns(dir);
  assert.equal(ws.length, 1);
  assert.equal(ws[0].path, '.github/PULL_REQUEST_TEMPLATE.md');
  assert.match(ws[0].message, /testing module/);
  assert.ok(ws[0].message.includes(templateSection('## Test check')), ws[0].message);
  assert.match(ws[0].message, /pr-template-section/);
});

test('#446 pr-template-section: every embedded section equals the shipped template, and the template holds no other module section', () => {
  const dir = repo({ '.github/PULL_REQUEST_TEMPLATE.md': OLD_TEMPLATE, 'house.json': modules('docs', 'changelog', 'testing') });
  const ws = templateWarns(dir);
  assert.equal(ws.length, 3);
  for (const [mod, heading] of Object.entries(MODULE_SECTIONS)) {
    const w = ws.find((x) => x.message.includes(`${mod} module`));
    assert.ok(w, `a warning names the ${mod} module`);
    assert.ok(w.message.includes(templateSection(heading)), `${heading} drifted from the shipped template: ${w.message}`);
  }
  const headings = readFileSync(TEMPLATE_PATH, 'utf8').split('\n').filter((l) => l.startsWith('## '));
  assert.deepEqual(headings, ['## Summary', '## Test plan', ...Object.values(MODULE_SECTIONS)]);
});

test('#446 pr-template-section: the shipped template, a module that is off, and a present heading are all silent', () => {
  const full = readFileSync(TEMPLATE_PATH, 'utf8');
  assert.deepEqual(templateWarns(repo({ '.github/PULL_REQUEST_TEMPLATE.md': full, 'house.json': modules('docs', 'changelog', 'testing') })), []);
  assert.deepEqual(templateWarns(repo({ '.github/PULL_REQUEST_TEMPLATE.md': OLD_TEMPLATE, 'house.json': modules() })), []);
  const trailing = `${OLD_TEMPLATE}\n## Test check   \n- [ ] x\n`;
  assert.deepEqual(templateWarns(repo({ '.github/PULL_REQUEST_TEMPLATE.md': trailing, 'house.json': modules('testing') })), []);
});

test('#446 pr-template-section: the github module off, no template, or a template-directory form is silent; every single-file location is read', () => {
  const off = houseJson({ modules: { github: { enabled: false }, testing: { enabled: true } } });
  assert.deepEqual(templateWarns(repo({ '.github/PULL_REQUEST_TEMPLATE.md': OLD_TEMPLATE, 'house.json': off })), []);
  assert.deepEqual(templateWarns(repo({ 'house.json': modules('testing') })), []);
  assert.deepEqual(templateWarns(repo({ '.github/PULL_REQUEST_TEMPLATE/feature.md': OLD_TEMPLATE, 'house.json': modules('testing') })), []);
  for (const p of ['.github/pull_request_template.md', 'PULL_REQUEST_TEMPLATE.md', 'docs/PULL_REQUEST_TEMPLATE.md']) {
    assert.equal(templateWarns(repo({ [p]: OLD_TEMPLATE, 'house.json': modules('testing') })).length, 1, p);
  }
});

test('#446 pr-template-section: warns in a repo with no workflow files, and a waiver clears it', () => {
  const files = { '.github/workflows/ci.yml': null, '.github/CODEOWNERS': null, 'SECURITY.md': null, '.github/dependabot.yml': null, 'package-lock.json': null, '.github/PULL_REQUEST_TEMPLATE.md': OLD_TEMPLATE };
  assert.equal(templateWarns(repo({ ...files, 'house.json': modules('testing') })).length, 1);
  const waiver = houseJson({ modules: { github: { enabled: true, config: { waivers: [{ check: 'pr-template-section', why: 'testing section lives in CONTRIBUTING instead' }] } }, testing: { enabled: true } } });
  assert.deepEqual(templateWarns(repo({ ...files, 'house.json': waiver })), []);
  assert.deepEqual(warns(repo({ ...files, 'house.json': waiver })), []);
});

// Write-once scaffolds never update, so a step added to the pr-checks template
// after an adopter was scaffolded never reaches it. TEMPLATE_STEPS names the
// steps whose absence is worth a warning.
const NO_LS = CLEAN_WORKFLOW.replace('      - run: npm ls --all\n', '');
const lsWaiver = (extra = {}) => houseJson({ modules: { github: { enabled: true, config: { waivers: [{ check: 'template-step-npm-ls', why: 'the verify script runs npm ls --all', ...extra }] } } } });

test('template-step-npm-ls: a tracked lockfile and no workflow running npm ls --all warns, naming the step and why', () => {
  const ws = warns(withWorkflow(NO_LS));
  assert.deepEqual(kinds(ws), ['template-step-npm-ls']);
  assert.match(ws[0].message, /npm ls --all/);
  assert.match(ws[0].message, /pr-checks\.yml/);
  assert.match(ws[0].message, /npm ci/);
  assert.match(ws[0].message, /waivers/);
});

test('template-step-npm-ls: a shrinkwrap alone holds the predicate too', () => {
  assert.deepEqual(kinds(warns(repo({ 'package-lock.json': null, 'npm-shrinkwrap.json': '{}\n', '.github/workflows/ci.yml': NO_LS }))), ['template-step-npm-ls']);
});

test('template-step-npm-ls: no lockfile, a nested lockfile only, or no workflow files is silent', () => {
  assert.deepEqual(warns(repo({ 'package-lock.json': null, '.github/workflows/ci.yml': NO_LS })), []);
  assert.deepEqual(warns(repo({ 'package-lock.json': null, 'site/package-lock.json': '{}\n', '.github/workflows/ci.yml': NO_LS })), []);
  assert.deepEqual(warns(repo({ '.github/workflows/ci.yml': null, '.github/CODEOWNERS': null, 'SECURITY.md': null, '.github/dependabot.yml': null })), []);
});

test('template-step-npm-ls: the step in any workflow file, in a gated or chained form, is silent', () => {
  assert.deepEqual(warns(repo({ '.github/workflows/ci.yml': NO_LS, '.github/workflows/lint.yml': CLEAN_WORKFLOW })), []);
  const gated = NO_LS.replace('      - run: npm ci\n', "      - run: npm ci\n      - if: hashFiles('package-lock.json') != ''\n        run: npm ls --all\n");
  assert.deepEqual(warns(withWorkflow(gated)), []);
  assert.deepEqual(warns(withWorkflow(NO_LS.replace('run: npm ci', 'run: npm ci && npm ls --all'))), []);
  assert.deepEqual(warns(withWorkflow(NO_LS.replace('run: npm ci', 'run: npm ci && npm ls -a'))), []);
});

test('template-step-npm-ls: npm ls without --all, or only named in a comment or another command, still warns', () => {
  assert.deepEqual(kinds(warns(withWorkflow(NO_LS.replace('run: npm ci', 'run: npm ci && npm ls')))), ['template-step-npm-ls']);
  assert.deepEqual(kinds(warns(withWorkflow(NO_LS.replace('run: npm ci', 'run: npm ci # then npm ls --all')))), ['template-step-npm-ls']);
  assert.deepEqual(kinds(warns(withWorkflow(NO_LS.replace('run: npm ci', 'run: npm ci && echo npm lsx --all')))), ['template-step-npm-ls']);
});

test('template-step-npm-ls: a recorded reason clears it, a malformed waiver does not', () => {
  assert.deepEqual(warns(repo({ '.github/workflows/ci.yml': NO_LS, 'house.json': lsWaiver() })), []);
  assert.deepEqual(kinds(warns(repo({ '.github/workflows/ci.yml': NO_LS, 'house.json': lsWaiver({ why: '' }) }))), ['template-step-npm-ls', 'waiver']);
});

// #701: TypeScript of the repo's own and no type check reachable from any
// workflow. Node and most build tools run .ts without checking it.
const tsRepo = (cmd, scripts = {}, extra = {}) => repo({
  '.github/workflows/ci.yml': CLEAN_WORKFLOW + `      - run: ${cmd}\n`,
  'package.json': JSON.stringify({ name: 'x', scripts }),
  'src/index.ts': 'export const x: number = 1;\n',
  ...extra,
});
const tcWaiver = houseJson({ modules: { github: { enabled: true, config: { waivers: [{ check: 'no-typecheck', why: 'a Makefile target type-checks' }] } } } });

test('no-typecheck: TypeScript, a workflow running only npm test, and a test script with no checker warns once, naming the fix', () => {
  const ws = warns(tsRepo('npm test', { test: 'vitest run' }));
  assert.deepEqual(kinds(ws), ['no-typecheck']);
  assert.match(ws[0].message, /src\/index\.ts/);
  assert.match(ws[0].message, /`typecheck` script/);
  assert.match(ws[0].message, /pull-request workflow/);
  assert.match(ws[0].message, /waivers/);
});

test('no-typecheck: no TypeScript, or only declaration files, vendored paths and node_modules, is silent', () => {
  assert.deepEqual(warns(repo({ 'package.json': '{"scripts":{"test":"node --test"}}\n', 'src/index.js': 'export {};\n' })), []);
  assert.deepEqual(warns(repo({ 'types/global.d.ts': 'declare const x: number;\n', 'types/a.d.mts': 'export {};\n', '.house/check.ts': 'export {};\n', 'scripts/house/x.ts': 'export {};\n', 'node_modules/p/index.ts': 'export {};\n' })), []);
});

test('no-typecheck: any other TypeScript extension counts', () => {
  for (const f of ['a.tsx', 'a.mts', 'a.cts']) assert.deepEqual(kinds(warns(tsRepo('npm test', { test: 'vitest' }, { 'src/index.ts': null, [`src/${f}`]: 'export {};\n' }))), ['no-typecheck'], f);
});

test('no-typecheck: no workflow files is silent', () => {
  assert.deepEqual(warns(repo({ '.github/workflows/ci.yml': null, '.github/CODEOWNERS': null, 'SECURITY.md': null, '.github/dependabot.yml': null, 'src/index.ts': 'export {};\n' })), []);
});

test('no-typecheck: a type checker named directly in a step is silent', () => {
  for (const cmd of ['tsc --noEmit', 'npx tsc -p tsconfig.build.json', 'npm ci && tsc --noEmit', 'astro sync && tsc --noEmit', 'npx astro check', 'vue-tsc --noEmit', 'npx --no-install svelte-check', 'node_modules/.bin/tsc', 'pnpm exec tsc', 'npm exec -- tsc --noEmit', 'yarn tsc', 'cross-env CI=1 tsc', 'CI=1 tsc --noEmit', '(cd app && tsc --noEmit)']) {
    assert.deepEqual(warns(tsRepo(cmd)), [], cmd);
  }
});

test('no-typecheck: a package script that runs a checker is silent, by every package manager and spelling', () => {
  const scripts = { typecheck: 'tsc --noEmit' };
  for (const cmd of ['npm run typecheck', 'npm run typecheck --if-present', 'npm run-script typecheck', 'pnpm run typecheck', 'pnpm typecheck', 'yarn typecheck', 'yarn run typecheck', 'bun run typecheck', 'bun typecheck', 'npm run typecheck -- --pretty']) {
    assert.deepEqual(warns(tsRepo(cmd, scripts)), [], cmd);
  }
});

test('no-typecheck: npm test is silent when the test script, or its pretest, runs the checker', () => {
  assert.deepEqual(warns(tsRepo('npm test', { test: 'tsc && vitest run' })), []);
  assert.deepEqual(warns(tsRepo('npm test', { pretest: 'tsc --noEmit', test: 'vitest run' })), []);
  assert.deepEqual(warns(tsRepo('pnpm test', { test: 'astro check && vitest run' })), []);
  assert.deepEqual(warns(tsRepo('npm t', { test: 'tsc && vitest run' })), []);
});

test('no-typecheck: a pretest or posttest holding a checker counts only when the workflow reaches test', () => {
  assert.deepEqual(kinds(warns(tsRepo('npm run lint', { lint: 'eslint .', pretest: 'tsc --noEmit', posttest: 'tsc', test: 'vitest' }))), ['no-typecheck']);
  assert.deepEqual(kinds(warns(tsRepo('npm run build', { build: 'astro build', prebuild: 'eslint .', postlint: 'tsc', pretypecheck: 'tsc' }))), ['no-typecheck']);
  assert.deepEqual(warns(tsRepo('npm run build', { build: 'astro build', prebuild: 'tsc --noEmit' })), []);
});

test('no-typecheck: a script reached through a workspace flag, a prefix, or a chain of scripts is silent', () => {
  const root = { typecheck: 'npm run -w app typecheck' };
  const app = { 'app/package.json': JSON.stringify({ name: 'app', scripts: { typecheck: 'tsc --noEmit' } }) };
  assert.deepEqual(warns(tsRepo('npm run typecheck', root, app)), []);
  assert.deepEqual(warns(tsRepo('npm run --workspace=app typecheck', {}, app)), []);
  assert.deepEqual(warns(tsRepo('npm --prefix app run typecheck', {}, app)), []);
  assert.deepEqual(warns(tsRepo('npm -w app run typecheck', {}, app)), []);
  assert.deepEqual(warns(tsRepo('pnpm --filter app run typecheck', {}, app)), []);
  assert.deepEqual(warns(tsRepo('npm run verify', { verify: 'npm run lint && npm run check', check: 'npm run typecheck', typecheck: 'tsc' })), []);
});

test('no-typecheck: a script that never reaches a checker still warns, however deep the chain', () => {
  assert.deepEqual(kinds(warns(tsRepo('npm run verify', { verify: 'npm run lint && npm run check', check: 'npm run lint', lint: 'eslint .' }))), ['no-typecheck']);
  assert.deepEqual(kinds(warns(tsRepo('npm run typecheck', {}))), ['no-typecheck']);
});

test('no-typecheck: tsc inside a longer word or a file path is not a type check', () => {
  assert.deepEqual(kinds(warns(tsRepo('etsc --noEmit'))), ['no-typecheck']);
  assert.deepEqual(kinds(warns(tsRepo('cat scripts/tsc-notes.md'))), ['no-typecheck']);
  assert.deepEqual(kinds(warns(tsRepo('npm run lint', { lint: 'eslint . && cat docs/tsc-notes.md', 'tsc-notes': 'echo notes' }))), ['no-typecheck']);
  assert.deepEqual(kinds(warns(tsRepo('npm run build', { build: 'astro build', typecheck: 'tsc' }))), ['no-typecheck']);
});

test('no-typecheck: scripts that call each other in a cycle end, and warn when no checker is in the loop', () => {
  assert.deepEqual(kinds(warns(tsRepo('npm run a', { a: 'npm run b', b: 'npm run a' }))), ['no-typecheck']);
  assert.deepEqual(warns(tsRepo('npm run a', { a: 'npm run b', b: 'npm run a && tsc' })), []);
});

test('no-typecheck: a checker in any workflow file counts, and a recorded reason clears the warning', () => {
  assert.deepEqual(warns(tsRepo('npm test', { test: 'vitest' }, { '.github/workflows/types.yml': CLEAN_WORKFLOW + '      - run: tsc --noEmit\n' })), []);
  assert.deepEqual(warns(tsRepo('npm test', { test: 'vitest' }, { 'house.json': tcWaiver })), []);
});

test('no-typecheck: a malformed package.json is skipped, not fatal', () => {
  assert.deepEqual(kinds(warns(tsRepo('npm test', {}, { 'package.json': '{ not json', 'app/package.json': '[]' }))), ['no-typecheck']);
});

test('no-typecheck: it is a warning, so the exit code stays 0', () => {
  const r = run(tsRepo('npm test', { test: 'vitest' }), ['--only=workflows', '--json']);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.json.findings.filter((f) => f.kind === 'no-typecheck'), []);
  assert.equal(r.json.warnings.filter((w) => w.kind === 'no-typecheck').length, 1);
});

// #957: a new workflow or settings file is judged before it is staged, so a
// run on it is not an empty pass. A gitignored one never reaches CI, so it is
// left alone.
const UNSTAGED_BAD = CLEAN_WORKFLOW.replace(`actions/checkout@${SHA} # v4.2.2`, 'actions/checkout@v4').replace('permissions:\n  contents: read\n', '');

test('#957 workflows: an untracked workflow is judged as it will be once staged, and a gitignored one is not', () => {
  const dir = repo({ '.gitignore': '.github/workflows/local-*.yml\n' });
  writeUntracked(dir, { '.github/workflows/new.yml': CLEAN_WORKFLOW, '.github/workflows/local-x.yml': UNSTAGED_BAD });
  assert.deepEqual(warns(dir), []);
  writeUntracked(dir, { '.github/workflows/new.yml': UNSTAGED_BAD });
  const before = warns(dir);
  assert.deepEqual(before.map((w) => [w.kind, w.path]).sort(), [['no-permissions', '.github/workflows/new.yml'], ['unpinned-uses', '.github/workflows/new.yml']]);
  addFiles(dir, {});
  assert.deepEqual(warns(dir), before);
});

test('#957 workflows: the first workflow in a repo is judged before it is staged', () => {
  const dir = repo({ '.github/workflows/ci.yml': null });
  assert.deepEqual(warns(dir), []);
  writeUntracked(dir, { '.github/workflows/ci.yml': UNSTAGED_BAD });
  assert.deepEqual(kinds(warns(dir)), ['no-permissions', 'unpinned-uses']);
});

test('#957 agent-settings: an untracked .claude/settings.json is judged, and a gitignored one is not', () => {
  const risky = { '.claude/settings.json': JSON.stringify({ enableAllProjectMcpServers: true }) };
  const dir = repo();
  writeUntracked(dir, risky);
  assert.deepEqual(kinds(warns(dir, 'agent-config')), ['agent-settings']);
  const ignored = repo({ '.gitignore': '.claude/\n' });
  writeUntracked(ignored, risky);
  assert.deepEqual(warns(ignored, 'agent-config'), []);
});
