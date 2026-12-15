#!/usr/bin/env node
// Deletes the tests a prune-list.mjs list names. Each listed line must be the first line of
// an it/test statement (also .only/.skip/.concurrent); the statement goes, with the comments
// directly above it, and so does any describe left with no statements. Edits are text ranges
// from the TypeScript AST, so the rest of each file is kept byte for byte. All files are
// checked before any is written: one unmatched line changes nothing anywhere.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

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

const SCRIPT_KINDS = {
  '.ts': ts.ScriptKind.TS, '.mts': ts.ScriptKind.TS, '.cts': ts.ScriptKind.TS,
  '.tsx': ts.ScriptKind.TSX,
  '.js': ts.ScriptKind.JS, '.mjs': ts.ScriptKind.JS, '.cjs': ts.ScriptKind.JS,
  '.jsx': ts.ScriptKind.JSX,
};
const MODIFIERS = new Set(['only', 'skip', 'concurrent']);

// `it(...)`, `test.only(...)`, `describe.skip(...)`: the root identifier of a plain member chain.
function calleeRoot(call) {
  let e = call.expression;
  while (ts.isPropertyAccessExpression(e) && MODIFIERS.has(e.name.text)) e = e.expression;
  return ts.isIdentifier(e) ? e.text : null;
}

function statementCall(node) {
  return ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) ? node.expression : null;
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
  const cb = call.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
  return cb && ts.isBlock(cb.body) ? cb.body.statements : null;
}

// Text range to cut for a statement: the contiguous comment lines above it, and, when the
// statement owns its lines, the whole lines (plus one blank line if two would be left touching).
function removalRange(text, sf, node) {
  let start = node.getStart(sf);
  let end = node.getEnd();
  const leading = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
  for (let i = leading.length - 1; i >= 0; i--) {
    const gap = text.slice(leading[i].end, start);
    if ((gap.match(/\n/g) ?? []).length > 1) break;
    start = leading[i].pos;
  }
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const tail = /^[ \t]*(?:\/\/[^\n]*)?(?:\r?\n|$)/.exec(text.slice(end));
  if (!/^[ \t]*$/.test(text.slice(lineStart, start)) || !tail) return { start, end };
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
let removedTests = 0;
let removedDescribes = 0;

for (const [abs, { file, entries }] of byFile) {
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    errors.push(`${file}: resolves outside ${repoDir}`);
    continue;
  }
  const ext = path.extname(abs);
  if (!(ext in SCRIPT_KINDS)) {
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
  const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, SCRIPT_KINDS[ext]);

  // parseDiagnostics is on every SourceFile but not in the public types.
  const syntax = sf.parseDiagnostics?.[0];
  if (syntax) {
    const at = sf.getLineAndCharacterOfPosition(syntax.start ?? 0).line + 1;
    errors.push(`${file}:${at}: syntax error, refusing to edit (${ts.flattenDiagnosticMessageText(syntax.messageText, ' ')})`);
    continue;
  }

  // Only a statement in a block or at file level can be cut; under an unbraced if/for the
  // next statement would take its place in the condition.
  const tests = new Map();
  const unbraced = new Set();
  (function walk(node) {
    if (isTestStatement(node)) {
      const line = startLine(sf, node);
      if (ts.isBlock(node.parent) || ts.isSourceFile(node.parent)) {
        if (!tests.has(line)) tests.set(line, []);
        tests.get(line).push(node);
      } else unbraced.add(line);
    }
    ts.forEachChild(node, walk);
  })(sf);

  const gone = new Set();
  const fileRows = [];
  for (const entry of entries) {
    const hits = tests.get(entry.line) ?? [];
    if (unbraced.has(entry.line)) {
      errors.push(`${file}:${entry.line}: the test is not directly in a block or the file (unbraced if/for/while), refusing (${entry.name})`);
    } else if (hits.length !== 1) {
      errors.push(`${file}:${entry.line}: ${hits.length ? 'more than one test statement starts' : 'no it/test statement starts'} on this line (${entry.name})`);
    } else if (gone.has(hits[0])) {
      errors.push(`${file}:${entry.line}: listed twice`);
    } else {
      // Stryker names run "describe > ... > title"; the written title must end the name.
      const title = hits[0].expression.arguments[0];
      const written = title && (ts.isStringLiteral(title) || ts.isNoSubstitutionTemplateLiteral(title)) ? title.text : null;
      const name = String(entry.name);
      if (!written || !(name === written || name.endsWith(` ${written}`))) {
        errors.push(`${file}:${entry.line}: title ${written === null ? 'is not a string literal' : JSON.stringify(written)} does not end the listed name ${JSON.stringify(entry.name)}`);
      } else {
        gone.add(hits[0]);
        fileRows.push(entry);
      }
    }
  }
  if (fileRows.length !== entries.length) continue;

  // Grow the removed set with describes whose statements are all removed, innermost first.
  const removed = new Set(gone);
  let describes = 0;
  (function prune(node) {
    ts.forEachChild(node, prune);
    const body = describeBody(node);
    if (body && body.length && body.every((s) => removed.has(s)) && (ts.isBlock(node.parent) || ts.isSourceFile(node.parent))) {
      removed.add(node);
      describes++;
    }
  })(sf);

  // Cut only the outermost removed nodes, last range first so offsets stay valid.
  const ranges = [];
  (function collect(node) {
    if (removed.has(node)) ranges.push(removalRange(text, sf, node));
    else ts.forEachChild(node, collect);
  })(sf);
  ranges.sort((a, b) => b.start - a.start);
  let next = text;
  for (const r of ranges) next = next.slice(0, r.start) + next.slice(r.end);

  writes.push({ abs, next });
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
  '',
].join('\n');
writeFileSync(manifestPath, manifest);
console.log(`removed ${removedTests} tests, ${removedDescribes} empty describes, ${writes.length} files; list has ${list.length}`);
console.log(`wrote ${manifestPath}`);
