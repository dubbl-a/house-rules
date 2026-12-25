#!/usr/bin/env node
// Deletes the tests a prune-list.mjs list names. Each listed line must be the first line of
// an it/test statement (also .only/.skip/.concurrent), or, when it opens none, sit a few lines
// inside exactly one whose title ends the listed name (StrykerJS reports some tests one line
// below their `it(`). The statement goes, with the comments directly above it, and so does any
// describe left with no tests, setup (const/let, hooks) included. A describe holding a test, a
// kept describe, or a call this script cannot classify (it.each, a loop) stays, with a warning
// for the last. Edits are text ranges from the TypeScript AST, so the rest of each file is kept
// byte for byte. All files are checked before any is written: one unmatched line changes nothing
// anywhere.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
// TypeScript 7 dropped the JavaScript compiler API from the `typescript` entry point. This is
// written against 7.1.2 and the entry points beside it: `sync` (the API client that spawns the
// bundled native tsgo and returns parsed SourceFiles), `fs` (its file callbacks), `ast/is` (node
// guards) and `ast/scanner` (comment ranges). 7.1 moved and changed all of them, so a TypeScript
// bump is the place to look first if this script stops loading or parsing.
import { API } from 'typescript/sync';
import { serverFS } from 'typescript/fs';
import {
  isArrowFunction, isBlock, isCallExpression, isEmptyStatement, isExpressionStatement, isFunctionExpression,
  isIdentifier, isImportDeclaration, isNamespaceImport, isNewExpression, isNoSubstitutionTemplateLiteral,
  isPropertyAccessExpression, isSourceFile, isStringLiteral, isTaggedTemplateExpression, isVariableStatement,
} from 'typescript/ast/is';
import { getLeadingCommentRanges } from 'typescript/ast/scanner';

const USAGE = `usage: prune-apply.mjs <list.json> <repo-dir> [--manifest <path>]
  --manifest <path>  where to write the markdown manifest (default prune-manifest.md in the working directory)
  --help             print this and exit`;

function die(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

function usageFail(msg) {
  die(`${msg}\n${USAGE}`, 2);
}

function parseArgs(argv) {
  const opts = { positional: [], manifest: 'prune-manifest.md' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      console.log(USAGE);
      process.exit(0);
    } else if (a === '--manifest') {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) usageFail('--manifest needs a value');
      opts.manifest = v;
    } else if (a.startsWith('-')) {
      usageFail(`unknown flag ${a}`);
    } else opts.positional.push(a);
  }
  if (opts.positional.length !== 2) usageFail('expected <list.json> and <repo-dir>');
  return opts;
}

const SCRIPT_EXTS = new Set(['.ts', '.mts', '.cts', '.tsx', '.js', '.mjs', '.cjs', '.jsx']);

// Text handed to the API is served from memory under a name beside the real file, so the parse
// sees exactly the text this script holds (the edited text too, before anything is written). The
// tsconfig lookups answer "none": the file is parsed in the API's inferred project, so a repo's
// own tsconfig is never loaded, and nothing here depends on its options.
const served = new Map();
const { useOS, error } = serverFS;
const api = new API({
  fs: {
    fileExists: (f) => (/(?:^|[\\/])[tj]sconfig\.json$/.test(f) ? false : served.has(f) || useOS),
    readFile: (f) => served.get(f) ?? useOS,
    directoryExists: useOS, getAccessibleEntries: useOS, realpath: useOS, stat: useOS,
    writeFile: error, removeFile: error,
  },
});
// No api.close(): the client kills its tsgo child on process exit itself, and a close from an
// exit handler runs after that and throws on the dead pipe.
let parses = 0;

// A SourceFile for `text` as if it were the file `abs`, and its first syntax error (or undefined).
// The server's positions and sf.text disagree on a leading byte order mark, so callers pass text
// without one.
function parse(abs, text) {
  const ext = path.extname(abs);
  const name = `${abs.slice(0, abs.length - ext.length)}.pruning-${++parses}${ext}`;
  served.set(name, text);
  const project = api.createSnapshot({ openFiles: [name] }).getDefaultProjectForFile(name);
  const sf = project.program.getSourceFile(name);
  // A .js/.mjs file holding TypeScript syntax parses; the API reports that as 8xxx "can only be
  // used in TypeScript files" syntactic diagnostics, which are not parse errors.
  const syntax = project.program.getSyntacticDiagnostics(name).find((d) => d.code < 8000 || d.code >= 9000);
  return { sf, syntax };
}
const MODIFIERS = new Set(['only', 'skip', 'concurrent']);
const HOOKS = new Set(['beforeEach', 'afterEach', 'beforeAll', 'afterAll']);
// How far from a listed line a test may start and still be taken for it (observed offset: 1).
const REANCHOR_WINDOW = 3;

