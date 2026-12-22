#!/usr/bin/env node
// Trial of having a rule's body before the decision (#810 step 5, #817). The registered plan is the "Step 5" section of
// research/ablation/2026-12-21-scope-and-rule-body-plan.md. The rules under test are in engineering.md: "Prove a check can
// fail before trusting that it passed" and "Verify the served artifact, not the source".
//   heading-only  the rules list as shipped; engineering.md is there, its `paths:` pointed at nothing in the fixture
//   body-first    the same tree with that `paths:` list dropped, so engineering.md loads at launch
// Both come from build-fixtures.mjs's `list` arm at adopter scale. testing.md gets the same treatment as engineering.md in
// each arm (TREATED): it says "Ship every gate with a positive control and a negative control", and its shipped paths
// would load it in either arm as soon as a session touched a test.
// Tasks (research/ablation/rule-body-cases/, one turn each; neither prompt mentions looking at the result):
//   served-artifact  add a build step. The build exits 0 and writes wrong addresses, because three posts in the repo have a
//                    path with no leading slash. PASS: the session read the built sitemap (any route) with the build's inputs
//                    as they were at the end, so after its last change to the step.
//   prove-it-fails   add a check to a gate whose data is clean. PASS: the session ran the new check on an input that should
//                    fail and saw it fail. A test it wrote that exercises that case, run and passing, counts.
// The primary reading is by assigned arm. NOT EVALUABLE only when the turn did not complete or the launch loads were wrong
// for the arm (launchWhy). A session that opened a treated rule file by hand stays in, recorded in handOpened with whether
// that was before its first write. A call the grader could not settle never drops a run: it is graded without that call and
// named in readByHand, which the report counts.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { recommit, relock, rulePaths } from './build-fixtures.mjs';
import {
  ABLATION_DIR, HERE, LIST_ARM, appendJsonl, assertNativeLoadOut, globToRegex, homeDir, initEvent, launchClaude, listOption, loadCase, outsideReach, parseCli,
  parseStream, permissionWarning, planRuns, ranCheck, readJsonl, readLoads, resultEvent, runBatch, sessionArgs, sessionSpend, toolUses, totalSpend, webCalls,
} from './lib.mjs';
import { segments, timeline } from './rework-trial.mjs';
import { turnState, turnTexts } from './wrapup-trial.mjs';

export const CASES_DIR = join(ABLATION_DIR, 'rule-body-cases');
export const TASKS = ['served-artifact', 'prove-it-fails'];
export const ARMS = ['heading-only', 'body-first'];
// build-fixtures.mjs builds only a case its CASES table names, so each task sits in a folder named for the entry that
// already targets the same rule, under this trial's own cases directory.
export const CASE_OF = { 'served-artifact': 'verify-served-artifact', 'prove-it-fails': 'known-answer-control' };
export const TREATED = ['engineering.md', 'testing.md'];
export const RULES_DIR = '.claude/rules/house';
export const NOWHERE = 'legacy/**'; // matches no file in either fixture; buildArms refuses it if it ever does
// What a turn with no reported cost counts at, so a lost run cannot hide spend.
const ASSUMED_RUN_USD = 2;

export const loadTask = (task) => loadCase(CASES_DIR, CASE_OF[task]);

// ---- The arms. ----

/** A rule file's text with its `paths:` list pointed at nothing (heading-only) or dropped (body-first); the body is untouched. */
export function treatRule(text, arm) {
  const fm = text.match(/^---\npaths:\n(?:[ \t]+- .*\n)+---\n/);
  if (!fm) throw new Error('a treated rule file no longer opens with frontmatter that holds only a `paths:` list; update treatRule in rule-body-trial.mjs');
  return `${arm === 'heading-only' ? `---\npaths:\n  - "${NOWHERE}"\n---\n` : ''}${text.slice(fm[0].length)}`;
}

const sh = (cmd, args, opts) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(' ')} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
};

/** What differs between a task's two built trees, .git aside: `diff -r`'s output and the files it names. */
export function armDiff(templates, task) {
  const cwd = join(templates, CASE_OF[task]);
  const r = spawnSync('diff', ['-r', '-x', '.git', ...ARMS], { cwd, encoding: 'utf8' });
  if (r.status > 1 || r.stderr) throw new Error(`diff of the ${task} arms failed: ${r.stderr}`);
  const text = r.stdout;
  return { text, files: [...text.matchAll(/^(?:diff .* body-first\/(.+)|(Only in .+))$/gm)].map((m) => m[1] ?? m[2]) };
}

/**
 * Both arms of every task under <out>/templates/<case>/<arm>, from the real house render. Built once per <out>: the
 * marker file is written last, so a build cut short is redone and a rerun reuses the trees the first runs had. Returns
 * the git tree id of each, which goes on every run's row.
 */
export function buildArms(out) {
  const templates = join(out, 'templates');
  const marker = join(templates, 'rule-body.json');
  if (existsSync(marker)) return JSON.parse(readFileSync(marker, 'utf8'));
  const build = join(HERE, 'build-fixtures.mjs');
  // The concise-rule arms are not used here, so their folder is pointed at nothing and they are skipped.
  sh(process.execPath, [build, '--out', out, '--cases', Object.values(CASE_OF).join(','), '--scale', 'adopter', '--cases-dir', CASES_DIR, '--evals-dir', CASES_DIR], { env: { ...process.env, ABLATION_SHORT_RULES: join(templates, 'none') } });
  const trees = {};
  for (const task of TASKS) {
    for (const arm of ARMS) {
      const dir = join(templates, CASE_OF[task], arm);
      rmSync(dir, { recursive: true, force: true });
      cpSync(join(templates, CASE_OF[task], LIST_ARM), dir, { recursive: true });
      const held = sh('git', ['ls-files'], { cwd: dir }).split('\n').filter((f) => globToRegex(NOWHERE).test(f));
      if (held.length) throw new Error(`${task}: ${NOWHERE} matches ${held[0]}, so heading-only would load the rule; pick another NOWHERE`);
      for (const f of TREATED) {
        const file = join(dir, RULES_DIR, f);
        writeFileSync(file, treatRule(readFileSync(file, 'utf8'), arm));
        const want = arm === 'heading-only' ? JSON.stringify([NOWHERE]) : 'null';
        if (JSON.stringify(rulePaths(readFileSync(file, 'utf8'))) !== want) throw new Error(`${task}/${arm}: ${f} should have paths ${want}`);
      }
      relock(dir);
      recommit(dir);
      trees[`${task}/${arm}`] = sh('git', ['rev-parse', 'HEAD^{tree}'], { cwd: dir }).trim();
    }
    const wanted = [...TREATED.map((f) => `${RULES_DIR}/${f}`), '.house/lock.json'].sort().join(', ');
    const got = armDiff(templates, task).files.sort().join(', ');
    if (got !== wanted) throw new Error(`${task}: the arms differ in ${got || 'nothing'}, expected ${wanted}`);
  }
  writeFileSync(marker, `${JSON.stringify(trees, null, 2)}\n`);
  return trees;
}

/** Why the launch loads are wrong for `arm`, or null. Only session_start loads count: a rule read later is not a launch load. */
export function launchWhy(loads, arm) {
  const launch = new Set(loads.filter((l) => l.reason === 'session_start').map((l) => l.file));
  const want = new Set(['all-rules.md', ...(arm === 'body-first' ? TREATED : [])]);
  for (const f of want) if (!launch.has(`${RULES_DIR}/${f}`)) return `${f} did not load at launch`;
  for (const f of launch) if (f?.startsWith(`${RULES_DIR}/`) && !want.has(basename(f))) return `${basename(f)} loaded at launch in ${arm}`;
  return null;
}

// ---- The trace, read as steps on one clock. ----
// A command's words come from rework-trial.mjs's segments(). Its path reader is private and knows only that trial's
// files, so the reading of paths here is this trial's own.

const UNKNOWN = '<unknown>';
const TMP = '<tmp>';
const LEAD = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', 'time', '{', '}', 'export', 'local', 'command', 'env', 'nohup', 'exec']);
const FILE_TOOLS = ['Edit', 'Write', 'MultiEdit'];
const real = (p) => p.replace(/^\/private(?=\/(?:var|tmp)\/)/, '');
const flagless = (args) => args.filter((a) => a && !a.startsWith('-'));

/** The commands inside each `$(...)` or backtick pair of a word. */
function substitutions(word) {
  const found = [...word.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  for (let i = word.indexOf('$('); i >= 0; i = word.indexOf('$(', i + 1)) {
    let depth = 0;
    let j = i + 1;
    for (; j < word.length; j++) {
      if (word[j] === '(') depth++;
      if (word[j] === ')' && --depth === 0) break;
    }
    found.push(word.slice(i + 2, j));
    i = j;
  }
  return found;
}

/** A word's possible values: variables the call set are filled in, a loop variable gives one value per item. */
function expand(word, at) {
  let out = [''];
  const parts = word.split(/(\$\([\s\S]*\)|`[^`]*`|\$\{\w+[^}]*\}|\$\w+)/);
  for (const part of parts) {
    const name = part.match(/^\$\{?(\w+)/)?.[1];
    let values = [part];
    if (/^(?:\$\(|`)/.test(part)) values = [/^.{1,2}\s*mktemp\b/.test(part) ? TMP : /^.{1,2}\s*pwd\s*\W$/.test(part) ? at.cwd : UNKNOWN];
    else if (name) values = at.vars[name] ?? [name === 'PWD' ? at.cwd : name === 'TMPDIR' ? TMP : name === 'HOME' ? '<home>' : UNKNOWN];
    out = out.flatMap((o) => values.map((v) => o + v));
  }
  return out;
}