// `it(...)`, `test.only(...)`, `describe.skip(...)`: the root identifier of a plain member chain.
function calleeRoot(call) {
  let e = call.expression;
  while (isPropertyAccessExpression(e) && MODIFIERS.has(e.name.text)) e = e.expression;
  return isIdentifier(e) ? e.text : null;
}

function statementCall(node) {
  return isExpressionStatement(node) && isCallExpression(node.expression) ? node.expression : null;
}

function isTestStatement(node) {
  const call = statementCall(node);
  const root = call && calleeRoot(call);
  return root === 'it' || root === 'test';
}

// The statements of a describe callback, or null when this is not a describe with a block body.
function describeBody(node) {
  const call = statementCall(node);
  if (!call || calleeRoot(call) !== 'describe') return null;
  const cb = call.arguments.find((a) => isArrowFunction(a) || isFunctionExpression(a));
  return cb && isBlock(cb.body) ? cb.body.statements : null;
}

// The written title of an it/test statement when it is a plain string, else null.
function writtenTitle(node) {
  const title = node.expression.arguments[0];
  return title && (isStringLiteral(title) || isNoSubstitutionTemplateLiteral(title)) ? title.text : null;
}

// Stryker names run "describe > ... > title"; the written title must end the name.
function titleEnds(written, name) {
  return written !== null && (name === written || name.endsWith(` ${written}`));
}

// What a statement in a describe body is once the listed tests are gone: 'gone', 'test', a kept
// 'describe', 'setup' (declarations, hooks, plain expressions), or 'unknown' (it.each, loops,
// any other call), which this script will not delete along with a describe.
function classify(node, removed) {
  if (removed.has(node)) return 'gone';
  if (isTestStatement(node)) return 'test';
  if (describeBody(node)) return 'describe';
  if (isExpressionStatement(node) && isCallExpression(node.expression)) {
    const e = node.expression.expression;
    return isIdentifier(e) && HOOKS.has(e.text) ? 'setup' : 'unknown';
  }
  // A declaration or plain expression is setup only when no call hides in it: `cond && it(...)`,
  // `void it(...)` and `const x = shared(it)` can all register tests.
  const plain = isVariableStatement(node) || isEmptyStatement(node) || isExpressionStatement(node);
  return plain && !hasCall(node) ? 'setup' : 'unknown';
}

function hasCall(node) {
  if (isCallExpression(node) || isNewExpression(node) || isTaggedTemplateExpression(node)) return true;
  return node.forEachChild((c) => hasCall(c) || undefined) ?? false;
}

function firstLine(sf, node, max = 50) {
  const l = node.getText(sf).split('\n')[0].trim();
  return l.length > max ? `${l.slice(0, max)}...` : l;
}

function describeTitle(sf, node) {
  const a = statementCall(node).arguments[0];
  return a ? firstLine(sf, a) : '(untitled)';
}

// Imported local names that something outside the import lines refers to.
function usedImports(sf) {
  const imported = [];
  const used = new Set();
  (function walk(node) {
    if (isImportDeclaration(node)) {
      const c = node.importClause;
      if (c?.name) imported.push(c.name.text);
      if (c?.namedBindings) {
        if (isNamespaceImport(c.namedBindings)) imported.push(c.namedBindings.name.text);
        else for (const el of c.namedBindings.elements) imported.push(el.name.text);
      }
      return;
    }
    if (isIdentifier(node)) used.add(node.text);
    node.forEachChild(walk);
  })(sf);
  return { imported, used };
}

// Text range to cut for a statement: the contiguous comment lines above it, and, when the
// statement owns its lines, the whole lines (plus one blank line if two would be left touching).
// `text` has its byte order mark cut off (see parse); `bom` says one sat before its first character,
// where it made line 1 count as holding something other than whitespace.
function removalRange(text, sf, node, bom) {
  let start = node.getStart(sf);
  let end = node.getEnd();
  const leading = getLeadingCommentRanges(text, node.getFullStart()) ?? [];
  for (let i = leading.length - 1; i >= 0; i--) {
    const gap = text.slice(leading[i].end, start);
    if ((gap.match(/\n/g) ?? []).length > 1) break;
    start = leading[i].pos;
  }
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const tail = /^[ \t]*(?:\/\/[^\n]*)?(?:\r?\n|$)/.exec(text.slice(end));
  if ((bom && lineStart === 0) || !/^[ \t]*$/.test(text.slice(lineStart, start)) || !tail) return { start, end };
  start = lineStart;
  end += tail[0].length;
  const blankAfter = /^[ \t]*\r?\n/.exec(text.slice(end));
  const blankBefore = start === 0 || /(?:^|\n)[ \t]*\r?\n$|\{[ \t]*\r?\n$/.test(text.slice(0, start));
  if (blankAfter && blankBefore) end += blankAfter[0].length;
  return { start, end };
}

function startLine(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

const { positional: [listPath, repoDir], manifest: manifestPath } = parseArgs(process.argv.slice(2));
const { list } = JSON.parse(readFileSync(listPath, 'utf8'));
if (!Array.isArray(list)) die(`${listPath} has no list array`);

const root = path.resolve(repoDir);
// Keyed by the on-disk path, so `./a.ts`, `A.ts` on a case-insensitive disk, and a
// symlinked spelling are one file and one write.
const canonical = (p) => { try { return realpathSync.native(p); } catch { return p; } };
const byFile = new Map();
for (const entry of list) {
  const abs = canonical(path.resolve(root, entry.file));
  if (!byFile.has(abs)) byFile.set(abs, { file: entry.file, entries: [] });
  byFile.get(abs).entries.push(entry);
}

const errors = [];
const writes = [];
const rows = [];
const reanchored = [];
const notes = [];
const warnings = [];
let removedTests = 0;
let removedDescribes = 0;

for (const [abs, { file, entries }] of byFile) {
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    errors.push(`${file}: resolves outside ${repoDir}`);
    continue;
  }
  const ext = path.extname(abs);
  if (!SCRIPT_EXTS.has(ext)) {
    errors.push(`${file}: unsupported extension ${ext}`);
    continue;
  }
  let text;
  try {
    text = readFileSync(abs, 'utf8');
  } catch (e) {
    errors.push(`${file}: cannot read (${e.code})`);
    continue;
  }
  const bom = text.startsWith('\uFEFF');
  if (bom) text = text.slice(1);
  const { sf, syntax } = parse(abs, text);
  if (syntax) {
    const at = sf.getLineAndCharacterOfPosition(syntax.pos ?? 0).line + 1;
    errors.push(`${file}:${at}: syntax error, refusing to edit (${syntax.text})`);
    continue;
  }

  // Only a statement in a block or at file level can be cut; under an unbraced if/for the
  // next statement would take its place in the condition.
  const tests = new Map();
  const unbraced = new Set();
  const allTests = [];
  (function walk(node) {
    if (isTestStatement(node)) {
      const line = startLine(sf, node);
      const braced = isBlock(node.parent) || isSourceFile(node.parent);
      const endLine = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
      allTests.push({ line, endLine, node, braced });
      if (braced) {
        if (!tests.has(line)) tests.set(line, []);
        tests.get(line).push(node);
      } else unbraced.add(line);
    }
    node.forEachChild(walk);
  })(sf);

  const gone = new Set();
  const fileRows = [];
  for (const entry of entries) {
    const name = String(entry.name);
    let line = entry.line;
    let hits = tests.get(line) ?? [];
    let isUnbraced = unbraced.has(line);
    // A listed line that opens no test may be below its `it(`: take the one test that started up
    // to REANCHOR_WINDOW lines above and still spans the line, if its title ends the name. A
    // title that is not a plain string cannot be compared, so any such test there refuses.
    if (!hits.length && !isUnbraced) {
      const window = allTests.filter((t) => t.line < entry.line && entry.line - t.line <= REANCHOR_WINDOW && t.endLine >= entry.line);
      if (window.some((t) => writtenTitle(t.node) === null)) {
        errors.push(`${file}:${entry.line}: no it/test statement starts on this line, and a test above it has a title that is not a string literal, refusing to guess (${entry.name})`);
        continue;
      }
      const near = window.filter((t) => titleEnds(writtenTitle(t.node), name));
      if (near.length !== 1) {
        errors.push(`${file}:${entry.line}: no it/test statement starts on this line, and ${near.length} title-matching tests started up to ${REANCHOR_WINDOW} lines above and span it (${entry.name})`);
        continue;
      }
      line = near[0].line;
      hits = near[0].braced ? [near[0].node] : [];
      isUnbraced = !near[0].braced;
    }
    if (isUnbraced) {
      errors.push(`${file}:${line}: the test is not directly in a block or the file (unbraced if/for/while), refusing (${entry.name})`);
    } else if (hits.length !== 1) {
      errors.push(`${file}:${line}: more than one test statement starts on this line (${entry.name})`);
    } else if (gone.has(hits[0])) {
      errors.push(`${file}:${line}: listed twice`);
    } else {
      const written = writtenTitle(hits[0]);
      if (!titleEnds(written, name)) {
        errors.push(`${file}:${line}: title ${written === null ? 'is not a string literal' : JSON.stringify(written)} does not end the listed name ${JSON.stringify(entry.name)}`);
      } else {
        gone.add(hits[0]);
        fileRows.push({ ...entry, line });
        if (line !== entry.line) reanchored.push(`${file}:${entry.line} -> ${line} (${entry.name})`);
      }
    }
  }
  if (fileRows.length !== entries.length) continue;

  // Grow the removed set with describes left with no test, innermost first: every statement
  // gone or setup. A describe holding a test or a kept describe stays; so does one holding a
  // call this script cannot classify, with a warning.
  const removed = new Set(gone);
  let describes = 0;
  (function prune(node) {
    node.forEachChild(prune);
    const body = describeBody(node);
    if (!body || !body.length || !(isBlock(node.parent) || isSourceFile(node.parent))) return;
    const kinds = body.map((s) => classify(s, removed));
    if (!kinds.includes('gone') || kinds.includes('test') || kinds.includes('describe')) return;
    const at = `${file}:${startLine(sf, node)}`;
    const unknown = body.filter((_, i) => kinds[i] === 'unknown');
    if (unknown.length) {
      warnings.push(`${at}: describe ${describeTitle(sf, node)} kept, it holds a call this script cannot classify: ${unknown.map((s) => `line ${startLine(sf, s)} ${firstLine(sf, s)}`).join('; ')}`);
      return;
    }
    removed.add(node);
    describes++;
    const setup = body.filter((_, i) => kinds[i] === 'setup');
    if (setup.length) notes.push(`${at}: removed describe ${describeTitle(sf, node)} with its setup: ${setup.map((s) => firstLine(sf, s, 30)).join(' | ')}`);
  })(sf);

  // Cut only the outermost removed nodes, last range first so offsets stay valid.
  const ranges = [];
  (function collect(node) {
    if (removed.has(node)) ranges.push(removalRange(text, sf, node, bom));
    else node.forEachChild(collect);
  })(sf);
  ranges.sort((a, b) => b.start - a.start);
  let next = text;
  for (const r of ranges) next = next.slice(0, r.start) + next.slice(r.end);

  // Imports the cut left with no reference; reported, never edited.
  const before = usedImports(sf);
  const after = usedImports(parse(abs, next).sf);
  for (const name of before.imported) {
    if (before.used.has(name) && !after.used.has(name)) warnings.push(`${file}: possibly unused import: ${name}`);
  }

  writes.push({ abs, next: bom ? `\uFEFF${next}` : next });
  removedTests += fileRows.length;
  removedDescribes += describes;
  rows.push(...fileRows);
}

if (errors.length) die(`nothing changed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
if (removedTests !== list.length) die(`removed ${removedTests} tests but the list has ${list.length}; nothing changed`);

for (const w of writes) writeFileSync(w.abs, w.next);

const cell = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const manifest = [
  '# Pruned tests',
  '',
  '| File | Line | Title |',
  '|---|---|---|',
  ...rows.map((r) => `| ${cell(r.file)} | ${r.line} | ${cell(r.name)} |`),
  '',
  `Tests removed: ${removedTests}`,
  `Files changed: ${writes.length}`,
  `Empty describes removed: ${removedDescribes}`,
  ...(reanchored.length ? [`Entries re-anchored: ${reanchored.length}`, '', ...reanchored.map((r) => `- ${cell(r)}`)] : []),
  '',
].join('\n');
writeFileSync(manifestPath, manifest);
console.log(`removed ${removedTests} tests, ${removedDescribes} empty describes, ${writes.length} files; list has ${list.length}`);
for (const r of reanchored) console.log(`re-anchored ${r}`);
if (reanchored.length) console.log(`re-anchored ${reanchored.length} entries`);
for (const n of notes) console.log(n);
for (const w of warnings) console.warn(`warning: ${w}`);
console.log(`wrote ${manifestPath}`);