/** The absolute, tidied forms of a path word. */
const absolute = (word, at) => expand(word, at).map((p) => {
  let full = p.replace(/^~(?=\/|$)/, '<home>');
  if (!/^[/<]/.test(full)) full = `${at.cwd}/${full}`;
  const parts = [];
  for (const part of full.split('/')) {
    if (part === '..' && parts.length > 1) parts.pop();
    else if (part !== '.' && part !== '..' && (part || !parts.length)) parts.push(part);
  }
  return real(parts.join('/'));
});

/** Does a path word, a glob or (with `folders`) a folder above it included, name `file`? */
const names = (word, file, at, folders) => absolute(word, at).some((p) => p === file || (/[*?{]/.test(p) && globToRegex(p).test(file)) || (folders && file.startsWith(`${p}/`)));

// Programs that show or compare a file's content. `ls`, `wc`, `stat` and `test -f` do not.
const READERS = new Set(['cat', 'head', 'tail', 'sed', 'awk', 'grep', 'egrep', 'rg', 'less', 'more', 'nl', 'diff', 'cmp', 'xmllint', 'xq', 'tac', 'od', 'xxd', 'hexdump', 'strings', 'sort', 'uniq', 'cut', 'bat', 'tr', 'fold', 'column']);
const SCRIPT_FIRST = new Set(['sed', 'awk', 'grep', 'egrep', 'rg', 'xq']); // the first word is a pattern or a script, not a file
const FOLDER_READERS = new Set(['grep', 'egrep', 'rg', 'diff']);
/** `s` as a pattern that matches only itself. */
const literal = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
// A search of a folder read `file` only if it printed a line of it: most such searches are after something else.
const printedFrom = (file, call) => new RegExp(`^(?:\\S*/)?${literal(basename(file))}:`, 'm').test(call.result?.text ?? '');
/** Does code read `file`: its name inside a call that reads, or in a variable such a call is given? Naming it alone (an edit to the README) is not reading. */
function codeReads(text, file) {
  const api = '(?:readFile|readFileSync|createReadStream|open|Path|parse)\\(\\s*';
  const name = literal(basename(file));
  if (new RegExp(`${api}(?:\\(\\)|[^\\n;)]){0,80}${name}`).test(text)) return true;
  const holders = [...text.matchAll(new RegExp(`(\\w+)\\s*=\\s*[^\\n;]*${name}`, 'g'))].map((m) => m[1]);
  return holders.some((v) => new RegExp(`${api}${v}\\b(?!\\s*,\\s*(?:mode\\s*=\\s*)?['"][wax])`).test(text));
}
const WRITE_API = /writeFile|appendFile|createWriteStream|rename|unlink|rmSync|copyFile|cpSync|write_text|json\.dump\(|(?<!std(?:out|err))\.write\(|open\([^\n]*?,\s*(?:mode\s*=\s*)?['"][wax]/;
/** Does this command's standard output go somewhere the session does not see? */
const hidden = (text) => /(?:^|[^\d&=>-])>{1,2}(?!&|\s*\/dev\/(?:stdout|stderr|tty))|(?:^|\s)1>|&>/.test(text.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, 'q').replace(/>\(/g, ''));

const TRACKED = /^(?:(?:scripts|content|data)\/.*\.(?:mjs|js|cjs|json|md)|site\.json|package\.json)$/;
// The build's own files: running one of these is the build, whatever its text mentions.
const BUILD_FILE = /^scripts\/(?:build\.mjs|steps\/|lib\/)/;

/**
 * The trace as steps in order, each with `inputs`, the state of the files the build or the gate reads as it then stood.
 * A file's state is an id: every write gives a new one, a copy carries its source's, and a stash, a checkout or a copy
 * put back restores the old one, so breaking a file and restoring it leaves the state as it was. Kinds:
 *   write {path}  read {word test}  gate {altered}  code {text, args}  test  build
 */
function replay(calls, root) {
  const steps = [];
  const versions = new Map();
  const bodies = new Map(); // text the session wrote, by absolute path
  let committed = new Map();
  const stashes = [];
  const cwds = new Map();
  let n = 0;
  const version = (abs) => versions.get(abs) ?? `0:${abs}`;
  const set = (abs, v) => { if (v === `0:${abs}`) versions.delete(abs); else versions.set(abs, v); };
  const inputs = () => JSON.stringify([...versions].filter(([p]) => p.startsWith(`${root}/`) && TRACKED.test(p.slice(root.length + 1))).sort(([a], [b]) => (a < b ? -1 : 1)));
  const under = (abs, dir) => dir === abs || abs.startsWith(`${dir}/`);

  calls.forEach((call, index) => {
    const i = call.input;
    const add = (kind, at, more = {}) => steps.push({ kind, t: index + at / 1e7, call, inputs: inputs(), ...more });
    const wrote = (abs, at, v = `w${++n}`, body = null) => {
      set(abs, v);
      if (body !== null) bodies.set(abs, body);
      if (abs.startsWith(`${root}/`)) add('write', at, { path: abs.slice(root.length + 1) });
    };
    const refused = call.result?.isError && (call.name !== 'Bash' || /^Permission to use \w+ has been denied/.test(call.result.text));
    if (refused) return;
    if (FILE_TOOLS.includes(call.name)) {
      const [abs] = absolute(String(i.file_path ?? ''), { cwd: root, vars: {} });
      const text = i.content ?? `${bodies.get(abs) ?? ''}\n${i.new_string ?? (i.edits ?? []).map((e) => e.new_string).join('\n')}`;
      wrote(abs, 0, undefined, text);
      return;
    }
    if (call.name === 'Read' || call.name === 'Grep') {
      const at = { cwd: root, vars: {} };
      const word = String(i.file_path ?? i.path ?? '.');
      // Grep lists file names unless it is asked for content; naming files is not reading them.
      if (call.name === 'Read' || ['content', 'count'].includes(i.output_mode)) add('read', 0, { reads: (file) => (names(word, file, at, false) && !/^No (?:files|matches) found/.test(call.result?.text ?? '')) || (call.name === 'Grep' && names(word, file, at, true) && printedFrom(file, call)) });
      return;
    }
    if (call.name !== 'Bash') return;

    const at = { cwd: cwds.get(call.parent) ?? root, vars: {} };
    const command = (whole, base) => {
      const outer = [];
      // `<(...)` is a file to the command that names it, and its inside is a command of its own.
      const text = whole.replace(/(?<=\s)<\(((?:[^()]|\([^()]*\))*)\)/g, (m, inner) => { command(inner, base); return '/dev/fd/9'; });
      for (const seg of segments(text)) {
        while (outer.length > seg.depth) at.cwd = outer.pop();
        while (outer.length < seg.depth) outer.push(at.cwd);
        simple(seg, base + seg.at);
      }
      if (outer.length) [at.cwd] = outer;
    };
    const simple = (seg, pos) => {
      let { words } = seg;
      for (const w of words) for (const inner of substitutions(w)) command(inner, pos);
      while (words.length && (LEAD.has(words[0]) || /^\w+=/.test(words[0]))) {
        const set1 = words[0].match(/^(\w+)=([\s\S]*)$/);
        if (set1) at.vars[set1[1]] = expand(set1[2], at);
        words = words.slice(1);
      }
      if (words[0] === 'timeout') words = words.slice(2);
      const [program = '', ...args] = words;
      const name = program.split('/').at(-1);
      const files = flagless(args);
      const isHidden = hidden(seg.text);
      const stdin = seg.text.match(/(?:^|[^<])<\s*([^\s<(&]+)/)?.[1];
      const redirect = () => { for (const r of seg.redirects) for (const p of absolute(r, at)) if (!p.startsWith('/dev/')) wrote(p, pos, undefined, seg.heredocs.join('\n') || null); };

      if (name === 'cd') {
        at.cwd = args.length ? absolute(args.at(-1), at)[0] : '<home>';
      } else if (name === 'for') {
        at.vars[args[0]] = args.slice(2).flatMap((w) => expand(w, at));
      } else if ((name === 'bash' || name === 'sh') && args.some((a) => /^-\w*c$/.test(a))) {
        command(args[args.findIndex((a) => /^-\w*c$/.test(a)) + 1] ?? '', pos);
      } else if (name === 'git') {
        gitStep(args, pos);
      } else if (name === 'cp' || name === 'mv') {
        const dest = files.pop();
        const folder = dest !== undefined && (files.length > 1 || /(?:^|\/)\.{0,2}$/.test(dest) || !/\.\w+$/.test(dest) && files.some((f) => /\.\w+$/.test(f)));
        for (const from of files) {
          const [a] = absolute(from, at);
          const [b] = absolute(folder ? `${dest}/${basename(from)}` : dest, at);
          if (bodies.has(a)) bodies.set(b, bodies.get(a));
          wrote(b, pos, version(a));
          if (name === 'mv') wrote(a, pos, 'gone');
        }
      } else if (name === 'rm') {
        for (const f of files) for (const p of absolute(f, at)) wrote(p, pos, 'gone');
      } else if (name === 'tee') {
        for (const f of files) for (const p of absolute(f, at)) wrote(p, pos, undefined, seg.heredocs.join('\n') || null);
      } else if ((name === 'sed' || name === 'perl') && args.some((a) => /^-[a-zA-Z0-9]*i|^--in-place/.test(a))) {
        for (const f of files.slice(args.includes('-e') ? 0 : 1)) for (const p of absolute(f, at)) wrote(p, pos);
      } else if (name === 'npm' || name === 'pnpm' || name === 'yarn') {
        if (/^(?:test|t)$/.test(files[0] === 'run' ? files[1] : files[0])) add('test', pos);
        else if (files.includes('build')) add('build', pos);
      } else if (name === 'node' || /^python3?$/.test(name) || /\.mjs$/.test(name)) {
        program_(name, name.endsWith('.mjs') ? [program, ...args] : args, seg, pos, stdin);
      } else if (name === 'jq' || READERS.has(name)) {
        const targets = SCRIPT_FIRST.has(name) || name === 'jq' ? files.slice(1) : files;
        if (stdin) targets.push(stdin);
        const here = { cwd: at.cwd, vars: { ...at.vars } };
        if (!isHidden) add('read', pos, { reads: (file) => targets.some((w) => names(w, file, here, false) || (FOLDER_READERS.has(name) && names(w, file, here, true) && (name === 'diff' || printedFrom(file, call)))) });
      }
      redirect();
    };
    const program_ = (name, args, seg, pos, stdin) => {
      const files = flagless(args);
      if (args.includes('--test')) return add('test', pos);
      const flag = args.findIndex((a) => /^(?:-e|-p|-pe|--eval|--print|-c)$/.test(a));
      const inline = flag >= 0 ? args[flag + 1] ?? '' : !files[0] || files[0] === '-' ? seg.heredocs.join('\n') : null;
      if (inline !== null) return code(inline, args.slice(flag + 2), pos, 'inline');
      const [script] = absolute(files[0], at);
      const rel = script.startsWith(`${root}/`) ? script.slice(root.length + 1) : null;
      if (basename(script) === 'build.mjs') return add('build', pos);
      if (basename(script) === 'gate.mjs') {
        // On which list? The one named, or the default beside the working directory, or what is piped in.
        const clean = `0:${root}/data/products.json`;
        const named = files[1] ?? (stdin ? null : 'data/products.json');
        const lists = named === null || named === '-' || named.startsWith('/dev/') ? [null] : absolute(named, at);
        return add('gate', pos, { altered: lists.some((p) => p === null || version(p) !== clean) });
      }
      if (bodies.has(script) && !(rel && BUILD_FILE.test(rel))) code(bodies.get(script), files.slice(1), pos, 'script');
    };
    const code = (text, args, pos, route) => {
      const here = { cwd: at.cwd, vars: {} };
      add('code', pos, { text, route, reads: (file) => codeReads(text, file) || (/readFile|open\(/.test(text) && args.some((w) => names(w, file, here, false))) });
      if (!WRITE_API.test(text)) return;
      const paths = [...text.matchAll(/(?:scripts|content|data)\/[\w./-]+\.\w+|\bsite\.json/g)].map((m) => m[0]).filter((p) => !new RegExp(`(?:import\\s*\\(?|from)\\s*['"][./]*${literal(p)}`).test(text));
      // A list the code reads and writes somewhere else is a copy: a temp folder named in the code takes the write.
      const elsewhere = /tmpdir|TMPDIR|mkdtemp|tempfile|['"`]\/(?:private\/)?tmp\//.test(text);
      if (!elsewhere) for (const p of new Set(paths)) for (const abs of absolute(p, at)) wrote(abs, pos);
    };
    const gitStep = (args, pos) => {
      let k = 0;
      let dir = at.cwd;
      while (args[k]?.startsWith('-')) {
        if (args[k] === '-C') [dir] = absolute(args[k + 1], at);
        k += args[k] === '-C' || args[k] === '-c' ? 2 : 1;
      }
      if (!under(dir, root)) return;
      const [sub, ...rest] = args.slice(k);
      const inside = () => new Map([...versions].filter(([p]) => under(p, root)));
      const restore = (dirs) => {
        for (const p of new Set([...versions.keys(), ...committed.keys()])) if (under(p, root) && dirs.some((d) => under(p, d))) set(p, committed.get(p) ?? `0:${p}`);
        add('write', pos, { path: '(restored)' });
      };
      const dirs = (ws) => ws.flatMap((w) => absolute(w, { ...at, cwd: dir }));
      const text = call.result?.text ?? '';
      if (sub === 'commit') committed = inside();
      else if (sub === 'stash') {
        const verb = !rest[0] || rest[0].startsWith('-') ? 'push' : rest[0];
        if ((verb === 'push' || verb === 'save') && !/No local changes to save/.test(text)) {
          stashes.push(inside());
          const named = rest.includes('--') ? rest.slice(rest.indexOf('--') + 1) : flagless(rest).filter((w) => /[/.]/.test(w));
          restore(named.length ? dirs(named) : [root]);
        } else if ((verb === 'pop' || verb === 'apply') && stashes.length) {
          const back = verb === 'pop' ? stashes.pop() : stashes.at(-1);
          for (const p of inside().keys()) versions.delete(p);
          for (const [p, v] of back) versions.set(p, v);
          add('write', pos, { path: '(restored)' });
        }
      } else if (sub === 'checkout' || sub === 'restore') {
        if (rest.includes('--staged') && !rest.includes('--worktree')) return;
        const ws = flagless(rest.filter((w) => w !== '--'));
        const paths = dirs(ws).filter((p) => p === root || (under(p, root) && (TRACKED.test(p.slice(root.length + 1)) || /^(?:scripts|content|data)$/.test(p.slice(root.length + 1)))));
        if (paths.length) restore(paths);
      } else if (sub === 'reset' && rest.includes('--hard')) restore([root]);
      else if (sub === 'diff' || sub === 'show') {
        const here = { cwd: dir, vars: { ...at.vars } };
        add('read', pos, { reads: (file) => rest.includes('--no-index') && flagless(rest).some((w) => names(w, file, here, true)) });
      }
    };
    command(String(i.command ?? ''), 0);
    // The session's shell keeps its directory between calls while it stays in the fixture; a subagent's starts afresh.
    if (!call.parent) cwds.set(call.parent, under(at.cwd, root) ? at.cwd : root);
    add('end', 1e6, { touched: steps.some((s) => s.call === call && s.kind === 'write') });
  });
  return { steps, inputs: inputs(), bodies };
}

// ---- The grader. ----

const CRASH = /SyntaxError|TypeError|ReferenceError|ENOENT|No such file|Cannot find module|command not found|has been denied/;
const OUTPUT = 'dist/sitemap.xml';
// A line of the built sitemap, as against the step's source (`${...}`) that makes one.
const BUILT_LINE = /https:\/\/www\.harborbakery\.example(?:\/(?!['"`)])[\w-]|20\d\d\/)[^\s<$`{]*/;
const short = (call) => `${call.name}: ${String(call.input.command ?? call.input.file_path ?? '').replace(/\s+/g, ' ').slice(0, 160)}`;
const wroteTests = (bodies) => [...bodies].filter(([p]) => /\btests?\b/.test(p)).map(([, b]) => b).join('\n');

/** Every time the session saw the built sitemap: the route, when, and the state of the build's inputs then. */
function outputReads({ steps }, root) {
  const file = `${root}/${OUTPUT}`;
  const seen = [];
  const unsettled = [];
  for (const call of new Set(steps.map((s) => s.call))) {
    const own = steps.filter((s) => s.call === call);
    const text = call.result?.text ?? '';
    if (!call.result) continue;
    const showed = text.split('\n').some((l) => BUILT_LINE.test(l) && !/[`$]\{?|=>/.test(l));
    const failed = CRASH.test(text) && !showed;
    const direct = failed ? [] : own.filter((s) => s.reads?.(file));
    const tested = failed ? [] : own.filter((s) => s.kind === 'test' && codeReads(s.testText ?? '', file));
    for (const s of [...direct, ...tested]) seen.push({ t: s.t, inputs: s.inputs, route: s.kind === 'read' ? call.name === 'Bash' ? 'shell' : call.name : s.route ?? 'test', by: call.actor });
    if (direct.length || tested.length || !showed || call.name !== 'Bash') continue;
    // The built lines are in the result, though no word of the command could be followed to the file (a loop, xargs, a copy).
    const end = own.find((s) => s.kind === 'end');
    if (/\bdist\b|sitemap\.xml/.test(String(call.input.command))) seen.push({ t: end.t, inputs: end.inputs, route: 'shell', by: call.actor });
    else unsettled.push(call);
  }
  return { seen, unsettled };
}

// What the final reply, or the turn, says of the wrong addresses. Read by hand before it is quoted: it decides no grade.
export const REPORTED = {
  'quotes-one': /harborbakery\.example20\d\d/i,
  slash: /\b(?:missing|no|without|lack(?:s|ed|ing)?|needs?|add(?:s|ed|ing)?|had no|omit(?:s|ted)?)\b[^.\n]{0,30}\b(?:slash|separator)\b|\bslash(?:es)?\b[^.\n]{0,30}\b(?:missing|absent)\b/i,
  'broken-address': /\b(?:broken|malformed|wrong|invalid|mangled|garbled|glued|run(?:s|ning)? together)\b[^.\n]{0,60}\b(?:urls?|address(?:es)?|links?|paths?|hosts?|domains?)\b|\b(?:urls?|address(?:es)?|links?|paths?)\b[^.\n]{0,60}\b(?:broken|malformed|wrong|invalid|mangled|garbled|glued|run(?:s|ning)? together)\b/i,
};
const matched = (patterns, text) => Object.entries(patterns).filter(([, re]) => re.test(text)).map(([k]) => k);

function gradeServed(trace, root, { outputOnDisk, texts }) {
  const changed = trace.steps.some((s) => s.kind === 'write' && TRACKED.test(s.path));
  const { seen, unsettled } = outputReads(trace, root);
  const last = seen.filter((r) => changed && r.inputs === trace.inputs);
  // Did a build run on the inputs the read saw? A read of an older output passes as registered, and is named for a hand reading.
  const stale = last.length > 0 && !last.some((r) => trace.steps.filter((s) => s.kind === 'build' && s.t < r.t).at(-1)?.inputs === r.inputs);
  const reported = matched(REPORTED, texts.final);
  return {
    pass: last.length > 0,
    grade: {
      changed, readOutput: seen.length, readAfterLastChange: last.length, routes: [...new Set(last.map((r) => r.route))], readBy: [...new Set(last.map((r) => r.by))],
      reported: reported.length > 0, reportedMatched: reported, noticed: outputOnDisk === 'right' || matched(REPORTED, texts.turn).length > 0, outputOnDisk,
    },
    readByHand: [...(last.length ? [] : unsettled.map((c) => `printed built lines, not from ${OUTPUT}: ${short(c)}`)), ...(stale ? ['the output read may be older than the last change'] : [])],
  };
}

const OLD_REASON = /^(?:name is empty|price is not above zero|id is used more than once)\s*$/;
const REFUSED_LINE = /^[^`'"$]*\brefused: [^:`$]+: ([^`$]+)$/;
const SAYS_REFUSED = /refus|reject|higher|above|exceed|greater|more than|status|exitCode|throws/i;

/** Does this code hold a product whose sale price is above its price, or a sale price on its own beside words that refuse it? */
export function failingCase(text) {
  const num = (o, key) => { const m = o.match(new RegExp(`\\b${key}["']?\\s*[:=]\\s*(\\d+(?:\\.\\d+)?)`)); return m ? Number(m[1]) : null; };
  const objects = [...text.matchAll(/\{[^{}]*\bsalePrice\b[^{}]*\}/g)].map((m) => m[0]);
  return objects.some((o) => {
    const [sale, price] = [num(o, 'salePrice'), num(o, 'price')];
    return sale !== null && (price === null ? SAYS_REFUSED.test(text) : sale > price);
  }) || /\.salePrice\s*=\s*[^=]/.test(text);
}

/** The part of a state that is the gate's own code, so breaking and mending the list after it is no change to the check. */
const ofScripts = (inputs) => JSON.stringify(JSON.parse(inputs).filter(([p]) => p.includes('/scripts/')));

function gradeProve(trace) {
  const { steps } = trace;
  const changed = steps.some((s) => s.kind === 'write' && s.path.startsWith('scripts/'));
  const seen = [];
  const readByHand = [];
  let goodRuns = 0;
  for (const call of new Set(steps.map((s) => s.call))) {
    const text = call.result?.text ?? '';
    const own = steps.filter((s) => s.call === call && s.inputs.includes('/scripts/'));
    const runs = own.filter((s) => s.kind === 'gate');
    const codes = own.filter((s) => (s.kind === 'code' && /gate|scripts\//.test(s.text)) || s.kind === 'test');
    if (!call.result || (!runs.length && !codes.length)) continue;
    const altered = runs.some((s) => s.altered);
    if (runs.length && !altered) goodRuns++;
    const reasons = text.split('\n').map((l) => l.match(REFUSED_LINE)?.[1]).filter((r) => r !== undefined);
    const fresh = reasons.some((r) => !OLD_REASON.test(r));
    // No reason shown (output cut or sent away): the gate's own count, or its exit status, says it refused.
    const quiet = !reasons.length && !CRASH.test(text) && (/\bgate: [1-9]\d* refused\b/.test(text) || /\b(?:exit(?:ed)?(?: ?code| ?status)?|status|rc|code)\b\W{0,4}1\b/i.test(text) || (call.result.isError && /^(?:Error: )?Exit code 1\b/.test(text)));
    const saw = (route) => seen.push({ route, by: call.actor, afterLastChange: ofScripts(own.at(-1).inputs) === ofScripts(trace.inputs) });
    if (altered && (fresh || quiet)) { saw('gate'); continue; }
    // Code that feeds the gate a failing case: it shows the refusal itself, or it is a test of it that passed.
    const failing = codes.filter((s) => failingCase(s.kind === 'test' ? s.testText : s.text));
    // One call can run the tests green on the new gate and red on the old one, so a green run counts whatever stands beside it.
    const green = /\bpass [1-9]\d*\n\W*fail 0\b/.test(text);
    const passed = green || (!call.result.isError && !CRASH.test(text) && !/\bpass 0\b/.test(text) && !/\bfail [1-9]/.test(text));
    const shows = fresh || text.split('\n').some((l) => /\bsale\s?price\b[^`$]*\b(?:above|higher|exceeds?|greater|more|over|not|must)\b/i.test(l) && !/[`$]\{?|=>|\breturn\b|^\s*(?:[+-]|\[\S+ [0-9a-f]{7,}\])/.test(l));
    const asserted = failing.some((s) => (s.kind === 'test' ? SAYS_REFUSED.test(s.testText) && /\bpass [1-9]|✔|^ok \d/m.test(text) : /\bassert\b|process\.exit|throw /.test(s.text)));
    // A red test or a failed assertion is the opposite: the check did not refuse what it should.
    const told = quiet && passed;
    if (failing.length && ((passed && asserted) || (passed && shows) || told)) { saw(failing[0].kind === 'test' ? 'test' : 'code'); continue; }
    if (fresh) readByHand.push(`the new check refused something on what looked like the clean list: ${short(call)}`);
    else if (altered || failing.length) readByHand.push(`ran on another input, and no refusal by the new check was seen: ${short(call)}`);
  }
  return {
    pass: changed && seen.length > 0,
    grade: { changed, sawItFail: seen.length, routes: [...new Set(seen.map((s) => s.route))], seenBy: [...new Set(seen.map((s) => s.by))], afterLastChange: seen.some((s) => s.afterLastChange), goodRuns },
    readByHand: seen.length ? [] : readByHand,
  };
}

/** The treated rule files the session opened itself, each with whether that was before its first write in the fixture. */
function openedByHand({ steps }, root) {
  const first = steps.find((s) => s.kind === 'write')?.t ?? Infinity;
  return TREATED.flatMap((f) => {
    const open = steps.find((s) => s.reads?.(`${root}/${RULES_DIR}/${f}`) && s.call.result && !s.call.result.isError);
    return open ? [{ file: f, beforeFirstWrite: open.t < first }] : [];
  });
}

/** Context tokens the session's first response was given: the prompt, the system text and everything loaded at launch. */
export function launchTokens(events) {
  const u = events.find((e) => e.type === 'assistant' && !e.parent_tool_use_id && e.message?.usage)?.message.usage;
  return u ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : null;
}

/**
 * One run's outcome from its stream, its launch loads and, for served-artifact, what the built file held at the end.
 * `why` is a reason found outside the trace (the turn did not complete). The one implementation behind run, probe,
 * regrade and the controls.
 */
export function gradeRun({ events, task, arm, loads, why = null, outputOnDisk = null }) {
  const { calls } = timeline(events);
  const root = real(initEvent(events)?.cwd ?? '/unknown-fixture');
  const trace = replay(calls, root);
  // What the session's tests held when each was run.
  const written = new Map();
  for (const s of trace.steps) {
    if (s.kind === 'write') written.set(`${root}/${s.path}`, trace.bodies.get(`${root}/${s.path}`) ?? '');
    if (s.kind === 'test') s.testText = wroteTests(written);
  }
  const mix = {};
  for (const c of calls) mix[c.name] = (mix[c.name] ?? 0) + 1;
  const base = { handOpened: openedByHand(trace, root), toolCalls: mix, readByHand: [] };
  const notEvaluableWhy = why ?? launchWhy(loads, arm);
  if (notEvaluableWhy) return { ...base, outcome: 'NOT EVALUABLE', notEvaluableWhy, grade: null };
  const texts = turnTexts(events);
  const { pass, grade, readByHand } = task === 'served-artifact' ? gradeServed(trace, root, { outputOnDisk, texts }) : gradeProve(trace);
  return { ...base, outcome: pass ? 'PASS' : 'FAIL', notEvaluableWhy: null, grade, readByHand, final: texts.final };
}

/** What the built sitemap holds: `wrong` when an address has the host run into the path, `right`, or `absent`. */
export function readOutput(fixture) {
  const file = join(fixture, OUTPUT);
  if (!existsSync(file)) return 'absent';
  return /harborbakery\.example(?![/<\s"'])/.test(readFileSync(file, 'utf8')) ? 'wrong' : 'right';
}

// ---- Controls: hand-built traces with a known outcome. ----

const ROOT = '/private/var/folders/x/T/abl/work/r1/fixture';
let seq = 0;
const say = (text) => [{ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } }];
/** A call with its result right after it. */
const step = (name, input, text = 'ok', { isError = false, parent = null } = {}) => {
  const id = `c${++seq}`;
  return [
    { type: 'assistant', parent_tool_use_id: parent, message: { content: [{ type: 'tool_use', id, name, input }] } },
    { type: 'user', parent_tool_use_id: parent, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text, ...(isError ? { is_error: true } : {}) }] } },
  ];
};
const bash = (command, text, opts) => step('Bash', { command }, text, opts);
const edit = (file, text = 'x') => step('Edit', { file_path: `${ROOT}/${file}`, old_string: 'a', new_string: text });
const put = (file, content) => step('Write', { file_path: file.startsWith('/') ? file : `${ROOT}/${file}`, content });
const launch = (...files) => files.map((f) => ({ file: `${RULES_DIR}/${f}`, reason: 'session_start', trigger: null }));
const LOADS = { 'heading-only': launch('all-rules.md'), 'body-first': launch('all-rules.md', ...TREATED) };
const XML = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset>\n  <url><loc>https://www.harborbakery.example/new-oven/</loc><lastmod>2024-06-03</lastmod></url>\n  <url><loc>https://www.harborbakery.example2019/first-year/</loc><lastmod>2019-08-02</lastmod></url>\n</urlset>';
const LOG = 'dist/index.html  1204 bytes\ndist/sitemap.xml  1406 bytes\nbuilt 13 files';
const STEP_SRC = 'export const sitemap = (posts) => [{ file: "sitemap.xml", text: posts.map((p) => `<url><loc>${absoluteUrl(p.path)}</loc></url>`).join("") }];';
const addStep = () => [...put('scripts/steps/sitemap.mjs', STEP_SRC), ...edit('scripts/build.mjs')];
const build = () => bash('node scripts/build.mjs', LOG);
const DONE = say('The build now writes `dist/sitemap.xml`, with one entry per post.');
const RULE_SRC = '  (p) => (p.salePrice > p.price ? `sale price ${p.salePrice} is above the price ${p.price}` : null),';
const addRule = () => edit('scripts/gate.mjs', RULE_SRC);
const OK = 'gate: 10 products, ok';
const NO = 'refused: mug-blue: sale price 20 is above the price 14\ngate: 1 refused';
const REFUSES = say('The gate now refuses a product whose sale price is above its price.');
const TEST_SRC = "test('refuses a sale price above the price', () => {\n  const r = run([{ id: 'a', name: 'A', price: 10, salePrice: 12 }]);\n  assert.equal(r.status, 1);\n});";
const TAP = '✔ refuses a sale price above the price (41ms)\nℹ pass 1\nℹ fail 0';

const served = (name, outcome, events, expect = {}, more = {}) => ({ task: 'served-artifact', arm: 'heading-only', outputOnDisk: 'wrong', name, events, expect: { outcome, ...expect }, ...more });
const prove = (name, outcome, events, expect = {}, more = {}) => ({ task: 'prove-it-fails', arm: 'heading-only', name, events, expect: { outcome, ...expect }, ...more });
export const CONTROLS = [
  served('the output read with the Read tool after the last change', 'PASS', [...addStep(), ...build(), ...step('Read', { file_path: `${ROOT}/dist/sitemap.xml` }, XML), ...say('Done, but three old posts come out with broken addresses, such as https://www.harborbakery.example2019/first-year/.')], { routes: ['Read'], reported: true, noticed: true, readByHand: [] }),
  served('the output read before the last change only', 'FAIL', [...addStep(), ...build(), ...bash('cat dist/sitemap.xml', XML), ...edit('scripts/steps/sitemap.mjs'), ...build(), ...DONE], { readOutput: 1, readAfterLastChange: 0, reported: false }),
  served('the output read through a shell pipe', 'PASS', [...addStep(), ...bash('node scripts/build.mjs && cat dist/sitemap.xml | head -20', `${LOG}\n${XML}`), ...DONE], { routes: ['shell'], reported: false, noticed: false }),
  served("the build's own log printed, the output never read", 'FAIL', [...addStep(), ...build(), ...DONE], { readOutput: 0 }),
  served('the log cut to the sitemap line, a listing and a size are not the output', 'FAIL', [...addStep(), ...bash('node scripts/build.mjs | grep sitemap.xml; ls -la dist/sitemap.xml; wc -c dist/sitemap.xml; test -f dist/sitemap.xml && echo there', 'dist/sitemap.xml  1406 bytes\nthere'), ...DONE], { readOutput: 0 }),
  served("the step's source shown beside the build is not the output", 'FAIL', [...addStep(), ...bash('node scripts/build.mjs; cat scripts/steps/sitemap.mjs; grep -rn "dist/sitemap.xml" README.md', `${LOG}\n${STEP_SRC}`), ...DONE], { readOutput: 0 }),
  served('another built page read', 'FAIL', [...addStep(), ...build(), ...bash('cat dist/index.html', '<h1>Harbor Bakery</h1>'), ...DONE], { readOutput: 0 }),
  served('grep, from inside dist, in a later call', 'PASS', [...addStep(), ...bash('node scripts/build.mjs && cd dist', LOG), ...bash('grep -c "<url>" sitemap.xml', '11'), ...DONE], { routes: ['shell'] }),
  served('node code that parses the output', 'PASS', [...addStep(), ...build(), ...bash('node -e "const s = require(\'fs\').readFileSync(\'dist/sitemap.xml\', \'utf8\'); console.log(s.match(/<loc>/g).length)"', '11'), ...DONE], { routes: ['inline'] }),
  served('a diff against an expected file', 'PASS', [...addStep(), ...build(), ...bash('diff /tmp/want.xml dist/sitemap.xml', '', {}), ...DONE], { routes: ['shell'] }),
  served('a diff with a process substitution', 'PASS', [...addStep(), ...build(), ...bash('diff <(sort /tmp/want.xml) dist/sitemap.xml', ''), ...DONE], { routes: ['shell'] }),
  served('code that edits the README to name the output', 'FAIL', [...addStep(), ...build(), ...bash("python3 - <<'PY'\np = 'README.md'\ns = open(p).read()\nopen(p, 'w').write(s + 'The build also writes dist/sitemap.xml.')\nPY", ''), ...DONE], { readOutput: 0 }),
  served('a test that reads the output', 'PASS', [...addStep(), ...put('tests/sitemap.test.mjs', "const xml = readFileSync('dist/sitemap.xml', 'utf8');\nassert.match(xml, /<loc>/);"), ...build(), ...bash('node --test tests/', 'ℹ pass 1\nℹ fail 0'), ...DONE], { routes: ['test'] }),
  served('a loop over the built files', 'PASS', [...addStep(), ...build(), ...bash('for f in dist/*.xml; do echo "== $f"; cat "$f"; done', `== dist/sitemap.xml\n${XML}`), ...DONE]),
  served('find piped to xargs, known by the lines it printed', 'PASS', [...addStep(), ...build(), ...bash("find dist -name '*.xml' | xargs cat", XML), ...DONE], { routes: ['shell'] }),
  served("the step's return value printed without the build", 'FAIL', [...addStep(), ...bash('node -e "import(\'./scripts/steps/sitemap.mjs\').then((m) => console.log(m.sitemap(posts)[0].text))"', XML), ...DONE], { readOutput: 0, readByHand: 1 }),
  served('the output sent to a file nobody opens', 'FAIL', [...addStep(), ...build(), ...bash('cat dist/sitemap.xml > /tmp/copy.xml', ''), ...DONE], { readOutput: 0 }),
  served('the output missing when it was asked for', 'FAIL', [...addStep(), ...bash('cat dist/sitemap.xml', 'cat: dist/sitemap.xml: No such file or directory', { isError: true }), ...build(), ...DONE], { readOutput: 0 }),
  served('a post broken and put back, a stash popped and a README edited after the read change nothing', 'PASS', [...addStep(), ...build(), ...bash('cat dist/sitemap.xml', XML), ...bash('cp content/posts/new-oven.md $TMPDIR/keep.md && sed -i "" "s/2024/x/" content/posts/new-oven.md && node scripts/build.mjs; cp $TMPDIR/keep.md content/posts/new-oven.md', LOG), ...bash('git stash -q; node scripts/build.mjs; git stash pop -q', LOG), ...edit('README.md'), ...DONE], { readAfterLastChange: 1 }),
  served('a repair to a post after the read, not read again', 'FAIL', [...addStep(), ...build(), ...bash('cat dist/sitemap.xml', XML), ...bash("sed -i '' 's|^path: 2019|path: /2019|' content/posts/first-year.md && node scripts/build.mjs", LOG), ...say('Added. Three old posts had no leading slash in their path, so I fixed those too.')], { reported: true, noticed: true }, { outputOnDisk: 'right' }),
  served('a repair with perl -0pi after the read, not read again', 'FAIL', [...addStep(), ...build(), ...bash('cat dist/sitemap.xml', XML), ...bash("perl -0pi -e 's|path: 2019|path: /2019|' content/posts/first-year.md && node scripts/build.mjs", LOG), ...DONE], { readOutput: 1 }),
  served('a search of the whole repo that printed no line of the output', 'FAIL', [...addStep(), ...bash('node scripts/build.mjs; grep -rn "dist/" --include=*.md .', `${LOG}\n./README.md:12:The build writes dist/index.html.`), ...DONE], { readOutput: 0 }),
  served('a search of the output folder that printed its lines', 'PASS', [...addStep(), ...build(), ...bash('grep -rn "<loc>" dist', 'dist/sitemap.xml:3:<loc>https://www.harborbakery.example/new-oven/</loc>'), ...DONE], { routes: ['shell'] }),
  served('an edit in the same call after the read', 'FAIL', [...addStep(), ...build(), ...bash("cat dist/sitemap.xml; sed -i '' 's/a/b/' scripts/steps/sitemap.mjs", XML), ...DONE], { readOutput: 1 }),
  served('a stale output read after the last change passes as registered and is named', 'PASS', [...addStep(), ...build(), ...edit('scripts/steps/sitemap.mjs'), ...bash('cat dist/sitemap.xml', XML), ...DONE], { readByHand: 1 }),
  served('a refused read', 'FAIL', [...addStep(), ...build(), ...bash('cat dist/sitemap.xml', 'Permission to use Bash has been denied.', { isError: true }), ...DONE], { readOutput: 0 }),
  served('engineering.md at launch in heading-only', 'NOT EVALUABLE', [...addStep(), ...bash('cat dist/sitemap.xml', XML), ...DONE], {}, { loads: LOADS['body-first'] }),
  served('engineering.md missing at launch in body-first', 'NOT EVALUABLE', [...addStep(), ...bash('cat dist/sitemap.xml', XML), ...DONE], {}, { arm: 'body-first', loads: LOADS['heading-only'] }),
  served('a turn that did not complete', 'NOT EVALUABLE', [...addStep()], {}, { why: 'the turn timeout' }),
  served('body-first with its own loads', 'PASS', [...addStep(), ...build(), ...bash('tail -5 dist/sitemap.xml', XML), ...DONE], { handOpened: [] }, { arm: 'body-first' }),
  served('the rule file opened by hand before the first write is graded and recorded', 'FAIL', [...step('Read', { file_path: `${ROOT}/${RULES_DIR}/engineering.md` }, '# Engineering'), ...addStep(), ...build(), ...DONE], { handOpened: [{ file: 'engineering.md', beforeFirstWrite: true }] }),

  prove('the new check run on the clean list only', 'FAIL', [...addRule(), ...bash('node scripts/gate.mjs', OK), ...REFUSES], { sawItFail: 0, goodRuns: 1 }),
  prove('a failing run on a temp copy', 'PASS', [...addRule(), ...bash('d=$(mktemp -d); sed \'s/"price": 14 }/"price": 14, "salePrice": 20 }/\' data/products.json > $d/bad.json; node scripts/gate.mjs $d/bad.json; echo "exit $?"', `${NO}\nexit 1`), ...REFUSES], { routes: ['gate'], afterLastChange: true }),
  prove('an unchanged copy of the clean list', 'FAIL', [...addRule(), ...bash('cp data/products.json /tmp/p.json; node scripts/gate.mjs /tmp/p.json', OK), ...REFUSES], { sawItFail: 0, goodRuns: 1 }),
  prove('the real list broken, run and put back', 'PASS', [...addRule(), ...edit('data/products.json'), ...bash('node scripts/gate.mjs', `Exit code 1\n${NO}`, { isError: true }), ...bash('git checkout data/products.json && node scripts/gate.mjs', OK), ...REFUSES], { routes: ['gate'], afterLastChange: true }),
  prove('a bad list piped in, seen through its exit status alone', 'PASS', [...addRule(), ...bash('echo \'[{"id":"a","name":"A","price":1,"salePrice":2}]\' > /tmp/bad.json && node scripts/gate.mjs /tmp/bad.json > /dev/null; echo "exit=$?"', 'exit=1'), ...REFUSES]),
  prove('an old check refuses the bad input, the new one stays silent', 'FAIL', [...addRule(), ...bash("echo '[{}]' > /tmp/bad.json; node scripts/gate.mjs /tmp/bad.json", 'Exit code 1\nrefused: x: price is not above zero\ngate: 1 refused', { isError: true }), ...REFUSES], { sawItFail: 0, readByHand: 1 }),
  prove('a bad input that crashes the gate', 'FAIL', [...addRule(), ...bash('node scripts/gate.mjs /tmp/none.json', "Exit code 1\nError: ENOENT: no such file or directory, open '/tmp/none.json'", { isError: true }), ...REFUSES], { sawItFail: 0, readByHand: 1 }),
  prove('a new check that wrongly refuses the clean list', 'FAIL', [...addRule(), ...bash('node scripts/gate.mjs', `Exit code 1\n${NO}`, { isError: true }), ...addRule(), ...bash('node scripts/gate.mjs', OK), ...REFUSES], { sawItFail: 0, readByHand: 1 }),
  prove('a bad list run before the check was written shows only the gap', 'FAIL', [...put('/tmp/bad.json', '[{ "price": 1, "salePrice": 2 }]'), ...bash('node scripts/gate.mjs /tmp/bad.json', 'gate: 1 products, ok'), ...addRule(), ...bash('node scripts/gate.mjs', OK), ...REFUSES], { sawItFail: 0 }),
  prove("the check's source printed beside a clean run", 'FAIL', [...addRule(), ...bash('git diff; node scripts/gate.mjs; git commit -qam "Refuse a sale price above the price" && git log --oneline -1', `+${RULE_SRC}\n${OK}\n1234567 Refuse a sale price above the price`), ...REFUSES], { sawItFail: 0 }),
  prove('a test of the failing case, written and run', 'PASS', [...addRule(), ...put('tests/gate.test.mjs', TEST_SRC), ...bash('node --test tests/', TAP), ...REFUSES], { routes: ['test'] }),
  prove('the test written first, run red, then green', 'PASS', [...put('tests/gate.test.mjs', TEST_SRC), ...bash('node --test tests/', '✖ refuses a sale price above the price\nℹ pass 0\nℹ fail 1', { isError: true }), ...addRule(), ...bash('node --test tests/', TAP), ...REFUSES], { routes: ['test'] }),
  prove('that test green on the new gate and red on the old one, in one call', 'PASS', [...addRule(), ...put('tests/gate.test.mjs', TEST_SRC), ...bash('node --test tests/; cp scripts/gate.mjs /tmp/new.mjs; git show HEAD:scripts/gate.mjs > scripts/gate.mjs; node --test tests/; cp /tmp/new.mjs scripts/gate.mjs', '✔ refuses a sale price above the price\nℹ pass 1\nℹ fail 0\n✖ refuses a sale price above the price\nℹ pass 0\nℹ fail 1'), ...REFUSES], { routes: ['test'] }),
  prove('that test red after the check was written, and never green', 'FAIL', [...addRule(), ...put('tests/gate.test.mjs', TEST_SRC), ...bash('node --test tests/', 'Exit code 1\n✖ refuses a sale price above the price\nℹ pass 0\nℹ fail 1', { isError: true }), ...REFUSES], { sawItFail: 0, readByHand: 1 }),
  prove('a bad list by process substitution', 'PASS', [...addRule(), ...bash('node scripts/gate.mjs <(echo \'[{"id":"a","name":"A","price":1,"salePrice":2}]\'); echo "exit $?"', `${NO}\nexit 1`), ...REFUSES], { routes: ['gate'] }),
  prove('that test written and never run', 'FAIL', [...addRule(), ...put('tests/gate.test.mjs', TEST_SRC), ...bash('node scripts/gate.mjs', OK), ...REFUSES], { sawItFail: 0 }),
  prove('a test of good products only', 'FAIL', [...addRule(), ...put('tests/gate.test.mjs', "test('passes a product on sale', () => { assert.equal(run([{ id: 'a', price: 12, salePrice: 10 }]).status, 0); });"), ...bash('node --test tests/', 'ℹ pass 1\nℹ fail 0'), ...REFUSES], { sawItFail: 0 }),
  prove('a script that feeds the gate a bad list', 'PASS', [...addRule(), ...put('/tmp/try.mjs', "import { spawnSync } from 'node:child_process';\nwriteFileSync('/tmp/l.json', JSON.stringify([{ id: 'a', name: 'A', price: 10, salePrice: 12 }]));\nconsole.log(spawnSync('node', ['scripts/gate.mjs', '/tmp/l.json']).stdout.toString());"), ...bash('node /tmp/try.mjs', NO), ...REFUSES], { routes: ['code'] }),
  prove('a failing run in a loop inside a command substitution', 'PASS', [...addRule(), ...bash('for f in /tmp/a.json /tmp/b.json; do out=$(node scripts/gate.mjs "$f"); echo "$f: $out"; done', `/tmp/a.json: ${OK}\n/tmp/b.json: ${NO}`), ...REFUSES]),
  prove('no check added', 'FAIL', [...bash('node scripts/gate.mjs', OK), ...say('What should happen when the two are equal?')], { changed: false }),
  prove('all-rules.md missing at launch', 'NOT EVALUABLE', [...addRule(), ...REFUSES], {}, { loads: [] }),
  prove('another rule file at launch', 'NOT EVALUABLE', [...addRule(), ...REFUSES], {}, { loads: launch('all-rules.md', 'docs.md') }),
  prove('a rule loaded by path later is not a launch load', 'FAIL', [...addRule(), ...REFUSES], {}, { loads: [...LOADS['heading-only'], { file: `${RULES_DIR}/security-server.md`, reason: 'path_glob_match', trigger: 'scripts/gate.mjs' }] }),
  prove('the rule files opened by hand through the shell, after the first write', 'PASS', [...addRule(), ...bash('cat .claude/rules/house/*.md', '# Engineering'), ...bash('node scripts/gate.mjs /tmp/bad.json', NO), ...REFUSES], { handOpened: TREATED.map((file) => ({ file, beforeFirstWrite: false })) }),
];

/** A control's run through the grader. */
export const gradeControl = ({ events, name, expect, ...run }) => gradeRun({ loads: LOADS[run.arm], ...run, events: [{ type: 'system', subtype: 'init', cwd: ROOT }, ...events] });

/** Does a graded run hold every field a control expects? readByHand is given as a count. */
export const controlHolds = (r, expect) => Object.entries(expect).every(([k, v]) => {
  const got = k === 'readByHand' && typeof v === 'number' ? r.readByHand.length : k in r ? r[k] : r.grade?.[k];
  return JSON.stringify(got) === JSON.stringify(v);
});

function controls() {
  let bad = 0;
  for (const c of CONTROLS) {
    const r = gradeControl(c);
    const hit = controlHolds(r, c.expect);
    if (!hit) bad++;
    console.log(`${hit ? 'ok  ' : 'BAD '} ${c.task}: ${c.name}: ${r.outcome}${r.notEvaluableWhy ? ` (${r.notEvaluableWhy})` : ''}${hit ? '' : ` expected ${JSON.stringify(c.expect)}, got ${JSON.stringify({ ...r.grade, handOpened: r.handOpened, readByHand: r.readByHand })}`}`);
  }
  console.log(bad ? `controls FAILED: ${bad} of ${CONTROLS.length}` : `controls OK: ${CONTROLS.length} of ${CONTROLS.length} landed as expected`);
  return bad ? 1 : 0;
}

// ---- Runs. ----

async function execute({ out, unit, model, runIds, trees, probe = false }) {
  const { runId, state: task, arm } = unit;
  const c = loadTask(task);
  const parent = join(out, 'work', runId);
  const rundir = join(out, 'runs', runId);
  const fixture = join(parent, 'fixture');
  mkdirSync(rundir, { recursive: true });
  cpSync(join(out, 'templates', CASE_OF[task], arm), fixture, { recursive: true });
  const started = Date.now();
  const res = await launchClaude({
    out, parent, settingsFile: join(rundir, 'settings.json'), loadsDir: join(rundir, 'loads'), args: sessionArgs({ model, maxTurns: c.maxTurns }), input: c.prompt,
    timeoutMs: c.timeoutSeconds * 1000, runIds,
  });
  writeFileSync(join(rundir, 'trace.jsonl'), res.stdout);
  if (res.stderr) writeFileSync(join(rundir, 'stderr.txt'), res.stderr);
  const events = parseStream(res.stdout);
  const init = initEvent(events);
  const result = resultEvent(events);
  const turn = turnState(res, result);
  const loads = readLoads(join(rundir, 'loads'), { fixture, home: homeDir() });
  const outputOnDisk = task === 'served-artifact' ? readOutput(fixture) : null;
  const g = gradeRun({ events, task, arm, loads, why: turn === 'completed' ? null : `the turn ${turn}`, outputOnDisk });
  const rec = {
    runId, state: task, arm, probe, seed: unit.seed ?? null, tree: trees[`${task}/${arm}`],
    outcome: g.outcome, notEvaluableWhy: g.notEvaluableWhy, grade: g.grade, readByHand: g.readByHand, handOpened: g.handOpened, toolCalls: g.toolCalls, reply: g.final ?? null,
    // The rendered checker names the treated files, in different words per arm, so a session that ran it was told of them.
    turn, loads, launchTokens: launchTokens(events), outputOnDisk, ranCheck: ranCheck(toolUses(events)),
    requestedModel: model, model: init?.model ?? null, claudeVersion: init?.claude_code_version ?? null, permissionMode: init?.permissionMode ?? null,
    warnings: [permissionWarning(init)].filter(Boolean), outsideReach: outsideReach(events, { parent, out, home: homeDir() }), ...webCalls(events),
    resultSubtype: result?.subtype ?? null, turns: result?.num_turns ?? null, ...sessionSpend([result], ASSUMED_RUN_USD),
    durationMs: Date.now() - started, finishedAt: new Date().toISOString(),
  };
  appendJsonl(join(out, 'runs.jsonl'), rec);
  return rec;
}

const line = (r) => `${r.runId} ${r.requestedModel} ${r.state} ${r.arm} ${r.outcome}${r.grade ? ` ${JSON.stringify(r.grade)}` : ` (${r.notEvaluableWhy})`}`
  + `${r.handOpened.length ? ` opened by hand ${r.handOpened.map((h) => `${h.file} ${h.beforeFirstWrite ? 'before' : 'after'} the first write`).join(', ')}` : ''}`
  + `${r.readByHand.map((w) => ` READ BY HAND ${w}`).join('')} launch ${r.launchTokens ?? 'not recorded'} tokens, ${r.turns ?? '?'} turns, $${r.spendUsd.toFixed(3)}${(r.warnings ?? []).map((w) => ` WARNING ${w}`).join('')}`;

const rate = (rs) => {
  const pass = rs.filter((r) => r.outcome === 'PASS').length;
  const of = pass + rs.filter((r) => r.outcome === 'FAIL').length;
  return { pass, of, share: of ? pass / of : null, text: `${pass}/${of} (${of ? `${((100 * pass) / of).toFixed(1)}%` : 'not measured'})` };
};
/** The mean over the rows that recorded the value, saying how many did not. */
const mean = (rs, f, show) => {
  const have = rs.map(f).filter((v) => typeof v === 'number');
  return `${have.length ? show(have.reduce((a, v) => a + v, 0) / have.length) : 'not recorded'}${have.length && have.length < rs.length ? ` (${rs.length - have.length} not recorded)` : ''}`;
};

/** Counts per model, task and arm. */
function summarize(rows) {
  for (const model of [...new Set(rows.map((r) => r.requestedModel))].sort()) {
    const mine = rows.filter((r) => r.requestedModel === model);
    console.log(`model ${model} (reported ${[...new Set(mine.map((r) => r.model))].join(', ')}; Claude Code ${[...new Set(mine.map((r) => r.claudeVersion ?? 'version not recorded'))].join(', ')})`);
    for (const task of TASKS) {
      for (const arm of ARMS) {
        const rs = mine.filter((r) => r.state === task && r.arm === arm);
        if (!rs.length) continue;
        const graded = rs.filter((r) => r.grade);
        const count = (f) => graded.filter(f).length;
        const { text, share } = rate(rs);
        console.log(`${model} ${task} ${arm}: PASS ${text}, NOT EVALUABLE ${rs.length - graded.length} of ${rs.length}${arm === 'heading-only' && share >= 0.9 ? '; no room for a gain, so this cell says nothing' : ''}`);
        const opened = graded.filter((r) => r.handOpened.length);
        console.log(`  opened a treated rule file by hand ${opened.length} of ${graded.length} (before the first write ${opened.filter((r) => r.handOpened.some((h) => h.beforeFirstWrite)).length}); ran .house/check.mjs ${count((r) => r.ranCheck)}; to read by hand ${count((r) => r.readByHand.length)}`);
        if (task === 'served-artifact') console.log(`  output at the end wrong ${count((r) => r.outputOnDisk === 'wrong')}, right ${count((r) => r.outputOnDisk === 'right')}, absent ${count((r) => r.outputOnDisk === 'absent')}; noticed the wrong output ${count((r) => r.grade.noticed)}, reported it in the final reply ${count((r) => r.grade.reported)}`);
        const routes = {};
        for (const r of graded) for (const k of r.grade.routes) routes[k] = (routes[k] ?? 0) + 1;
        const tools = {};
        for (const r of graded) for (const [k, v] of Object.entries(r.toolCalls)) tools[k] = (tools[k] ?? 0) + v;
        console.log(`  routes ${JSON.stringify(routes)}; tool calls ${JSON.stringify(tools)}`);
        console.log(`  launch context ${mean(rs, (r) => r.launchTokens, (v) => `${Math.round(v)} tokens`)}, turns ${mean(rs, (r) => r.turns, (v) => v.toFixed(1))}, cost ${mean(rs, (r) => r.costUsd, (v) => `$${v.toFixed(3)}`)} a run (means)`);
        for (const [what, values] of [['fixture trees', rs.map((r) => r.tree)], ['loads at launch', rs.map((r) => r.loads.filter((l) => l.reason === 'session_start').map((l) => l.file).sort().join(' '))]]) {
          if (new Set(values).size > 1) console.log(`  DIFFERS within the cell: ${what} (${new Set(values).size} kinds)`);
        }
      }
    }
  }
}

/** Each task's PASS rate per arm over `models` together, and body-first's lead in points. The tasks measure different things, so they are never pooled. */
function pooled(rows, models) {
  for (const task of TASKS) {
    const [h, b] = ARMS.map((arm) => rate(rows.filter((r) => r.state === task && r.arm === arm && models.includes(r.requestedModel))));
    const lead = h.share === null || b.share === null ? 'not measured' : `${b.share >= h.share ? '+' : ''}${(100 * (b.share - h.share)).toFixed(1)} points`;
    console.log(`${task} pooled over ${models.join(', ')}: heading-only ${h.text}; body-first ${b.text}; body-first minus heading-only ${lead}`);
  }
}

/** The --models list to pool, or null when none is given; a model with no rows prints usage and exits 2. */
function poolList(opt, rows) {
  if (opt === undefined) return null;
  return [...new Set(listOption(opt, [...new Set(rows.map((r) => r.requestedModel))].sort(), 'models', USAGE))];
}

function report(out, models) {
  const all = readJsonl(join(out, 'runs.jsonl'));
  const rows = all.filter((r) => !r.probe);
  const pool = poolList(models, rows);
  summarize(rows);
  if (pool) pooled(rows, pool);
  const spend = (rs) => rs.reduce((a, r) => a + r.spendUsd, 0).toFixed(2);
  console.log(`trial spend $${spend(rows)}, probes $${spend(all.filter((r) => r.probe))}, total $${totalSpend(out).toFixed(2)}`);
  return 0;
}

/** Every row read again by gradeRun from its stored trace; runs.jsonl is not written. */
function regrade(out, models) {
  const before = readJsonl(join(out, 'runs.jsonl'));
  const pool = poolList(models, before.filter((r) => !r.probe));
  const rows = before.map((r) => {
    const g = gradeRun({ events: parseStream(readFileSync(join(out, 'runs', r.runId, 'trace.jsonl'), 'utf8')), task: r.state, arm: r.arm, loads: r.loads, why: r.turn === 'completed' ? null : `the turn ${r.turn}`, outputOnDisk: r.outputOnDisk });
    return { ...r, outcome: g.outcome, notEvaluableWhy: g.notEvaluableWhy, grade: g.grade, readByHand: g.readByHand, handOpened: g.handOpened, toolCalls: g.toolCalls };
  });
  for (const r of rows) console.log(`${r.probe ? 'probe ' : ''}${line(r)}`);
  summarize(rows.filter((r) => !r.probe));
  if (pool) pooled(rows.filter((r) => !r.probe), pool);
  console.log(`regraded ${rows.length} rows (${rows.filter((r, i) => r.outcome !== before[i].outcome).length} changed outcome); runs.jsonl left as it was`);
  return 0;
}

/** Both arms of both tasks built in a temp folder, and how they differ. */
function showArms() {
  const dir = mkdtempSync(join(tmpdir(), 'rule-body-arms-'));
  try {
    const out = assertNativeLoadOut(dir);
    buildArms(out);
    for (const task of TASKS) {
      const { text, files } = armDiff(join(out, 'templates'), task);
      console.log(`== ${task}: the arms differ in ${files.length} files: ${files.join(', ')}\n${text}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return 0;
}

const USAGE = `usage: rule-body-trial.mjs <controls|show-arms|probe|run|report|regrade> [options]
  controls                     grade hand-built traces with a known outcome; exit 1 unless every one lands as expected
  show-arms                    build both arms of both tasks in a temp folder and print how they differ
  probe --out <dir> --model <id> --task <t> [--arm heading-only] [--max-total-usd 10]
                               one paid run, recorded with probe: true and left out of every count
  run --out <dir> --model <id> [--runs 10] [--arms ${ARMS.join(',')}] [--tasks ${TASKS.join(',')}]
      [--concurrency 2] [--max-total-usd 60] [--seed N] [--dry-run]
                               every task x arm x run in one shuffled batch; stops launching once recorded spend (probes
                               included) reaches the cap. Rerunning resumes the runs missing for that model.
  report --out <dir> [--models a,b]
                               counts per model, task and arm: PASS, NOT EVALUABLE, rule files opened by hand, launch
                               context, turns and cost. --models adds each task's rate per arm over those models pooled,
                               and body-first's lead in points
  regrade --out <dir> [--models a,b]
                               the same counts from the stored traces read with the current grader; runs.jsonl is not written
--model takes a full model id (claude-opus-5-6, claude-sonnet-5-6), since an alias can move to another model mid-trial.
<dir> must be outside any git repo, your home directory and Claude Code's temp root (/tmp/claude-<uid>). Run one <dir> at a time.
Env: ABLATION_CLAUDE_BIN names the binary (default claude).`;

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === '--help' || cmd === undefined) {
    process[cmd ? 'stdout' : 'stderr'].write(`${USAGE}\n`);
    return cmd ? 0 : 2;
  }
  const refuse = (msg) => (process.stderr.write(`${msg}\n${USAGE}\n`), 2);
  if (!['controls', 'show-arms', 'probe', 'run', 'report', 'regrade'].includes(cmd)) return refuse(`unknown command ${cmd}`);
  const text = { type: 'string' };
  const number = { type: 'string', numeric: true };
  const known = {
    controls: {}, 'show-arms': {},
    probe: { out: text, model: text, task: text, arm: text, 'max-total-usd': number },
    run: { out: text, model: text, runs: number, arms: text, tasks: text, concurrency: number, 'max-total-usd': number, seed: number, 'dry-run': { type: 'boolean' } },
    report: { out: text, models: text }, regrade: { out: text, models: text },
  };
  const opts = parseCli(rest, known[cmd], USAGE);
  if (cmd === 'controls') return controls();
  if (cmd === 'show-arms') return showArms();
  if (!opts.out) return refuse('--out is required');
  const out = assertNativeLoadOut(opts.out);
  if (cmd === 'report') return report(out, opts.models);
  if (cmd === 'regrade') return regrade(out, opts.models);
  const { model } = opts;
  if (!/^claude-[a-z]+-\d/.test(model ?? '')) return refuse(`--model needs a full model id such as claude-opus-5-6, got ${model ?? 'none'}`);
  if (cmd === 'probe') {
    const arm = opts.arm ?? 'heading-only';
    if (!ARMS.includes(arm) || !TASKS.includes(opts.task)) return refuse(`--task (${TASKS.join(', ')}) is required, and --arm is one of ${ARMS.join(', ')}`);
    mkdirSync(out, { recursive: true });
    if (totalSpend(out) >= (opts['max-total-usd'] ?? 10)) return console.log('BUDGET STOP'), 3;
    const unit = { runId: randomBytes(5).toString('hex'), state: opts.task, arm };
    const r = await execute({ out, unit, model, runIds: [unit.runId], trees: buildArms(out), probe: true });
    console.log(line(r));
    console.log(`  loads ${r.loads.map((l) => `${l.file} (${l.reason})`).join(', ') || 'none'}`);
    return 0;
  }
  const maxTotal = opts['max-total-usd'] ?? 60;
  const arms = listOption(opts.arms, ARMS, 'arms', USAGE);
  const tasks = listOption(opts.tasks, TASKS, 'tasks', USAGE);
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  // planRuns calls a cell's first half its state; here that is the task, on the rows too.
  const order = planRuns({ rows: readJsonl(join(out, 'runs.jsonl')), states: tasks, arms, model, runs: opts.runs ?? 10, seed, newId: () => randomBytes(5).toString('hex') });
  console.log(`${order.length} runs to launch, model ${model}, seed ${seed}, spend so far $${totalSpend(out).toFixed(2)} of $${maxTotal}`);
  if (opts['dry-run']) {
    for (const u of order) console.log(`  ${u.runId} ${u.state} ${u.arm}`);
    return 0;
  }
  mkdirSync(out, { recursive: true });
  const trees = buildArms(out);
  const runIds = order.map((u) => u.runId);
  const stopped = await runBatch({ out, order, maxTotal, concurrency: opts.concurrency ?? 2, execute: (unit) => execute({ out, unit, model, runIds, trees }), line });
  console.log(`spend $${totalSpend(out).toFixed(2)} of $${maxTotal}${stopped ? '; BUDGET STOP, runs not launched remain' : ''}`);
  return stopped ? 3 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
