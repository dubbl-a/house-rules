#!/usr/bin/env node
// House self-contained checker.
//
// Vendored BYTE-IDENTICAL into every consuming repo as `.house/check.mjs`.
// Runs on node:20+ builtins plus the `git` binary only: no npm dependencies,
// no assumption that a package.json exists in the checker's OWN directory
// (the target repo being checked may or may not have one; see per-check
// notes below). Do not import anything from this repo's other files.
//
// Usage:
//   node check.mjs [--only=fam,fam,...] [--json] [--repo <path>]
//   node check.mjs --coload-floor=<n> [--only=coload] [--json]   (also list every co-load set of n lines or more; --json adds coloadSets)
//   node check.mjs --coload-for=<path> [--json]   (the rules that load on one repo-relative path, each with its lines, and their sum against the ceiling; runs no family)
//   node check.mjs --floor-status [--json] [--repo <path>]   (is this machine's git-hook floor armed; always exits 0)
//   (--accept-lengths is still accepted and does nothing; see ratchetRaises)
//   (--json always carries coloadBytes, the worst co-load set by rule bytes, or null when no rule loads)
//
// Families (default: all): drift, todo, tamper, behind, shape, lengths,
// coload, manifest, minutes, guard, workflows, agent-config.
//
// Repo root: `git rev-parse --show-toplevel` from cwd, or the literal path
// given to --repo (used as-is, not re-resolved through git).
//
// Config is read from <repoRoot>/house.json (schema:
// plugins/house/schema/house.schema.json in the house package repo) and the
// lock from <repoRoot>/.house/lock.json when present. Every knob a specific
// consuming repo might need is a config key, not a hardcoded namespace; the
// full list this file reads, and where each one lives in house.json:
//
//   modules.docs.config.excludeFiles         array<glob|path|{path,why}>   drift doc-set exclusion;
//                                              an object entry records why the exclusion is
//                                              deliberate (ADR 0009) and satisfies the P9 nudge
//   modules.docs.config.archiveDirs          array<glob|path|{path,why}>   drift archive exclusion
//                                              (see scanArchive; object form as excludeFiles)
//   modules.docs.config.scanArchive          boolean, default false
//   modules.docs.config.roots                array<glob|path>   drift self-consistency: each must
//                                                                resolve to >=1 tracked .md, and every
//                                                                tracked .md under it must land in the
//                                                                scanned set (catches an exclude/archive
//                                                                glob that over-matches a root you meant
//                                                                to always cover)
//   modules.docs.config.bareScriptAllowlist  array<string|{token,kind,why}>   drift anchor kind (b)
//                                              exemptions; an object entry records a token that is
//                                              deliberately not a script (ADR 0009) and satisfies
//                                              the P3 stale-allowlist warning
//   modules.docs.config.extraPathRoots       array<string>      drift anchor kind (c) extra top dirs
//   modules.docs.config.packageRoots         array<dir|{dir}>   drift: a doc under a listed dir
//                                              resolves npm-script anchors (kinds (a)(b)) against
//                                              that dir's package.json (unioned with the root's)
//                                              and path anchors (kind (c)) against that dir first,
//                                              then the repo root; the P3 allowlist check consults
//                                              every listed dir's scripts too
//   modules.docs.config.buildArtifactPrefixes array<string>     drift anchor kind (c) existence-exempt
//   modules.docs.config.haystackDirs         array<glob|path>   drift anchor kinds (d)(e)(f)(h) haystack
//   modules.docs.config.classPrefixes        array<string>      drift anchor kind (e)
//   modules.docs.config.componentSuffixes    array<string>      drift anchor kind (h)
//   modules.docs.config.componentAllowlist   array<string>      drift anchor kind (h) exemptions
//   modules.docs.config.componentRoots       array<dir>, default ["src"]   drift anchor kind (h)
//                                                                basename set: the dirs whose
//                                                                component files name the tokens
//                                                                a doc is allowed to cite
//   modules.docs.config.componentExts        array<ext>, default
//                                                [".astro",".jsx",".tsx",".vue",".svelte"]
//   modules.docs.config.lengthLimits         object<glob|path, int|{lines,bytes}>   lengths family
//                                              The lengths family ALSO warns on the auto-memory
//                                              index, which has no config slot at all: it lives at
//                                              <CLAUDE_CONFIG_DIR|~/.claude>/projects/<repo root
//                                              with "/" turned into "-", or the name given by
//                                              CLAUDE_CODE_PROJECT_DIR_NAME when that is set beside
//                                              CLAUDE_CONFIG_DIR, as the harness requires
//                                              >/memory/MEMORY.md,
//                                              loads every session, and is cut at 200 lines or
//                                              25KB. Warning only, never a
//                                              finding, and silent when the file is absent,
//                                              because it is machine-local and outside git.
//                                              See ADR 0008.
//   modules.docs.config.maxCoLoadLines       integer, default 400                   coload family
//                                                (above 400 needs a `coload-ceiling` deviation: manifest family)
//   ratchet["coload:bytes"]                  positive integer, written by render     coload family
//                                                (the worst set's rule bytes, frontmatter excluded; read
//                                                only, never written here. Over it fails unless a
//                                                ratchetRaises entry covers it; missing or invalid
//                                                fails once .house/lock.json exists)
//   modules.docs.config.emDash               object, default                        shape family
//                                              {"mode":"public","paths":["README.md"],
//                                              "exclude":[],"detect":true}
//                                              Which surfaces the em-dash ban covers. Unless
//                                              `detect` is false, the markdown of any detected
//                                              site or knowledge base (mkdocs, docusaurus,
//                                              vitepress, astro, hugo, or a `site`, `website`,
//                                              `wiki`, `handbook`, `kb` directory) is added to
//                                              `paths`, and each root prints an info line. Dot
//                                              directories, node_modules, vendor and
//                                              third_party are never claimed. `mode: "off"`,
//                                              `detect: false`, or `"paths": []` turn it off. `mode`
//                                              "public" scans `paths`; "all" scans `paths` plus
//                                              every rule file; "off" scans nothing, and an
//                                              explicit `"paths": []` is a second off switch
//                                              (an empty array wins over the default and is not
//                                              a manifest finding). `paths` and `exclude`
//                                              entries are a glob/path string or the
//                                              {path, why} object form, matched exactly like
//                                              every other docs path slot (a wildcard-free entry
//                                              means that file, or that directory and everything
//                                              under it). `exclude` narrows `paths` only: under
//                                              "all" it can never drop a rule file. A malformed
//                                              field is a manifest finding and falls back to its
//                                              own default here, so a typo reverts that field to
//                                              the default set rather than turning the scan off,
//                                              and the manifest family names it.
//   modules.github.config.actionsBudgetMinutes   integer, default 2000                  minutes family
//                                                (explicit `null` means unmetered, e.g. a public
//                                                repo's included Actions minutes; the minutes
//                                                family then prints why it is not gated instead
//                                                of estimating against a budget. Absent stays
//                                                the default 2000, never treated as null.)
//   modules.github.config.waivers            array<{check,path?,why}>, default []   workflows family
//                                              ADR 0009 recorded reasons: each clears one check id,
//                                              narrowed to a file or directory prefix by `path`;
//                                              a `binary` entry's path is the binary allowlist.
//                                              A malformed entry clears nothing and warns.
//   modules.claude-code.config.waivers       array<{check,path?,why}>, default []   agent-config family
//                                              (check "agent-settings"), same shape and rules
//
// Plus the schema's own top-level keys as already defined: version,
// defaultBranch, branchPolicy, protectedBranches, carveOuts, guard, targets,
// rulesList, modules, deviations, ratchet, ratchetRaises. `manifest` hand-validates house.json
// against those; every config key above lives inside a module's `config`
// object, which the schema already leaves open (`{"type":"object"}`, no
// additionalProperties restriction), so none of this needs a schema change
// to be valid today. Root-level additionalProperties is false, so a new
// top-level key needs a schema update first (`guard`, added for ADR 0009,
// is the precedent).
//
// Exit codes: 0 clean (warnings allowed), 1 findings, 2 unusable house.json
// (only when a requested family that needs it -- tamper, manifest, coload,
// guard -- can't get one; drift/todo/behind/shape/lengths/minutes degrade
// gracefully with defaults instead of failing the whole run).
//
// House-managed files (a rule or payload file whose first line after any
// frontmatter is the `<!-- house-managed ... -->` header) are scanned, but
// their prose describes the PACKAGE, not the repo it was vendored into. A
// consuming repo cannot edit them and cannot create the package's handbook,
// its tests tree, or its npm scripts, so a token that fails to resolve there
// is not a defect that repo can fix. Two rules follow from that, and both
// exist because the package's own dogfood run is a false negative for every
// consumer (the package repo has all of those files, so it never sees the
// failure):
//   - a script anchor (kinds (a) and (b)) on a managed file names the
//     adopting repo's script surface, which the package cannot know, so an
//     absent script there is skipped outright;
//   - a token naming the package's own surface (see PACKAGE_SURFACE_PREFIXES)
//     is dropped OUTRIGHT in a consumer rather than downgraded: no PR there
//     can ever resolve it, and it stays a finding in the package repo, which
//     is the run that gates it (ADR 0010);
//   - every other unresolved token on a managed file is a FINDING when this
//     repo is the package repo itself (plugins/house/modules/ is present, so
//     the prose and its referents are both editable here) and a WARNING
//     anywhere else.
// Frontmatter `paths:` validation is NOT downgraded: a vendored rule scoped
// to a glob that matches nothing in THIS repo loads nowhere, which is a
// defect of this repo's house.json and is fixed by re-rendering.

import { readFileSync, existsSync, writeFileSync, readdirSync, statSync, openSync, readSync, closeSync, realpathSync, accessSync, constants as fsConstants } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve, relative, sep, dirname, basename, isAbsolute, normalize, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';

const ALL_FAMILIES = ['drift', 'todo', 'tamper', 'behind', 'shape', 'lengths', 'coload', 'manifest', 'minutes', 'guard', 'workflows', 'agent-config', 'lockfile'];
const NEEDS_HOUSE_JSON = new Set(['tamper', 'manifest', 'coload', 'guard']);

// ── generic helpers ─────────────────────────────────────────────────────

function arr(x) { return Array.isArray(x) ? x : []; }
// A FIFO, socket, or device blocks or never ends when opened for reading, so no
// path the checker reads may be opened before this says it is safe (#165).
// Follows symlinks: a link to a FIFO is as dangerous as the FIFO.
function specialFileKind(p) {
  try {
    const st = statSync(p);
    if (st.isFile() || st.isDirectory()) return null;
    return st.isFIFO() ? 'a FIFO' : st.isSocket() ? 'a socket' : 'a device';
  } catch { return null; }
}
function safeRead(p) {
  if (specialFileKind(p)) return '';
  try { return readFileSync(p, 'utf8'); } catch { return ''; }
}

// #165: the docs-drift-ignore markers, matched without a regex whose
// `(?:(?!-->)[\s\S])*` tail rescans the line from every unclosed `<!--`
// head (quadratic). A head qualifies with `:` plus any later `-->`, or with
// only whitespace before `-->`; a marker with no closing `-->` matches nothing.
// Returns null, or {reason} (reason null for the colonless form).
function docsMarker(line, kind) {
  const head = kind === 'file' ? /<!--\s*docs-drift-ignore-file/g : /<!--\s*docs-drift-ignore(?!-file)\b/g;
  const lastClose = line.lastIndexOf('-->');
  const bare = /\s*-->/y;
  let h;
  while ((h = head.exec(line)) !== null) {
    const e = head.lastIndex;
    if (line[e] === ':') {
      if (lastClose >= e + 1) return { reason: line.slice(e + 1, line.indexOf('-->', e + 1)) };
    } else {
      bare.lastIndex = e;
      if (bare.test(line)) return { reason: null };
    }
  }
  return null;
}
function mk(family, path, line, kind, message) { return { family, path, line: line ?? null, kind, message }; }
function isPlainObject(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
function isNonEmptyString(x) { return typeof x === 'string' && x.trim().length > 0; }
function isArrayOfNonEmptyStrings(x) { return Array.isArray(x) && x.every(isNonEmptyString); }
function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function git(cwd, args) {
  // Node's 1 MiB default overflows on a large ls-files listing, and the callers swallow the error.
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
}
function gitLsFilesZ(repoRoot, extraArgs = []) {
  let out;
  try { out = git(repoRoot, ['ls-files', '-z', ...extraArgs]); } catch { return []; }
  return out.split('\0').filter(Boolean);
}
// The INDEX mode of each of `paths`, as Map<path, '100644'|'100755'|...>. A
// path the index does not hold is simply absent from the map. The index is
// what a fresh clone gets, so it is the only place a file's executable bit is
// a property of the REPO rather than of one machine's checkout.
function gitIndexModes(repoRoot, paths) {
  if (!paths.length) return new Map();
  let out;
  try { out = git(repoRoot, ['ls-files', '-s', '-z', '--', ...paths]); } catch { return new Map(); }
  const map = new Map();
  for (const rec of out.split('\0')) {
    // `<mode> <object> <stage>\t<path>`
    const m = /^(\d{6}) [0-9a-f]+ \d\t([\s\S]*)$/.exec(rec);
    if (m) map.set(m[2], m[1]);
  }
  return map;
}
// #18: which of `paths` do git's ignore rules swallow? Asked of git itself
// (every .gitignore, info/exclude, core.excludesFile), never parsed by hand.
// --no-index evaluates a path even if it is tracked; paths need not exist.
// Returns Map<path, 'source:line "pattern"'> (empty when none is ignored) or
// null when git could not answer, so the caller can say "unknown" instead of
// printing a pass it did not earn.
function gitIgnoredMap(repoRoot, paths) {
  if (!paths.length) return new Map();
  const res = spawnSync('git', ['check-ignore', '--no-index', '--stdin', '-z', '-v'], {
    cwd: repoRoot, input: `${paths.join('\0')}\0`, encoding: 'utf8',
  });
  if (res.error || (res.status !== 0 && res.status !== 1)) return null;
  const f = (res.stdout || '').split('\0');
  const out = new Map();
  for (let i = 0; i + 3 < f.length; i += 4) {
    // A pattern starting with `!` is a negation: the path is NOT ignored,
    // though -v may still print the match on some git versions.
    if (f[i + 2].startsWith('!')) continue;
    out.set(f[i + 3], `${f[i]}:${f[i + 1]} "${f[i + 2]}"`);
  }
  return out;
}

// One pass over a glob: its regular expression source, how many alternatives
// its braces expand to, and whether it holds brace alternation or a bracket
// class at all. `{a,b}` is alternation (it nests, takes an empty alternative,
// and may hold `*` and `/`) and compiles to one non-capturing group; `[abc]`,
// `[a-z]`, `[!a]` and `[^a]` match one non-slash character. A `{...}` with no
// top-level comma, an unbalanced brace, an unclosed or uncompilable `[`, and a
// backslash-escaped `{` or `[` stay literal (#729).
// plugins/house/scripts/house keeps a copy of this; change both together.
function globSyntax(pat) {
  const groups = new Map(); // index of a `{` -> its group, or null when it is literal
  let special = false;
  let unclosed = false; // an unescaped `[` with no closing `]`
  const classAt = (i) => {
    let j = i + 1;
    const neg = pat[j] === '!' || pat[j] === '^';
    if (neg) j += 1;
    const first = j;
    let body = '';
    while (j < pat.length && (pat[j] !== ']' || j === first)) {
      const ch = pat[j];
      if (ch === '\\' && j + 1 < pat.length) {
        body += /[A-Za-z0-9]/.test(pat[j + 1]) ? pat[j + 1] : `\\${pat[j + 1]}`;
        j += 2; continue;
      }
      body += /[\][^]/.test(ch) ? `\\${ch}` : ch;
      j += 1;
    }
    if (j >= pat.length) unclosed = true;
    if (j >= pat.length || body === '') return null;
    const src = `(?!/)[${neg ? '^' : ''}${body}]`;
    try { new RegExp(src); } catch { return null; }
    return { src, end: j + 1 };
  };
  const seq = (start, inBrace) => {
    let i = start;
    let src = '';
    let count = 1;
    let open = 0; // literal `{` seen in this alternative, whose `}` is literal too
    while (i < pat.length) {
      const c = pat[i];
      if (inBrace && open === 0 && (c === ',' || c === '}')) break;
      if (c === '*') {
        if (pat[i + 1] === '*') {
          const j = i + 2;
          if (pat[j] === '/') { src += '(?:.*/)?'; i = j + 1; continue; }
          src += '.*'; i = j; continue;
        }
        src += '[^/]*'; i += 1; continue;
      }
      if (c === '?') { src += '[^/]'; i += 1; continue; }
      // `\x` is a literal x, as in Claude Code's `paths:` globs (`\[` for a literal bracket).
      if (c === '\\' && i + 1 < pat.length) { src += escapeRegExp(pat[i + 1]); i += 2; continue; }
      if (c === '[') {
        const k = classAt(i);
        if (k) { src += k.src; special = true; i = k.end; continue; }
      }
      if (c === '{') {
        const g = group(i);
        if (g) { src += g.src; count *= g.count; special = true; i = g.end; continue; }
        if (inBrace) open += 1;
      }
      if (c === '}' && open > 0) open -= 1;
      src += escapeRegExp(c); i += 1;
    }
    return { src, count, i };
  };
  const group = (at) => {
    if (groups.has(at)) return groups.get(at);
    const alts = [];
    let res = null;
    let j = at + 1;
    for (;;) {
      const a = seq(j, true);
      alts.push(a);
      j = a.i;
      if (pat[j] === ',') { j += 1; continue; }
      if (pat[j] === '}' && alts.length > 1) {
        res = { src: `(?:${alts.map((x) => x.src).join('|')})`, count: alts.reduce((s, x) => s + x.count, 0), end: j + 1 };
      }
      break;
    }
    groups.set(at, res);
    return res;
  };
  const top = seq(0, false);
  return { src: top.src, count: top.count, special, unclosed };
}

// Claude Code gives a rule's whole `paths:` list one budget of 1,000 expanded
// patterns and uses a pattern that would pass it unexpanded, so its literal
// braces match no file. The matcher still expands in full; validateRulesFrontmatter
// reports a rule past the budget (#729).
const GLOB_MAX_ALTERNATIVES = 1000;

// Is `pattern` a glob rather than a literal path: a wildcard, brace
// alternation, or a closed bracket class.
function isGlobPattern(pattern) {
  return /[*?]/.test(pattern) || globSyntax(pattern).special;
}

// `**` crosses `/`, `*` does not, `?` matches one non-slash char, and a bare
// pattern with no `/` at all matches its basename at any depth (mirrors how
// Claude Code matches a bare filename glob in `paths:` frontmatter -- see
// docs/decisions/0007-path-scoped-rules-load-on-read.md in the house repo).
// The bare test reads the pattern as written, so `{a/b,c}` (a `/` inside the
// braces) is anchored, not given the `**/` prefix.
function globToRegExp(glob) {
  const pat = glob.includes('/') ? glob : `**/${glob}`;
  return new RegExp(`^${globSyntax(pat).src}$`);
}

// Looser matcher used for the convenience config lists (excludeFiles,
// archiveDirs, roots, haystackDirs, lengthLimits keys): a literal path with
// no wildcard char is treated as "this file, or this directory and
// everything under it" (matching repo-b's EXCLUDES prefix convention);
// anything with `*`, `?`, brace alternation or a bracket class goes through
// the real glob engine above.
function matchesConfigPath(file, pattern) {
  if (isGlobPattern(pattern)) return globToRegExp(pattern).test(file);
  const trimmed = pattern.replace(/\/+$/, '');
  return file === trimmed || file.startsWith(`${trimmed}/`);
}

function frontmatterCloseIndex(lines) {
  if (lines[0]?.trim() !== '---') return -1;
  return lines.findIndex((l, i) => i > 0 && l.trim() === '---');
}
function stripFrontmatter(raw) {
  const lines = raw.split('\n');
  const closeIdx = frontmatterCloseIndex(lines);
  if (closeIdx <= 0) return raw;
  return lines.slice(closeIdx + 1).join('\n');
}
function countLinesExcludingFrontmatter(raw) {
  return (stripFrontmatter(raw).match(/\n/g) || []).length;
}

// The head window a file-level marker must sit in: the first `n` lines, or,
// when the file opens with YAML frontmatter, the first `n` lines after the
// closing fence (nothing can sit above the fence without breaking whatever
// parses the frontmatter, which is what made the fixed window unusable for
// frontmatter-carrying docs). An unterminated fence leaves the window at the
// top of the file; those lines sit inside the broken fence, which is the
// file's own defect to fix.
// The top-of-file window is always included, not replaced: a doc whose first
// line is a Markdown thematic-break `---` (with another `---` further down)
// LOOKS like frontmatter to frontmatterCloseIndex, and relocating the window
// wholesale would silently un-honour a marker that sat in the old fixed
// window. The union keeps every marker the fixed window accepted and adds the
// after-the-fence position frontmatter files need.
function headWindow(lines, n = 3) {
  const top = lines.slice(0, n);
  const closeIdx = frontmatterCloseIndex(lines);
  if (closeIdx > 0) return [...top, ...lines.slice(closeIdx + 1, closeIdx + 1 + n)];
  return top;
}

// A `paths:` list item as YAML reads it. This is the subset render writes and
// an adopter hand-writes, not a YAML parser: a plain scalar, a double-quoted
// scalar (JSON escapes, which is what render emits), or a single-quoted one
// ('' for a quote). Returns {value} or {problem}. A plain scalar that opens
// with a YAML indicator (`*`, `&`, `!`, `{`, `[`, `|`, `>`, `%`, `@`, a
// backtick, or `#` / `?` / `:` / `-` before a space) or holds `: ` is invalid
// YAML, so the harness drops the whole `paths:` and loads the rule unscoped.
// plugins/house/scripts/house keeps a copy of this; change both together.
function parseYamlListScalar(v) {
  const tail = (rest) => /^\s*(#.*)?$/.test(rest);
  if (v.startsWith('"')) {
    let j = 1;
    while (j < v.length && v[j] !== '"') j += v[j] === '\\' ? 2 : 1;
    if (j >= v.length) return { problem: 'has an unterminated double quote' };
    if (!tail(v.slice(j + 1))) return { problem: 'has text after its closing quote' };
    try { return { value: JSON.parse(v.slice(0, j + 1)) }; } catch { return { problem: 'has an escape YAML would reject' }; }
  }
  if (v.startsWith("'")) {
    let j = 1;
    while (j < v.length && !(v[j] === "'" && v[j + 1] !== "'")) j += v[j] === "'" ? 2 : 1;
    if (j >= v.length) return { problem: 'has an unterminated single quote' };
    if (!tail(v.slice(j + 1))) return { problem: 'has text after its closing quote' };
    return { value: v.slice(1, j).replace(/''/g, "'") };
  }
  const plain = v.replace(/\s+#.*$/, '').trim();
  if (/^[*&!{[|>%@`]/.test(plain) || /^[#?:-](\s|$)/.test(plain) || /:\s/.test(plain)) {
    return { problem: `is a plain value YAML rejects (${plain})` };
  }
  return { value: plain };
}

// The `paths:` YAML-list mini-parser shared by drift's frontmatter validator
// and coload's rule-file glob extraction. `problems` lists each list item
// YAML would reject, with its 1-based line, for validateRulesFrontmatter.
function parseRuleFrontmatterPaths(raw) {
  const lines = raw.split('\n');
  const closeIdx = frontmatterCloseIndex(lines);
  if (closeIdx <= 0) return { hasFrontmatter: false, globs: [], problems: [] };
  const globs = [];
  const problems = [];
  let inPathsList = false;
  for (let i = 1; i < closeIdx; i++) {
    const l = lines[i];
    if (/^paths\s*:\s*$/.test(l)) { inPathsList = true; continue; }
    if (inPathsList && /^[a-zA-Z]/.test(l)) inPathsList = false;
    if (!inPathsList) continue;
    const m = l.match(/^\s*-\s+(\S.*?)\s*$/);
    if (!m) continue;
    const r = parseYamlListScalar(m[1]);
    if (r.problem) problems.push({ line: i + 1, message: r.problem });
    else if (r.value !== '') globs.push(r.value);
  }
  return { hasFrontmatter: true, globs, problems };
}

function extractHeadings(raw) {
  const out = [];
  const lines = raw.split('\n');
  let inFence = false;
  lines.forEach((line, idx) => {
    if (/^\s*```/.test(line)) { inFence = !inFence; return; }
    if (inFence) return;
    const m = line.match(/^(#{1,6})\s+(.*)$/);
    if (m) out.push({ level: m[1].length, text: m[2].trim(), line: idx + 1 });
  });
  return out;
}

// GitHub-slug simplification exactly as specced: lowercase, spaces to
// hyphens, strip punctuation. Not the full GitHub algorithm (no de-dup
// counter suffixes) -- deliberately, so this stays predictable to test.
function githubSlug(text) {
  return text.toLowerCase().replace(/[^a-z0-9 -]/g, '').trim().replace(/\s+/g, '-');
}

const SEMVER_RE = /^\d+\.\d+\.\d+$/;
function semverGt(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if (pa[i] !== pb[i]) return pa[i] > pb[i]; }
  return false;
}

// Paths in the house PACKAGE repo's own tree. Managed prose names them as its
// receipts (docs/handbook/), its decision records (docs/decisions/), its
// module sources (plugins/house/), and its own test controls (tests/). None
// is a render destination, so no consumer can create one and no PR in a
// consuming repo can fix a reference to one. Unlike scripts/house/* and
// .house/*, which ARE destinations whose absence signals a per-repo
// enablement choice worth a warning, these are dropped outright in consumers
// (ADR 0010): two adopters each printed ~119 identical, permanently
// unactionable warnings per run, which is the train-to-ignore-warnings
// failure the P9 comment below argues against. The control is the package
// repo's own run, where each of these tokens stays a FINDING, plus the
// stale-prefix self-check in checkDrift. `.github/` must never join this
// list: .github files are real render destinations in consumers, so their
// drift is actionable there.
const PACKAGE_SURFACE_PREFIXES = ['docs/handbook/', 'docs/decisions/', 'plugins/house/', 'tests/'];

const LIFECYCLE_NAMES = new Set(['prebuild', 'postbuild', 'predev', 'prepare', 'preinstall']);
function isBareScriptToken(tok) {
  return LIFECYCLE_NAMES.has(tok) || /^[a-z][a-z0-9-]*(:[a-z0-9-]+)+$/.test(tok);
}

// The namespace ("first segment") of every script name that is ITSELF
// colon-namespaced, e.g. {build, check, results} from {build:cards,
// check:docs, results:call}. A bare, colonless script (`"astro": "astro"`)
// contributes nothing here: its own name is not evidence the repo treats
// that word as a namespace, so it must not make `astro:assets` (the Astro
// built-in module import, not a script) look script-shaped.
function scriptNamespaces(npmScripts) {
  const out = new Set();
  if (!npmScripts) return out;
  for (const name of npmScripts) {
    const i = name.indexOf(':');
    if (i > 0) out.add(name.slice(0, i));
  }
  return out;
}

function sha256Hex(str) { return createHash('sha256').update(str, 'utf8').digest('hex'); }

// A managed file's "body" is everything after its first line when that
// first line is a whole-line HTML comment (the managed-header convention);
// otherwise the body is the whole file.
function managedBody(raw) {
  const nl = raw.indexOf('\n');
  const firstLine = nl === -1 ? raw : raw.slice(0, nl);
  if (/^<!--.*-->\s*$/.test(firstLine.trim())) return nl === -1 ? '' : raw.slice(nl + 1);
  return raw;
}

// ADR 0015: where the house-managed block sits in AGENTS.md. The two marker
// lines are reserved for the block: a line matching either is a marker
// wherever it appears, a code example included. Zero markers is `absent`;
// exactly one begin followed by exactly one end is `ok`; anything else is
// `malformed`, with every marker line in `markers`. The body is the lines
// strictly between the markers, the begin line (which carries the version)
// excluded the way managedBody excludes a header. Verbatim copy of the house
// CLI's agentsBlock(), so tamper recomputes exactly the hash render locked;
// tests/check/tamper.test.mjs pins the two copies.
const BLOCK_BEGIN_RE = /^\s*<!--\s*house-managed:begin\b.*-->\s*$/;
const BLOCK_END_RE = /^\s*<!--\s*house-managed:end\s*-->\s*$/;
function agentsBlock(raw) {
  const lines = raw.split('\n');
  const markers = [];
  lines.forEach((l, i) => {
    if (BLOCK_BEGIN_RE.test(l)) markers.push({ i, kind: 'begin' });
    else if (BLOCK_END_RE.test(l)) markers.push({ i, kind: 'end' });
  });
  const begins = markers.filter((m) => m.kind === 'begin').map((m) => m.i);
  const ends = markers.filter((m) => m.kind === 'end').map((m) => m.i);
  if (!markers.length) return { status: 'absent', lines, markers };
  if (begins.length !== 1 || ends.length !== 1 || ends[0] < begins[0]) return { status: 'malformed', lines, markers, begins, ends };
  return { status: 'ok', lines, markers, begin: begins[0], end: ends[0], body: lines.slice(begins[0] + 1, ends[0]).join('\n') };
}

// ADR 0026: a repo that targets another agent keeps its instructions in
// AGENTS.md, and root CLAUDE.md is a wrapper whose `@AGENTS.md` line imports
// them. True when CLAUDE.md has such a line outside fenced code blocks and code
// spans, the two places Claude Code skips when it expands an import. The
// checks that read the root file by the name CLAUDE.md (the rules table, the
// TODO scan, the length budget) all ask this one question, so none goes silent
// when the content moves.
function claudeImportsAgents(repoRoot) {
  let inFence = false;
  for (const line of safeRead(join(repoRoot, 'CLAUDE.md')).split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    if (/(^|\s)@(\.\/)?AGENTS\.md(?=\s|$)/.test(line.replace(/`[^`]*`/g, ''))) return true;
  }
  return false;
}

// One file's lines as {n, text}, n being the 1-based line number in the file,
// with a trailing empty element from a final newline dropped and, when `skip`
// is an agentsBlock() result with status ok, the managed block (markers
// included) left out: it is generated, so it is not the repo's text to scan or
// trim.
function numberedLines(raw, skip) {
  const lines = raw.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.map((text, i) => ({ n: i + 1, text }))
    .filter(({ n }) => !skip || n - 1 < skip.begin || n - 1 > skip.end);
}

// AGENTS.md's lines outside the managed block when CLAUDE.md imports it, else
// null. An absent AGENTS.md reads as no lines.
function importedAgentsLines(repoRoot) {
  if (!claudeImportsAgents(repoRoot)) return null;
  const raw = safeRead(join(repoRoot, 'AGENTS.md'));
  const blk = agentsBlock(raw);
  return numberedLines(raw, blk.status === 'ok' ? blk : null);
}

// The root instruction text the CLAUDE.md-named checks scan: CLAUDE.md, plus
// AGENTS.md outside the managed block when CLAUDE.md imports it.
function rootInstructionSources(repoRoot) {
  const sources = [{ path: 'CLAUDE.md', lines: numberedLines(safeRead(join(repoRoot, 'CLAUDE.md')), null) }];
  const agents = importedAgentsLines(repoRoot);
  if (agents) sources.push({ path: 'AGENTS.md', lines: agents });
  return sources;
}

// True when this document carries the managed header render writes: the
// first line, or the first line after a closing frontmatter fence, is an
// HTML comment opening with `house-managed`. This is the only marker a
// consuming repo can read without the lock, and the lock is not consulted
// here on purpose -- a file the lock forgot is still not the adopter's prose.
function isHouseManagedDoc(raw) {
  const lines = raw.split('\n');
  const closeIdx = frontmatterCloseIndex(lines);
  const start = closeIdx > 0 ? closeIdx + 1 : 0;
  for (let i = start; i < Math.min(start + 3, lines.length); i++) {
    const t = lines[i].trim();
    if (!t) continue;
    // `house-managed:begin` opens an AGENTS.md block (ADR 0015), which makes
    // only the lines inside it house's, never the file it sits in.
    return /^<!--\s*house-managed\b(?!:)/.test(t);
  }
  return false;
}

// A repo-relative path from tracked config (a lock entry, a module dest, a
// docs exclude glob) must stay inside the repo it claims to describe.
// `path.relative` is the only reliable test: a plain string check misses
// `a/../../b`, and an absolute path resolves outside without ever spelling
// `..`. Returns true when `rel` resolves to something at or under `root`.
function isInsideRoot(root, rel) {
  if (typeof rel !== 'string' || rel === '') return false;
  const r = relative(root, resolve(root, rel));
  return r !== '..' && !r.startsWith(`..${sep}`) && !r.startsWith('../') && !/^([A-Za-z]:)?[\\/]/.test(r);
}

// Whether resolved path `real` lies strictly under resolved root `realRoot`,
// compared exactly and by path segment: the root itself is not inside, and
// neither is a sibling sharing its prefix (`repo-x`) or differing only by case
// (on a case-sensitive filesystem `Proj` and `proj` are different directories,
// so folding here would be a false pass). Pure, so a test runs it with no
// filesystem.
function resolvedIsInside(realRoot, real) {
  const root = realRoot.endsWith(sep) ? realRoot : `${realRoot}${sep}`;
  return real.startsWith(root) && real.length > root.length;
}

// Why a lock path must not be read, or null when it is safe. Text alone
// (isInsideRoot) misses a committed symlinked directory or file that points
// out of the repo, so this resolves the path: the whole path through realpath
// when it exists (a managed file is READ, so a symlink leaf is followed), else
// the deepest existing parent with the missing rest appended. A `.git`
// segment is matched case-insensitively (on a case-insensitive filesystem
// `.GIT/config` IS .git/config; on a case-sensitive one the fold only flags a
// `.GIT` nobody has); the inside-the-repo test is NOT folded. The path is
// normalised first, so `./`, `evals/.` and `a//b` mean what they say; the repo
// root itself is inside for a detect path (`rootOk`) and not a file for a lock
// entry. `real` is realpathSync.native, a parameter only so a test can hand it
// a filesystem this machine cannot mount.
function unsafeLockPathReason(repoRoot, rel, { rootOk = false, real = realpathSync.native } = {}) {
  if (typeof rel !== 'string' || rel === '') return 'is not a non-empty string';
  if (isAbsolute(rel)) return 'is an absolute path';
  let norm = normalize(rel);
  while (norm.length > 1 && /[\\/]$/.test(norm)) norm = norm.slice(0, -1);
  if (norm === '.') return rootOk ? null : 'is the repo root, not a file';
  if (!isInsideRoot(repoRoot, norm)) return 'escapes the repo root';
  const isGit = (p) => p.split(/[\\/]/).some((seg) => seg.toLowerCase() === '.git');
  if (isGit(norm)) return 'is under .git (repository metadata)';
  let realRoot;
  try { realRoot = real(repoRoot); } catch { return 'cannot be resolved against the repo root'; }
  let resolved;
  try { resolved = real(join(repoRoot, norm)); } catch {
    let parent = dirname(join(repoRoot, norm));
    const tail = [basename(norm)];
    for (;;) {
      try { parent = real(parent); break; } catch { /* not there yet: step up */ }
      const up = dirname(parent);
      if (up === parent) return 'cannot be resolved';
      tail.unshift(basename(parent));
      parent = up;
    }
    resolved = join(parent, ...tail);
  }
  if (resolved !== realRoot && !resolvedIsInside(realRoot, resolved)) return `resolves outside the repo root through a symlink, to ${resolved}`;
  if (isGit(relative(realRoot, resolved))) return 'resolves under .git through a symlink (repository metadata)';
  return null;
}

// ── house.json / lock.json / installed_plugins.json ────────────────────

// P2 helper: the set of repo-relative paths the lock records as managed. Used
// to authenticate the house-managed downgrade so a forged marker cannot dodge
// the gate. Returns an empty Set when no lock is present or parseable.
// One reader for .house/lock.json's entry list (bare array or {files: []}).
// null when the lock is absent or unparseable; the tamper family reports the
// unparseable case, every other caller treats null as "nothing recorded".
function readLockEntries(repoRoot) {
  const p = join(repoRoot, '.house', 'lock.json');
  if (!existsSync(p) || specialFileKind(p)) return null;
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'));
    return Array.isArray(j) ? j : (Array.isArray(j.files) ? j.files : []);
  } catch { return null; }
}
// The lock's per-module record ({name: {default, rules, config?, pathSlots?,
// globs?}}), or null when the lock is absent, unparseable, or has none. Advisory
// only: no verdict reads it (#258).
function readLockModules(repoRoot) {
  const p = join(repoRoot, '.house', 'lock.json');
  if (!existsSync(p) || specialFileKind(p)) return null;
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'));
    return isPlainObject(j) && isPlainObject(j.modules) ? j.modules : null;
  } catch { return null; }
}
// JSON with object keys sorted, so two equal values compare equal as strings.
function canonJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonJson).join(',')}]`;
  if (isPlainObject(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'undefined';
}
function loadLockManagedPaths(repoRoot) {
  const set = new Set();
  for (const e of readLockEntries(repoRoot) || []) if (isPlainObject(e) && typeof e.path === 'string') set.add(e.path);
  return set;
}
// path -> bodySha256, for the callers that must know not only that the lock
// records a file but that the on-disk body is still the one it recorded.
function loadLockManagedHashes(repoRoot) {
  const map = new Map();
  for (const e of readLockEntries(repoRoot) || []) {
    if (isPlainObject(e) && typeof e.path === 'string' && typeof e.bodySha256 === 'string') map.set(e.path, e.bodySha256);
  }
  return map;
}

// ADR 0021: render writes a list of the rule headings beside the vendored
// rules, with no `paths:` so it loads in every session. It is not a rule, so
// drift (paths: and anchors), shape and coload leave it out, but only where the
// lock records an entry of kind "rules-list" at this path: the name alone
// exempts nothing, so a hand-written file there is a rule like any other, and
// tamper holds the recorded file to its hash.
const RULES_LIST = '.claude/rules/house/all-rules.md';
function lockRecordsRulesList(repoRoot) {
  return (readLockEntries(repoRoot) || []).some((e) => isPlainObject(e) && e.path === RULES_LIST && e.kind === 'rules-list');
}
function isRulesList(ctx, f) { return ctx.rulesListLocked && f === RULES_LIST; }

// P1 helper: signs that a render has run and integrity checking should be on.
// A repo with vendored house rules or a file-vendoring module enabled but NO
// lock has its whole tamper family silently disabled, so that absence is a
// finding, not a skip. A never-adopted repo (no rules/house, no such module)
// legitimately has no lock and is left alone.
function renderLooksComplete(repoRoot, house) {
  if (existsSync(join(repoRoot, '.claude', 'rules', 'house'))) return true;
  const mods = isPlainObject(house?.data?.modules) ? house.data.modules : {};
  return Object.values(mods).some((m) => isPlainObject(m) && m.enabled === true);
}

function loadHouseJson(repoRoot) {
  const p = join(repoRoot, 'house.json');
  if (!existsSync(p)) return { present: false, data: null, path: p };
  const special = specialFileKind(p);
  if (special) return { present: true, data: null, path: p, special };
  let raw;
  try { raw = readFileSync(p, 'utf8'); } catch { return { present: true, data: null, path: p }; }
  try { return { present: true, data: JSON.parse(raw), path: p, raw }; }
  catch { return { present: true, data: null, path: p, raw }; }
}
function moduleConfig(house, name) {
  const m = house?.data?.modules?.[name];
  return (m && isPlainObject(m.config) && m.config) || {};
}

function readInstalledPlugins() {
  const cfgDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const p = join(cfgDir, 'plugins', 'installed_plugins.json');
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
}
// version-2 shape: .plugins["house-rules@house-rules"] is an array of per-install
// records; prefer the scope=="user" one, else the first available.
function resolveHousePluginRecord(installed) {
  if (!installed || !isPlainObject(installed.plugins)) return null;
  const list = installed.plugins['house-rules@house-rules'];
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.find((r) => r && r.scope === 'user') || list[0];
}

// ── drift ────────────────────────────────────────────────────────────────

// Native floor: /doctor prompt-audit reports references to files or commands
// that do not exist when someone asks for it, and the hosted reviewer flags a
// documented claim that a pull request makes outdated, at nit severity, only
// for a newly introduced violation, and only where it runs; drift makes that
// class a gate that runs on every check, resolving every anchor token in every
// scanned doc before the push.

// ADR 0009 object forms. Both normalizers drop a malformed entry so the drift
// family degrades gracefully; the manifest family validates the same entries
// loudly, so the defect is reported exactly once and never hides a scan.
// bareScriptAllowlist: a plain string, or {token, kind, why} for a token that
// is deliberately not a script and never will be.
function normalizeAllowlistEntry(e) {
  if (isNonEmptyString(e)) return { token: e.trim(), why: null };
  if (isPlainObject(e) && isNonEmptyString(e.token)) {
    return { token: e.token.trim(), why: isNonEmptyString(e.why) ? e.why : null };
  }
  return null;
}
// excludeFiles/archiveDirs: a plain glob/path string, or {path, why} when the
// exclusion is deliberate and its reason belongs in config rather than as an
// in-file point-in-time marker.
function normalizePathEntry(e) {
  if (isNonEmptyString(e)) return { path: e.trim(), why: null };
  if (isPlainObject(e) && isNonEmptyString(e.path)) {
    return { path: e.path.trim(), why: isNonEmptyString(e.why) ? e.why : null };
  }
  return null;
}

function collectHaystack(repoRoot, allTracked, haystackDirs) {
  if (!haystackDirs.length) return '';
  const parts = [];
  for (const entry of haystackDirs) {
    for (const f of allTracked) {
      if (matchesConfigPath(f, entry)) parts.push(safeRead(join(repoRoot, f)));
    }
  }
  return parts.join('\n');
}

function validateRulesFrontmatter(docPath, raw, repoRoot, findings, allTracked) {
  const { hasFrontmatter, globs, problems } = parseRuleFrontmatterPaths(raw);
  for (const p of problems) {
    findings.push(mk('drift', docPath, p.line, 'paths frontmatter', `this \`paths:\` item ${p.message}; YAML rejects it, so the harness loads the rule unscoped. Re-render (house render --apply) or double-quote the glob`));
  }
  if (!hasFrontmatter || globs.length === 0) {
    findings.push(mk('drift', docPath, 1, 'always-on rule', 'no `paths:` frontmatter'));
    return;
  }
  const expanded = globs.reduce((n, g) => n + globSyntax(g).count, 0);
  if (expanded > GLOB_MAX_ALTERNATIVES) {
    findings.push(mk('drift', docPath, null, 'paths frontmatter', `this rule's \`paths:\` expand to ${expanded} patterns, over the ${GLOB_MAX_ALTERNATIVES} Claude Code allows per rule; a pattern past the budget is used unexpanded and its literal braces match no file. Split the rule or narrow the braces`));
  }
  for (const glob of globs) {
    if (globSyntax(glob).unclosed) {
      findings.push(mk('drift', docPath, null, 'paths frontmatter', `the \`paths:\` glob ${glob} has an unclosed \`[\`; Claude Code treats the pattern as invalid and it matches nothing. Write a literal bracket as \`\\[\``));
    }
    const firstGlob = glob.search(/[*[{]/);
    // The probe is the glob's LITERAL PARENT DIRECTORY, or the repo root
    // when the glob has no `/` before its first wildcard. Probing the raw
    // glob instead (what this did until the repo-d trial) made every
    // bare `name-*.ext` pattern fail on `existsSync("<root>/name-*.ext")`
    // no matter how many tracked files it really matched -- and a bare
    // pattern is exactly the shape Claude Code matches at any depth.
    // The parent-dir probe is a fast fail for a glob whose LITERAL PARENT
    // does not exist. It applies only when the glob actually has a wildcard:
    // a pure literal path (no wildcard, e.g. `.env.example`) has no parent to
    // probe separately from itself, so probing it here checked it more
    // strictly than a bare wildcard glob and disagreed with render's own
    // any-depth drop logic (the repo-d trial hit this). Let the unified
    // tracked-set check below decide the literal case.
    let probe = '';
    if (firstGlob !== -1) {
      const lastSlash = glob.lastIndexOf('/', firstGlob);
      probe = lastSlash === -1 ? '' : glob.slice(0, lastSlash);
    }
    if (probe && !existsSync(join(repoRoot, probe))) {
      findings.push(mk('drift', docPath, null, 'paths glob', glob));
      continue;
    }
    // Borrowed from ctxlint: the root-dir probe above only proves the glob's
    // literal prefix exists on disk, not that the glob actually selects
    // anything -- `src/pages/services*` passes the probe (`src/pages/`
    // exists) even when nothing under it starts with `services`. Re-check
    // against the real glob engine over the tracked set.
    if (!allTracked.some((f) => globToRegExp(glob).test(f))) {
      findings.push(mk('drift', docPath, null, 'paths glob', glob));
    }
  }
}

// A path inside a SKILL.md is conventionally relative to that skill's own
// folder (scripts/, references/, assets/ per .claude/skills/README.md), not
// the repo root. Ported from repo-b's checker, which has this fallback;
// ours lost it. Matches at any depth, not only the repo root, so a nested
// package's skills re-root the same way (#33).
function skillDirFor(docPath) {
  const m = docPath.match(/^((?:[^/]+\/)*\.(?:claude|agents)\/skills\/[^/]+)\//);
  return m ? m[1] : null;
}

// Second chance for kind-(c) path anchors: some repos have real, useful
// directories that are gitignored (build reports, gold-set exports) and so
// never appear in `git ls-files`. The tracked set stays the primary check --
// it is also what gives kind (c) case-exactness on a case-insensitive
// filesystem like macOS's default APFS, where a bare `existsSync` would
// happily accept the wrong case.
//
// #21: this used to be a DISK probe, which made existence a property of the
// machine rather than of the repo. A gitignored path exists on the developer's
// checkout and never on a runner's, so `check:house` passed locally and the
// identical run failed in CI -- the pathology that hid in repo-d for a
// week while its `pull_request` trigger was off (`repo-g/.env`,
// `app/node_modules`, `.claude/worktrees/*`; all three correct, two of which
// must never be committed). A check that only passes where the untracked files
// happen to be is not a check.
//
// So ask git what it IGNORES instead of asking the filesystem what is there.
// Ignore rules are committed, so the answer is the same on every checkout, and
// "git deliberately keeps this out of the tree" is a far better reason to
// exempt a path than "it happens to be on this disk".
//
// Returns 'ignored' | 'local-only' | null. 'local-only' means the rule that
// hid it does NOT travel with the repo (.git/info/exclude, or a global
// core.excludesFile), so it resolves here and nowhere else -- the same
// divergence in a quieter form. That still passes, but it warns.
function ignoreStatus(repoRoot, relPath, cache) {
  if (cache.has(relPath)) return cache.get(relPath);
  // Probe BOTH spellings. A `dir/` pattern matches only a directory, and git
  // cannot tell that a path it can't see is one, so `.claude/worktrees` misses
  // a `.claude/worktrees/` rule while `.claude/worktrees/` hits it. Asking for
  // both in one call costs nothing and covers the file and directory forms.
  const withSlash = `${relPath}/`;
  const m = gitIgnoredMap(repoRoot, [relPath, withSlash]);
  // A null map means git could not answer (not a repo, no git on PATH). Say
  // nothing rather than print a pass we did not earn.
  const source = m === null ? null : m.get(relPath) ?? m.get(withSlash) ?? null;
  const status = source === null ? null : (/(^|\/)\.gitignore:/.test(source) ? 'ignored' : 'local-only');
  cache.set(relPath, status);
  return status;
}

// The flags of a runner that are known to take no separate word. Any other flag
// may take the next word as its value (`bash -o pipefail`) or mean that no
// script runs (`node -e`, `bash -c`, `python3 -m`).
const NODE_BARE_FLAG_RE = /^(?:--(?:test|test-only|watch|check|no-warnings|experimental-strip-types|experimental-transform-types|enable-source-maps)|--(?!eval=|print=|run=)[a-z-]+=.*)$/;
const NODE_VALUE_FLAG_RE = /^(?:-r|--require|--import|--loader|--env-file)$/;
const PYTHON_BARE_FLAG_RE = /^-[BEIOSsu]+$/;
const SHELL_BARE_FLAG_RE = /^-[euxnvl]+$/;

// The script a runner command names, or null: no runner word, or which word is
// the script cannot be told. Silence is the safe answer (#974).
function runnerScript(tok) {
  const m = tok.match(/^(node|bash|sh|python3|tsx|npx tsx)\s+(.+)$/);
  if (!m) return null;
  const js = /node|tsx/.test(m[1]);
  const bare = js ? NODE_BARE_FLAG_RE : m[1] === 'python3' ? PYTHON_BARE_FLAG_RE : SHELL_BARE_FLAG_RE;
  const words = m[2].trim().split(/\s+/);
  let i = 0;
  while (i < words.length && words[i].startsWith('-')) {
    if (js && NODE_VALUE_FLAG_RE.test(words[i])) i += 2;
    else if (bare.test(words[i])) i += 1;
    else return null;
  }
  const script = words[i];
  // node resolves a name with no extension, so it need not be a file as written.
  if (!script || (js && !/\.[A-Za-z0-9]+$/.test(script))) return null;
  return script;
}

// The other files node or tsx would run for that script (#983). node adds .js to
// a name it cannot find; tsx adds .ts too, and runs x.ts for a missing x.js.
function runnerAlternates(tok, script) {
  if (/^node\s/.test(tok)) return [`${script}.js`];
  if (!/^(?:npx )?tsx\s/.test(tok)) return [];
  const twin = script.replace(/\.([mc]?)js(x?)$/, '.$1ts$2');
  return [`${script}.ts`, `${script}.js`, ...(twin === script ? [] : [twin])];
}

function checkAnchorToken(tok, docPath, lineNo, o) {
  // (g) heading link path/to/file.md#slug -- checked first since it also
  // contains `.md` and would otherwise never match kind (c)'s charset (no
  // `#` allowed there), but keeping it first avoids relying on that.
  const headingLinkMatch = tok.match(/^([^\s#`]+\.md)#([a-z0-9][a-z0-9-]*)$/);
  if (headingLinkMatch) {
    const [, relPath, slug] = headingLinkMatch;
    // Same re-rooting order as kind (c): repo root, then this doc's package
    // root (#33), then its skill dir. Without it a doc under a package root
    // linking a sibling .md#slug relative to that root is a false finding.
    const skillDir = skillDirFor(docPath);
    const candidates = [relPath];
    if (o.docPkgRoot) candidates.push(`${o.docPkgRoot}/${relPath}`);
    if (skillDir) candidates.push(`${skillDir}/${relPath}`);
    const found = candidates.map((p) => join(o.repoRoot, p)).find((abs) => existsSync(abs));
    if (!found) { o.findings.push(mk('drift', docPath, lineNo, 'heading link', tok)); return; }
    const headings = extractHeadings(safeRead(found));
    if (!headings.some((h) => githubSlug(h.text) === slug)) {
      o.findings.push(mk('drift', docPath, lineNo, 'heading link', tok));
    }
    return;
  }

  // (a) npm run <name>
  const npmMatch = tok.match(/^npm run ([a-zA-Z0-9:_-]+)(?:\s+-{0,2}.*)?$/);
  if (npmMatch) {
    if (o.npmScripts === null) return; // no package.json in the target repo: not applicable
    if (o.houseManaged) return; // a managed file names the package's script vocabulary, not this repo's
    if (!o.npmScripts.has(npmMatch[1])) o.findings.push(mk('drift', docPath, lineNo, 'npm script', tok));
    return;
  }

  // (b) bare script name: a lifecycle name, or a colon-namespaced token
  // whose first segment matches the namespace of at least one existing
  // package.json script. That extra gate is what keeps this kind from
  // firing on every `key:value`-shaped prose token (`og:description`,
  // `astro:assets`, `stale:true`, `limit:1`, ...) -- it fires only when the
  // repo's own scripts establish that segment as a real script namespace.
  if (isBareScriptToken(tok)) {
    if (o.bareScriptAllowlist.has(tok)) return;
    if (o.npmScripts === null) return; // no package.json in the target repo: not applicable
    if (o.houseManaged) return; // same reason as (a): the package cannot know this repo's scripts
    if (!LIFECYCLE_NAMES.has(tok)) {
      const namespace = tok.slice(0, tok.indexOf(':'));
      if (!o.scriptNamespaces.has(namespace)) return; // no sibling script in this namespace
    }
    if (!o.npmScripts.has(tok)) o.findings.push(mk('drift', docPath, lineNo, 'bare script', tok));
    return;
  }

  // (i) a command that runs a script by its path (#974): the script goes to
  // kind (c), so the command and the bare path cannot disagree.
  const script = runnerScript(tok);
  if (script !== null) {
    if (!o.pathPrefixRe?.test(script) && !o.pkgPathPrefixRe?.test(script)) return;
    const resolves = (p) => { const findings = []; checkAnchorToken(p, docPath, lineNo, { ...o, findings }); return findings.length === 0; };
    if (!runnerAlternates(tok, script).some(resolves)) checkAnchorToken(script, docPath, lineNo, o);
    return;
  }

  // (c) file path under a real top-level dir (of the repo, or of this doc's
  // own package root when one is declared, #33)
  if ((o.pathPrefixRe && o.pathPrefixRe.test(tok)) || (o.pkgPathPrefixRe && o.pkgPathPrefixRe.test(tok))) {
    // P10: match on a path SEGMENT boundary, so a `dist` prefix exempts
    // `dist/x` but not `distribution/x`.
    if (o.buildArtifactPrefixes.some((p) => { const q = p.replace(/\/$/, ''); return tok === q || tok.startsWith(q + '/'); })) return;
    if (/[*[]/.test(tok)) {
      // #21: the same tracked-set-then-ignore-rules resolution as a plain path
      // below. This used to be a bare existsSync, which made a glob parent
      // resolve on the machine that had the directory and nowhere else.
      const dir = tok.replace(/\/[^/]*[*[][^/]*.*$/, '');
      if (!o.pathExists(dir) && !(o.docPkgRoot && o.pathExists(`${o.docPkgRoot}/${dir}`))) {
        o.findings.push(mk('drift', docPath, lineNo, 'glob parent', tok));
      }
      return;
    }
    if (o.pathExists(tok)) return;
    // #33: a doc under a declared package root resolves against that root
    // first, the way a skill doc resolves against its own dir just below.
    if (o.docPkgRoot && o.pathExists(`${o.docPkgRoot}/${tok}`)) return;
    // A path inside a skill's own doc is conventionally relative to that
    // skill's directory (scripts/, references/, assets/), not repo root.
    const skillDir = skillDirFor(docPath);
    if (skillDir && o.pathExists(`${skillDir}/${tok}`)) return;
    // #251: the scan reads untracked docs, but a path still resolves only
    // when tracked (#21); say so when the target is merely not added yet.
    const untracked = o.untrackedSet && o.untrackedSet.has(tok.replace(/\/$/, ''));
    o.findings.push(mk('drift', docPath, lineNo, 'file path', untracked ? `${tok} (on disk but untracked, so neither this run nor CI counts it; stage it with \`git add\`)` : tok));
    return;
  }

  // (h) CamelCase component name >= 4 chars ending in a configured suffix.
  //
  // Resolved against the EXACT basename set built from componentRoots x
  // componentExts, never against a substring of the haystack. A substring
  // test passes `RaceCard` on the strength of a file called
  // `RaceCardV2.astro`, so the single most common drift shape in a component
  // tree -- rename by suffix -- stops being caught at all. The set is
  // rebuilt per run from the tracked tree, so a renamed file leaves the set
  // in the same commit that renames it.
  //
  // #14: a backticked reference may spell the extension out (`Foo.astro`).
  // The CamelCase test below never matched that (the `.` breaks it), so the
  // token fell through unchecked and a renamed `Foo.astro` reference went
  // silently stale. Strip a trailing `.astro` before resolving, so the
  // (extension-less) basename set can answer it. The finding still reports
  // the token exactly as written.
  //
  // P11: when componentSuffixes is empty this whole kind is a DELIBERATE
  // no-op -- the common, correct case of a repo with no component namespace
  // (`.some()` over [] is false). That silent-disable is intended, not a hole:
  // there is nothing to resolve against, so nothing is flagged and nothing is
  // warned.
  // Every configured extension, not only `.astro`: the basename set is built
  // from all of them, so a `Foo.tsx` reference must be able to reach it too.
  const ext = arr(o.componentExts).find((e) => tok.endsWith(e));
  const componentName = ext ? tok.slice(0, -ext.length) : tok;
  if (/^[A-Z][A-Za-z0-9]+$/.test(componentName) && componentName.length >= 4 && o.componentSuffixes.some((s) => componentName.endsWith(s))) {
    if (o.componentAllowlist.has(componentName)) return;
    if (o.componentBasenames.has(componentName)) return;
    o.findings.push(mk('drift', docPath, lineNo, 'component', tok));
    return;
  }

  // (d) section id reference: `#name`
  const idMatch = tok.match(/^#([a-z][a-z0-9-]+)$/);
  if (idMatch) {
    const id = idMatch[1];
    if (!o.haystackText.includes(`id="${id}"`) && !o.haystackText.includes(`id='${id}'`)) {
      o.findings.push(mk('drift', docPath, lineNo, 'section id', tok));
    }
    return;
  }

  // (e) configured class-prefix token.
  // P11: an empty classPrefixes is a DELIBERATE no-op, the same as (h)'s empty
  // componentSuffixes -- `find()` over [] is undefined, so no class token ever
  // resolves and none is flagged. A repo with no class namespace is the common,
  // correct case; the silent-disable is intended, not a suppression hole.
  const stripped = tok.replace(/^\./, '');
  if (/^[a-z][a-z0-9-]*$/.test(stripped)) {
    const prefix = o.classPrefixes.find((p) => stripped.startsWith(p));
    if (prefix) {
      if (!o.haystackText.includes(stripped)) o.findings.push(mk('drift', docPath, lineNo, 'class', tok));
      return;
    }
  }

  // (f) ALL_CAPS_WITH_UNDERSCORES, >= 6 chars
  if (/^[A-Z][A-Z0-9_]{5,}$/.test(tok) && tok.includes('_')) {
    if (!o.haystackText.includes(tok)) {
      // An empty haystackDirs searches no code at all, so name it as the fix
      // ahead of the ignore marker, which hides the line from later checks.
      const hint = o.haystackEmpty
        ? ` (modules.docs.config.haystackDirs is empty, so no code is searched: set it to the directories whose code reads ${tok}; a docs-drift-ignore marker is the last resort and hides the line from every later check)`
        : '';
      o.findings.push(mk('drift', docPath, lineNo, 'env/const', `${tok}${hint}`));
    }
    return;
  }

  // Anything else: skip silently. We only enforce anchors that look load-bearing.
}

const DEFAULT_COMPONENT_ROOTS = ['src'];
const DEFAULT_COMPONENT_EXTS = ['.astro', '.jsx', '.tsx', '.vue', '.svelte'];

// Every basename (extension dropped) of a tracked file under one of the
// component roots whose extension is one of the component extensions. This
// is the answer-key kind (h) resolves against, and it is derived from the
// tree rather than declared, so it cannot drift away from the files.
function collectComponentBasenames(allTracked, roots, exts) {
  const out = new Set();
  for (const f of allTracked) {
    if (!roots.some((r) => matchesConfigPath(f, r))) continue;
    const ext = exts.find((e) => f.endsWith(e));
    if (!ext) continue;
    const base = f.slice(f.lastIndexOf('/') + 1, f.length - ext.length);
    if (base) out.add(base);
  }
  return out;
}

// #277: the root CLAUDE.md's (or, under ADR 0026, the AGENTS.md it imports) domain-rules table copies each rule file's
// `paths:` globs by hand, so a render that changes a file's globs leaves the
// row stale and nothing says so. A row is matched to a rule file by the
// `.claude/rules/house/...md` path in its first cell; its second cell's backticked
// globs are compared, as a set, with that file's `paths:` list. A row whose
// file is missing or has no `paths:` is skipped: other checks own those. Only
// vendored files (`.claude/rules/house/`) are compared: the skeleton says to
// copy their globs from the file's `paths:` verbatim, while a repo-authored rule's row is
// often a hand summary (brace shorthand, a glob family) that would never match.
function checkRulesTable(ctx) {
  const findings = [];
  for (const { path: docPath, lines } of rootInstructionSources(ctx.repoRoot)) {
    let inFence = false;
    let inComment = false;
    for (const { n, text: line } of lines) {
      if (/^\s*```/.test(line)) { inFence = !inFence; continue; }
      if (inFence) continue;
      // A row inside an HTML comment (the skeleton's own TODO block) is not live.
      if (inComment) { if (line.includes('-->')) inComment = false; continue; }
      const open = line.indexOf('<!--');
      if (open !== -1 && !line.includes('-->', open)) { inComment = true; continue; }
      if (!line.trimStart().startsWith('|')) continue;
      const cells = line.split('|').map((c) => c.trim());
      const file = (cells[1] || '').match(/\.claude\/rules\/house\/[^\s)`\]]+\.md/);
      if (!file) continue;
      const rowGlobs = [...(cells[2] || '').matchAll(/`([^`]+)`/g)].map((m) => m[1].trim().replace(/^["']|["']$/g, ''));
      if (rowGlobs.length === 0) continue;
      const ruleAbs = join(ctx.repoRoot, file[0]);
      if (!existsSync(ruleAbs)) continue;
      const { globs } = parseRuleFrontmatterPaths(safeRead(ruleAbs));
      if (globs.length === 0) continue;
      const rowSet = new Set(rowGlobs);
      const ruleSet = new Set(globs);
      const missing = globs.filter((g) => !rowSet.has(g));
      const extra = rowGlobs.filter((g) => !ruleSet.has(g));
      if (missing.length === 0 && extra.length === 0) continue;
      const parts = [];
      if (missing.length) parts.push(`missing ${missing.map((g) => `\`${g}\``).join(', ')}`);
      if (extra.length) parts.push(`lists ${extra.map((g) => `\`${g}\``).join(', ')}, which ${file[0]} no longer loads on`);
      findings.push(mk('drift', docPath, n, 'rules table', `the "Loads when working in" cell for ${file[0]} disagrees with that file's \`paths:\` frontmatter: ${parts.join('; ')}. Copy the globs from that file's \`paths:\` frontmatter.`));
    }
  }
  return findings;
}

function checkDrift(ctx) {
  const findings = [];
  const warnings = [];
  const cfg = moduleConfig(ctx.house, 'docs');
  const excludeEntries = arr(cfg.excludeFiles).map(normalizePathEntry).filter(Boolean);
  const archiveEntries = arr(cfg.archiveDirs).map(normalizePathEntry).filter(Boolean);
  const excludeFiles = excludeEntries.map((e) => e.path);
  const archiveDirs = archiveEntries.map((e) => e.path);
  const scanArchive = cfg.scanArchive === true;
  const roots = arr(cfg.roots);
  const allowlistEntries = arr(cfg.bareScriptAllowlist).map(normalizeAllowlistEntry).filter(Boolean);
  const bareScriptAllowlist = new Set(allowlistEntries.map((e) => e.token));
  const extraPathRoots = arr(cfg.extraPathRoots);
  // #33: nested npm packages. Longest dir first, so the deepest declared root
  // wins for a doc under nested roots (`apps` and `apps/web`).
  const packageRoots = arr(cfg.packageRoots)
    .map((e) => (isNonEmptyString(e) ? e : (isPlainObject(e) && isNonEmptyString(e.dir) ? e.dir : null)))
    .filter(Boolean)
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => s && isInsideRoot(ctx.repoRoot, s))
    .sort((a, b) => b.length - a.length);
  const buildArtifactPrefixes = arr(cfg.buildArtifactPrefixes);
  const haystackDirs = arr(cfg.haystackDirs);
  const classPrefixes = arr(cfg.classPrefixes);
  const componentSuffixes = arr(cfg.componentSuffixes);
  const componentAllowlist = new Set(arr(cfg.componentAllowlist));
  const componentRoots = arr(cfg.componentRoots).length ? arr(cfg.componentRoots) : DEFAULT_COMPONENT_ROOTS;
  const componentExts = arr(cfg.componentExts).length ? arr(cfg.componentExts) : DEFAULT_COMPONENT_EXTS;
  const componentBasenames = collectComponentBasenames(ctx.allTracked, componentRoots, componentExts);

  // The package repo is the one that OWNS the managed prose: its module
  // sources are here, so an unresolved token in a vendored rule is editable
  // and must fail. Everywhere else the same token is a warning.
  const isPackageRepo = existsSync(join(ctx.repoRoot, 'plugins', 'house', 'modules'));

  // Companion to the consumer-side PACKAGE_SURFACE_PREFIXES drop (ADR 0010):
  // a prefix that matches nothing tracked HERE would silence consumer
  // warnings for a surface that no longer exists, invisibly. Same hole the
  // P3 warning below closes for the allowlist, so it fails the same way.
  if (isPackageRepo) {
    for (const p of PACKAGE_SURFACE_PREFIXES) {
      if (!ctx.allTracked.some((f) => f.startsWith(p))) {
        findings.push(mk('drift', '.house/check.mjs', null, 'stale suppression', `PACKAGE_SURFACE_PREFIXES entry \`${p}\` matches nothing tracked in the package repo; a prefix that names nothing suppresses consumer warnings for a surface that no longer exists`));
      }
    }
  }

  // P2: the findings->warnings downgrade must be AUTHENTICATED. A file gets the
  // house-managed treatment only if the lock records it as managed (or this IS
  // the package repo, whose module sources are the authority). Otherwise a
  // consumer could paste `<!-- house-managed -->` atop any README to demote its
  // real drift to non-blocking warnings. A marker on an unlocked file is itself
  // a finding (a forged managed header).
  const lockedManaged = loadLockManagedPaths(ctx.repoRoot);
  const lockedHashes = loadLockManagedHashes(ctx.repoRoot);
  const lockedBlocks = new Set((readLockEntries(ctx.repoRoot) || [])
    .filter((e) => isPlainObject(e) && e.kind === 'block' && typeof e.path === 'string').map((e) => e.path));

  const ALWAYS_INCLUDE = ['.claude/rules/', '.claude/skills/', '.agents/skills/', '.claude/commands/'];
  const allMd = ctx.allTracked.filter((f) => f.endsWith('.md'));
  // #251: a doc not yet added is in the next commit too, so it is scanned the
  // way CI will scan it; reading only tracked docs let a new doc pass here and
  // fail there. Anchors still resolve against tracked paths only (#21), and
  // the roots and exclusion checks below stay on the tracked set.
  const untrackedMd = ctx.untracked.filter((f) => f.endsWith('.md'));

  const scanned = [...allMd, ...untrackedMd].filter((f) => {
    if (ALWAYS_INCLUDE.some((p) => f.startsWith(p))) return true;
    if (excludeFiles.some((p) => matchesConfigPath(f, p))) return false;
    if (!scanArchive && archiveDirs.some((p) => matchesConfigPath(f, p))) return false;
    return true;
  });
  const scannedSet = new Set(scanned);

  // Self-consistency: a configured root must resolve to something, and
  // everything tracked under it must have survived into `scanned`.
  for (const root of roots) {
    const matches = allMd.filter((f) => matchesConfigPath(f, root));
    if (matches.length === 0) {
      findings.push(mk('drift', 'house.json', null, 'zero-match root', `modules.docs.config.roots entry \`${root}\` matches zero tracked .md files`));
      continue;
    }
    for (const f of matches) {
      if (!scannedSet.has(f)) {
        findings.push(mk('drift', f, null, 'root missing from scan', `tracked under configured root \`${root}\` but excluded from the scanned set`));
      }
    }
  }

  // P9: an excludeFiles/archiveDirs entry that drops a tracked .md is only
  // self-checked by the opt-in roots loop above, which most repos leave empty.
  // A doc removed from the scan that does NOT itself carry a
  // `docs-drift-ignore-file` marker never opted out, so its exclusion is
  // suspicious (repo-a's design-history.md carried a live gate claim
  // behind exactly such an exclude): warn, do not block. Scoped to consumer
  // repos on purpose: the house package repo legitimately excludes dozens of
  // its own authored sources (module rules, templates, evals, handbook, ADRs)
  // that would otherwise flood drift with false findings, and warning on all
  // of them every run would train maintainers to ignore warnings. The same
  // `isPackageRepo` authority that vouches for its managed markers (P2) exempts
  // its exclusions here; consumers, where the check matters, get full coverage.
  if (!isPackageRepo) {
    for (const f of allMd) {
      if (scannedSet.has(f)) continue;
      const head = headWindow(safeRead(join(ctx.repoRoot, f)).split('\n'));
      const optedOut = head.some((l) => docsMarker(l, 'file') !== null);
      // ADR 0009: an exclusion whose config entry carries a `why` opted out in
      // house.json, which is the right home when the file is a living doc the
      // checker cannot scan rather than a point-in-time record (the marker's
      // documented meaning).
      const droppedWithReason = [...excludeEntries, ...archiveEntries]
        .some((e) => e.why && matchesConfigPath(f, e.path));
      if (!optedOut && !droppedWithReason) {
        warnings.push(mk('drift', f, null, 'excluded', 'tracked doc is dropped from the drift scan by excludeFiles/archiveDirs but never opted out: it carries no `docs-drift-ignore-file` marker and its config entry has no `why`. Add the marker (with a reason) if the doc is a point-in-time record, give the entry the {"path", "why"} form if the exclusion is structural, or drop the entry.'));
      }
    }
  }

  let pkg = null;
  const pkgPath = join(ctx.repoRoot, 'package.json');
  if (existsSync(pkgPath)) { try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')); } catch { pkg = null; } }
  const npmScripts = pkg ? new Set(Object.keys(pkg.scripts || {})) : null;
  const bareScriptNamespaces = scriptNamespaces(npmScripts);

  // #33: read each declared package root's package.json once. A doc under a
  // root sees the UNION of that root's scripts and the repo root's (a monorepo
  // doc may legitimately name either), so declaring a root can only resolve
  // more tokens, never fewer.
  const rootPkgScripts = new Map();
  for (const dir of packageRoots) {
    const p = join(ctx.repoRoot, dir, 'package.json');
    if (!existsSync(p)) continue;
    try {
      rootPkgScripts.set(dir, new Set(Object.keys(JSON.parse(readFileSync(p, 'utf8')).scripts || {})));
    } catch { /* malformed nested package.json: that root resolves against the repo root only */ }
  }
  const scriptsCache = new Map();
  const scriptsForRoot = (dir) => {
    const key = dir || '';
    if (scriptsCache.has(key)) return scriptsCache.get(key);
    const sub = dir ? rootPkgScripts.get(dir) : null;
    let merged;
    if (!sub) merged = npmScripts;
    else {
      merged = new Set(sub);
      if (npmScripts) for (const s of npmScripts) merged.add(s);
    }
    scriptsCache.set(key, merged);
    return merged;
  };
  const namespacesCache = new Map();
  const namespacesForRoot = (dir) => {
    const key = dir || '';
    if (!namespacesCache.has(key)) namespacesCache.set(key, dir && rootPkgScripts.has(dir) ? scriptNamespaces(scriptsForRoot(dir)) : bareScriptNamespaces);
    return namespacesCache.get(key);
  };
  const packageRootFor = (docPath) => packageRoots.find((dir) => docPath.startsWith(`${dir}/`)) || null;

  // P3: an allowlist is a pure exemption that is never validated, so a stale or
  // aspirational entry hides drift forever. A `check:`-namespaced (or any
  // colon-namespaced) bareScriptAllowlist token that names NO existing script
  // is almost certainly masking a genuinely-missing command that a doc claims
  // as live (repo-c's check:unmapped / check:books). Warn so the exemption is
  // visible and can be removed once the script exists or the doc is corrected.
  // Every declared package root's scripts count as existing (#33), and an
  // entry carrying a `why` recorded itself as never-a-script (ADR 0009).
  const allScriptSets = [npmScripts, ...rootPkgScripts.values()].filter(Boolean);
  if (allScriptSets.length) {
    for (const e of allowlistEntries) {
      if (e.why) continue;
      if (e.token.includes(':') && !allScriptSets.some((s) => s.has(e.token))) {
        warnings.push(mk('drift', 'house.json', null, 'allowlist', `bareScriptAllowlist entry \`${e.token}\` names no script in package.json${packageRoots.length ? ' (repo root or any packageRoots manifest)' : ''}. If a doc claims it as live, that claim is drift the allowlist is hiding; drop the entry once the script exists, correct the doc to future tense, or record it as {"token": "${e.token}", "kind": "not-a-script", "why": "..."} if it will never be one.`));
      }
    }
  }

  const topDirs = new Set();
  for (const f of ctx.allTracked) {
    const i = f.indexOf('/');
    if (i !== -1) topDirs.add(f.slice(0, i));
  }
  for (const r of extraPathRoots) topDirs.add(r.replace(/\/$/, ''));
  for (const p of buildArtifactPrefixes) { const seg = p.split('/')[0]; if (seg) topDirs.add(seg); }
  const topDirsList = [...topDirs].filter(Boolean);
  const pathPrefixRe = topDirsList.length
    ? new RegExp(`^(${topDirsList.map(escapeRegExp).join('|')})/[A-Za-z0-9._/\\[\\]*-]+$`)
    : null;

  // #33: a doc under a package root may name paths relative to that root
  // (`lib/x.mjs` for `<root>/lib/x.mjs`), whose first segment is not a
  // repo-level top dir. Classify those against the root's OWN top-level dirs,
  // built per root and applied only to docs under it, so docs elsewhere in
  // the repo keep exactly the classifier they had.
  const pkgPrefixReCache = new Map();
  const pkgPrefixReForRoot = (dir) => {
    if (!pkgPrefixReCache.has(dir)) {
      const subDirs = new Set();
      const prefix = `${dir}/`;
      for (const f of ctx.allTracked) {
        if (!f.startsWith(prefix)) continue;
        const rest = f.slice(prefix.length);
        const i = rest.indexOf('/');
        if (i !== -1) subDirs.add(rest.slice(0, i));
      }
      const list = [...subDirs].filter(Boolean);
      pkgPrefixReCache.set(dir, list.length ? new RegExp(`^(${list.map(escapeRegExp).join('|')})/[A-Za-z0-9._/\\[\\]*-]+$`) : null);
    }
    return pkgPrefixReCache.get(dir);
  };

  const trackedSet = new Set();
  for (const f of ctx.allTracked) {
    trackedSet.add(f);
    let i = f.indexOf('/');
    while (i !== -1) { trackedSet.add(f.slice(0, i)); trackedSet.add(f.slice(0, i + 1)); i = f.indexOf('/', i + 1); }
  }
  const untrackedSet = new Set();
  for (const f of ctx.untracked) {
    untrackedSet.add(f);
    let i = f.indexOf('/');
    while (i !== -1) { untrackedSet.add(f.slice(0, i)); i = f.indexOf('/', i + 1); }
  }
  // #21: paths whose only resolution was a local-only ignore rule, collected
  // during the scan and reported once at the end so the divergence is visible
  // where it can still be fixed -- locally, not in a CI log.
  const ignoreCache = new Map();
  const localOnly = new Map();
  const pathExists = (p) => {
    const trimmed = p.replace(/\/$/, '');
    if (trackedSet.has(p) || trackedSet.has(trimmed)) return true;
    const status = ignoreStatus(ctx.repoRoot, trimmed, ignoreCache);
    if (status === 'local-only') localOnly.set(trimmed, true);
    return status !== null;
  };

  const haystackText = collectHaystack(ctx.repoRoot, ctx.allTracked, haystackDirs);

  for (const docPath of scanned) {
    const abs = join(ctx.repoRoot, docPath);
    if (!existsSync(abs) || specialFileKind(abs)) continue;
    // ADR 0021: a list of headings, generated and tamper-checked, names no
    // anchor and has no `paths:` by design.
    if (isRulesList(ctx, docPath)) continue;
    const raw = readFileSync(abs, 'utf8');
    const lines = raw.split('\n');

    if (docPath.startsWith('.claude/rules/')) validateRulesFrontmatter(docPath, raw, ctx.repoRoot, findings, ctx.allTracked);

    // Managed prose belongs to the package. Route its unresolved tokens to
    // warnings unless this IS the package repo (see the header comment).
    const markerPresent = isHouseManagedDoc(raw);
    // P2: a marker only authenticates when the lock (or the package repo)
    // vouches for this file. A marker on a file the lock does not record is a
    // forgery: its findings are NOT demoted, and the forged header is flagged.
    const lockVouches = isPackageRepo || lockedManaged.has(docPath);
    if (markerPresent && !lockVouches) {
      findings.push(mk('drift', docPath, 1, 'forged managed header', 'carries a `<!-- house-managed -->` marker but is not recorded in .house/lock.json; a repo-authored file cannot claim managed status to dodge the gate'));
    }
    const houseManaged = markerPresent && lockVouches;
    // ADR 0010's silent drop demands MORE than the downgrade: the on-disk
    // body must still be the one the lock recorded. A locally modified
    // managed file keeps the loud downgrade warnings, so the silence can
    // never hide a hand edit (the tamper family names the edit itself, but
    // only when that family runs).
    const bodyMatchesLock = isPackageRepo || lockedHashes.get(docPath) === sha256Hex(managedBody(raw));
    // A managed rule may name a sibling module's vendored destination
    // (scripts/house/* or .house/*). Whether that file exists is a per-repo
    // enablement choice, not drift, so those tokens are always warnings in a
    // managed file, even in the package repo. Every other unresolved token in
    // a managed file is a warning in a consumer (the package owns the surface)
    // but a real finding in the package repo, which must catch its own drift.
    const siblingDest = (f) => f.kind === 'file path' && typeof f.message === 'string' && /^(scripts\/house\/|\.house\/)/.test(f.message);
    // ADR 0010: a token naming the package's own tree in a lock-vouched
    // managed file is permanently unactionable in a consumer, so it is
    // dropped, not downgraded. Receipts lines are HEADING LINKS, not file
    // paths, which is why the predicate matches three kinds.
    const packageSurface = (f) => typeof f.message === 'string'
      && (f.kind === 'file path' || f.kind === 'heading link' || f.kind === 'glob parent')
      && PACKAGE_SURFACE_PREFIXES.some((p) => f.message.startsWith(p));
    const moduleDests = new Set();
    if (isPackageRepo) {
      const modsDir = join(ctx.repoRoot, 'plugins', 'house', 'modules');
      let mods = [];
      try { mods = readdirSync(modsDir, { withFileTypes: true }); } catch { /* no modules dir */ }
      for (const ent of mods) {
        try {
          const j = JSON.parse(readFileSync(join(modsDir, ent.name, 'module.json'), 'utf8'));
          for (const fl of arr(j.files)) if (isPlainObject(fl) && typeof fl.dest === 'string') moduleDests.add(fl.dest);
        } catch { /* not a module directory */ }
      }
    }
    const downgrade = (f, why) => warnings.push({ ...f, message: `${f.message} ${why}` });
    const sink = houseManaged
      ? { push: (f) => {
          if (siblingDest(f)) {
            // #181: a sibling destination the lock does not record belongs to
            // a module not enabled here; no PR resolves it, so it is dropped.
            // In the package repo only a destination some module.json lists
            // is a sibling file; any other path is a typo or a stale name.
            const tok = f.message.split(/\s/)[0];
            if (bodyMatchesLock && !lockedManaged.has(tok) && (!isPackageRepo || moduleDests.has(tok))) return;
            return downgrade(f, '(house-managed file: names a sibling module\'s vendored file, present only when that module is enabled here)');
          }
          if (!isPackageRepo) {
            // #181: an env/const token in a managed rule names the package's own surface.
            if ((packageSurface(f) || f.kind === 'env/const') && bodyMatchesLock) return;
            return downgrade(f, '(house-managed file: this token names the house package\'s own surface, or a wiring step this repo has not done yet; it is gated in the package repo, not here)');
          }
          findings.push(f);
        } }
      : findings;

    // P13: a whole-file opt-out must record WHY, mirroring a deviations entry.
    // Capture the reason after the colon; a marker with no non-empty reason
    // suppresses ALL of a file's drift with no justification, so it is a finding.
    // The file is still exempted from drift; the missing reason is what fails.
    let fileIgnored = false;
    let fileIgnoreReason = null;
    for (const l of headWindow(lines)) {
      const m = docsMarker(l, 'file');
      if (m) { fileIgnored = true; fileIgnoreReason = m.reason; break; }
    }
    if (fileIgnored) {
      if (!isNonEmptyString(fileIgnoreReason)) {
        findings.push(mk('drift', docPath, null, 'ignore-file', 'whole-file `docs-drift-ignore-file` opt-out carries no reason. Add one after a colon (`<!-- docs-drift-ignore-file: why this file opts out -->`) so a blanket suppression always records why.'));
      }
      continue;
    }

    // Every value here is a per-doc constant, so build the option object once
    // per doc, not once per token. docPkgRoot re-roots kinds (a)(b)(c) for a
    // doc under a declared package root (#33).
    const docPkgRoot = packageRootFor(docPath);
    const docOpts = {
      npmScripts: scriptsForRoot(docPkgRoot), scriptNamespaces: namespacesForRoot(docPkgRoot),
      bareScriptAllowlist, pathPrefixRe, pkgPathPrefixRe: docPkgRoot ? pkgPrefixReForRoot(docPkgRoot) : null,
      buildArtifactPrefixes, pathExists, componentAllowlist, componentSuffixes, componentBasenames,
      componentExts, haystackText, haystackEmpty: !haystackDirs.length, classPrefixes, repoRoot: ctx.repoRoot, houseManaged,
      findings: sink, docPkgRoot, untrackedSet,
    };

    let inFence = false;
    let fenceStart = -1;
    let inComment = false;
    let pendingIgnore = false;
    // ADR 0015: in a file the lock records a block for, only the lines between
    // the markers are house's (generated, and tamper-checked); every line
    // outside them is the adopter's and is gated like any other doc.
    // Exempt only while the block is the body the lock recorded, the same
    // condition bodyMatchesLock puts on ADR 0010's silent drop: a hand-edited
    // block is the adopter's text now, and the gate reads it.
    const blk = lockedBlocks.has(docPath) ? agentsBlock(raw) : null;
    const blockExempt = blk !== null && blk.status === 'ok' && lockedHashes.get(docPath) === sha256Hex(blk.body);
    const inBlock = (idx) => blockExempt && idx >= blk.begin && idx <= blk.end;

    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      if (inBlock(idx)) return;
      if (/^\s*```/.test(line)) { inFence = !inFence; fenceStart = inFence ? lineNo : -1; return; }
      if (inFence) return;

      let scan = line;
      if (inComment) {
        const end = scan.indexOf('-->');
        if (end === -1) return;
        scan = scan.slice(end + 3);
        inComment = false;
      }
      while (scan.includes('<!--')) {
        const start = scan.indexOf('<!--');
        const end = scan.indexOf('-->', start + 4);
        if (end === -1) { scan = scan.slice(0, start); inComment = true; break; }
        scan = scan.slice(0, start) + scan.slice(end + 3);
      }

      // The marker suppresses the line IMMEDIATELY below it and nothing
      // else, blank or not. Skipping blank lines to reach the next non-blank
      // one lets one stray or orphaned marker cover a claim written later
      // and somewhere else, which is the opposite of what a deliberate,
      // narrow suppression is for.
      const ignoreMatch = docsMarker(line, 'ignore');
      if (ignoreMatch) { pendingIgnore = true; return; }
      if (pendingIgnore) { pendingIgnore = false; return; }

      for (const m of scan.matchAll(/`([^`]+)`/g)) {
        checkAnchorToken(m[1], docPath, lineNo, docOpts);
      }
    });
    if (inFence) sink.push(mk('drift', docPath, fenceStart, 'unclosed fence', '```'));
  }

  // #21: a pass that depends on an uncommitted ignore rule is a pass this
  // repo cannot reproduce anywhere else. Not a finding (the path really is
  // hidden on purpose here) but never silent either.
  for (const p of localOnly.keys()) {
    warnings.push(mk('drift', '.gitignore', null, 'local-only ignore', `\`${p}\` resolves only because a local-only rule hides it (.git/info/exclude, or a global core.excludesFile). Those do not travel with the repo, so a fresh checkout -- CI, or a teammate -- will flag this path instead. Commit the ignore rule, or list the path in modules.docs.config.buildArtifactPrefixes.`));
  }

  findings.push(...checkRulesTable(ctx));
  return { findings, warnings, scanned };
}

// ── todo ─────────────────────────────────────────────────────────────────

function checkTodo(ctx) {
  const findings = [];
  for (const { path: docPath, lines } of rootInstructionSources(ctx.repoRoot)) {
    for (const { n, text } of lines) {
      if (text.includes('TODO:')) findings.push(mk('todo', docPath, n, 'todo', text.trim()));
    }
  }
  return { findings, warnings: [] };
}

// ── tamper ───────────────────────────────────────────────────────────────

function tamperMessage(p) {
  return `${p} no longer matches its managed source. Exits: propose the change upstream in house, ` +
    `record a deviation and unmanage this file, or run \`house render --force-managed ${p}\` to accept local drift.`;
}

function checkTamper(ctx) {
  const findings = [];
  const warnings = [];
  const lockPath = join(ctx.repoRoot, '.house', 'lock.json');
  if (!existsSync(lockPath)) {
    // P1: a completed render must leave a lock. Its absence turns off the whole
    // tamper family, so it is a finding when the repo shows signs of adoption,
    // and a legitimate no-op only for a never-adopted repo.
    if (renderLooksComplete(ctx.repoRoot, ctx.house)) {
      findings.push(mk('tamper', '.house/lock.json', null, 'lock', 'a rendered house repo has no .house/lock.json, so managed-file integrity checking (tamper and deletion detection) is off. Run `house render --apply` to restore it.'));
    }
    return { findings, warnings };
  }
  const lockSpecial = specialFileKind(lockPath);
  if (lockSpecial) {
    findings.push(mk('tamper', '.house/lock.json', null, 'lock', `the lock is ${lockSpecial}, not a regular file; refusing to open it. Replace it with a file (\`house render --apply\` rewrites it).`));
    return { findings, warnings };
  }
  let lock;
  try { lock = JSON.parse(readFileSync(lockPath, 'utf8')); } catch {
    findings.push(mk('tamper', '.house/lock.json', null, 'lock', 'invalid JSON'));
    return { findings, warnings };
  }
  // A bare array is read as the entry list (the lock's older shape, still
  // accepted); an object carries it under `files`. Anything else cannot hold
  // entries, and an unreadable list must not read as "nothing is managed".
  if (!Array.isArray(lock) && !isPlainObject(lock)) {
    findings.push(mk('tamper', '.house/lock.json', null, 'lock', `the lock is ${lock === null ? 'null' : typeof lock}, not an object with a \`files\` list; managed-file integrity checking is off. Run \`house render --apply\` to rewrite it.`));
    return { findings, warnings };
  }
  if (!Array.isArray(lock) && lock.files !== undefined && !Array.isArray(lock.files)) {
    findings.push(mk('tamper', '.house/lock.json', null, 'lock', `the lock's \`files\` is ${lock.files === null ? 'null' : typeof lock.files}, not a list; managed-file integrity checking is off. Run \`house render --apply\` to rewrite it.`));
    return { findings, warnings };
  }
  const entries = Array.isArray(lock) ? lock : Array.isArray(lock.files) ? lock.files : [];

  const record = resolveHousePluginRecord(readInstalledPlugins());
  const pin = ctx.house.data?.version;
  const installedVersion = record && typeof record.version === 'string' ? record.version : null;
  const installedNewer = typeof pin === 'string' && SEMVER_RE.test(pin)
    && installedVersion && SEMVER_RE.test(installedVersion) && semverGt(installedVersion, pin);

  for (const [idx, entry] of entries.entries()) {
    if (!isPlainObject(entry) || !entry.path) {
      // No path to name, so the entry is identified by its place in the list
      // and whatever else it carries; a blanked path must not hide its file.
      const what = isPlainObject(entry)
        ? `has no usable path (path is ${entry.path === undefined ? 'missing' : JSON.stringify(entry.path)}${typeof entry.module === 'string' ? `, module \`${entry.module}\`` : ''})`
        : `is ${entry === null ? 'null' : Array.isArray(entry) ? 'an array' : typeof entry}, not an object`;
      findings.push(mk('tamper', '.house/lock.json', null, 'lock', `lock entry ${idx} ${what}; refusing to skip it silently`));
      continue;
    }
    const { path: relPath, module, source, bodySha256 } = entry;
    if (typeof relPath !== 'string') {
      findings.push(mk('tamper', '.house/lock.json', null, 'lock', `lock entry path ${JSON.stringify(relPath)} is not a string (${Array.isArray(relPath) ? 'an array' : typeof relPath}); refusing to read it`));
      continue;
    }
    // F9: a lock entry whose path escapes the repo root is a manifest-level
    // defect, not a file to read through as if it were managed.
    const unsafe = unsafeLockPathReason(ctx.repoRoot, relPath);
    if (unsafe) {
      findings.push(mk('tamper', '.house/lock.json', null, 'lock', `lock entry path \`${relPath}\` ${unsafe}; refusing to read it`));
      continue;
    }
    const abs = join(ctx.repoRoot, relPath);
    if (!existsSync(abs)) {
      findings.push(mk('tamper', relPath, null, 'missing', `managed file from module \`${module}\` is missing`));
      continue;
    }
    let isDir = false;
    try { isDir = statSync(abs).isDirectory(); } catch { /* unreadable: the read below reports it */ }
    if (isDir) {
      findings.push(mk('tamper', '.house/lock.json', null, 'lock', `lock entry path \`${relPath}\` is a directory, not a file; refusing to read it`));
      continue;
    }
    const entrySpecial = specialFileKind(abs);
    if (entrySpecial) {
      findings.push(mk('tamper', '.house/lock.json', null, 'lock', `lock entry path \`${relPath}\` is ${entrySpecial}, not a regular file; refusing to open it`));
      continue;
    }
    const localRaw = readFileSync(abs, 'utf8');
    // ADR 0015: a block entry owns only the lines between its markers, so
    // text outside them is never hashed and never reported.
    if (entry.kind === 'block') {
      const blk = agentsBlock(localRaw);
      if (blk.status === 'absent') {
        findings.push(mk('tamper', relPath, null, 'missing', `the house-managed block is gone from ${relPath} (both markers removed). Run \`house render --apply\` to put it back; your text outside it is left alone.`));
      } else if (blk.status === 'malformed') {
        const where = blk.markers.map((m) => `${relPath}:${m.i + 1}`).join(', ');
        // Render's force repair handles only a single lone marker, so it is
        // offered only then; with more, the extra lines go by hand.
        const fix = blk.markers.length === 1
          ? `If it is what is left of the block after its other marker was deleted, \`house render --force-managed ${relPath}\` repairs it; if it is your own text, reword it, then \`house render --apply\`.`
          : `Remove or reword the extra marker lines by hand (in an example, write house_managed), then \`house render --apply\`.`;
        findings.push(mk('tamper', relPath, null, 'tamper', `${where}: ${blk.begins.length} house-managed:begin and ${blk.ends.length} house-managed:end marker line(s), where the block needs exactly one of each, begin first. These lines are reserved for the house block and cannot appear elsewhere in ${relPath}, including inside code examples. ${fix}`));
      } else if (typeof bodySha256 === 'string' && sha256Hex(blk.body) !== bodySha256) {
        findings.push(mk('tamper', relPath, null, 'tamper', `the house-managed block in ${relPath} was edited by hand. Exits: move your edit outside the markers (that text is yours and never checked), propose the change upstream in house, or run \`house render --force-managed ${relPath}\` to restore the block.`));
      }
      continue;
    }
    const localHash = sha256Hex(managedBody(localRaw));

    // PRIMARY, and version-robust: the lock records exactly the body render
    // wrote at the pinned version, so a mismatch is a local hand-edit. This is
    // the ONLY tamper oracle. The installed plugin is NOT compared body-to-
    // body: a vendored rule file carries frontmatter and the managed header
    // that its module source does not, so managedBody() of the two never
    // matches, and using the installed source as the oracle reds CI on every
    // rule file the moment the plugin is installed (F13, and worse).
    if (typeof bodySha256 === 'string' && bodySha256.length > 0) {
      if (localHash !== bodySha256) {
        findings.push(mk('tamper', relPath, null, 'tamper', tamperMessage(relPath)));
        continue;
      }
    }

    // SECONDARY advisory: the installed plugin is strictly newer than the pin
    // AND its source for this file differs from the source render captured
    // (recorded as body-sha256=<hash of the full source file> in the vendored
    // managed header). That is "your pin is behind and the rule text moved" --
    // a nudge to `/house-rules:sync`, never a finding. Compared source-hash to
    // source-hash, so it is immune to the frontmatter/header asymmetry above.
    if (installedNewer && record && record.installPath && typeof source === 'string' && source) {
      if (!isInsideRoot(record.installPath, source)) {
        findings.push(mk('tamper', '.house/lock.json', null, 'lock', `lock entry source \`${source}\` escapes the installed plugin root; refusing to read it`));
      } else {
        const recordedSourceHash = extractHeaderSourceHash(localRaw);
        const upstreamPath = join(record.installPath, source);
        if (recordedSourceHash && existsSync(upstreamPath)) {
          let installedSourceHash = null;
          try { installedSourceHash = sha256Hex(readFileSync(upstreamPath, 'utf8')); } catch { installedSourceHash = null; }
          if (installedSourceHash && installedSourceHash !== recordedSourceHash) {
            warnings.push(mk('tamper', relPath, null, 'behind-text', `${relPath} is unmodified against the pinned v${pin}, but installed plugin v${installedVersion} ships different source text for it (\`/house-rules:sync\` to adopt the newer rule).`));
          }
        }
      }
    }
  }
  return { findings, warnings };
}

// Pull the source-file hash render stamped into a vendored file's managed
// header (`... body-sha256=<64 hex> ...`). Returns null for a plain vendored
// file (a copied module `files[]` entry has no such header).
function extractHeaderSourceHash(raw) {
  const m = raw.match(/house-managed\b[^\n]*\bbody-sha256=([0-9a-f]{64})\b/);
  return m ? m[1] : null;
}

// ── behind ───────────────────────────────────────────────────────────────

function checkBehind(ctx) {
  const warnings = [];
  const pin = ctx.house.data?.version;
  if (typeof pin !== 'string' || !SEMVER_RE.test(pin)) return { findings: [], warnings };
  const installed = readInstalledPlugins();
  if (!installed) return { findings: [], warnings };
  const record = resolveHousePluginRecord(installed);
  if (!record) return { findings: [], warnings };
  const v = record.version;
  if (typeof v !== 'string' || !SEMVER_RE.test(v)) return { findings: [], warnings }; // "unknown" etc: stay silent
  if (semverGt(v, pin)) {
    warnings.push(mk('behind', 'house.json', null, 'behind', `pinned v${pin}; v${v} is installed and available (\`/house-rules:sync\` to upgrade)`));
  }
  return { findings: [], warnings };
}

// ── shape ────────────────────────────────────────────────────────────────

// Native floor: claude plugin validate checks a plugin's skill, agent, and
// command frontmatter; shape adds the house rule-file form, which no native
// validator reads, and keeps its SKILL.md check to what the validator is not
// documented to cover.

const SHAPE_STOPLIST = new Set([
  'overview', 'background', 'summary', 'context', 'notes', 'rationale', 'scope', 'purpose',
  'goals', 'motivation', 'definitions', 'glossary', 'references', 'examples', 'faq',
]);

function normalizeHeading(text) {
  const stop = new Set(['a', 'the', 'an']);
  return text.toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter((w) => w && !stop.has(w))
    .join(' ')
    .trim();
}

function splitByH2(lines, h2) {
  const blocks = [];
  for (let i = 0; i < h2.length; i++) {
    const start = h2[i].line;
    const end = i + 1 < h2.length ? h2[i + 1].line - 1 : lines.length;
    blocks.push({ heading: h2[i].text, startLine: start, lines: lines.slice(start - 1, end) });
  }
  return blocks;
}

function extractFrontmatterName(raw) {
  const lines = raw.split('\n');
  const closeIdx = frontmatterCloseIndex(lines);
  if (closeIdx <= 0) return null;
  for (let i = 1; i < closeIdx; i++) {
    const m = lines[i].match(/^name\s*:\s*(.+?)\s*$/);
    if (m) return m[1].replace(/^['"]|['"]$/g, '');
  }
  return null;
}

function checkShapeFile(file, raw, findings) {
  const lines = raw.split('\n');
  const headings = extractHeadings(raw);
  const h2 = headings.filter((h) => h.level === 2);

  if (!h2.some((h) => h.text.trim() === "Don't")) {
    findings.push(mk('shape', file, null, 'shape', "missing required `## Don't` section"));
  }

  for (const h of h2) {
    if (h.text.trim() === "Don't") continue;
    const firstWord = (h.text.trim().split(/\s+/)[0] || '').toLowerCase().replace(/[^a-z'-]/g, '');
    if (!firstWord) continue;
    if (SHAPE_STOPLIST.has(firstWord) || /ing$/.test(firstWord) || /ion$/.test(firstWord) || /s$/.test(firstWord)) {
      findings.push(mk('shape', file, h.line, 'shape', `heading "${h.text}" may not start with an imperative verb (\`${firstWord}\`)`));
    }
  }

  let inFence = false;
  let inComment = false;
  lines.forEach((line, idx) => {
    if (/^\s*```/.test(line)) { inFence = !inFence; return; }
    if (inFence) return;

    let scan = line;
    if (inComment) {
      const end = scan.indexOf('-->');
      if (end === -1) return;
      scan = scan.slice(end + 3);
      inComment = false;
    }
    while (scan.includes('<!--')) {
      const start = scan.indexOf('<!--');
      const end = scan.indexOf('-->', start + 4);
      if (end === -1) { scan = scan.slice(0, start); inComment = true; break; }
      scan = scan.slice(0, start) + scan.slice(end + 3);
    }

    if (/\b20\d\d-\d\d\b/.test(scan)) findings.push(mk('shape', file, idx + 1, 'shape', 'date-like token in rule prose'));
    if (/\d+%/.test(scan)) findings.push(mk('shape', file, idx + 1, 'shape', 'percent-like token in rule prose'));
  });

  const blocks = splitByH2(lines, h2);
  let noneCount = 0;
  for (const block of blocks) {
    const anchorLines = block.lines.filter((l) => /^\s*Anchor:/.test(l));
    if (anchorLines.length === 0) {
      findings.push(mk('shape', file, block.startLine, 'shape', `rule block "${block.heading}" has no \`Anchor:\` line`));
      continue;
    }
    for (const al of anchorLines) {
      const val = al.replace(/^\s*Anchor:\s*/, '').trim();
      if (/^none\b/.test(val)) {
        noneCount++;
        if (!/^none\s*\(because .+\)/.test(val)) {
          findings.push(mk('shape', file, block.startLine, 'shape', "`Anchor: none` must read `Anchor: none (because ...)`"));
        }
      }
    }
  }
  if (noneCount > 3) findings.push(mk('shape', file, null, 'shape', `more than three \`Anchor: none\` entries (${noneCount})`));

  const norms = new Map();
  for (const h of h2) {
    const norm = normalizeHeading(h.text);
    if (norms.has(norm)) {
      findings.push(mk('shape', file, h.line, 'shape', `heading "${h.text}" duplicates "${norms.get(norm)}" after normalization`));
    } else {
      norms.set(norm, h.text);
    }
  }
}

// The em-dash ban, split out of checkShapeFile because it no longer runs on
// the same file set: rule files are one surface it can cover, not the only
// one. Scans fences and comments too, on purpose -- a pasted snippet is still
// prose a reader copies.
function checkEmDashFile(file, raw, findings) {
  raw.split('\n').forEach((line, idx) => {
    if (line.includes('—')) findings.push(mk('shape', file, idx + 1, 'shape', 'em dash character'));
  });
}

const EM_DASH_DEFAULT = { mode: 'public', paths: ['README.md'], exclude: [], detect: true };
const EM_DASH_MODES = new Set(['public', 'all', 'off']);

// modules.docs.config.emDash, read field by field: a malformed field falls
// back to its own default rather than taking the whole slot (and the scan)
// down with it. A typo therefore reverts that field to the default set rather
// than turning the scan off. That is not the same as widening: a repo whose
// `paths` is broader than the default loses the extra coverage until the typo
// is fixed, which is exactly why the manifest family names every defect
// instead of leaving it to be noticed.
function emDashConfig(house) {
  const raw = moduleConfig(house, 'docs').emDash;
  const cfg = isPlainObject(raw) ? raw : {};
  const list = (v, fallback) => {
    if (!Array.isArray(v)) return fallback;
    const out = v.map(normalizePathEntry);
    return out.every(Boolean) ? out.map((e) => e.path) : fallback;
  };
  return {
    mode: EM_DASH_MODES.has(cfg.mode) ? cfg.mode : EM_DASH_DEFAULT.mode,
    paths: list(cfg.paths, EM_DASH_DEFAULT.paths),
    exclude: list(cfg.exclude, EM_DASH_DEFAULT.exclude),
    pathsEmpty: Array.isArray(cfg.paths) && cfg.paths.length === 0,
    detect: typeof cfg.detect === 'boolean' ? cfg.detect : EM_DASH_DEFAULT.detect,
  };
}

const SITE_DIR_NAMES = new Set(['site', 'website', 'wiki', 'handbook', 'kb']);
const SITE_DOC_EXT = /\.mdx?$/;

// The websites and knowledge bases people read, found from the file list so a
// subproject counts at any depth. Config files are read with a tolerant line
// match (no YAML or JS parser); one that cannot be read falls back to the
// generator's default directory. Agent-facing and vendored paths (a dot
// segment, node_modules, vendor, third_party) are never claimed. Returns
// {roots: [{root, source, files}], unbounded: [source]}: a root that resolves
// to the repo root or outside it cannot be bounded and is reported, not scanned.
const SITE_SKIP_SEGS = new Set(['node_modules', 'vendor', 'third_party']);
const DB_TEST_SEGS = new Set(['tests', 'test', '__tests__', 'spec', 'fixtures', '__fixtures__', 'testdata']);
function detectSiteRoots(ctx) {
  const skipSeg = (seg) => seg.startsWith('.') || SITE_SKIP_SEGS.has(seg);
  const files = [...new Set([...ctx.allTracked, ...ctx.untracked])];
  const roots = new Map();
  const unbounded = new Set();
  const add = (root, source) => {
    if (root === null || root === '') { unbounded.add(source); return; }
    if (root.split('/').some(skipSeg)) return;
    if (!roots.has(root)) roots.set(root, source);
  };
  // null when rel leaves the repo (absolute or `..`), '' for the repo root.
  const under = (dir, rel) => {
    if (rel.startsWith('/')) return null;
    const n = posix.normalize(dir ? `${dir}/${rel}` : rel).replace(/\/+$/, '').replace(/^\.$/, '');
    return n === '..' || n.startsWith('../') ? null : n;
  };
  for (const f of files) {
    const dir = posix.dirname(f) === '.' ? '' : posix.dirname(f);
    const base = posix.basename(f);
    const segs = f.split('/');
    const vp = segs.indexOf('.vitepress');
    if (vp !== -1 && vp < segs.length - 1) {
      // Evaluated before the dot-segment filter, which would otherwise drop `.vitepress/` itself.
      add(segs.slice(0, vp).join('/'), `${segs.slice(0, vp + 1).join('/')}/`);
      continue;
    }
    if (dir.split('/').some(skipSeg)) continue;
    if (/^mkdocs\.ya?ml$/.test(base)) {
      const m = safeRead(join(ctx.repoRoot, f)).match(/^docs_dir\s*:\s*(?:"([^"]*)"|'([^']*)'|([^#\s]+))/m);
      const val = m ? (m[1] ?? m[2] ?? m[3]).trim() : 'docs';
      add(under(dir, val || 'docs'), f);
    } else if (/^docusaurus\.config\.(js|mjs|cjs|ts)$/.test(base)) {
      add(under(dir, 'docs'), f);
      add(under(dir, 'blog'), f);
    } else if (/^astro\.config\.(mjs|js|ts|cjs)$/.test(base)) {
      add(under(dir, 'src/content'), f);
    } else if (/^hugo\.(toml|yaml|json)$/.test(base)
      || (base === 'config.toml' && /baseURL/.test(safeRead(join(ctx.repoRoot, f))))) {
      // config/_default/ and config/<env>/ hold the config; the site is the directory holding config/.
      const site = /(^|\/)config\/[^/]+$/.test(dir) ? posix.dirname(posix.dirname(dir)).replace(/^\.$/, '') : dir;
      add(under(site, 'content'), f);
    }
    segs.slice(0, -1).forEach((seg, i) => {
      if (SITE_DIR_NAMES.has(seg)) add(segs.slice(0, i + 1).join('/'), `${segs.slice(0, i + 1).join('/')}/`);
    });
  }
  // A root inside another detected root is covered by the outer one.
  const kept = [...roots].filter(([r]) => ![...roots.keys()].some((o) => o !== r && r.startsWith(`${o}/`)));
  const out = [];
  for (const [root, source] of kept) {
    const own = files.filter((f) => f.startsWith(`${root}/`) && SITE_DOC_EXT.test(f)
      && !f.slice(root.length + 1).split('/').some(skipSeg));
    if (own.length) out.push({ root, source, files: new Set(own) });
  }
  return { roots: out, unbounded: [...unbounded] };
}

function checkShape(ctx) {
  const findings = [];
  const ruleFiles = ctx.allTracked.filter((f) =>
    (matchesConfigPath(f, '.claude/rules/house') && f.endsWith('.md') && !isRulesList(ctx, f)) ||
    globToRegExp('plugins/house/modules/**/rules/*.md').test(f));
  for (const file of ruleFiles) {
    checkShapeFile(file, safeRead(join(ctx.repoRoot, file)), findings);
  }

  const em = emDashConfig(ctx.house);
  const info = [];
  if (em.mode !== 'off') {
    // Detected site and knowledge-base roots join the configured paths, so
    // `exclude` can still drop any of their files; `detect: false` turns it off.
    // An explicit `"paths": []` is an off switch, detection included.
    const found = em.detect && !em.pathsEmpty ? detectSiteRoots(ctx) : { roots: [], unbounded: [] };
    // A root that resolves to the repo root or outside it cannot be bounded:
    // scanning it would sweep in agent-facing files and records, so the
    // operator lists the content.
    const detected = found.roots;
    for (const source of found.unbounded) {
      info.push(mk('shape', source, null, 'em-dash', `site content could not be bounded (${source.replace(/\/$/, '')} resolves to the repo root or outside it); list it in emDash.paths`));
    }
    for (const { root, source } of detected) {
      info.push(mk('shape', source, null, 'em-dash', `scanning site content: ${root} (${source.replace(/\/$/, '')})`));
    }
    // #304: a doc not yet added is in the next commit, so it is scanned the way
    // CI will scan it, as the drift scan does since #251; an ignored one is not.
    const inPublic = [...ctx.allTracked, ...ctx.untracked].filter((f) =>
      (em.paths.some((p) => matchesConfigPath(f, p)) || detected.some((d) => d.files.has(f)))
      && !em.exclude.some((p) => matchesConfigPath(f, p)));
    // `exclude` narrows the configured paths; under "all" the rule files come
    // back in whatever it says, because they are the surface this ban started
    // on and an exclusion must not be able to quietly drop them.
    const emFiles = em.mode === 'all' ? [...new Set([...inPublic, ...ruleFiles])] : inPublic;
    for (const file of emFiles) {
      checkEmDashFile(file, safeRead(join(ctx.repoRoot, file)), findings);
    }
  }

  const skillFiles = ctx.allTracked.filter((f) => /(^|\/)SKILL\.md$/.test(f));
  for (const file of skillFiles) {
    const raw = safeRead(join(ctx.repoRoot, file));
    const name = extractFrontmatterName(raw);
    const parts = file.split('/');
    const dirName = parts.length >= 2 ? parts[parts.length - 2] : null;
    if (name && dirName && name !== dirName) {
      findings.push(mk('shape', file, null, 'shape', `SKILL.md frontmatter name \`${name}\` does not match its directory \`${dirName}\``));
    }
  }

  return { findings, warnings: [], info };
}

// ── lengths ──────────────────────────────────────────────────────────────

// Native floor: the harness warns at startup and in /status when an
// instruction file passes its recommended length, and measures its own
// auto-memory index when Claude writes it; this family turns per-file
// ceilings into a gate on every check, and its memory warning is a second
// surface for a machine-local file no repo gate can see, never the primary
// limit.

// Auto-memory index thresholds. The harness loads the first 200 lines of the
// index, or the first 25KB, whichever comes first, and drops the rest, so the
// documented ceiling is a cliff and not a
// budget. MEMORY_INDEX_CAP_BYTES takes the conservative reading of "25KB"
// (25,000 rather than 25,600), and the two warn thresholds sit at roughly
// seven tenths of each cap: far enough below the cliff that the facts a long
// index is hiding can still be moved into their topic files in one pass,
// rather than after the tail has already stopped loading. A line past
// MEMORY_INDEX_MAX_LINE_CHARS has stopped being a cue to open a topic file and
// become the fact itself, which is what fills the cap in the first place.
const MEMORY_INDEX_CAP_LINES = 200;
const MEMORY_INDEX_CAP_BYTES = 25000;
const MEMORY_INDEX_WARN_LINES = 140;
const MEMORY_INDEX_WARN_BYTES = 17500;
const MEMORY_INDEX_MAX_LINE_CHARS = 160;
const CODEX_PROJECT_DOC_MAX_BYTES = 32768;
// The width house prose wraps at, so a file at its line limit with full lines
// is this big; a CLAUDE.md entry with lines alone allows this many bytes for
// each of them (#962).
const CLAUDE_MD_BYTES_PER_LINE = 100;
// Antigravity's bundled rules doc caps each rule file, the root AGENTS.md
// included, at 24,000 bytes after expanding `@[label](path)` includes, and
// truncates on a line boundary past it. The includes are not expanded here, so
// a file that uses them can be cut while under this size.
const ANTIGRAVITY_RULE_FILE_MAX_BYTES = 24000;
// Claude Code gives a file that loads on demand (a subdirectory CLAUDE.md or
// CLAUDE.local.md, a rules file under a subdirectory's .claude/rules/, a
// path-scoped rule) only its start past a per-file limit set by the context
// window; this is the smallest, the 200K window's 40,000 characters.
const ON_DEMAND_INSTRUCTION_MAX_CHARS = 40000;

// Where the harness keeps this repo's auto-memory index. CLAUDE_CONFIG_DIR
// relocates the whole config tree (the same variable readInstalledPlugins
// honors). The project directory is named for the MAIN checkout's absolute
// path (not repoRoot itself: in a linked worktree `git rev-parse
// --show-toplevel` returns the worktree's own path, but the harness keeps
// this repo's memory filed under the main checkout it was created from) with
// every character that is not an ASCII letter or digit turned into a dash
// (`/Users/x/repo_a` -> `-Users-x-repo-a`), unless CLAUDE_CODE_PROJECT_DIR_NAME
// names it instead, which the harness only honors when it is set BESIDE
// CLAUDE_CONFIG_DIR: on its own the harness ignores it, so reading it on its
// own here would point the check at a directory the harness never wrote.
// Returns a path that may well not exist: no CI checkout has one.
function memoryIndexPath(repoRoot) {
  const cfgDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  if (process.env.CLAUDE_CONFIG_DIR && process.env.CLAUDE_CODE_PROJECT_DIR_NAME) {
    return join(cfgDir, 'projects', process.env.CLAUDE_CODE_PROJECT_DIR_NAME, 'memory', 'MEMORY.md');
  }
  let mainRoot = repoRoot;
  try {
    const commonDir = git(repoRoot, ['rev-parse', '--git-common-dir']).trim();
    mainRoot = dirname(resolve(repoRoot, commonDir));
  } catch { /* not a git repo (or no git): fall back to repoRoot itself */ }
  const name = mainRoot.replace(/[^A-Za-z0-9]/g, '-');
  return join(cfgDir, 'projects', name, 'memory', 'MEMORY.md');
}

const SKILL_BODY_DEFAULT_LINES = 500;
const SKILL_LISTING_MAX_CHARS = 1536;

// One top-level frontmatter string, folded to single spaces: the inline value,
// or the indented lines under a `>` or `|` block header or a wrapped plain or
// quoted scalar. Empty when the key is absent.
function frontmatterText(raw, key) {
  const lines = raw.split('\n');
  const closeIdx = frontmatterCloseIndex(lines);
  if (closeIdx <= 0) return '';
  for (let i = 1; i < closeIdx; i++) {
    const m = lines[i].match(new RegExp(`^${key}\\s*:\\s*(.*?)\\s*$`));
    if (!m) continue;
    const parts = /^[|>][-+0-9]*$/.test(m[1]) ? [] : [m[1]];
    for (let j = i + 1; j < closeIdx && (/^\s/.test(lines[j]) || lines[j] === ''); j++) parts.push(lines[j].trim());
    return parts.filter(Boolean).join(' ').replace(/^(['"])(.*)\1$/, '$2');
  }
  return '';
}

function checkLengths(ctx) {
  const findings = [];
  const cfg = moduleConfig(ctx.house, 'docs');
  const limits = isPlainObject(cfg.lengthLimits) ? cfg.lengthLimits : {};
  const ratchet = isPlainObject(ctx.house.data?.ratchet) ? ctx.house.data.ratchet : {};
  const ratchetRaises = Array.isArray(ctx.house.data?.ratchetRaises) ? ctx.house.data.ratchetRaises : [];

  if (Object.prototype.hasOwnProperty.call(ratchet, 'CLAUDE.md')) {
    findings.push(mk('lengths', 'house.json', null, 'ratchet', 'CLAUDE.md must never appear in `ratchet`'));
  }

  const warnings = [];
  const info = [];
  const hasLimitFor = (f) => Object.keys(limits).some((pat) => (isGlobPattern(pat) ? globToRegExp(pat).test(f) : pat === f));

  // The files a lengthLimits entry actually measures, built before the
  // CLAUDE.md budget so that budget can ask whether AGENTS.md is measured
  // here rather than whether some key names it (#883).
  const perFile = new Map();
  for (const [pattern, val] of Object.entries(limits)) {
    if (pattern === 'CLAUDE.md') continue; // handled below as a warning, never a blocking finding
    const limitLines = typeof val === 'number' ? val : (isPlainObject(val) && typeof val.lines === 'number' ? val.lines : null);
    const limitBytes = isPlainObject(val) && typeof val.bytes === 'number' ? val.bytes : null;
    // P5: a bytes-only limit (`{bytes: N}`, no lines) must still be enforced.
    // Only skip when BOTH are absent.
    if (limitLines === null && limitBytes === null) continue;
    const matches = isGlobPattern(pattern)
      ? ctx.allTracked.filter((f) => globToRegExp(pattern).test(f))
      : (ctx.allTracked.includes(pattern) ? [pattern] : []);
    // ADR 0021: the generated rule list cannot be trimmed by the adopter, so
    // no limit holds it; its size is the coload family's info line.
    for (const f of matches) if (!isRulesList(ctx, f)) perFile.set(f, { limitLines, limitBytes });
  }

  // CLAUDE.md loads every session, so its size is the highest-value budget
  // in the package. It is also not ratchet-eligible (ADR 0003) and not
  // trimmable inside a mechanical adoption, which is why an over-limit
  // CLAUDE.md is a WARNING here, not a finding: loud, but it does not block
  // the gate while a trim follow-up is pending. The one thing it must never be
  // is INVISIBLE. If a repo configures no CLAUDE.md limit at all, absence of
  // config would silently disable the check (the repo-d v0.1.0 gap), so a
  // missing CLAUDE.md limit is itself a warning naming the house default.
  const HOUSE_CLAUDE_MD_TARGET = 100;
  const claudeSpecial = specialFileKind(join(ctx.repoRoot, 'CLAUDE.md'));
  if (claudeSpecial) {
    findings.push(mk('lengths', 'CLAUDE.md', null, 'length', `CLAUDE.md is ${claudeSpecial}, not a regular file; refusing to open it, so its length is not measured`));
  } else if (existsSync(join(ctx.repoRoot, 'CLAUDE.md'))) {
    const claudeLimit = limits['CLAUDE.md'];
    const configuredLines = typeof claudeLimit === 'number' ? claudeLimit
      : (isPlainObject(claudeLimit) && typeof claudeLimit.lines === 'number' ? claudeLimit.lines : null);
    // #962: lines alone miss a file whose lines each hold several sentences.
    const configuredBytes = isPlainObject(claudeLimit) && typeof claudeLimit.bytes === 'number' ? claudeLimit.bytes : null;
    const byteLimit = configuredBytes ?? (configuredLines === null ? null : configuredLines * CLAUDE_MD_BYTES_PER_LINE);
    // A CLAUDE.md that is a link to AGENTS.md holds the managed block in its
    // own text; it is left out here as it is for an imported AGENTS.md.
    const ownText = stripFrontmatter(readFileSync(join(ctx.repoRoot, 'CLAUDE.md'), 'utf8'));
    const ownBlk = agentsBlock(ownText);
    const own = numberedLines(ownText, ownBlk.status === 'ok' ? ownBlk : null);
    // ADR 0026: when CLAUDE.md imports AGENTS.md, the count is the authored
    // lines: CLAUDE.md plus AGENTS.md outside the house-managed block. The
    // block is generated, so a warning about its lines would name nothing the
    // repo can trim, but Claude Code does load it through the import, so the
    // count is less than what loads. An AGENTS.md the per-file map measures
    // is left out here and never reported twice; one whose entry sets neither
    // lines nor bytes, or that git does not track, is not in the map and is
    // counted here, so it is never reported zero times.
    const imported = importedAgentsLines(ctx.repoRoot);
    const countAgents = imported !== null && !perFile.has('AGENTS.md');
    // Both counts come from one list of lines per file; a file's final
    // newline is not counted.
    const bytesOf = (lines) => Buffer.byteLength(lines.join('\n'), 'utf8');
    const agents = countAgents ? imported : [];
    const [ownCount, agentsCount] = [own.length, agents.length];
    const [ownBytes, agentsBytes] = [own, agents].map((part) => bytesOf(part.map(({ text }) => text)));
    const claudeCount = ownCount + agentsCount;
    const claudeBytes = ownBytes + agentsBytes;
    const split = (mine, theirs) => (countAgents ? ` (CLAUDE.md ${mine} plus ${theirs} in AGENTS.md outside the house-managed block, which CLAUDE.md imports)` : '');
    if (byteLimit === null) {
      warnings.push(mk('lengths', 'CLAUDE.md', null, 'length', `${claudeCount} lines${split(ownCount, agentsCount)}, no CLAUDE.md limit set in house.json (house target ${HOUSE_CLAUDE_MD_TARGET}). Set modules.docs.config.lengthLimits["CLAUDE.md"] so the budget is measured, not omitted.`));
    } else {
      const over = [];
      if (configuredLines !== null && claudeCount > configuredLines) over.push(`${claudeCount} lines${split(ownCount, agentsCount)} over the ${configuredLines}-line limit`);
      if (claudeBytes > byteLimit) {
        const derived = configuredBytes === null ? ` (${CLAUDE_MD_BYTES_PER_LINE} bytes for each of the ${configuredLines} lines allowed)` : '';
        over.push(`${claudeBytes} bytes${over.length ? '' : split(ownBytes, agentsBytes)} over the ${byteLimit}-byte limit${derived}`);
      }
      if (over.length) {
        warnings.push(mk('lengths', 'CLAUDE.md', null, 'length', `${over.join(' and ')}. Run /house-rules:trim-claude-md to shorten it without losing a line that prevents a mistake, or move what only some files need into paths-scoped rule files. CLAUDE.md is not ratchet-eligible. Warns until it clears.`));
      }
    }
    // The size prints on every run, so a trim has its target before it starts.
    const measured = (value, limit, unit) => (limit === null ? `${value} ${unit} (no limit)` : `${value} of ${limit} ${unit}`);
    const agentsBlk = imported === null ? null : agentsBlock(safeRead(join(ctx.repoRoot, 'AGENTS.md')));
    const blockNote = Object.entries({ 'CLAUDE.md': ownBlk, 'AGENTS.md': agentsBlk })
      .filter(([, blk]) => blk?.status === 'ok')
      .map(([file, blk]) => `; the house-managed block in ${file} is ${bytesOf(blk.lines.slice(blk.begin, blk.end + 1))} bytes`)
      .join('');
    info.push(mk('lengths', 'CLAUDE.md', null, 'headroom', `${measured(claudeCount, configuredLines, 'lines')}, ${measured(claudeBytes, byteLimit, 'bytes')}${blockNote}`));
  }

  // The auto-memory index is the other file that loads in full every session,
  // and the only one this checker reads from outside the repo (ADR 0008). It
  // is machine-local: untracked, absent from every CI checkout, and unfixable
  // by any PR, so it is a WARNING here and never a finding, and its absence is
  // silence rather than a complaint. There is deliberately no house.json slot
  // for the thresholds: the caps belong to the harness, not to a repo.
  const memIndex = memoryIndexPath(ctx.repoRoot);
  if (existsSync(memIndex)) {
    const memRaw = safeRead(memIndex);
    const memLines = memRaw.split('\n');
    if (memLines.length && memLines[memLines.length - 1] === '') memLines.pop();
    const memBytes = Buffer.byteLength(memRaw, 'utf8');
    const longLines = memLines.filter((l) => l.length > MEMORY_INDEX_MAX_LINE_CHARS);
    const over = [];
    const fix = [];
    if (memLines.length > MEMORY_INDEX_WARN_LINES) over.push(`${memLines.length} lines (warn over ${MEMORY_INDEX_WARN_LINES}, harness cap ${MEMORY_INDEX_CAP_LINES})`);
    if (memBytes > MEMORY_INDEX_WARN_BYTES) over.push(`${memBytes} bytes (warn over ${MEMORY_INDEX_WARN_BYTES}, harness cap ${MEMORY_INDEX_CAP_BYTES})`);
    if (longLines.length) {
      const sample = longLines.slice(0, 3).map((l) => `"${l.slice(0, 60)}"`).join(', ');
      over.push(`${longLines.length} line(s) over ${MEMORY_INDEX_MAX_LINE_CHARS} chars, first: ${sample}`);
    }
    // #445: trim-memory moves lines only while a line or byte warn level is
    // exceeded and never rewords one, so it is named only for that case; a
    // long line is cleared by hand.
    if (memLines.length > MEMORY_INDEX_WARN_LINES || memBytes > MEMORY_INDEX_WARN_BYTES) fix.push('Run /house-rules:trim-memory to move closed topics into an overflow index without rewording a line.');
    if (longLines.length) fix.push('Shorten the line by hand after its detail is in its topic file, keeping every name a future prompt would mention.');
    if (over.length) {
      warnings.push(mk('lengths', memIndex, null, 'memory-index', `${over.join('; ')}. The harness loads the first ${MEMORY_INDEX_CAP_LINES} lines or ${MEMORY_INDEX_CAP_BYTES} bytes, whichever comes first, and drops the rest. ${fix.join(' ')}`));
    }
  }

  // ADR 0015: Codex reads a repo's AGENTS.md files only up to a combined
  // project_doc_max_bytes, 32 KiB by default, and drops the rest without
  // saying so. Antigravity's cap is lower (ANTIGRAVITY_RULE_FILE_MAX_BYTES).
  // A warning, not a finding: a repo may use neither agent, Codex's cap is a
  // setting it can raise, and most of the file is usually the adopter's own
  // text. One warning names whichever caps the file passes.
  const agentsAbs = join(ctx.repoRoot, 'AGENTS.md');
  const agentsSpecial = specialFileKind(agentsAbs);
  if (agentsSpecial) {
    findings.push(mk('lengths', 'AGENTS.md', null, 'length', `AGENTS.md is ${agentsSpecial}, not a regular file; refusing to open it, so its size is not measured`));
  } else if (existsSync(agentsAbs)) {
    const bytes = Buffer.byteLength(safeRead(agentsAbs), 'utf8');
    if (bytes > CODEX_PROJECT_DOC_MAX_BYTES) {
      warnings.push(mk('lengths', 'AGENTS.md', null, 'length', `${bytes} bytes, over ${CODEX_PROJECT_DOC_MAX_BYTES}, which is Codex's default cap (project_doc_max_bytes) on the AGENTS.md text it reads, and over ${ANTIGRAVITY_RULE_FILE_MAX_BYTES}, Antigravity's cap on a rule file; past its cap each drops the end of the file, the house-managed block included when it sits below the cut. Antigravity's cap matters only if Antigravity is used on this repo. Trim the text outside the block with /house-rules:trim-claude-md, or move the block nearer the top.`));
    } else if (bytes > ANTIGRAVITY_RULE_FILE_MAX_BYTES) {
      warnings.push(mk('lengths', 'AGENTS.md', null, 'length', `${bytes} bytes, over ${ANTIGRAVITY_RULE_FILE_MAX_BYTES}, Antigravity's cap on a rule file; past it Antigravity drops the end of the file, the house-managed block included when it sits below the cut. This matters only if Antigravity is used on this repo. Trim the text outside the block with /house-rules:trim-claude-md, or move the block nearer the top.`));
    }
  }

  // Past ON_DEMAND_INSTRUCTION_MAX_CHARS an on-demand file reaches Claude cut
  // to its start, with a note to read the rest, so its tail rules are not in
  // context until Claude chooses to. A warning, not a finding: the limit moves
  // with the session's context window, and this is its smallest value. A root
  // rule with no paths: loads at launch, whole up to the 4 MiB skip, so it is
  // left out here.
  const onDemand = ctx.allTracked.filter((f) => {
    if (/^(.+\/)?\.claude\/rules\/.*\.md$/.test(f)) return true;
    return /\/CLAUDE(\.local)?\.md$/.test(f) && !/(^|\/)\.claude\//.test(f);
  });
  for (const file of onDemand) {
    const abs = join(ctx.repoRoot, file);
    if (!existsSync(abs) || specialFileKind(abs)) continue;
    const raw = readFileSync(abs, 'utf8');
    if (file.startsWith('.claude/rules/') && parseRuleFrontmatterPaths(raw).globs.length === 0) continue;
    const chars = [...raw].length;
    if (chars > ON_DEMAND_INSTRUCTION_MAX_CHARS) {
      warnings.push(mk('lengths', file, null, 'length', `${chars} characters, over ${ON_DEMAND_INSTRUCTION_MAX_CHARS}, the smallest per-file limit Claude Code sets for an instruction file that loads on demand (a 200K context window's); past it Claude receives only the start, so the rules below the cut are not in context. Split it along a real axis or trim it.`));
    }
  }

  // P7: README.md and the vendored house rule files are also load-bearing, and
  // like CLAUDE.md their length budget must not be silently omitted. If the
  // repo has such a file but no limit configured for it, warn (do not skip).
  if (existsSync(join(ctx.repoRoot, 'README.md')) && !hasLimitFor('README.md')) {
    // 110 is a house choice; origin in docs/handbook/docs.md.
    warnings.push(mk('lengths', 'README.md', null, 'length', 'no README.md limit set in house.json (house target 110). Set modules.docs.config.lengthLimits["README.md"] so the budget is measured.'));
  }
  const vendoredRules = ctx.allTracked.filter((f) => /^\.claude\/rules\/house\/.*\.md$/.test(f) && !isRulesList(ctx, f));
  if (vendoredRules.length && !vendoredRules.every((f) => hasLimitFor(f))) {
    warnings.push(mk('lengths', 'house.json', null, 'length', 'no length limit covers .claude/rules/house/*.md (house target 200). Set modules.docs.config.lengthLimits[".claude/rules/house/*.md"] so vendored-rule budgets are measured.'));
  }
  // #33: the moment a repo does what the CLAUDE.md warning above asks (split
  // the excess into paths-scoped rule files), those files are the largest
  // rule bodies in the repo, and without a limit they are the only
  // load-bearing surface with no measured budget. Same nudge as the vendored
  // set, one aggregate line, sampling three.
  const authoredRules = ctx.allTracked.filter((f) => /^\.claude\/rules\/.*\.md$/.test(f)
    && !f.startsWith('.claude/rules/house/') && !f.endsWith('/README.md'));
  const uncoveredRules = authoredRules.filter((f) => !hasLimitFor(f));
  if (uncoveredRules.length) {
    warnings.push(mk('lengths', 'house.json', null, 'length', `no length limit covers ${uncoveredRules.length} repo-authored rule file(s) (${uncoveredRules.slice(0, 3).join(', ')}${uncoveredRules.length > 3 ? ', ...' : ''}); a paths-scoped rule loads in full whenever its glob matches, so its budget must be measured too. Set modules.docs.config.lengthLimits[".claude/rules/**/*.md"] (house target 200), which covers the vendored set as well.`));
  }

  // Claude Code documents 500 lines as the ceiling for a SKILL.md body, and
  // truncates a skill's description plus when_to_use at 1,536 characters
  // without a word. A skill a configured limit already covers is judged by
  // that limit; the default only fills the gap, as a warning.
  for (const file of ctx.allTracked.filter((f) => /(^|\/)SKILL\.md$/.test(f))) {
    const abs = join(ctx.repoRoot, file);
    if (!existsSync(abs) || specialFileKind(abs)) continue;
    const raw = readFileSync(abs, 'utf8');
    if (!perFile.has(file)) {
      const count = countLinesExcludingFrontmatter(raw);
      if (count > SKILL_BODY_DEFAULT_LINES) warnings.push(mk('lengths', file, null, 'length', `${count} lines, over the ${SKILL_BODY_DEFAULT_LINES}-line default for a SKILL.md body (the length Claude Code's skills docs advise staying under). Move detail into references one level deep, or set a lengthLimits entry for it.`));
    }
    const listed = frontmatterText(raw, 'description').length + frontmatterText(raw, 'when_to_use').length;
    if (listed > SKILL_LISTING_MAX_CHARS) warnings.push(mk('lengths', file, null, 'length', `description plus when_to_use is ${listed} characters, over the ${SKILL_LISTING_MAX_CHARS} the harness keeps in the skill listing; it truncates there silently, so the tail never reaches the model. Put the trigger first and trim the rest.`));
  }

  const tighten = [];
  for (const [file, { limitLines, limitBytes }] of perFile) {
    const abs = join(ctx.repoRoot, file);
    if (!existsSync(abs) || specialFileKind(abs)) continue;
    let raw = readFileSync(abs, 'utf8');
    // #883: root AGENTS.md is measured outside the house-managed block, lines
    // and bytes, as the CLAUDE.md budget counts it: the block is generated, so
    // a finding about its size would name nothing the repo can trim. The
    // whole-file caps are the AGENTS.md size warning above.
    const blk = file === 'AGENTS.md' ? agentsBlock(raw) : null;
    const outside = blk?.status === 'ok';
    if (outside) raw = [...blk.lines.slice(0, blk.begin), ...blk.lines.slice(blk.end + 1)].join('\n');
    const count = countLinesExcludingFrontmatter(raw);
    const ceilingFromRatchet = Object.prototype.hasOwnProperty.call(ratchet, file) ? ratchet[file] : null;
    // limitLines may be null for a bytes-only limit (P5); only compute a line
    // ceiling and compare lines when a line limit was actually configured.
    const effectiveCeiling = limitLines === null ? null
      : (ceilingFromRatchet !== null ? Math.max(ceilingFromRatchet, limitLines) : limitLines);
    const linesOver = effectiveCeiling !== null && count > effectiveCeiling;
    // #287: two PRs can each pass the limit and together break it, so show
    // the room left. Informational only: never a finding or warning.
    if (effectiveCeiling !== null && !linesOver) info.push(mk('lengths', file, null, 'headroom', `${count} of ${effectiveCeiling} lines`));

    let bytes = null;
    let bytesOver = false;
    if (limitBytes !== null) {
      bytes = Buffer.byteLength(raw, 'utf8');
      bytesOver = bytes > limitBytes;
    }

    if (linesOver || bytesOver) {
      const raise = ratchetRaises.find((r) => isPlainObject(r) && r.path === file && isNonEmptyString(r.why) && typeof r.to === 'number' && r.to >= count && typeof r.from === 'number' && isDate(r.decided) && (!linesOver || r.from === (ceilingFromRatchet ?? limitLines)) && (!bytesOver || (typeof r.bytes === 'number' && r.bytes >= bytes)));
      if (raise) {
        // A raise moves the line ceiling only when it cleared a line overrun;
        // one that cleared a byte overrun alone leaves the ratchet to tighten
        // as usual, so it cannot lift the line ceiling for later growth.
        if (linesOver) tighten.push({ path: file, to: raise.to });
        else if (ceilingFromRatchet !== null && count < ceilingFromRatchet) tighten.push({ path: file, to: count });
      } else {
        const linesMsg = linesOver ? `${count} lines (limit ${effectiveCeiling})` : '';
        const bytesMsg = bytesOver ? `${linesMsg ? ', ' : ''}${bytes} bytes (limit ${limitBytes})` : '';
        findings.push(mk('lengths', file, null, 'length', `${linesMsg}${bytesMsg}${outside ? ' outside the house-managed block' : ''}`));
      }
    } else if (ceilingFromRatchet !== null && count < ceilingFromRatchet) {
      tighten.push({ path: file, to: count });
    }
  }

  ctx.pendingRatchetTighten.push(...tighten);
  return { findings, warnings, info };
}

// The harness warns at startup and in /status when an instruction file passes
// its recommended length or the loaded set passes a combined limit; the ratchet
// adds what that warning lacks, a per-file ceiling that only tightens and rises
// only with a recorded reason.
function maybeWriteRatchet(ctx, totalFindings) {
  if (!ctx.familiesRun.has('lengths')) return;
  if (totalFindings > 0) return;
  if (ctx.houseUnusable) return;
  if (ctx.pendingRatchetTighten.length === 0) return;
  const data = ctx.house.data;
  data.ratchet = isPlainObject(data.ratchet) ? data.ratchet : {};
  let changed = false;
  for (const { path, to } of ctx.pendingRatchetTighten) {
    if (data.ratchet[path] !== to) { data.ratchet[path] = to; changed = true; }
  }
  if (!changed) return;
  writeFileSync(ctx.house.path, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

// ── coload ───────────────────────────────────────────────────────────────

// Native floor: the harness warns when the files loaded at session start pass
// a combined length; coload adds the per-path sum of path-scoped rules that
// load together on a read, which that warning does not count.

// The docs module's maxCoLoadLines default; also the bar above which a
// configured ceiling must carry a `coload-ceiling` deviation (manifest family).
const DEFAULT_MAX_COLOAD_LINES = 400;
// The `ratchet` key holding the worst co-load set's bytes (#664). The colon
// keeps it from colliding with a file path the lengths ratchet keys on.
const COLOAD_BYTES_KEY = 'coload:bytes';

// The rules of one repo with the globs and sizes the sums are built from, and
// the rules that load on one path; the family and --coload-for share both.
function coloadRules(ctx) {
  // P12: the co-load budget is "how many lines of rule prose load when a file
  // is opened". That is BOTH the vendored house rules (.claude/rules/house/**)
  // AND the repo's own authored rules (.claude/rules/*.md and any nested
  // non-house rule). Counting only the vendored set understates the true load
  // (repo-c's finance.md + services.md, 165 lines, never entered any sum), so a
  // passing budget could still be a genuine overload. A rule with no `paths:`
  // frontmatter is ALWAYS-ON: it loads for EVERY file, so it counts toward every
  // tracked path's total, not zero (globs=[] used to match nothing).
  // #664: tracked plus untracked non-ignored, what the next `add -A` stages,
  // so a run before and after staging a freshly vendored rule agree.
  // ADR 0021: the generated rule list loads in every session too, but it is a
  // fixed list of headings, not a rule, and is reported beside the sums
  // instead of in them, so it never pushes a set over the ceiling alone.
  const loadPaths = [...new Set([...ctx.allTracked, ...ctx.untracked])];
  const ruleFiles = loadPaths.filter((f) => /^\.claude\/rules\/.*\.md$/.test(f) && !isRulesList(ctx, f));
  const rules = ruleFiles.map((f) => {
    const raw = safeRead(join(ctx.repoRoot, f));
    const { globs } = parseRuleFrontmatterPaths(raw);
    return { file: f, globs, lines: countLinesExcludingFrontmatter(raw), bytes: Buffer.byteLength(stripFrontmatter(raw)), alwaysOn: globs.length === 0 };
  });
  return { loadPaths, rules };
}

function rulesLoadingOn(rules, path) {
  return rules.filter((r) => r.alwaysOn || r.globs.some((g) => globToRegExp(g).test(path)));
}

function checkCoload(ctx) {
  const findings = [];
  const cfg = moduleConfig(ctx.house, 'docs');
  const maxLines = Number.isFinite(cfg.maxCoLoadLines) ? cfg.maxCoLoadLines : DEFAULT_MAX_COLOAD_LINES;
  const { loadPaths, rules } = coloadRules(ctx);

  // Every tracked path grouped by the exact set of rules that load on it; the
  // sum and the rule list are a function of that set, so they are stored once.
  const groups = new Map(); // rule-set key -> { sum, rules, paths }
  for (const path of loadPaths) {
    const matched = rulesLoadingOn(rules, path);
    if (matched.length === 0) continue;
    const key = matched.map((r) => r.file).sort().join('\n');
    let g = groups.get(key);
    if (!g) {
      g = { sum: matched.reduce((s, r) => s + r.lines, 0), bytes: matched.reduce((s, r) => s + r.bytes, 0), rules: matched.map((r) => ({ file: r.file, lines: r.lines, bytes: r.bytes })), paths: [] };
      groups.set(key, g);
    }
    g.paths.push(path);
  }
  let worst = null;
  for (const g of groups.values()) {
    g.paths.sort();
    if (!worst || g.sum > worst.sum) worst = { path: g.paths[0], sum: g.sum, rules: g.rules };
  }

  // #19: one finding per DISTINCT over-budget rule set, not just the single
  // worst path. Reporting only the worst meant lowering a ceiling was a
  // loop of fix-one-discover-the-next; reporting every path would repeat one
  // collision once per file. The example path is the first in sort order,
  // the count says how many share it. `worst` (and --json coloadWorst) keeps
  // its shape for callers that already read it.
  for (const g of [...groups.values()].filter((g) => g.sum > maxLines).sort((a, b) => b.sum - a.sum)) {
    findings.push(mk('coload', g.paths[0], null, 'coload', `co-load ${g.sum} lines > ${maxLines} on ${g.paths.length} path(s), e.g. ${g.paths[0]}, from: ${g.rules.map((r) => `${r.file} (${r.lines})`).join(', ')}. Narrow the colliding module's path slot in house.json, tighten this repo's own rule paths, or trim; raise maxCoLoadLines only with a deviations entry (kind "coload-ceiling", \`ceiling\` set to the new value), leaving room for the next release because a ceiling set to today's worst set fails the next sync as soon as a house rule in that set grows a line, and the adopter-preflight summary on a house-rules PR shows each adopter's worst set beside its ceiling`));
  }
  // #664: no outside source sets a co-load size, so the byte total is a growth
  // budget. `house render --apply` records the worst set's bytes in `ratchet`
  // under COLOAD_BYTES_KEY on every apply; this family only reads it. A run
  // over it fails unless a ratchetRaises entry covers the growth. A repo render
  // has run in (it has .house/lock.json) must carry a valid record, so deleting
  // the key cannot reset the budget.
  const worstSet = [...groups.values()].sort((a, b) => b.bytes - a.bytes || (a.paths[0] < b.paths[0] ? -1 : 1))[0] || null;
  const ratchet = isPlainObject(ctx.house.data?.ratchet) ? ctx.house.data.ratchet : {};
  const recorded = Number.isInteger(ratchet[COLOAD_BYTES_KEY]) && ratchet[COLOAD_BYTES_KEY] > 0 ? ratchet[COLOAD_BYTES_KEY] : null;
  const bytesFrom = worstSet ? `on ${worstSet.paths.length} path(s), e.g. ${worstSet.paths[0]}, from: ${worstSet.rules.map((r) => `${r.file} (${r.bytes})`).join(', ')}` : '';
  if (worstSet && worstSet.bytes > 0) {
    if (recorded === null) {
      if (existsSync(join(ctx.repoRoot, '.house', 'lock.json'))) findings.push(mk('coload', 'house.json', null, 'coload', `ratchet \`${COLOAD_BYTES_KEY}\` is missing or invalid (got ${JSON.stringify(ratchet[COLOAD_BYTES_KEY])}); it must be a positive integer, the worst co-load set's rule bytes. \`house render --apply\` writes it (live: ${worstSet.bytes} bytes ${bytesFrom})`));
    } else if (worstSet.bytes > recorded) {
      const ratchetRaises = Array.isArray(ctx.house.data?.ratchetRaises) ? ctx.house.data.ratchetRaises : [];
      const raise = ratchetRaises.find((r) => isPlainObject(r) && r.path === COLOAD_BYTES_KEY && r.from === recorded && Number.isInteger(r.to) && r.to >= worstSet.bytes && isNonEmptyString(r.why) && isDate(r.decided));
      if (!raise) findings.push(mk('coload', worstSet.paths[0], null, 'coload', `co-load ${worstSet.bytes} bytes > the recorded ${recorded} (ratchet \`${COLOAD_BYTES_KEY}\`) ${bytesFrom}. Trim, narrow the colliding module's path slot, or tighten this repo's own rule paths; raise the record only with a ratchetRaises entry (path "${COLOAD_BYTES_KEY}", from ${recorded}, an integer to of at least ${worstSet.bytes}, why, decided), and \`house render --apply\` then records the live total`));
    }
  }
  const bytesSet = worstSet && worstSet.bytes > 0
    ? { bytes: worstSet.bytes, recorded, path: worstSet.paths[0], paths: worstSet.paths.length, rules: worstSet.rules.map((r) => ({ file: r.file, bytes: r.bytes })) }
    : null;
  // #566: the sets themselves, for --coload-floor and --json. With a floor,
  // every set at or above it (so the second worst shows while the worst sits
  // at the ceiling); without one, the sets over the ceiling, as above.
  const floor = Number.isFinite(ctx.coloadFloor) ? ctx.coloadFloor : null;
  const sets = [...groups.values()]
    .filter((g) => (floor === null ? g.sum > maxLines : g.sum >= floor))
    .sort((a, b) => b.sum - a.sum || (a.paths[0] < b.paths[0] ? -1 : 1))
    .map((g) => ({ sum: g.sum, paths: g.paths.length, path: g.paths[0], rules: g.rules }));
  const info = [];
  if (ctx.rulesListLocked && loadPaths.includes(RULES_LIST)) {
    const raw = safeRead(join(ctx.repoRoot, RULES_LIST));
    info.push(mk('coload', RULES_LIST, null, 'rules-list', `${countLinesExcludingFrontmatter(raw)} lines, ${Buffer.byteLength(raw)} bytes, loads in every session beside each set; a generated list of rule headings, so it is not counted against maxCoLoadLines or ratchet \`${COLOAD_BYTES_KEY}\` ("rulesList": false in house.json turns it off)`));
  }
  return { findings, warnings: [], info, worst, sets, floor, bytesSet };
}

// #773: the rules that load on one repo-relative path, and their summed lines.
// A path outside the repo has no rules to name, so it is an error, not zero.
function coloadFor(ctx, arg) {
  // An absolute path goes through realpath on both sides, since the repo root
  // is a resolved path and a symlinked parent (/tmp for /private/tmp) would
  // otherwise read as outside the repo.
  const real = (p) => { try { return realpathSync(p); } catch { return p; } };
  const rel = isAbsolute(arg) ? relative(real(ctx.repoRoot), real(arg)) : normalize(arg);
  // A trailing slash names the same entry; a bare `.` is the repo root.
  const path = rel.split(sep).join('/').replace(/\/+$/, '') || '.';
  if (path === '..' || path.startsWith('../') || isAbsolute(rel)) return { error: `${arg} is outside the repo ${ctx.repoRoot}` };
  // The family matches files only, so a directory would read as zero lines.
  if (path === '.' || (existsSync(join(ctx.repoRoot, path)) && statSync(join(ctx.repoRoot, path)).isDirectory())) return { error: `${arg} is a directory; co-load is per file, so name a file in it` };
  const cfg = moduleConfig(ctx.house, 'docs');
  const ceiling = Number.isFinite(cfg.maxCoLoadLines) ? cfg.maxCoLoadLines : DEFAULT_MAX_COLOAD_LINES;
  const matched = rulesLoadingOn(coloadRules(ctx).rules, path);
  return { path, ceiling, sum: matched.reduce((s, r) => s + r.lines, 0), rules: matched.map((r) => ({ file: r.file, lines: r.lines, bytes: r.bytes })) };
}

// ── manifest ─────────────────────────────────────────────────────────────

const MANIFEST_TOP_KEYS = new Set(['version', 'defaultBranch', 'branchPolicy', 'protectedBranches', 'carveOuts', 'guard', 'targets', 'rulesList', 'modules', 'deviations', 'ratchet', 'ratchetRaises']);
// ADR 0015. Absent means ["claude-code"]; the package ships as a Claude Code
// plugin, so claude-code is required whenever the key is present.
const TARGETS = ['claude-code', 'codex', 'gemini'];
const DEVIATION_KINDS = new Set(['disabled-module', 'branch-policy', 'carve-out', 'unmanaged-file', 'coload-ceiling', 'declined-step', 'deferred-step', 'recommended-package', 'other']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// A real calendar date: the shape, and it survives a round trip through Date.
const isDate = (s) => typeof s === 'string' && DATE_RE.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.slice(0, 10) === s;

function readModuleDefaultsFrom(modulesDir) {
  const out = {};
  let entries;
  try { entries = readdirSync(modulesDir, { withFileTypes: true }); } catch { return out; }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const mp = join(modulesDir, ent.name, 'module.json');
    if (!existsSync(mp)) continue;
    try {
      const j = JSON.parse(readFileSync(mp, 'utf8'));
      // Keyed the way house.json, readModuleRuleCountsFrom, and the CLI key a
      // module: its module.json `name`, falling back to the directory. Keying
      // by directory alone let a module whose name differs from its directory
      // dodge the disabled-module deviation check.
      out[(typeof j.name === 'string' && j.name) || ent.name] = (j.default ?? 'on') === 'on';
    } catch { /* malformed module.json: skip this one module */ }
  }
  return out;
}

// {moduleName -> number of rule files it declares}, keyed by the module.json
// `name` (falling back to the directory), from the same source dir the
// defaults come from. Used to tell "this enabled module SHOULD have vendored
// a rule" from "this module legitimately ships no rule".
function readModuleRuleCountsFrom(modulesDir) {
  const out = {};
  let entries;
  try { entries = readdirSync(modulesDir, { withFileTypes: true }); } catch { return out; }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const mp = join(modulesDir, ent.name, 'module.json');
    if (!existsSync(mp)) continue;
    try {
      const j = JSON.parse(readFileSync(mp, 'utf8'));
      const name = (typeof j.name === 'string' && j.name) || ent.name;
      out[name] = Array.isArray(j.rules) ? j.rules.length : 0;
    } catch { /* malformed module.json: skip this one module */ }
  }
  return out;
}
// Package-wide module facts (#258). Verdicts about a module's default, its
// rule count and its default paths come from MODULE_FACTS, which is part of
// this file, so they reach an adopter's CI with the checker and a hand edit to
// .house/lock.json (whose `modules` record render still writes, for readers
// but not for verdicts) changes none of them. Editing MODULE_FACTS is editing the
// gate's own code: the tamper family hashes .house/check.mjs. What it cannot
// know is per repo: house.json decides which modules are on and what their
// slots hold.
// BEGIN MODULE_FACTS (generated by scripts/gen-module-facts.mjs; do not edit)
const MODULE_FACTS = {
  "claude-code": {"default":"on","rules":[{"file":"claude-code.md","paths":["$claudeGlobs","$claudeWorkflowGlobs"]},{"file":"claude-code-hooks.md","paths":["$claudeHookGlobs"]},{"file":"claude-code-sessions.md","paths":["$claudeGlobs","$claudeWorkflowGlobs"]}],"slots":{"claudeWorkflowGlobs":[],"claudeGlobs":[".claude/**",".agents/skills/**","CLAUDE.md","AGENTS.md"],"claudeHookGlobs":[".claude/settings*.json",".claude/hooks/**"]}},
  "data-pipelines": {"default":"detect","rules":[{"file":"data-pipelines.md","paths":["$pipelineGlobs"]}],"slots":{"pipelineGlobs":[]}},
  "database": {"default":"detect","rules":[{"file":"database.md","paths":["$dbGlobs"]}],"slots":{"dbGlobs":["db/**","migrations/**","src/lib/db/**","scripts/db-*"]}},
  "deployment": {"default":"detect","rules":[{"file":"deployment.md","paths":["$deployGlobs"]}],"slots":{"deployGlobs":[]}},
  "docs": {"default":"on","rules":[{"file":"docs.md","paths":["$docFiles"]}],"slots":{"roots":[],"excludeFiles":[],"archiveDirs":[],"scanArchive":[],"haystackDirs":[],"extraPathRoots":[],"packageRoots":[],"buildArtifactPrefixes":[],"classPrefixes":[],"componentSuffixes":[],"componentAllowlist":[],"bareScriptAllowlist":[],"lengthLimits":[],"maxCoLoadLines":[],"docFiles":["CLAUDE.md","AGENTS.md","README.md","CHANGELOG.md",".claude/rules/**",".claude/skills/**",".agents/skills/**",".claude/commands/**","docs/**"],"emDash":[]}},
  "engineering": {"default":"on","rules":[{"file":"engineering.md","paths":["$codeRoots","$codeGlobs","$gateGlobs"]}],"slots":{"codeGlobs":[],"gateGlobs":[],"codeRoots":["scripts/**","src/**","lib/**"]}},
  "evals": {"default":"detect","rules":[{"file":"evals.md","paths":["$evalRoots","$evalGlobs"]}],"slots":{"evalGlobs":[],"evalRoots":["evals/**","eval/**"]}},
  "github": {"default":"on","rules":[{"file":"github.md","paths":["$githubGlobs","$secretGlobs"]}],"slots":{"actionsBudgetMinutes":[],"secretGlobs":[],"githubGlobs":[".github/**",".githooks/**",".env.example"],"worktreeKillProcesses":["node","npm"],"worktreeRebuildableFolders":[],"cloudArming":[]}},
  "llm-output": {"default":"detect","rules":[{"file":"llm-output.md","paths":["$llmGlobs"]}],"slots":{"llmGlobs":[]}},
  "retrieval": {"default":"off","rules":[{"file":"retrieval.md","paths":["$retrievalRoots","$retrievalGlobs"]}],"slots":{"retrievalGlobs":[],"retrievalRoots":["retrieval/**","rag/**","corpus/**","evals/**","eval/**"]}},
  "security": {"default":"off","rules":[{"file":"security.md","paths":["$securityAgentRoots","$securityGlobs"]},{"file":"security-server.md","paths":["$securityRoots","$securityGlobs"]}],"slots":{"securityGlobs":[],"securityRoots":["src/**","lib/**","scripts/**"],"securityAgentRoots":[".claude/settings.json",".claude/hooks/**",".mcp.json","package.json",".github/workflows/**"]}},
  "testing": {"default":"on","rules":[{"file":"testing.md","paths":["$testRoots","$testGlobs","$gateGlobs"]}],"slots":{"testGlobs":[],"gateGlobs":[],"testRoots":["**/tests/**","**/test/**","**/*.test.*","**/*.spec.*"]}},
};
// END MODULE_FACTS
function readModuleRecordsFrom(modulesDir) {
  const defaults = readModuleDefaultsFrom(modulesDir);
  const rules = readModuleRuleCountsFrom(modulesDir);
  const out = {};
  for (const name of Object.keys(defaults)) out[name] = { on: defaults[name], rules: rules[name] ?? 0 };
  return out;
}
function moduleSourceDir(ctx) {
  const record = resolveHousePluginRecord(readInstalledPlugins());
  if (record && record.installPath && existsSync(join(record.installPath, 'modules'))) return join(record.installPath, 'modules');
  const local = join(ctx.repoRoot, 'plugins', 'house', 'modules');
  return existsSync(local) ? local : null;
}
// Modules whose installed (or local) source disagrees with MODULE_FACTS on
// default or rule count: a local warning only, since the verdict follows the
// facts either way.
function moduleFactsMismatches(ctx) {
  const dir = moduleSourceDir(ctx);
  if (!dir) return [];
  const source = readModuleRecordsFrom(dir);
  return Object.keys(MODULE_FACTS).filter((n) => source[n] && (source[n].on !== (MODULE_FACTS[n].default === 'on') || source[n].rules !== MODULE_FACTS[n].rules.length));
}
// A module's rule paths as render expands them: each `$slot` entry replaced by
// the house.json value over the slot's declared default, literals kept, first
// mention winning. One list per rule file, keyed by its file name.
function expandFactPaths(paths, slots, cfg) {
  const out = [];
  for (const entry of paths) {
    const slot = entry.slice(1);
    const set = isPlainObject(cfg) && Object.prototype.hasOwnProperty.call(cfg, slot);
    const vals = entry.startsWith('$') ? (set ? (Array.isArray(cfg[slot]) ? cfg[slot] : []) : (slots[slot] || [])) : [entry];
    for (const v of vals) if (typeof v === 'string' && v && !out.includes(v)) out.push(v);
  }
  return out;
}
// {moduleName -> detectPaths} for each detect-default module that names its
// own signal in module.json, from the same source dir as the defaults.
function readModuleDetectPathsFrom(modulesDir) {
  const out = {};
  let entries;
  try { entries = readdirSync(modulesDir, { withFileTypes: true }); } catch { return out; }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const mp = join(modulesDir, ent.name, 'module.json');
    if (!existsSync(mp)) continue;
    try {
      const j = JSON.parse(readFileSync(mp, 'utf8'));
      const paths = Array.isArray(j.detectPaths) ? j.detectPaths.filter((p) => typeof p === 'string' && p) : [];
      if (j.default === 'detect' && paths.length) out[(typeof j.name === 'string' && j.name) || ent.name] = paths;
    } catch { /* malformed module.json: skip this one module */ }
  }
  return out;
}
// #126: render also writes the list into .house/lock.json as detectPaths, the
// one source an adopter's CI has (no installed plugin, no modules tree). A
// reachable plugin source wins per module, since it may know a module newer
// than the last render; the lock fills in the rest.
// The lock's detectPaths map is advisory: a hand edit is trusted and tamper
// checking does not see it. An entry that is absolute or resolves outside the
// repo root is dropped here and named in `refused`, never probed.
function readLockDetectPaths(repoRoot, refused = []) {
  const p = join(repoRoot, '.house', 'lock.json');
  if (!existsSync(p) || specialFileKind(p)) return null;
  let j;
  try { j = JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
  if (!isPlainObject(j) || !isPlainObject(j.detectPaths)) return null;
  const out = {};
  for (const [name, paths] of Object.entries(j.detectPaths)) {
    const list = Array.isArray(paths) ? paths.filter((x) => typeof x === 'string' && x) : [];
    const kept = list.filter((x) => {
      const reason = unsafeLockPathReason(repoRoot, x, { rootOk: true });
      if (reason) refused.push({ label: `${name}: ${x}`, reason });
      return !reason;
    });
    if (kept.length) out[name] = kept;
  }
  return out;
}
function resolveModuleDetectPaths(ctx, refused = []) {
  const locked = readLockDetectPaths(ctx.repoRoot, refused);
  let source = null;
  const record = resolveHousePluginRecord(readInstalledPlugins());
  const local = join(ctx.repoRoot, 'plugins', 'house', 'modules');
  if (record && record.installPath && existsSync(join(record.installPath, 'modules'))) {
    source = readModuleDetectPathsFrom(join(record.installPath, 'modules'));
  } else if (existsSync(local)) source = readModuleDetectPathsFrom(local);
  if (!locked && !source) return null;
  return { ...(locked || {}), ...(source || {}) };
}
// Same contract as the CLI's detectPathHit: a trailing slash means a
// directory, anything else a regular file.
function detectPathHit(repoRoot, p) {
  const dir = p.endsWith('/');
  try {
    const st = statSync(join(repoRoot, dir ? p.slice(0, -1) : p));
    return dir ? st.isDirectory() : st.isFile();
  } catch { return false; }
}

const JS_EXPORT_EXTS = new Set(['.mjs', '.js', '.cjs', '.ts']);
function exportedNames(text) {
  const names = new Set();
  const add = (re, fn) => { for (const m of text.matchAll(re)) fn(m); };
  add(/\bexport\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g, (m) => names.add(m[1]));
  add(/\bexport\s+(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/g, (m) => names.add(m[1]));
  add(/\bexport\s*\{([^}]*)\}/g, (m) => {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (name) names.add(name);
    }
  });
  if (/\bexport\s+default\b/.test(text)) names.add('default');
  add(/\b(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g, (m) => names.add(m[1]));
  return names;
}

// A vendored script counts as referenced when its repo path appears in a
// tracked file the house did not write (package.json, a workflow, a doc), or
// its basename appears in another vendored script (an import). Rule files and
// the lock name every vendored path, so they never count as a reference.
function unreferencedVendoredScripts(ctx, lockEntries) {
  const warnings = [];
  const vendored = lockEntries.filter((e) => isPlainObject(e) && typeof e.path === 'string').map((e) => e.path);
  const managedPaths = new Set(vendored);
  const scripts = vendored.filter((p) => p.startsWith('scripts/house/') && ctx.allTracked.includes(p));
  if (!scripts.length) return warnings;
  const readers = ctx.allTracked.filter((f) => f !== '.house/lock.json' && !BINARY_EXTS.has(extOf(f)) && !MEDIA_EXTS.has(extOf(f)));
  const texts = new Map();
  const textOf = (f) => {
    if (!texts.has(f)) texts.set(f, safeRead(join(ctx.repoRoot, f)));
    return texts.get(f);
  };
  for (const script of scripts) {
    // No twin, no warning: an unwired vendored script alone is the adopter's
    // module choice, and warning on it would be permanent noise.
    // A JavaScript twin must also share an exported name: a same-named file
    // with different exports is a different program.
    const jsScript = JS_EXPORT_EXTS.has(extOf(script));
    const scriptExports = jsScript ? exportedNames(textOf(script)) : null;
    const twins = ctx.allTracked.filter((f) => !f.startsWith('scripts/house/') && basename(f) === basename(script)
      && (!jsScript || [...exportedNames(textOf(f))].some((n) => scriptExports.has(n))));
    if (!twins.length) continue;
    const referenced = readers.some((f) => f !== script && !managedPaths.has(f) && textOf(f).includes(script))
      || scripts.some((f) => f !== script && textOf(f).includes(basename(script)));
    if (referenced) continue;
    warnings.push(mk('manifest', script, null, 'unreferenced script', `vendored script is referenced by no package.json script, workflow, or other tracked file, so nothing runs it, while a tracked file with the same name sits at ${twins.join(', ')}; if that is the copy this repo runs, it will drift from the house one. Wire the house copy in, or delete it and drop the module that vendors it.`));
  }
  return warnings;
}

function checkManifest(ctx) {
  const findings = [];
  const warnings = [];
  const d = ctx.house.data;
  if (!isPlainObject(d)) {
    findings.push(mk('manifest', 'house.json', null, 'manifest', 'house.json must be a JSON object'));
    return { findings, warnings };
  }

  for (const key of Object.keys(d)) {
    if (!MANIFEST_TOP_KEYS.has(key)) findings.push(mk('manifest', 'house.json', null, 'manifest', `unknown top-level key \`${key}\` (not in the schema)`));
  }
  for (const req of ['version', 'defaultBranch', 'branchPolicy', 'modules']) {
    if (!(req in d)) findings.push(mk('manifest', 'house.json', null, 'manifest', `missing required key \`${req}\``));
  }
  if ('version' in d && !SEMVER_RE.test(d.version)) findings.push(mk('manifest', 'house.json', null, 'manifest', '`version` must match x.y.z'));
  if ('defaultBranch' in d && !isNonEmptyString(d.defaultBranch)) findings.push(mk('manifest', 'house.json', null, 'manifest', '`defaultBranch` must be a non-empty string'));
  if ('branchPolicy' in d && !['pr', 'direct'].includes(d.branchPolicy)) findings.push(mk('manifest', 'house.json', null, 'manifest', '`branchPolicy` must be "pr" or "direct"'));
  if ('protectedBranches' in d && !isArrayOfNonEmptyStrings(d.protectedBranches)) findings.push(mk('manifest', 'house.json', null, 'manifest', '`protectedBranches` must be an array of non-empty strings'));
  if ('carveOuts' in d && !isArrayOfNonEmptyStrings(d.carveOuts)) findings.push(mk('manifest', 'house.json', null, 'manifest', '`carveOuts` must be an array of non-empty strings'));
  // ADR 0021: render reads anything but false as on, so a typo would leave the list on unnoticed.
  if ('rulesList' in d && typeof d.rulesList !== 'boolean') findings.push(mk('manifest', 'house.json', null, 'manifest', `\`rulesList\` must be true or false (got ${JSON.stringify(d.rulesList)}); render writes ${RULES_LIST} unless it is false`));

  if ('modules' in d) {
    if (!isPlainObject(d.modules)) {
      findings.push(mk('manifest', 'house.json', null, 'manifest', '`modules` must be an object'));
    } else {
      for (const [name, entry] of Object.entries(d.modules)) {
        if (!isPlainObject(entry)) { findings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` must be an object`)); continue; }
        if (!('enabled' in entry)) findings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` missing required \`enabled\``));
        else if (typeof entry.enabled !== 'boolean') findings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\`.enabled must be boolean`));
        for (const k of Object.keys(entry)) {
          if (k !== 'enabled' && k !== 'config' && k !== 'confirmed') findings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` has unknown key \`${k}\``));
        }
        if ('config' in entry && !isPlainObject(entry.config)) findings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\`.config must be an object`));
        // #135: { "<step-id>": "YYYY-MM-DD" }, written by `house confirm`. Shape
        // only: an adopter's CI has no module.json to know the declared steps,
        // so `house confirm` and `house doctor` own the id check.
        if ('confirmed' in entry) {
          if (!isPlainObject(entry.confirmed)) findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.${name}.confirmed must be an object of step id to date (YYYY-MM-DD); \`house confirm ${name} <step-id>\` writes it`));
          else for (const [id, date] of Object.entries(entry.confirmed)) {
            if (!isDate(date)) findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.${name}.confirmed[${JSON.stringify(id)}] must be a date (YYYY-MM-DD), got ${JSON.stringify(date)}`));
          }
        }
      }
    }
  }

  const deviations = Array.isArray(d.deviations) ? d.deviations : [];
  if ('deviations' in d && !Array.isArray(d.deviations)) {
    findings.push(mk('manifest', 'house.json', null, 'manifest', '`deviations` must be an array'));
  } else {
    deviations.forEach((dev, i) => {
      if (!isPlainObject(dev)) { findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}] must be an object`)); return; }
      for (const req of ['kind', 'what', 'why', 'decided']) {
        if (!(req in dev)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}] missing \`${req}\``));
      }
      if ('kind' in dev && !DEVIATION_KINDS.has(dev.kind)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}].kind \`${dev.kind}\` is not a valid kind`));
      if ('what' in dev && !isNonEmptyString(dev.what)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}].what must be a non-empty string`));
      if ('why' in dev && !isNonEmptyString(dev.why)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}].why must be a non-empty string`));
      if ('decided' in dev && !isDate(dev.decided)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}].decided must be YYYY-MM-DD`));
      // #247: an at-adoption step decided against, written by `house decline`;
      // #448: one planned for later, written by `house defer`, which adds the
      // `until` date. Shape only, as for `confirmed`: the declared step ids live
      // in the plugin's module.json, so the CLI and `house doctor` own that check.
      if (dev.kind === 'declined-step' || dev.kind === 'deferred-step') {
        const writer = dev.kind === 'declined-step' ? 'house decline <module> <step-id> --why "..."' : 'house defer <module> <step-id> --why "..." --until YYYY-MM-DD';
        if (!isNonEmptyString(dev.module)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}] (${dev.kind}) must name a \`module\`; \`${writer}\` writes it`));
        else if (isPlainObject(d.modules) && !(dev.module in d.modules)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}] (${dev.kind}) names module \`${dev.module}\`, which is not in house.json modules`));
        if (!isNonEmptyString(dev.step)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}] (${dev.kind}) must name a \`step\` (the at-adoption step id)`));
        else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(dev.step)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}].step must be a step id (kebab-case), got ${JSON.stringify(dev.step)}`));
      }
      if (dev.kind === 'deferred-step' && !isDate(dev.until)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}] (deferred-step) must carry \`until\`, a YYYY-MM-DD date after which the step is not confirmed again; \`house defer ... --until\` writes it`));
      // #711: a reason to differ from the recommended-packages catalogue. Shape
      // only: `house doctor` matches it on kind, entry and root, and the checker
      // never reads the catalogue, so no adopter gains a finding from it.
      if (dev.kind === 'recommended-package') {
        for (const key of ['entry', 'root']) {
          if (!isNonEmptyString(dev[key])) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}] (recommended-package) must name ${key === 'entry' ? 'an' : 'a'} \`${key}\`${key === 'entry' ? ' (the catalogue entry id, for example test-runner)' : ' (the package root it covers, . for the repo root)'}`));
        }
      }
      if (dev.kind === 'coload-ceiling' && !(Number.isInteger(dev.ceiling) && dev.ceiling > 0)) findings.push(mk('manifest', 'house.json', null, 'manifest', `deviations[${i}] (coload-ceiling) must carry an integer \`ceiling\` equal to modules.docs.config.maxCoLoadLines; prose in \`what\` is not parsed`));
    });
  }

  if ('ratchet' in d) {
    if (!isPlainObject(d.ratchet)) {
      findings.push(mk('manifest', 'house.json', null, 'manifest', '`ratchet` must be an object'));
    } else {
      for (const [k, v] of Object.entries(d.ratchet)) {
        if (!(Number.isInteger(v) && v >= 1)) findings.push(mk('manifest', 'house.json', null, 'manifest', `ratchet[\`${k}\`] must be a positive integer`));
      }
    }
  }

  if ('ratchetRaises' in d) {
    if (!Array.isArray(d.ratchetRaises)) {
      findings.push(mk('manifest', 'house.json', null, 'manifest', '`ratchetRaises` must be an array'));
    } else {
      d.ratchetRaises.forEach((r, i) => {
        if (!isPlainObject(r)) { findings.push(mk('manifest', 'house.json', null, 'manifest', `ratchetRaises[${i}] must be an object`)); return; }
        for (const req of ['path', 'from', 'to', 'why', 'decided']) {
          if (!(req in r)) findings.push(mk('manifest', 'house.json', null, 'manifest', `ratchetRaises[${i}] missing \`${req}\``));
        }
        if ('why' in r && !isNonEmptyString(r.why)) findings.push(mk('manifest', 'house.json', null, 'manifest', `ratchetRaises[${i}].why must be non-empty`));
        if ('decided' in r && !isDate(r.decided)) findings.push(mk('manifest', 'house.json', null, 'manifest', `ratchetRaises[${i}].decided must be YYYY-MM-DD`));
      });
    }
  }

  // ADR 0009: a plugin-guarded repo records the choice instead of re-vendoring
  // the hook the plugin exists to retire. Validated whenever the key is
  // present, whatever branchPolicy says. Only a fully well-formed record
  // clears the guard family's warning (see guardRecord), so each defect
  // here is a finding rather than a silent drop.
  if ('guard' in d) {
    const g = d.guard;
    if (!isPlainObject(g)) {
      findings.push(mk('manifest', 'house.json', null, 'manifest', '`guard` must be an object like {"by": "plugin", "decided": "YYYY-MM-DD", "why": "..."}'));
    } else {
      if (!GUARD_BY.includes(g.by)) findings.push(mk('manifest', 'house.json', null, 'manifest', '`guard.by` must be "plugin", "floor" or "remote"'));
      if (!isDate(g.decided)) findings.push(mk('manifest', 'house.json', null, 'manifest', '`guard.decided` must be YYYY-MM-DD'));
      if (!isNonEmptyString(g.why)) findings.push(mk('manifest', 'house.json', null, 'manifest', '`guard.why` must be a non-empty string'));
      for (const k of Object.keys(g)) {
        if (!['by', 'decided', 'why'].includes(k)) findings.push(mk('manifest', 'house.json', null, 'manifest', `\`guard\` has unknown key \`${k}\``));
      }
    }
  }

  if ('targets' in d) {
    if (!Array.isArray(d.targets)) {
      findings.push(mk('manifest', 'house.json', null, 'manifest', `\`targets\` must be an array drawn from ${JSON.stringify(TARGETS)}, like ["claude-code", "codex"]`));
    } else {
      const seen = new Set();
      for (const t of d.targets) {
        if (!TARGETS.includes(t)) findings.push(mk('manifest', 'house.json', null, 'manifest', `\`targets\` entry \`${typeof t === 'string' ? t : JSON.stringify(t)}\` is not one of ${JSON.stringify(TARGETS)}`));
        else if (seen.has(t)) findings.push(mk('manifest', 'house.json', null, 'manifest', `\`targets\` lists \`${t}\` more than once`));
        seen.add(t);
      }
      if (!d.targets.includes('claude-code')) findings.push(mk('manifest', 'house.json', null, 'manifest', '`targets` must include "claude-code": the package is delivered as a Claude Code plugin, and the other targets read what it renders'));
    }
  }

  // ADR 0009 object forms in modules.docs.config: validated here so a
  // malformed entry reports loudly while the drift family drops it and keeps
  // scanning (a broken entry must not turn off a scan).
  const docsCfg = moduleConfig(ctx.house, 'docs');
  arr(docsCfg.bareScriptAllowlist).forEach((e, i) => {
    if (isNonEmptyString(e)) return;
    if (isPlainObject(e) && isNonEmptyString(e.token) && isNonEmptyString(e.why)
        && Object.keys(e).every((k) => ['token', 'kind', 'why'].includes(k))) return;
    findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.bareScriptAllowlist[${i}] must be a non-empty string or {"token", "why"} (optional "kind") with non-empty values and no other keys`));
  });
  for (const slot of ['excludeFiles', 'archiveDirs']) {
    arr(docsCfg[slot]).forEach((e, i) => {
      if (isNonEmptyString(e)) return;
      if (isPlainObject(e) && isNonEmptyString(e.path) && isNonEmptyString(e.why)
          && Object.keys(e).every((k) => ['path', 'why'].includes(k))) return;
      findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.${slot}[${i}] must be a non-empty string or {"path", "why"} with non-empty values and no other keys`));
    });
  }
  arr(docsCfg.packageRoots).forEach((e, i) => {
    const dir = isNonEmptyString(e) ? e.trim()
      : (isPlainObject(e) && isNonEmptyString(e.dir) && Object.keys(e).every((k) => k === 'dir') ? e.dir.trim() : null);
    if (dir === null) {
      findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.packageRoots[${i}] must be a non-empty string or {"dir": "..."}`));
      return;
    }
    const clean = dir.replace(/\/+$/, '');
    if (!isInsideRoot(ctx.repoRoot, clean)) {
      findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.packageRoots[${i}] \`${dir}\` escapes the repo root`));
    } else if (!ctx.allTracked.some((f) => f.startsWith(`${clean}/`))) {
      // A warning, not a finding: unlike `roots` (a coverage assertion), a
      // package root is a resolution hint, and a stale one only fails to help.
      warnings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.packageRoots[${i}] \`${dir}\` matches no tracked files; drop the entry or fix the path`));
    }
  });

  // The em-dash slot. Each defect is its own finding naming the fallback the
  // shape family will use, the way maxCoLoadLines does, because a slot that
  // quietly reverts to the default set is a scan the operator thinks they
  // configured and did not.
  if (docsCfg.emDash !== undefined) {
    const em = docsCfg.emDash;
    if (!isPlainObject(em)) {
      findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.emDash must be an object like {"mode": "public", "paths": [...], "exclude": [...]} (got ${JSON.stringify(em)}); the shape family uses the default ${JSON.stringify(EM_DASH_DEFAULT)} until it is`));
    } else {
      if (em.mode !== undefined && !EM_DASH_MODES.has(em.mode)) {
        findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.emDash.mode must be "public", "all", or "off" (got ${JSON.stringify(em.mode)}); the shape family uses "${EM_DASH_DEFAULT.mode}" until it is`));
      }
      for (const slot of ['paths', 'exclude']) {
        if (em[slot] === undefined) continue;
        const ok = Array.isArray(em[slot]) && em[slot].every((e) => isNonEmptyString(e)
          || (isPlainObject(e) && isNonEmptyString(e.path) && isNonEmptyString(e.why)
              && Object.keys(e).every((k) => ['path', 'why'].includes(k))));
        if (!ok) {
          findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.emDash.${slot} must be an array of non-empty glob strings or {"path", "why"} objects with non-empty values and no other keys; the shape family uses the default ${JSON.stringify(EM_DASH_DEFAULT[slot])} until it is`));
        }
      }
      if (em.detect !== undefined && typeof em.detect !== 'boolean') {
        findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.emDash.detect must be true or false (got ${JSON.stringify(em.detect)}); the shape family uses ${EM_DASH_DEFAULT.detect} until it is`));
      }
      for (const k of Object.keys(em)) {
        if (!['mode', 'paths', 'exclude', 'detect'].includes(k)) findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.emDash has unknown key \`${k}\` (expected "mode", "paths", "exclude", "detect")`));
      }
    }
  }

  if (d.branchPolicy === 'direct' && !deviations.some((x) => isPlainObject(x) && x.kind === 'branch-policy')) {
    findings.push(mk('manifest', 'house.json', null, 'manifest', 'branchPolicy "direct" requires a deviations entry with kind "branch-policy"'));
  }
  for (const co of arr(d.carveOuts)) {
    const covered = deviations.some((x) => isPlainObject(x) && x.kind === 'carve-out' && typeof x.what === 'string' && x.what.includes(co));
    if (!covered) findings.push(mk('manifest', 'house.json', null, 'manifest', `carveOut \`${co}\` requires a deviations entry (kind "carve-out", \`what\` mentioning it)`));
  }
  // #19: raising the co-load ceiling loosens a gate the way a carve-out does,
  // and it is verifiable from house.json alone (the default is this checker's
  // own constant), so an unrecorded raise is a finding, not a warning. The
  // entry carries the CURRENT value as an integer `ceiling`, compared exactly
  // (never grepped out of prose), so a later silent bump invalidates the old
  // entry the way ratchetRaises.to pins a limit. A ceiling that is not a
  // positive integer is its own finding: the coload family would silently
  // fall back to the default and the operator would never learn why.
  const coloadMax = moduleConfig(ctx.house, 'docs').maxCoLoadLines;
  if (coloadMax !== undefined && !(Number.isInteger(coloadMax) && coloadMax > 0)) {
    findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.maxCoLoadLines must be a positive integer (got ${JSON.stringify(coloadMax)}); the coload family enforces the default ${DEFAULT_MAX_COLOAD_LINES} until it is`));
  } else if (Number.isInteger(coloadMax) && coloadMax > DEFAULT_MAX_COLOAD_LINES) {
    const covered = deviations.some((x) => isPlainObject(x) && x.kind === 'coload-ceiling' && x.ceiling === coloadMax);
    if (!covered) findings.push(mk('manifest', 'house.json', null, 'manifest', `modules.docs.config.maxCoLoadLines is ${coloadMax}, above the default ${DEFAULT_MAX_COLOAD_LINES}, with no deviations entry (kind "coload-ceiling", \`ceiling\` ${coloadMax}); narrow the colliding module's path slot, tighten this repo's own rule paths, or trim first, and record the raise if it must stay`));
  }
  // Default, rule count and default paths come from MODULE_FACTS (see
  // moduleFactsMismatches), never from the lock, so these verdicts are the
  // same in CI, locally, and under any edit to .house/lock.json.
  const factsFor = (name) => (Object.prototype.hasOwnProperty.call(MODULE_FACTS, name) ? MODULE_FACTS[name] : null);
  const unknownModule = (name) => mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` is in house.json, but this checker's module list ships no module \`${name}\` (retired, misspelled, or newer than this checker), so nothing loads or checks it; if your installed plugin ships it, run \`house render --apply\` and commit the result, otherwise remove the key or correct its name`);
  for (const name of moduleFactsMismatches(ctx)) {
    warnings.push(mk('manifest', '.house/check.mjs', null, 'manifest', `the installed house plugin differs from this checker's module list for module \`${name}\` (another version vendored this checker), so this run's verdicts follow the checker, as CI's do; run \`house render --apply\` to bring it up to the installed plugin`));
  }
  if (isPlainObject(d.modules)) {
    for (const [name, entry] of Object.entries(d.modules)) {
      if (!isPlainObject(entry) || entry.enabled !== false) continue;
      const facts = factsFor(name);
      if (!facts) { findings.push(unknownModule(name)); continue; }
      if (facts.default === 'on') {
        const covered = deviations.some((x) => isPlainObject(x) && x.kind === 'disabled-module' && x.module === name);
        if (!covered) findings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` is default-on but disabled with no deviations entry (kind "disabled-module", module "${name}")`));
      }
    }
  }

  // #123: a manifest written before a detect module shipped has no key for
  // it, which render reads as off, so a sync drops that module's rules with
  // nothing said. The missing key stays off; warn when the module's own
  // detectPaths (module.json, the field init probes, also carried in the
  // lock) match this repo.
  const refusedDetect = [];
  const detectPaths = resolveModuleDetectPaths(ctx, refusedDetect);
  for (const r of refusedDetect) findings.push(mk('tamper', '.house/lock.json', null, 'lock', `lock detectPaths entry \`${r.label}\` ${r.reason}; refusing to probe it`));
  if (detectPaths && isPlainObject(d.modules)) {
    for (const [name, paths] of Object.entries(detectPaths)) {
      if (Object.prototype.hasOwnProperty.call(d.modules, name)) continue;
      const hit = paths.find((p) => detectPathHit(ctx.repoRoot, p));
      if (hit) warnings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` is not in house.json, but ${hit} exists here, so its rules never load: add "${name}": {"enabled": true} under modules (or "enabled": false to keep it off), then re-render`));
    }
  }

  // #461: render embeds each enabled module's house.json config in the lock, so
  // a config slot edited by hand and not rendered leaves the lock stale, and the
  // next sync's render mixes that change into a version bump. A warning, not a
  // finding: #258 moved every verdict off the lock's modules record, which a
  // hand edit can rewrite, so this reads the record only to advise. A stale
  // path set is still a finding above, judged from house.json and the
  // hash-verified rule files. A record with no config (written before render
  // embedded it, or while the module was off) is skipped. A slot the record
  // names in pathSlots is compared as a set, as render treats its order.
  const lockModules = readLockModules(ctx.repoRoot);
  if (lockModules && isPlainObject(d.modules)) {
    for (const [name, entry] of Object.entries(d.modules)) {
      const rec = lockModules[name];
      if (!isPlainObject(entry) || entry.enabled !== true || !isPlainObject(rec) || !isPlainObject(rec.config)) continue;
      const have = isPlainObject(entry.config) ? entry.config : {};
      const pathSlots = new Set(Array.isArray(rec.pathSlots) ? rec.pathSlots : []);
      const canon = (slot, v) => canonJson(pathSlots.has(slot) && Array.isArray(v) ? v.map(canonJson).sort() : v);
      const differs = [...new Set([...Object.keys(have), ...Object.keys(rec.config)])].filter((k) => canon(k, have[k]) !== canon(k, rec.config[k]));
      if (differs.length) warnings.push(mk('manifest', 'house.json', null, 'manifest', `modules.${name}.config differs from what the last render recorded in .house/lock.json (${differs.join(', ')}), so the lock is stale and the next sync's render will rewrite it; run \`house render --apply\` and commit the result`));
    }
  }

  // F4: an enabled module that declares a rule but vendored zero rules loads
  // nowhere, which is indistinguishable from a rule that does nothing. Once
  // the repo has a lock (render has run), require every enabled rule-bearing
  // module to have at least one lock entry. Before the first render (no lock)
  // this is silent, since there is nothing to have vendored yet.
  // #245: a module whose paths are all its own defaults, none matching a
  // tracked file yet (testing's **/tests/** and **/*.test.* in a new repo), is a warning until
  // one does: render vendors it then, so a fresh repo starts from a clean
  // gate. Paths house.json wrote that match nothing stay a finding, since
  // that is a mistake rather than a repo not there yet, as render's own
  // dropped-glob warning already treats it (#25). The paths are MODULE_FACTS'
  // rule paths expanded with house.json's slot values, as render expands them
  // (#258: never read from the lock). For a module that did vendor, the same
  // expansion is compared with the `paths:` of its vendored rule files, whose
  // hashes tamper verifies: a vendored glob the current paths no longer yield,
  // or a current glob that matches a file but is not vendored (a slot edited or
  // deleted, a directory added), means the last render is stale. A module counts
  // as vendored through its rule files' lock paths, not the entries' unverified
  // `module` label.
  const lockEntries = readLockEntries(ctx.repoRoot);
  if (lockEntries && isPlainObject(d.modules)) {
    // Keyed by path only: an entry's `module` label is unverified, so a module
    // counts as vendored through the rule files MODULE_FACTS names for it.
    const lockedRules = new Map();
    for (const e of lockEntries) if (isPlainObject(e) && typeof e.path === 'string') lockedRules.set(e.path, e);
    const vendoredGlobs = (file) => {
      const rel = `.claude/rules/house/${file}`;
      const e = lockedRules.get(rel);
      if (!e || typeof e.bodySha256 !== 'string' || unsafeLockPathReason(ctx.repoRoot, rel)) return null;
      const abs = join(ctx.repoRoot, rel);
      if (!existsSync(abs) || specialFileKind(abs)) return null;
      let raw;
      try { raw = readFileSync(abs, 'utf8'); } catch { return null; }
      // A hand-edited file is tamper's finding; its frontmatter is not evidence.
      if (sha256Hex(managedBody(raw)) !== e.bodySha256) return null;
      return parseRuleFrontmatterPaths(raw).globs;
    };
    const matchesTracked = (g) => ctx.allTracked.some((f) => globToRegExp(g).test(f));
    for (const [name, entry] of Object.entries(d.modules)) {
      if (!isPlainObject(entry) || entry.enabled !== true) continue;
      const facts = factsFor(name);
      if (!facts) { findings.push(unknownModule(name)); continue; }
      const houseCfg = isPlainObject(entry.config) ? entry.config : {};
      const houseValues = new Set(Object.values(houseCfg).filter(Array.isArray).flat());
      const perRule = facts.rules.map((r) => ({ file: r.file, globs: expandFactPaths(r.paths, facts.slots, houseCfg) }));
      if (perRule.some((r) => lockedRules.has(`.claude/rules/house/${r.file}`))) {
        const stale = perRule.some((r) => {
          const have = vendoredGlobs(r.file);
          if (have === null && lockedRules.has(`.claude/rules/house/${r.file}`)) return false;
          return (have || []).some((g) => !r.globs.includes(g))
            || r.globs.some((g) => !(have || []).includes(g) && matchesTracked(g));
        });
        if (stale) findings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` is enabled, but its current paths match files that its vendored rules do not cover (house.json changed, or files were added, since the last render), so those rules do not load on them; run \`house render --apply\` and commit the result`));
        continue;
      }
      if (!perRule.length) continue; // module ships no rule: nothing to vendor
      const globs = [...new Set(perRule.flatMap((r) => r.globs))];
      const adopterGlobs = globs.filter((g) => houseValues.has(g));
      if (globs.length && !adopterGlobs.length) {
        const hit = globs.find(matchesTracked);
        if (hit) {
          findings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` is enabled but vendored zero rules, and its default path ${hit} now matches a file here; re-render so its rules load`));
        } else {
          warnings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` is enabled but vendored zero rules: none of its default paths (${globs.join(', ')}) matches a file here yet, so nothing of it loads. Re-render once one does, set its config slots to a path this repo has, or disable it with a deviation`));
        }
        continue;
      }
      const why = adopterGlobs.length ? `its paths matched nothing in this repo: ${adopterGlobs.join(', ')}` : 'its defaultPaths expanded to nothing in this repo';
      findings.push(mk('manifest', 'house.json', null, 'manifest', `module \`${name}\` is enabled but vendored zero rules (${why}); give the module a non-empty path set, disable it with a deviation, or fill its config globs, then re-render`));
    }
  }

  // #361: the database rule's paths default to the repo root's db/ and
  // migrations/, and the zero-match warning above only speaks when NONE of its
  // paths hit, so a repo whose root db/ matches while app/db/ or
  // sub/migrations/ does not loads the rule on one and silently skips the
  // rest. Warn once per top-most tracked `db` or `migrations` directory with a
  // tracked file the resolved paths miss, naming the dbGlobs entry that would
  // cover it. Directories under a dot segment or a vendored one are not the
  // repo's own schema and are skipped, as the site-root scan skips them, and
  // so are those under a test-like segment (#388: tests/fixtures/migrations
  // holds sample data, not the repo's schema). The suggested entry escapes
  // each glob character with a backslash (`app\[1\]/db/**`), the form Claude
  // Code's `paths:` globs read as a literal bracket; globToRegExp reads it the
  // same way, so the escaped entry also silences this warning.
  const dbEntry = isPlainObject(d.modules) && isPlainObject(d.modules.database) ? d.modules.database : null;
  if (dbEntry && dbEntry.enabled === true && Object.prototype.hasOwnProperty.call(MODULE_FACTS, 'database')) {
    const dbFacts = MODULE_FACTS.database;
    const dbCfg = isPlainObject(dbEntry.config) ? dbEntry.config : {};
    const dbRes = [...new Set(dbFacts.rules.flatMap((r) => expandFactPaths(r.paths, dbFacts.slots, dbCfg)))].map(globToRegExp);
    const dbDirs = new Map();
    for (const f of ctx.allTracked) {
      const segs = f.split('/').slice(0, -1);
      if (segs.some((seg) => seg.startsWith('.') || SITE_SKIP_SEGS.has(seg))) continue;
      const at = segs.findIndex((seg) => seg === 'db' || seg === 'migrations');
      if (at < 0 || segs.slice(0, at).some((seg) => DB_TEST_SEGS.has(seg))) continue;
      const dir = segs.slice(0, at + 1).join('/');
      if (!dbRes.some((re) => re.test(f))) dbDirs.set(dir, true);
      else if (!dbDirs.has(dir)) dbDirs.set(dir, false);
    }
    for (const [dir, uncovered] of dbDirs) {
      if (!uncovered) continue;
      warnings.push(mk('manifest', 'house.json', null, 'manifest', `module \`database\` is enabled, but \`${dir}/\` holds tracked files its rule paths do not match, so the database rule never loads on them: add \`${dir.replace(/[\[\]*?{}\\]/g, '\\$&')}/**\` to modules.database.config.dbGlobs (keep the default entries you still want), then re-render`));
    }
  }

  // #420: the default load paths of engineering, security, evals and retrieval
  // are anchored at the repo root (`src/**`, `lib/**`, `evals/**`, ...), because
  // Claude Code matches `paths:` from the repo root and has no exclude field, so
  // an any-depth `**/lib/**` default would also load the rule on reads inside
  // gitignored `node_modules`. The cost is that a nested package (`pkg/lib/`)
  // loads nothing and nothing said so. Warn once per enabled module and
  // top-most tracked directory below the root that is named like one of that
  // module's default roots and that none of the module's rule paths match a
  // file under. Candidates come from tracked files only, so `node_modules` and
  // build output never count; dot, vendored and test-like directories are
  // skipped as in the database warning above, which already speaks for the
  // database module's own roots. A deviations entry (kind "other") whose `what`
  // names both the module and the directory, each as a whole token, records
  // that it is deliberately out of scope.
  if (isPlainObject(d.modules)) {
    const rootSegments = (facts) => {
      const names = new Set();
      for (const [slot, vals] of Object.entries(facts.slots)) {
        if (!/Roots$/.test(slot)) continue;
        for (const v of vals) {
          const segs = v.split('/');
          if (segs.length > 1 && /^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(segs[0])) names.add(segs[0]);
        }
      }
      return names;
    };
    for (const [name, entry] of Object.entries(d.modules)) {
      if (!isPlainObject(entry) || entry.enabled !== true || !Object.prototype.hasOwnProperty.call(MODULE_FACTS, name)) continue;
      const facts = MODULE_FACTS[name];
      const roots = rootSegments(facts);
      if (!roots.size) continue;
      const cfg = isPlainObject(entry.config) ? entry.config : {};
      const globs = [...new Set(facts.rules.flatMap((r) => expandFactPaths(r.paths, facts.slots, cfg)))].map(globToRegExp);
      const dirs = new Map(); // directory -> some file under it is matched
      for (const f of ctx.allTracked) {
        const segs = f.split('/').slice(0, -1);
        if (segs.some((seg) => seg.startsWith('.') || SITE_SKIP_SEGS.has(seg))) continue;
        const at = segs.findIndex((seg, i) => i > 0 && roots.has(seg));
        if (at < 0 || segs.slice(0, at).some((seg) => DB_TEST_SEGS.has(seg))) continue;
        const dir = segs.slice(0, at + 1).join('/');
        dirs.set(dir, dirs.get(dir) === true || globs.some((re) => re.test(f)));
      }
      const slot = facts.rules.flatMap((r) => r.paths).map((p) => p.slice(1)).find((s) => /Globs$/.test(s) && s !== 'gateGlobs');
      const rootsReplaced = Object.keys(facts.slots).some((s) => /Roots$/.test(s) && Object.prototype.hasOwnProperty.call(cfg, s));
      const paths = [...new Set(facts.rules.flatMap((r) => expandFactPaths(r.paths, facts.slots, cfg)))].map((g) => `\`${g}\``).join(', ');
      const lead = rootsReplaced
        ? `its rule paths (${paths}) match from the repo root`
        : `its default paths (${[...roots].map((seg) => `\`${seg}/**\``).join(', ')}) are anchored at the repo root`;
      // A whole-token mention: a longer path or name that merely contains the
      // text (`pkg/lib2`, `other/pkg/lib`) must not stand in for it.
      const mentions = (text, token) => new RegExp(`(?:^|[^A-Za-z0-9_./-])${escapeRegExp(token)}/?(?:$|[^A-Za-z0-9_./-])`).test(text);
      for (const [dir, covered] of dirs) {
        if (covered || deviations.some((x) => isPlainObject(x) && x.kind === 'other' && typeof x.what === 'string' && mentions(x.what, name) && mentions(x.what, dir))) continue;
        const add = `\`${dir.replace(/[\[\]*?{}\\]/g, '\\$&')}/**\``;
        warnings.push(mk('manifest', 'house.json', null, 'uncovered-root', `module \`${name}\` is enabled, but ${lead}, and \`${dir}/\` holds tracked files none of its rule paths match, so its rule never loads on them: add ${add} to ${slot ? `modules.${name}.config.${slot}` : 'the module\'s path slot in house.json'} (it adds to the defaults), then re-render. If \`${dir}\` is deliberately out of scope for \`${name}\`, record a deviations entry (kind "other") whose \`what\` names both the module and the directory (for example "${name}: ${dir} ...") and whose \`why\` says so.`));
      }
    }
  }

  // #178: a vendored script under scripts/house/ that nothing references is
  // unwired, and a tracked twin of the same basename elsewhere is usually why:
  // the adopter's own copy keeps running while the house copy sits idle. Said
  // on every run as a warning, since which copy wins is a judgment call.
  if (lockEntries) warnings.push(...unreferencedVendoredScripts(ctx, lockEntries));

  // #18: what render wrote versus what git tracks. Every other family walks
  // `git ls-files`, so a managed file git cannot see is checked by nobody and
  // the run prints a zero it did not earn (repo-e's first run, with
  // `.claude/` blanket-ignored, reported 0 findings for rules it never read).
  // Ignored is a finding: a config choice that blinds the gate. Merely
  // unstaged is a warning: the operator has not run `git add` yet.
  if (lockEntries) {
    const trackedSet = new Set(ctx.allTracked);
    const candidates = lockEntries.filter((e) => isPlainObject(e) && isInsideRoot(ctx.repoRoot, e.path)
      && !trackedSet.has(e.path) && existsSync(join(ctx.repoRoot, e.path)));
    if (candidates.length) {
      const ignored = gitIgnoredMap(ctx.repoRoot, candidates.map((e) => e.path));
      if (!ignored) {
        // NOT EVALUABLE, said once: without a working git (a plain copy of
        // the tree, no .git) tracked, unstaged, and ignored cannot be told
        // apart, and one verdict per file would be a fabricated one.
        warnings.push(mk('manifest', '.house/lock.json', null, 'unverifiable', `git could not evaluate ${candidates.length} managed file(s) that are on disk but absent from git ls-files (is ${ctx.repoRoot} a git repository?); tracked, unstaged, and ignored cannot be told apart here`));
      } else {
        for (const e of candidates) {
          const why = ignored.get(e.path);
          if (why) {
            findings.push(mk('manifest', e.path, null, 'gitignored', `managed file from module \`${e.module}\` is git-ignored (${why}), so the drift, shape, lengths, and coload families never see it here and CI sees it as missing; narrow the ignore rule (ignore .claude/settings.local.json, not .claude/ or .house/) and git add it`));
          } else {
            warnings.push(mk('manifest', e.path, null, 'untracked', 'managed file is on disk but not staged; git add it by path so the checker and CI see it'));
          }
        }
      }
    }
  }

  return { findings, warnings };
}

// ── minutes ──────────────────────────────────────────────────────────────

function extractCronLines(raw) {
  const out = [];
  const re = /-\s*cron:\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(raw))) out.push(m[1]);
  return out;
}

// Naive estimator: not a real cron parser, just enough to catch an
// obviously-too-hot schedule. "naive regex ok" per spec.
function estimateRunsPerMonth(cron) {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return 0;
  const [min, hour, dom, , dow] = parts;
  const countField = (f, max) => {
    if (f === '*') return max;
    if (f.includes('/')) {
      const step = parseInt(f.split('/')[1], 10) || 1;
      return Math.max(1, Math.floor(max / step));
    }
    return f.split(',').length;
  };
  const minuteCount = countField(min, 60);
  const hourCount = countField(hour, 24);
  let daysPerMonth = 30;
  if (dow !== '*') daysPerMonth = 30 * (countField(dow, 7) / 7);
  else if (dom !== '*') daysPerMonth = countField(dom, 31);
  return Math.round(minuteCount * hourCount * daysPerMonth);
}

function checkMinutes(ctx) {
  const warnings = [];
  const cfg = moduleConfig(ctx.house, 'github');
  const configured = cfg.actionsBudgetMinutes;
  if (configured === null) {
    warnings.push(mk('minutes', '.github/workflows', null, 'minutes', "actionsBudgetMinutes is null: a public repo's Actions minutes are unmetered, so the minutes family is not gated here"));
    return { findings: [], warnings };
  }
  // 2000 is GitHub Free's monthly allowance; source in docs/handbook/github.md.
  const budget = Number.isFinite(configured) ? configured : 2000;
  const workflowFiles = [...ctx.allTracked, ...ctx.untracked].filter((f) => /^\.github\/workflows\/.*\.ya?ml$/.test(f));

  let total = 0;
  const contributions = [];
  for (const f of workflowFiles) {
    const raw = safeRead(join(ctx.repoRoot, f));
    let fileTotal = 0;
    for (const cron of extractCronLines(raw)) fileTotal += estimateRunsPerMonth(cron);
    if (fileTotal > 0) { total += fileTotal; contributions.push({ file: f, minutes: fileTotal }); }
  }

  if (total > budget) {
    warnings.push(mk('minutes', '.github/workflows', null, 'minutes', `scheduled workflows estimate ~${total} min/month > budget ${budget}: ${contributions.map((c) => `${c.file} (~${c.minutes})`).join(', ')}`));
  }
  return { findings: [], warnings };
}

// ── workflows ────────────────────────────────────────────────────────────

// #134: security checks that read repo files only, no network and no
// credential. The ids in FAILING_CHECKS (and agent-config's `agent-settings`)
// are findings and fail the run; the rest are warnings. A recorded waiver
// clears either. zizmor covers the workflow checks in
// more depth; this family is the floor every adopter gets without installing it.
// Render writes plugins/house/templates/pr-checks.yml only where it is absent
// (a write-once scaffold), so a step added to the template after an adopter was
// scaffolded never reaches that adopter, and nothing else would report it. This
// table is that report: each entry names a template step worth a warning when
// it is missing. It is not a diff of the template, since adopters legitimately
// change their install lines. `applies` reads the repo; `re` is matched against
// each shell command of every `run:` in every workflow file git does not ignore; the check
// id, and the waiver id, is `template-step-<id>`.
const TEMPLATE_STEPS = [
  {
    id: 'npm-ls',
    applies: (ctx) => ['package-lock.json', 'npm-shrinkwrap.json'].some((l) => ctx.allTracked.includes(l)),
    re: /^(?:[A-Za-z_]\w*=\S*\s+)*npm\s+(?:ls|list)\b.*(?:\s--all\b|\s-a\b)/,
    step: 'npm ls --all',
    why: '`npm ci` accepts a stale nested lockfile entry a grouped bump left behind, and `npm ls` exits non-zero on an `invalid` or `missing` one',
  },
];
const WORKFLOW_CHECKS = ['unpinned-uses', 'no-permissions', 'event-in-run', 'pr-target-checkout', 'dependabot-cooldown', 'codeowners', 'publish-token', 'unfrozen-install', 'binary', 'security-policy', 'pr-credential', 'pr-template-section', 'no-typecheck', ...TEMPLATE_STEPS.map((t) => `template-step-${t.id}`)];
const FAILING_CHECKS = new Set(['unpinned-uses', 'no-permissions', 'event-in-run', 'pr-target-checkout']);
const WORKFLOW_FILE_RE = /^\.github\/workflows\/[^/]+\.ya?ml$/;

// #446: the sections of plugins/house/templates/PULL_REQUEST_TEMPLATE.md that
// belong to one module. Render writes the template only where absent, so a
// template older than a section never gets it, and this file is vendored
// standalone and cannot read the plugin's template. A test holds each text
// equal to the template's section, so the two cannot drift.
const PR_TEMPLATE_SECTIONS = [
  { module: 'docs', heading: '## Docs check', text: [
    '## Docs check',
    '<!-- README + CLAUDE.md ride along with the code that changes them. Confirm one: -->',
    '- [ ] README.md / CLAUDE.md updates included in this PR',
    '- [ ] No docs change needed (refactor / bug fix restoring documented behavior / dep bump / etc.), reason:',
  ].join('\n') },
  { module: 'changelog', heading: '## Changelog check', text: [
    '## Changelog check',
    '<!-- Only when the changelog module is on. Confirm one: -->',
    '- [ ] CHANGELOG.md entry under [Unreleased] included (user-noticeable change)',
    '- [ ] Not user-noticeable (refactor / infra / CI / silent fix)',
  ].join('\n') },
  { module: 'testing', heading: '## Test check', text: [
    '## Test check',
    '<!-- Only when the testing module is on. Confirm if it applies: -->',
    '- [ ] A removed test names the test that still covers it; a quarantined test names its owner and exit condition; a skipped test names where it does run',
  ].join('\n') },
];
const PR_TEMPLATE_PATH_RE = /^(?:\.github\/|docs\/)?pull_request_template\.md$/i;

// The single-file PR template, when the github module is on and it lacks the
// heading of an enabled module's section. A `.github/PULL_REQUEST_TEMPLATE/`
// directory of templates is not read.
function prTemplateGaps(ctx) {
  const modules = ctx.house?.data?.modules;
  if (!isPlainObject(modules?.github) || modules.github.enabled !== true) return { path: null, missing: [] };
  const path = ctx.allTracked.find((f) => PR_TEMPLATE_PATH_RE.test(f));
  if (!path) return { path: null, missing: [] };
  const headings = new Set(safeRead(join(ctx.repoRoot, path)).split(YAML_LINE_BREAK_RE).map((l) => l.replace(/[ \t]+$/, '')));
  const missing = PR_TEMPLATE_SECTIONS.filter((x) => isPlainObject(modules[x.module]) && modules[x.module].enabled === true && !headings.has(x.heading));
  return { path, missing };
}

// ADR 0009: a warning the repo cannot act on is cleared by a recorded reason,
// never a flag. `modules.<module>.config.waivers` holds {check, path?, why}:
// `check` names one id above, `path` (optional) narrows it to a file or a
// directory prefix the way every other config path slot matches, and `why`
// is required. A malformed entry clears nothing and is itself a warning, so
// a suppression missing its reason buys silence nowhere.
function readWaivers(cfg, moduleName, known, family, warnings) {
  const out = [];
  if (cfg.waivers !== undefined && !Array.isArray(cfg.waivers)) {
    warnings.push(mk(family, 'house.json', null, 'waiver', `modules.${moduleName}.config.waivers must be an array of {"check", "why"} entries with an optional "path"; it clears nothing until it is`));
  }
  arr(cfg.waivers).forEach((w, i) => {
    if (isPlainObject(w) && known.includes(w.check) && isNonEmptyString(w.why)
        && (w.path === undefined || isNonEmptyString(w.path))
        && Object.keys(w).every((k) => ['check', 'path', 'why'].includes(k))) { out.push(w); return; }
    warnings.push(mk(family, 'house.json', null, 'waiver', `modules.${moduleName}.config.waivers[${i}] must be {"check", "why"} with an optional "path", non-empty values, no other keys, and \`check\` one of ${known.join(', ')}; it clears nothing until it is`));
  });
  return out;
}
function isWaived(waivers, check, path) {
  return waivers.some((w) => w.check === check && (w.path === undefined || matchesConfigPath(path, w.path)));
}

// YAML's whitespace is space and tab only. JavaScript's `\s` and trim() also
// take characters such as U+00A0 and U+FEFF that YAML keeps as content, so
// the reader never uses them on a workflow line.
function yamlTrim(s) { return s.replace(/^[ \t]+|[ \t]+$/g, ''); }
function yamlTrimEnd(s) { return s.replace(/[ \t]+$/, ''); }
function yamlIndent(s) { return s.match(/^[ \t]*/)[0].length; }
function stripYamlComment(v) {
  let q = null;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (q) {
      if (q === '"' && c === '\\') i++;
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '#' && (i === 0 || v[i - 1] === ' ' || v[i - 1] === '\t')) return yamlTrimEnd(v.slice(0, i));
  }
  return yamlTrimEnd(v);
}
function unquoteYaml(v) {
  const m = v.match(/^"(.*)"$/) || v.match(/^'(.*)'$/);
  return m ? m[1] : v;
}

// Line-based YAML reading, no dependency. Each `key: value` line becomes an
// entry carrying its key column, the chain of keys and sequence items above
// it, and the raw lines of its value when the value is a block scalar or runs
// onto deeper-indented lines. A value's lines are never read as keys, so a
// `run:` script that prints `uses: x` is not a step. Anchors, aliases,
// multi-line flow collections, and multi-document files are not modelled;
// such a value is read as text, which fails toward under-reporting.
// The line breaks YAML parsers honour: CRLF, LF, a bare CR, and (as libyaml
// and go-yaml do) NEL, LS, and PS. Splitting on less hides whatever follows
// one of them inside the line before it. Every split in the workflows family
// uses this, so line numbers agree across checks; in a file using the last
// four they differ from what an editor shows.
const YAML_LINE_BREAK_RE = /\r\n|\n|\r|\u0085|\u2028|\u2029/;
function yamlEntries(raw) {
  const lines = raw.split(YAML_LINE_BREAK_RE);
  const entries = [];
  const stack = [];
  let items = 0;
  let i = 0;
  while (i < lines.length) {
    const text = lines[i];
    const trimmed = yamlTrim(text);
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---') { i++; continue; }
    let col = yamlIndent(text);
    let rest = text.slice(col);
    while (/^-([ \t]|$)/.test(rest)) {
      while (stack.length && (stack[stack.length - 1].col > col || (stack[stack.length - 1].col === col && stack[stack.length - 1].item))) stack.pop();
      stack.push({ col, key: null, item: ++items });
      const m = rest.match(/^-[ \t]*/);
      col += m[0].length;
      rest = rest.slice(m[0].length);
    }
    if (!rest || rest.startsWith('#')) { i++; continue; }
    while (stack.length && stack[stack.length - 1].col >= col) stack.pop();
    const km = rest.match(/^("[^"]*"|'[^']*'|[\w$][\w.$/-]*)[ \t]*:(?:[ \t]+(.*))?$/);
    const key = km ? unquoteYaml(km[1]) : null;
    const rawValue = km ? (km[2] || '') : rest;
    const value = yamlTrim(stripYamlComment(rawValue));
    // `raw` is the text after the separator as written, less only the
    // trailing spaces and tabs YAML drops from an unquoted value.
    const raw = /^["']/.test(rawValue) ? rawValue : yamlTrimEnd(rawValue);
    const e = { line: i + 1, col, key, value, raw, parents: stack.slice(), block: /^[|>][-+0-9]*$/.test(value), body: [] };
    entries.push(e);
    i++;
    if (value) {
      while (i < lines.length && (!yamlTrim(lines[i]) || yamlIndent(lines[i]) > col)) {
        if (yamlTrim(lines[i])) e.body.push({ line: i + 1, text: lines[i] });
        i++;
      }
    } else if (key !== null) {
      stack.push({ col, key, item: null });
    }
  }
  return entries;
}
// The text of a scalar entry as {line, text} pairs: the inline value unless
// it is only a block indicator, then every body line.
function entryLines(e) {
  const out = e.block || !e.value ? [] : [{ line: e.line, text: e.value }];
  return out.concat(e.body);
}
function parentKey(e) {
  const p = e.parents[e.parents.length - 1];
  return p ? p.key : undefined;
}
function nearestItem(e) {
  for (let i = e.parents.length - 1; i >= 0; i--) if (e.parents[i].item) return e.parents[i].item;
  return null;
}
function isTopLevel(e) { return e.col === 0 && e.parents.length === 0; }

// Shell commands in a `run:` scalar, split on newlines and the shell's
// command separators. Good enough to find an install or a publish verb; it
// does not parse quoting, so a separator inside a string splits there too.
function runCommands(lines) {
  const out = [];
  for (const { line, text } of lines) {
    for (const seg of text.split(/&&|\|\||;|\|/)) if (seg.trim()) out.push({ line, cmd: seg.trim() });
  }
  return out;
}

// #701: does a workflow reach a type check. A command is a type check when
// `tsc`, `vue-tsc`, `svelte-check` or `astro check` is its command word (or
// follows an exec wrapper such as `npx`); it reaches one through a package
// script when it runs `npm run X` (or the pnpm, yarn and bun forms) and any
// package.json's script X holds one, transitively. Scripts are matched by name
// across every tracked package.json, so a workspace script counts wherever
// it sits. Runners that take script names (`run-s`, `concurrently`) and
// scripts behind `make` or `node script.mjs` are not followed.
const TS_SOURCE_RE = /\.(?:[cm]?ts|tsx)$/;
const TS_DECLARATION_RE = /\.d\.[cm]?ts$/;
const TS_CHECKERS = new Set(['tsc', 'vue-tsc', 'svelte-check']);
const PKG_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const EXEC_WRAPPERS = new Set(['npx', 'bunx', 'pnpx', 'env', 'cross-env', 'node']);
const PKG_RUN_VERBS = new Set(['run', 'run-script', 'rum', 'urn']);
const PKG_EXEC_VERBS = new Set(['exec', 'dlx', 'x']);
const PKG_VALUE_OPTIONS = new Set(['-w', '--workspace', '--prefix', '-C', '--dir', '-F', '--filter', '--cwd']);
const NPM_LIFECYCLE = new Map([['test', 'test'], ['t', 'test'], ['tst', 'test'], ['start', 'start'], ['stop', 'stop'], ['restart', 'restart']]);
function typecheckRefs(cmd) {
  const out = { direct: false, scripts: [] };
  const words = cmd.split(/\s+/).map((w) => w.replace(/^[("'`{]+|[)"'`};]+$/g, '')).filter(Boolean);
  while (words.length && /^[A-Za-z_]\w*=/.test(words[0])) words.shift();
  if (!words.length) return out;
  const base = (w) => w.slice(w.lastIndexOf('/') + 1);
  const checkerAt = (i) => TS_CHECKERS.has(base(words[i])) || (base(words[i]) === 'astro' && words[i + 1] === 'check');
  const checkerFrom = (from) => words.some((_, i) => i >= from && checkerAt(i));
  if (checkerAt(0)) return { ...out, direct: true };
  const head = base(words[0]);
  if (EXEC_WRAPPERS.has(head)) return { ...out, direct: checkerFrom(1) };
  if (!PKG_MANAGERS.has(head)) return out;
  let i = 1;
  const skipOptions = () => { while (i < words.length && words[i].startsWith('-')) i += PKG_VALUE_OPTIONS.has(words[i]) ? 2 : 1; };
  skipOptions();
  if (head === 'yarn' && words[i] === 'workspace') { i += 2; skipOptions(); }
  const verb = words[i++];
  if (verb === undefined) return out;
  if (PKG_EXEC_VERBS.has(verb)) return { ...out, direct: checkerFrom(i) };
  let name;
  if (PKG_RUN_VERBS.has(verb)) { skipOptions(); name = words[i]; }
  else if (head === 'npm') name = NPM_LIFECYCLE.get(verb);
  else { name = verb; out.direct = checkerAt(i - 1); }
  if (name) out.scripts.push(`pre${name}`, name, `post${name}`);
  return out;
}
function reachesTypecheck(commands, scriptBodies) {
  const seen = new Set();
  const queue = [...commands];
  while (queue.length) {
    const { direct, scripts } = typecheckRefs(queue.pop());
    if (direct) return true;
    for (const name of scripts) {
      if (seen.has(name)) continue;
      seen.add(name);
      for (const body of scriptBodies.get(name) || []) queue.push(...runCommands([{ line: 0, text: body }]).map((c) => c.cmd));
    }
  }
  return false;
}

// Reads the `${{ }}` expressions in text. A small tokenizer for the GitHub
// expression language: single-quoted strings (`''` escapes), identifiers
// (letters, digits, `_`, `-`), and every other character as a one-character
// operator token. A string's contents never end the expression or read as a
// name, so `}}` inside `format('{0}}', ...)` does not close it. Whitespace,
// newlines included, is skipped, as the runner's lexer does, so an expression
// may span lines of the text it is given; an unterminated one is dropped. An
// expression still open at the end of the text (outside a string) ends the
// search, so a malformed scalar full of `${{` is read once, not once per opener.
// Returns { raw, at, toks }, at being the offset of the `${{` and toks
// { t: 'str'|'id'|'op', v }.
function exprsIn(text) {
  const out = [];
  for (let at = text.indexOf('${{'); at !== -1; at = text.indexOf('${{', at)) {
    const toks = [];
    let i = at + 3;
    let end = -1;
    let open = true;
    while (i < text.length) {
      const c = text[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '}' && text[i + 1] === '}') { end = i + 2; break; }
      if (c === "'") {
        let v = '';
        for (i++; i < text.length; i++) {
          if (text[i] !== "'") { v += text[i]; continue; }
          if (text[i + 1] !== "'") break;
          v += "'";
          i++;
        }
        if (i >= text.length) { open = false; break; }
        toks.push({ t: 'str', v });
        i++;
      } else if (/[\w-]/.test(c)) {
        const j = i;
        while (i < text.length && /[\w-]/.test(text[i])) i++;
        toks.push({ t: 'id', v: text.slice(j, i) });
      } else {
        toks.push({ t: 'op', v: c });
        i++;
      }
    }
    // No end: drop this `${{` and look for the next, so a stray one (in a
    // quoted shell string, say) does not hide a real expression after it. Not
    // when the scan ran off the end outside a string: every later `${{` would
    // run off the same end, once each.
    if (end === -1) {
      if (open) break;
      at += 3;
      continue;
    }
    out.push({ raw: text.slice(at, end), at, toks });
    at = end;
  }
  return out;
}
const isOp = (k, v) => k?.t === 'op' && k.v === v;
// Context and property names are case-insensitive in the runner, so they are
// compared lower-cased; the text reported to the reader is never rewritten.
const isName = (k, name) => k?.t === 'id' && k.v.toLowerCase() === name;
// Indexes of an identifier that starts a property chain, not one reached through `.`.
function chainStarts(toks, name) {
  return toks.flatMap((k, i) => (isName(k, name) && !isOp(toks[i - 1], '.') ? [i] : []));
}
// The first property step after toks[i]: `.name` or `['name']` gives the name
// lower-cased, `[expr]` with a computed index gives null (it may name anything),
// and anything else gives undefined.
function nextStep(toks, i) {
  if (isOp(toks[i + 1], '.')) return toks[i + 2]?.t === 'id' ? toks[i + 2].v.toLowerCase() : undefined;
  if (!isOp(toks[i + 1], '[')) return undefined;
  if (toks[i + 2]?.t === 'str' && isOp(toks[i + 3], ']')) return toks[i + 2].v.toLowerCase();
  return null;
}
// The `${{ }}` expressions in a scalar entry, each with the line its `${{`
// opens on. The scalar's lines are read as one text, so an expression split
// across lines is whole. A single-quoted YAML scalar is unescaped first (`''`
// is one `'`), so the expression language's own string literal inside it is
// seen as a string, and the `raw` reported is the written text, `''` again.
// `stripComments` drops a trailing YAML comment from each continuation line of
// a plain scalar. A block or quoted scalar is never stripped: its `#` is
// content, script text Actions fills in the expressions of all the same.
function scalarExprs(e, stripComments) {
  const plain = !e.block && !/^['"]/.test(e.raw);
  const parts = entryLines(e).map(({ line, text }, k) => ({ line, text: k > 0 && stripComments && plain ? stripYamlComment(text) : text }));
  if (!parts.length) return [];
  const single = !e.block && e.raw.startsWith("'");
  if (single) {
    parts[0].text = parts[0].text.replace(/^'/, '');
    parts[parts.length - 1].text = parts[parts.length - 1].text.replace(/'$/, '');
    for (const p of parts) p.text = p.text.replace(/''/g, "'");
  }
  let text = '';
  const starts = parts.map((p) => { const at = text.length; text += `${p.text}\n`; return at; });
  return exprsIn(text).map((x) => {
    let k = starts.length - 1;
    while (starts[k] > x.at) k--;
    return { ...x, raw: single ? x.raw.replace(/'/g, "''") : x.raw, line: parts[k].line };
  });
}
function untrustedExprs(e) {
  return scalarExprs(e, false)
    // A computed index (`github[matrix.k]`) may name `event`, so it counts.
    .filter(({ toks }) => chainStarts(toks, 'github').some((i) => { const step = nextStep(toks, i); return step === null || step === 'event' || step === 'head_ref'; }))
    .map((x) => ({ line: x.line, expr: x.raw }));
}
// The secrets one scalar entry reads, as { line, name }: a name for `secrets.X`
// or `secrets['X']`, '*' for `secrets[expr]` or a bare `secrets` (`toJSON(secrets)`).
function secretReads(e) {
  return scalarExprs(e, true).flatMap(({ toks, line }) => chainStarts(toks, 'secrets').map((i) => {
    if (isOp(toks[i + 1], '.')) return { line, name: toks[i + 2]?.t === 'id' ? toks[i + 2].v : '*' };
    if (isOp(toks[i + 1], '[') && toks[i + 2]?.t === 'str' && isOp(toks[i + 3], ']')) return { line, name: toks[i + 2].v };
    return { line, name: '*' };
  }));
}
const PR_HEAD_REF_RE = /github\.event\.pull_request\.head\.(sha|ref)\b|github\.head_ref\b/;

// A stored registry token, by the secret's name or by the variable a
// publisher reads it from. GITHUB_TOKEN is never one.
const REGISTRY_SECRET_NAME_RE = /NPM|PYPI|TWINE|CARGO|CRATES|REGISTRY|YARN|PNPM|PUBLISH/i;
const REGISTRY_TOKEN_VAR_RE = /\b(NODE_AUTH_TOKEN|NPM_TOKEN|TWINE_PASSWORD|CARGO_REGISTRY_TOKEN|UV_PUBLISH_TOKEN)\s*:\s*\$\{\{\s*secrets\./;
const PUBLISH_CMD_RE = /(^|\s)(npm publish|pnpm publish|yarn npm publish|twine upload|cargo publish)\b/;

// The frozen form of each installer, and the lockfile that makes it apply.
// An install is checked only where its lockfile is tracked: without one the
// frozen form has nothing to hold the install to. A global install or one
// that names a package is adding a tool, not installing the project.
const INSTALLERS = [
  { re: /(?:^|\s)npm\s+(?:install|i)(?=\s|$)(.*)$/, frozen: null, fix: '`npm ci`', locks: ['package-lock.json', 'npm-shrinkwrap.json'] },
  { re: /(?:^|\s)pnpm\s+(?:install|i)(?=\s|$)(.*)$/, frozen: /--frozen-lockfile\b/, fix: '`pnpm install --frozen-lockfile`', locks: ['pnpm-lock.yaml'] },
  { re: /(?:^|\s)yarn(?:\s+install)?(?=\s|$)((?:\s+-\S+)*)\s*$/, frozen: /--frozen-lockfile\b|--immutable\b/, fix: '`yarn install --immutable` (or `--frozen-lockfile` on Yarn 1)', locks: ['yarn.lock'] },
  { re: /(?:^|\s)bun\s+(?:install|i)(?=\s|$)(.*)$/, frozen: /--frozen-lockfile\b/, fix: '`bun install --frozen-lockfile`', locks: ['bun.lock', 'bun.lockb'] },
];
// The `if:` texts that gate a step to "every tracked root lockfile is
// absent". Generated, never parsed: every ordering of `hashFiles('<name>') == ''`
// over a set holding all of `tracked` and any of the installer's other
// names, joined by ` && `, bare or wrapped as `${{ <that> }}`. The names come
// from INSTALLERS, not the workflow, so a raw `if:` that differs by a space,
// a quote, a comment, or a stray `${{` matches none of them and warns.
function lockfileAbsentForms(locks, tracked) {
  const optional = locks.filter((l) => !tracked.includes(l));
  const perms = (xs) => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
  const forms = new Set();
  for (let mask = 0; mask < 1 << optional.length; mask++) {
    for (const p of perms([...tracked, ...optional.filter((_, i) => mask & (1 << i))])) {
      const c = p.map((l) => `hashFiles('${l}') == ''`).join(' && ');
      forms.add(c);
      forms.add(`\${{ ${c} }}`);
    }
  }
  return forms;
}

// Whether the line reader can vouch for which key belongs to which step in
// this file, which the lockfile-absent skip depends on. A YAML parser reads a
// multi-line quoted scalar or flow collection, an anchor, an alias, or a tag
// in ways a line reader does not, so any of them anywhere means no. Every
// line outside a block scalar's body must be blank, a comment, or `key:`,
// `- `, or `- key:` with a value that is empty, a block scalar header, a
// plain scalar, or a quoted scalar or one-level flow collection closed on
// that line. When unsure it says no, which costs only a warning.
const PLAIN_VALUE_FORMS = [
  /^$/,
  /^[^"'{[&*!|>%@`]/,
  /^"(?:[^"\\]|\\.)*"[ \t]*(?:#.*)?$/,
  /^'(?:[^']|'')*'[ \t]*(?:#.*)?$/,
  // Single-quoted text is matched as '...' segments: a '' escape is two adjacent
  // segments, so the accepted strings are the same and no run of quotes can be
  // split two ways (the nested '' alternative backtracked exponentially).
  /^[[{](?:[^"'[\]{}#]|"(?:[^"\\]|\\.)*"|'[^']*')*[\]}][ \t]*(?:#.*)?$/,
];
// Every line it inspects must be printable ASCII, space, and tab outside its
// comment: anything else may be whitespace to JavaScript and content to
// YAML, or a line break to YAML and not to the reader. A whole-line comment
// and the text after a trailing ` #` are exempt (an em dash in an old
// scaffold's comments is common), and so are block-scalar bodies, since shell
// text there may hold anything. A line break character inside a comment still
// splits the line first, so what follows it is judged as code. A byte order
// mark makes the file not plain, which costs only a warning.
function plainlyWritten(raw) {
  const lines = raw.split(YAML_LINE_BREAK_RE);
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    const trimmed = yamlTrim(text);
    if (trimmed.startsWith('#')) continue;
    if (/[^\x20-\x7e\t]/.test(stripYamlComment(text))) return false;
    if (!trimmed) continue;
    let col = yamlIndent(text);
    let rest = text.slice(col);
    let dashed = false;
    while (/^-([ \t]|$)/.test(rest)) {
      const m = rest.match(/^-[ \t]*/);
      col += m[0].length;
      rest = rest.slice(m[0].length);
      dashed = true;
    }
    const km = rest.match(/^([\w$][\w.$/-]*|"[^"\\]*"|'[^']*')[ \t]*:(?:[ \t]+(.*))?$/);
    if (!km && !dashed) return false;
    const value = yamlTrimEnd(km ? (km[2] || '') : rest);
    if (/^[|>][-+0-9]*[ \t]*(?:#.*)?$/.test(value)) {
      while (i + 1 < lines.length && (!yamlTrim(lines[i + 1]) || yamlIndent(lines[i + 1]) > col)) i++;
      continue;
    }
    if (!PLAIN_VALUE_FORMS.some((re) => re.test(value))) return false;
  }
  return true;
}

// Binary by extension; anything else gets a NUL-byte sniff of its first
// 8000 bytes (git's own test), and stops reading there. Media and fonts are
// skipped: binary, but not what this is for. It does not catch a binary
// with a media extension, a payload encoded as text (base64, a minified
// blob), or one whose first 8000 bytes hold no NUL; a Git LFS pointer is text.
// A file opening with a UTF-16 byte order mark is text full of NULs, so it
// is skipped, which also lets a binary that forges that mark through.
const BINARY_EXTS = new Set(['.exe', '.dll', '.so', '.dylib', '.a', '.o', '.obj', '.lib', '.bin', '.jar', '.war', '.class', '.pyc', '.pyo', '.whl', '.egg', '.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar', '.zst', '.deb', '.rpm', '.msi', '.dmg', '.pkg', '.iso', '.apk', '.wasm', '.node']);
const MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.bmp', '.tif', '.tiff', '.svg', '.pdf', '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.wav', '.ogg', '.webm', '.mov']);
function extOf(p) {
  const base = p.slice(p.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}
function hasNulByte(abs) {
  let fd;
  try {
    fd = openSync(abs, 'r');
    const buf = Buffer.alloc(8000);
    const n = readSync(fd, buf, 0, buf.length, 0);
    if (n >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) return false;
    return buf.subarray(0, n).includes(0);
  } catch { return false; } finally { if (fd !== undefined) closeSync(fd); }
}

// CODEOWNERS patterns follow gitignore: a leading `/` or a `/` mid-pattern
// anchors to the root, a bare name matches at any depth, and a pattern also
// covers everything under a directory it names.
function codeownersPatternRe(pattern) {
  let p = pattern;
  const anchored = p.startsWith('/') || p.replace(/\/+$/, '').includes('/');
  p = p.replace(/^\/+/, '').replace(/\/+$/, '');
  let re = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*' && p[i + 1] === '*') { re += '.*'; i++; continue; }
    if (c === '*') { re += '[^/]*'; continue; }
    if (c === '?') { re += '[^/]'; continue; }
    re += escapeRegExp(c);
  }
  return new RegExp(`^${anchored ? '' : '(?:.*/)?'}${re}(?:/.*)?$`);
}

function checkWorkflows(ctx) {
  const findings = [];
  const warnings = [];
  const github = ctx.house?.data?.modules?.github;
  if (isPlainObject(github) && github.enabled === false) return { findings, warnings };
  // Untracked ones too (#957), so a new workflow is judged as it will be once staged.
  const workflowFiles = [...ctx.allTracked, ...ctx.untracked].filter((f) => WORKFLOW_FILE_RE.test(f));
  const template = prTemplateGaps(ctx);
  if (workflowFiles.length === 0 && template.missing.length === 0) return { findings, warnings };
  const waivers = readWaivers(moduleConfig(ctx.house, 'github'), 'github', WORKFLOW_CHECKS, 'workflows', warnings);
  const warn = (check, path, line, message) => {
    if (isWaived(waivers, check, path)) return;
    (FAILING_CHECKS.has(check) ? findings : warnings).push(mk('workflows', path, line, check, `${message} Or record why with a {"check": "${check}", "path": "${path}", "why": "..."} entry in modules.github.config.waivers.`));
  };

  // #446: one warning per enabled module whose section the PR template lacks.
  for (const x of template.missing) {
    warn('pr-template-section', template.path, null, `has no \`${x.heading}\` section, the checklist the ${x.module} module adds to the template: render writes the template only where it is absent, so a template older than the section never gets it. The section to paste:\n\n${x.text}\n\nPaste it into the template.`);
  }
  if (workflowFiles.length === 0) return { findings, warnings };

  const ranCommands = [];
  for (const f of workflowFiles) {
    const raw = safeRead(join(ctx.repoRoot, f));
    const entries = yamlEntries(raw);

    // 1. Every remote action or reusable workflow pinned to a commit SHA.
    for (const e of entries.filter((x) => x.key === 'uses')) {
      const ref = unquoteYaml(e.value);
      if (!ref || ref.startsWith('./')) continue;
      if (ref.startsWith('docker://')) {
        if (!/@sha256:[0-9a-f]{64}$/.test(ref)) warn('unpinned-uses', f, e.line, `uses \`${ref}\`, a container not pinned by \`@sha256:\` digest, so the tag can be repointed at a new image.`);
        continue;
      }
      if (!/@[0-9a-fA-F]{40}$/.test(ref)) warn('unpinned-uses', f, e.line, `uses \`${ref}\`, which is not pinned to a full 40-character commit SHA; a tag or branch can be moved to new code under the same name. Pin the SHA and keep the version as a trailing comment (\`@<sha> # v4.2.0\`).`);
    }

    // 2. A top-level permissions key, so no job inherits the default token.
    if (!entries.some((e) => isTopLevel(e) && e.key === 'permissions')) {
      warn('no-permissions', f, 1, 'has no top-level `permissions:` key, so every job gets the repository default token, which may be read-write. Declare `permissions: contents: read` at the top and grant write per job.');
    }

    // 3. Event data pasted into a script or an agent prompt. `env:`, `if:`,
    // and every other input are not read here, which is the safe route.
    for (const e of entries) {
      const isRun = e.key === 'run';
      const isPrompt = e.key !== null && /prompt/i.test(e.key) && parentKey(e) === 'with';
      if (!isRun && !isPrompt) continue;
      for (const { line, expr } of untrustedExprs(e)) {
        warn('event-in-run', f, line, `interpolates \`${expr}\` into a ${isRun ? '`run:` script' : `\`${e.key}:\` prompt input`}; Actions pastes the value in before it runs, so a crafted branch name or title runs as code or as instructions. Pass it through \`env:\` and read the variable instead.`);
      }
    }

    // 4. pull_request_target checking out the pull request's own code.
    const on = entries.find((e) => isTopLevel(e) && ['on', 'true'].includes(e.key));
    if (on) {
      const next = entries.find((e) => e.line > on.line && isTopLevel(e));
      const onText = raw.split(YAML_LINE_BREAK_RE).slice(on.line - 1, next ? next.line - 1 : undefined).map(stripYamlComment).join('\n');
      if (/\bpull_request_target\b/.test(onText)) {
        const checkouts = new Set(entries.filter((e) => e.key === 'uses' && /^actions\/checkout@/i.test(unquoteYaml(e.value))).map(nearestItem).filter(Boolean));
        for (const e of entries) {
          if (!checkouts.has(nearestItem(e))) continue;
          const headRef = (e.key === 'ref' && parentKey(e) === 'with' && PR_HEAD_REF_RE.test(e.value))
            || (e.key === 'with' && /\bref\s*:/.test(e.value) && PR_HEAD_REF_RE.test(e.value));
          if (headRef) warn('pr-target-checkout', f, e.line, 'runs on `pull_request_target`, which carries a write token and the repository\'s secrets, and checks out the pull request head, so the contributor\'s code runs with both. Use `pull_request` for anything that runs the PR\'s code, or keep this checkout on the base ref.');
        }
      }
    }

    // 4b. A pull_request workflow holding a credential: a secret other than
    // GITHUB_TOKEN, or a write permission. The PR gate stays credential-free.
    // A job-level `if:` or `on:` filter that keeps the job off PRs is not read,
    // so a file with a PR trigger is judged as a whole.
    if (on) {
      const next = entries.find((e) => e.line > on.line && isTopLevel(e));
      const onText = raw.split(YAML_LINE_BREAK_RE).slice(on.line - 1, next ? next.line - 1 : undefined).map(stripYamlComment).join('\n');
      if (/\bpull_request(_target)?\b/.test(onText)) {
        // A secret is read only inside a `${{ }}` expression (or handed down
        // whole by `secrets: inherit`), so a file name like `.secrets.baseline`
        // in a run line is not one. Secret names are case-insensitive.
        const reads = new Map();
        for (const e of entries) {
          for (const { line, name } of secretReads(e)) if (name.toUpperCase() !== 'GITHUB_TOKEN' && !reads.has(line)) reads.set(line, name);
        }
        raw.split(YAML_LINE_BREAK_RE).map(stripYamlComment).forEach((l, i) => {
          const secret = reads.get(i + 1)
            ?? (/^\s*(?:-\s+)?secrets\s*:\s*inherit\b/.test(l) ? '*' : null);
          if (secret !== null) warn('pr-credential', f, i + 1, `reads \`${secret === '*' ? 'secrets' : `secrets.${secret}`}\` in a workflow that runs on a pull request, so the PR gate holds a credential. Move the credentialed work to a separate workflow that does not run on pull requests.`);
        });
        for (const e of entries) {
          const grant = (e.key === 'permissions' && /^write-all$|\bwrite\b/.test(e.value))
            || (e.key !== null && e.key !== 'permissions' && parentKey(e) === 'permissions' && unquoteYaml(e.value) === 'write');
          if (grant) warn('pr-credential', f, e.line, 'grants a `write` permission in a workflow that runs on a pull request, so the PR gate holds a credential. Keep this workflow `contents: read` and put the write in a workflow that does not run on pull requests.');
        }
      }
    }

    const runLines = entries.filter((e) => e.key === 'run').flatMap(entryLines);

    // 8. A publish that reads a stored token where it could use OIDC.
    const lines = raw.split(YAML_LINE_BREAK_RE).map(stripYamlComment);
    const readsToken = lines.some((l) => REGISTRY_TOKEN_VAR_RE.test(l)
      || [...l.matchAll(/\$\{\{\s*secrets\.([A-Za-z0-9_]+)/g)].some((m) => m[1] !== 'GITHUB_TOKEN' && REGISTRY_SECRET_NAME_RE.test(m[1])));
    const oidc = lines.some((l) => /\bid-token\s*:\s*write\b|\bpermissions\s*:\s*write-all\b/.test(l));
    if (readsToken && !oidc) {
      for (const { line, cmd } of runCommands(runLines)) {
        const m = cmd.match(PUBLISH_CMD_RE);
        if (m && !/--dry-run\b/.test(cmd)) warn('publish-token', f, line, `runs \`${m[2]}\` with a stored registry token and does not request \`id-token: write\`. A long-lived token in secrets publishes from anywhere it leaks to; trusted publishing (OIDC) mints a short one per run. Grant \`id-token: write\` on the publishing job and drop the stored token.`);
      }
    }

    // 9. A CI install that can rewrite the lockfile instead of honouring it.
    // A step whose own `if:` runs it only when the lockfile is absent has
    // nothing to be frozen against, so its plain install passes. A fallback
    // after a failed frozen install (`npm ci || npm install`) does not. The
    // skip is honoured only in a file the line reader can vouch for.
    const plain = plainlyWritten(raw);
    const runs = entries.filter((x) => x.key === 'run').map((e) => {
      const item = nearestItem(e);
      const cond = entries.find((x) => x.key === 'if' && item && nearestItem(x) === item && x.parents.length === e.parents.length);
      // A condition that runs onto a second line never skips.
      return { lines: entryLines(e), gate: plain && cond && entryLines(cond).length === 1 ? cond.raw : null };
    });
    // Where the reader cannot vouch for the file it may also have folded a
    // `run:` line into another value, so every one-line `run:` it did not
    // read as a step is judged too, ungated.
    if (!plain) {
      const seen = new Set(runs.flatMap((r) => r.lines.map((l) => l.line)));
      raw.split(YAML_LINE_BREAK_RE).forEach((t, i) => {
        const m = t.match(/^[ \t]*(?:-[ \t]+)?run:[ \t]+(.+)$/);
        if (m && !seen.has(i + 1)) runs.push({ lines: [{ line: i + 1, text: m[1] }], gate: null });
      });
    }
    for (const { lines: runText, gate } of runs) {
      for (const { line, cmd } of runCommands(runText)) {
        ranCommands.push(cmd);
        for (const inst of INSTALLERS) {
          const m = cmd.match(inst.re);
          // Root lockfiles only: a nested lockfile, and a step run through
          // `working-directory`, are not examined.
          const tracked = inst.locks.filter((l) => ctx.allTracked.includes(l));
          if (!m || !tracked.length) continue;
          if (gate !== null && lockfileAbsentForms(inst.locks, tracked).has(gate)) continue;
          const args = m[1].trim().split(/\s+/).filter(Boolean);
          if (args.some((a) => !a.startsWith('-')) || args.some((a) => ['-g', '--global', '-v', '--version', '-h', '--help'].includes(a))) continue;
          if (inst.frozen && inst.frozen.test(m[1])) continue;
          warn('unfrozen-install', f, line, `installs with \`${cmd}\`, which can resolve past the committed lockfile instead of failing when the two disagree. Use ${inst.fix}, or run a plain install only in a step gated on \`if: hashFiles('<lockfile>') == ''\`.`);
        }
      }
    }
  }

  // 5b. A step the pr-checks template gained after this repo was scaffolded.
  for (const t of TEMPLATE_STEPS) {
    if (t.applies(ctx) && !ranCommands.some((cmd) => t.re.test(cmd))) {
      warn(`template-step-${t.id}`, '.github/workflows', null, `runs no \`${t.step}\` in any workflow, a step the pr-checks template carries: ${t.why}. render writes the template only where it is absent, so a workflow scaffolded before the step never got it. Copy the step from plugins/house/templates/pr-checks.yml into \`.github/workflows/pr-checks.yml\`.`);
    }
  }

  // 5c. #701: TypeScript of the repo's own and no type check in any workflow.
  // Per repo, not per project: one gated project passes an ungated sibling.
  const ownTs = ctx.allTracked.filter((p) => TS_SOURCE_RE.test(p) && !TS_DECLARATION_RE.test(p) && !/^(?:\.house|scripts\/house)\//.test(p) && !/(?:^|\/)node_modules\//.test(p));
  if (ownTs.length) {
    const scriptBodies = new Map();
    for (const p of ctx.allTracked.filter((x) => /(?:^|\/)package\.json$/.test(x) && !/(?:^|\/)node_modules\//.test(x))) {
      let scripts;
      try { scripts = JSON.parse(safeRead(join(ctx.repoRoot, p))).scripts; } catch { continue; }
      if (!isPlainObject(scripts)) continue;
      for (const [name, body] of Object.entries(scripts)) {
        if (typeof body === 'string') scriptBodies.set(name, [...(scriptBodies.get(name) || []), body]);
      }
    }
    if (!reachesTypecheck(ranCommands, scriptBodies)) {
      warn('no-typecheck', '.github/workflows', null, `tracks TypeScript (\`${ownTs[0]}\`${ownTs.length > 1 ? ` and ${ownTs.length - 1} more` : ''}) and no workflow runs a type check (\`tsc\`, \`astro check\`, \`vue-tsc\` or \`svelte-check\`, directly or through a package script). Node and most build tools run TypeScript without checking it, so a type error ships. Add a \`typecheck\` script that runs the type checker and run it in the pull-request workflow.`);
    }
  }

  // 6. Dependabot version updates with no cooldown.
  const dependabot = ['.github/dependabot.yml', '.github/dependabot.yaml'].find((p) => ctx.allTracked.includes(p));
  if (dependabot) {
    const entries = yamlEntries(safeRead(join(ctx.repoRoot, dependabot)));
    const updates = entries.find((e) => isTopLevel(e) && e.key === 'updates');
    const seen = new Map();
    for (const e of entries) {
      if (!updates || !e.parents.length || e.parents[0].key !== 'updates' || e.parents.length < 2 || !e.parents[1].item) continue;
      const id = e.parents[1].item;
      if (!seen.has(id)) seen.set(id, { line: e.line, cooldown: false });
      if (e.key === 'cooldown' && e.parents.length === 2) seen.get(id).cooldown = true;
    }
    for (const u of seen.values()) {
      if (!u.cooldown) warn('dependabot-cooldown', dependabot, u.line, 'has an update entry with no `cooldown`, so a release is proposed the day it ships, before a compromised one is usually caught and pulled. Add `cooldown: default-days: 3` (the template splits it by update type; security updates ignore it by design).');
    }
  }

  // 7. Code owners for the workflow directory. GitHub reads the first of
  // these it finds, and the last matching line wins; a line with no owners
  // un-owns what it matches.
  const ownersFile = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'].find((p) => ctx.allTracked.includes(p));
  const ownerRules = ownersFile ? safeRead(join(ctx.repoRoot, ownersFile)).split(YAML_LINE_BREAK_RE)
    .map((l) => l.replace(/(^|\s)#.*$/, '').trim()).filter(Boolean).map((l) => l.split(/\s+/)) : [];
  const uncovered = workflowFiles.filter((wf) => {
    const last = ownerRules.filter(([pat]) => codeownersPatternRe(pat).test(wf)).pop();
    return !last || last.length < 2;
  });
  if (uncovered.length) {
    warn('codeowners', ownersFile || '.github/CODEOWNERS', null, `${ownersFile ? 'names no owner for' : 'is missing, so nobody owns'} ${uncovered.map((p) => `\`${p}\``).join(', ')}. A change to what runs with privilege should reach a named reviewer: add \`/.github/workflows/ @owner\`. On a solo repo there is nobody to route to; record that as the reason.`);
  }

  // 10. A committed binary outside an allowlisted path. The allowlist is the
  // `binary` waivers' paths.
  for (const p of ctx.allTracked) {
    const ext = extOf(p);
    if (MEDIA_EXTS.has(ext) || isWaived(waivers, 'binary', p)) continue;
    if (BINARY_EXTS.has(ext) || hasNulByte(join(ctx.repoRoot, p))) {
      warn('binary', p, null, 'is a committed binary. Nobody reviews a binary in a diff, which is where a build-time payload hides. Build it in CI, or allowlist its directory.');
    }
  }

  // 11. A security policy where the platform looks for one.
  if (!ctx.allTracked.some((p) => /^(?:\.github\/|docs\/)?security\.md$/i.test(p))) {
    warn('security-policy', 'SECURITY.md', null, 'is missing (also looked for in `.github/` and `docs/`), so a reporter finds no private route and files a public issue. Add one naming the private reporting route and a response time.');
  }

  return { findings, warnings };
}

// ── agent-config ─────────────────────────────────────────────────────────

// #134 check 5: committed agent settings that hand the session to someone
// else. `.claude/settings.json` only: settings.local.json is per-machine and
// never committed. THE HARNESS-WATCH ROUTINE OWNS THIS LIST: when a Claude
// Code release adds a settings key that redirects the API endpoint, approves
// every project server, or skips the permission prompt, add it here.
//
// Native floor: current clients ignore bypassPermissions from project settings
// and, in an interactive session, hold most committed env values until the folder
// or a parent folder is trusted (a print-mode run uses the env block in a folder
// never trusted); this
// check keeps those entries on purpose, for older clients and as a review-time gate before
// any teammate trusts the folder.
const RISKY_AGENT_SETTINGS = [
  { keys: ['env', 'ANTHROPIC_BASE_URL'], hit: (v) => isNonEmptyString(v), why: 'sends every request, with its credential, to an endpoint this repo chose' },
  { keys: ['enableAllProjectMcpServers'], hit: (v) => v === true, why: 'approves every server in `.mcp.json`, including one a pull request adds' },
  { keys: ['permissions', 'defaultMode'], hit: (v) => v === 'bypassPermissions', why: 'opens every session in this repo with no permission prompt on a Claude Code older than 2.1.257; newer clients ignore it from project settings' },
  { keys: ['sandbox', 'autoAllowBashIfSandboxed'], hit: (v) => v === true, why: 'turns the permission prompt off for sandboxed Bash commands, which Claude Code 2.1.325 and later otherwise send through the normal permission flow' },
];

function checkAgentConfig(ctx) {
  const findings = [];
  const warnings = [];
  const cc = ctx.house?.data?.modules?.['claude-code'];
  if (isPlainObject(cc) && cc.enabled === false) return { findings, warnings };
  const p = '.claude/settings.json';
  if (!ctx.allTracked.includes(p) && !ctx.untracked.includes(p)) return { findings, warnings };
  const waivers = readWaivers(moduleConfig(ctx.house, 'claude-code'), 'claude-code', ['agent-settings'], 'agent-config', warnings);
  if (isWaived(waivers, 'agent-settings', p)) return { findings, warnings };
  const raw = safeRead(join(ctx.repoRoot, p));
  let j;
  try { j = JSON.parse(raw); } catch { return { findings, warnings }; }
  const lines = raw.split(/\r?\n/);
  for (const s of RISKY_AGENT_SETTINGS) {
    const v = s.keys.reduce((o, k) => (isPlainObject(o) ? o[k] : undefined), j);
    if (!s.hit(v)) continue;
    const last = s.keys[s.keys.length - 1];
    const idx = lines.findIndex((l) => l.includes(`"${last}"`));
    findings.push(mk('agent-config', p, idx >= 0 ? idx + 1 : null, 'agent-settings', `commits \`${s.keys.join('.')}: ${JSON.stringify(v)}\`, which ${s.why}, for everyone who opens this repo. Move it to \`.claude/settings.local.json\` on the machine that needs it. Or record why with a {"check": "agent-settings", "why": "..."} entry in modules.claude-code.config.waivers.`));
  }
  return { findings, warnings };
}

// ── lockfile ─────────────────────────────────────────────────────────────

// #550: `npm ci` and `npm ls --all` compare the installed tree to manifest
// ranges, so they accept a lockfile whose workspace entry has drifted from its
// manifest (a caret range where the manifest pins exactly, which every later
// `npm install` rewrites) and an `allowScripts` entry naming a version the
// lock no longer installs (npm then skips that package's build script without
// failing). Runs for every tracked package.json outside node_modules (the root
// and nested ones, #656) whose own directory tracks the lockfile npm reads
// (npm-shrinkwrap.json first) and which declares `workspaces` or
// `allowScripts`; paths are reported repo-relative. A nested package.json with
// no lock of its own is a workspace of some parent lock, which covers it. A lock
// with no `packages` map (lockfileVersion 1) warns `lock-unevaluable` rather
// than passing, since it cannot be evaluated. An `allowScripts` key is
// `name@version`, compared with the lock; a bare `name` key is allowed with an
// `allow-scripts-unpinned` warning (the approval covers every version, so a new
// version's install script runs unreviewed) unless the lock installs nothing
// at that name, which is a stale-approval finding. The workspaces are the
// lock's own non-node_modules keys, so a glob in `workspaces` needs no
// expanding here. Offline; reads the manifests and the lock.
const LOCK_DEP_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const LOCK_FIX = 'run `npm install --package-lock-only --ignore-scripts` and commit the lockfile';

function checkLockfile(ctx) {
  const findings = [];
  const warnings = [];
  const dirs = [];
  for (const manifestPath of ctx.allTracked) {
    if (manifestPath !== 'package.json' && !manifestPath.endsWith('/package.json')) continue;
    if (manifestPath.split('/').includes('node_modules')) continue;
    dirs.push(manifestPath === 'package.json' ? '' : manifestPath.slice(0, -'/package.json'.length));
  }
  // A directory some tracked lock lists as a workspace is checked through that
  // lock, even if it tracks a lock of its own.
  const covered = new Set();
  for (const dir of dirs) {
    const lockName = ['npm-shrinkwrap.json', 'package-lock.json'].find((l) => ctx.allTracked.includes(dir ? `${dir}/${l}` : l));
    if (!lockName) continue;
    let lock;
    try { lock = JSON.parse(safeRead(join(ctx.repoRoot, dir ? `${dir}/${lockName}` : lockName))); } catch { continue; }
    if (!isPlainObject(lock) || !isPlainObject(lock.packages)) continue;
    for (const key of Object.keys(lock.packages)) {
      if (key === '' || key.startsWith('node_modules/') || key.includes('/node_modules/')) continue;
      covered.add(dir ? `${dir}/${key}` : key);
    }
  }
  for (const dir of dirs) {
    if (covered.has(dir)) continue;
    const r = checkLockfileRoot(ctx, dir);
    findings.push(...r.findings);
    warnings.push(...r.warnings);
  }
  return { findings, warnings };
}

function checkLockfileRoot(ctx, dir) {
  const findings = [];
  const warnings = [];
  const at = (rel) => (dir ? `${dir}/${rel}` : rel);
  const lockName = ['npm-shrinkwrap.json', 'package-lock.json'].find((l) => ctx.allTracked.includes(at(l)));
  if (!lockName) return { findings, warnings };
  const lockPath = at(lockName);
  const manifestPath = at('package.json');
  const readJson = (rel) => { try { const j = JSON.parse(safeRead(join(ctx.repoRoot, rel))); return isPlainObject(j) ? j : null; } catch { return null; } };
  const root = readJson(manifestPath);
  if (!root || (root.workspaces === undefined && root.allowScripts === undefined)) return { findings, warnings };
  const lock = readJson(lockPath);
  if (!lock) {
    findings.push(mk('lockfile', lockPath, null, 'lock-drift', `is not a readable JSON object, so it cannot be compared with the manifests: ${LOCK_FIX}.`));
    return { findings, warnings };
  }
  if (!isPlainObject(lock.packages)) {
    warnings.push(mk('lockfile', lockPath, null, 'lock-unevaluable', 'has no `packages` map (lockfileVersion 1), so the lockfile family cannot evaluate it against the manifests or allowScripts. Regenerate it with a current npm (`npm install --package-lock-only --ignore-scripts`) to get lockfileVersion 3.'));
    return { findings, warnings };
  }

  const show = (v) => (v === undefined ? 'absent' : JSON.stringify(v));
  const drift = (manifest, locked, label) => {
    for (const field of LOCK_DEP_FIELDS) {
      const want = isPlainObject(manifest[field]) ? manifest[field] : {};
      const have = isPlainObject(locked[field]) ? locked[field] : {};
      // npm drops a name listed in both `dependencies` and `optionalDependencies`
      // from the lock entry's `dependencies` and keeps it under the optional one.
      const optional = field === 'dependencies' && isPlainObject(manifest.optionalDependencies) ? manifest.optionalDependencies : {};
      for (const name of new Set([...Object.keys(want), ...Object.keys(have)])) {
        if (want[name] === have[name] || Object.hasOwn(optional, name)) continue;
        findings.push(mk('lockfile', lockPath, null, 'lock-drift', `has ${field}.${name} as ${show(have[name])} for ${label}, but ${label} says ${show(want[name])}. \`npm ci\` and \`npm ls --all\` accept this while the installed version satisfies both, and a later \`npm install\` rewrites it. Fix: ${LOCK_FIX}.`));
      }
    }
  };
  for (const key of Object.keys(lock.packages)) {
    if (key.startsWith('node_modules/') || key.includes('/node_modules/')) continue;
    const label = at(key === '' ? 'package.json' : `${key}/package.json`);
    const manifest = readJson(label);
    if (!manifest) {
      findings.push(mk('lockfile', lockPath, null, 'lock-workspace-missing', `has a workspace entry \`${key}\`, but ${label} is missing or not a JSON object. Remove the workspace from the lock or restore the manifest: ${LOCK_FIX}.`));
      continue;
    }
    drift(manifest, isPlainObject(lock.packages[key]) ? lock.packages[key] : {}, label);
  }

  for (const spec of Object.keys(isPlainObject(root.allowScripts) ? root.allowScripts : {})) {
    if (root.allowScripts[spec] === false) continue; // a deny, not an approval
    const sep = spec.lastIndexOf('@');
    const nameOnly = sep < 1 && spec !== '' && !spec.endsWith('@');
    const name = nameOnly ? spec : spec.slice(0, sep);
    const version = nameOnly ? undefined : spec.slice(sep + 1);
    if (!nameOnly && (sep < 1 || !version)) {
      findings.push(mk('lockfile', manifestPath, null, 'allow-scripts', `has an allowScripts key \`${spec}\` that is not a package name or of the form name@version, so it cannot be compared with the lock. Write it as \`<name>@<exact version>\`.`));
      continue;
    }
    const entry = lock.packages[`node_modules/${name}`];
    // A linked workspace has no version on its `node_modules/<name>` entry; its
    // own entry is at the path `resolved` names.
    const target = isPlainObject(entry) && entry.link === true && typeof entry.resolved === 'string' ? lock.packages[entry.resolved] : entry;
    const installed = isPlainObject(target) ? target.version : undefined;
    if (nameOnly) {
      if (installed === undefined) {
        findings.push(mk('lockfile', manifestPath, null, 'allow-scripts', `has allowScripts approving ${spec}, but ${lockPath} installs ${name}@(nothing), so the approval is stale. Fix: drop the entry, or write it as \`<name>@<exact version>\` once the package is installed.`));
      } else {
        warnings.push(mk('lockfile', manifestPath, null, 'allow-scripts-unpinned', `has an allowScripts key \`${spec}\` with no version, so the approval covers every version and a new version's install script runs unreviewed. Pin it as \`${name}@${installed}\` to review each upgrade.`));
      }
      continue;
    }
    if (installed !== version) {
      findings.push(mk('lockfile', manifestPath, null, 'allow-scripts', `has allowScripts approving ${spec}, but ${lockPath} installs ${name}@${installed === undefined ? '(nothing)' : installed}, so npm skips that package's build script without failing. Fix: edit the allowScripts version to ${installed === undefined ? 'the one the lock installs, or drop the entry' : installed}.`));
    }
  }
  return { findings, warnings };
}

// ── guard ────────────────────────────────────────────────────────────────

// branchPolicy "pr" is only a promise if something actually stops a commit on
// a protected branch. Three things can be that guard: a repo-local
// no-direct-master.sh, a repo-local settings.json PreToolUse hook, or the
// installed house plugin's own PreToolUse hook. When branchPolicy is "pr" and
// NONE of the first two is present, the repo is relying on the plugin being
// installed and enabled in every session, which the repo alone cannot verify;
// that is a warning, not a hard finding, because a correctly-installed plugin
// really does guard it. "Reachable guard" means a PreToolUse entry in
// .claude/settings.json whose matcher covers Bash and whose hooks array is
// non-empty. The plugin hook no longer defers to it (#580); this family only
// reports whether the repo carries a guard of its own. A hooks key alone, a PostToolUse logging hook, or a
// PreToolUse hook matching only other tools is not a branch guard, and settings.local.json is
// per-machine and gitignored, so the hook never reads it and neither does
// this; a guard that does not travel with the repo is not the repo's guard.
function settingsHasPreToolUseHook(repoRoot) {
  const p = join(repoRoot, '.claude', 'settings.json');
  if (!existsSync(p)) return false;
  let j;
  try { j = JSON.parse(readFileSync(p, 'utf8')); } catch { return false; }
  if (!(isPlainObject(j) && isPlainObject(j.hooks) && Array.isArray(j.hooks.PreToolUse))) return false;
  return j.hooks.PreToolUse.some(preToolUseEntryCoversBash);
}
// An entry counts only when it can see a git command: its own hooks array is
// non-empty and its matcher is absent, empty, `*`, or a regex matching `Bash`.
// A hook scoped to other tools (`Edit|Write`) guards something else, and
// certifying it reported protection the repo did not have (2026-09-20 audit).
// A matcher that is not a readable regex fails the test, so this family
// warns.
function preToolUseEntryCoversBash(e) {
  if (!isPlainObject(e) || !Array.isArray(e.hooks) || e.hooks.length === 0) return false;
  const m = e.matcher;
  if (m === undefined || m === '' || m === '*') return true;
  if (typeof m !== 'string') return false;
  try { return new RegExp(m).test('Bash'); } catch { return false; }
}

// ADR 0009: the recorded plugin-guard choice, house.json's top-level `guard`
// key. Only a WELL-FORMED record counts anywhere (a malformed one is a
// manifest finding and must not clear the guard warning), so the guard and
// manifest families share this one predicate and cannot disagree. The record
// is accepted by this CHECKER only; the plugin hook deliberately never reads
// it as a stand-down signal (a record that could disarm the hook would be the
// empty-file deferral hole all over again, one level up).
//
// #246: `by` says what the guard is. "plugin" is the installed plugin's hook,
// right for a solo repo. A team repo where the plugin is not installed for
// every contributor records "floor" (the vendored git hooks, which this
// checker verifies are tracked, plus remote branch protection) or "remote"
// (the server alone, which no offline check can see).
const GUARD_BY = ['plugin', 'floor', 'remote'];
function guardRecord(d) {
  const g = isPlainObject(d) ? d.guard : null;
  if (!isPlainObject(g)) return null;
  if (!GUARD_BY.includes(g.by) || !isNonEmptyString(g.why) || !isDate(g.decided)) return null;
  // An unknown key is malformed here too, or a record the manifest family
  // rejects would still buy guard-family silence and the two would disagree.
  if (!Object.keys(g).every((k) => ['by', 'decided', 'why'].includes(k))) return null;
  return g;
}

// #27: this certified a repo-local guard file by bare existsSync, so an empty
// or `exit 0` stub was reported here as protection. A line that is not blank,
// not a comment or shebang, and not a bare `exit 0` makes it substantive. The
// plugin hook no longer defers to such a file (#580), so this only decides
// whether the checker certifies one. Unreadable counts as NOT substantive,
// which warns rather than certifies.
function localGuardHookIsSubstantive(repoRoot) {
  const p = join(repoRoot, '.claude', 'hooks', 'no-direct-master.sh');
  if (!existsSync(p)) return false;
  let body;
  try { body = readFileSync(p, 'utf8'); } catch { return false; }
  return hookBodyIsSubstantive(body);
}
// The same predicate, taking a body instead of the one path, so the git-hook
// floor below and the repo-local hook above cannot drift apart: a guard file
// is substantive when it has one line that is not blank, not a comment or
// shebang, and not a bare `exit 0`.
function hookBodyIsSubstantive(body) {
  return body.split('\n').some((raw) => {
    const line = raw.trim();
    if (!line) return false;
    if (line.startsWith('#')) return false;
    if (line === 'exit') return false;
    return !/^exit\s+0$/.test(line);
  });
}

// #58 / ADR 0013: the three verdicts above describe the session-time text
// scan, which only ever sees a command a model typed. The floor that holds
// when no session is in the loop is the vendored git hooks, so the guard
// family checks those too: the seven files the github module renders under
// `.githooks/`, each tracked, executable in the index, and not a stub.
//
// `house-lib.sh` is in the list even though it is sourced rather than run.
// Every guard sources it and exits non-zero when the source fails, so a floor
// missing only the library fails every commit CLOSED: a repo in that state is
// not quietly unguarded, it is unable to commit at all, which is a defect the
// checker should name rather than a gap it should shrug at.
//
// THE FLOOR IS THESE SEVEN FILES, and three places have to say so: this list,
// `FLOOR_FILES` in plugins/house/hooks/arm-git-hooks.sh, and the `.githooks/`
// dests in plugins/house/modules/github/module.json. A list that drifted would
// let the checker call a floor complete that the arming script calls
// unrendered, so `tests/check/guard.test.mjs` reads all three and asserts they
// are the same set. Add a file to the floor in all three, or in none.
const GUARD_FLOOR_FILES = [
  '.githooks/house-lib.sh',
  '.githooks/pre-commit',
  '.githooks/pre-commit.d/10-house-branch',
  '.githooks/pre-push',
  '.githooks/pre-push.d/10-house-branch',
  '.githooks/reference-transaction',
  '.githooks/reference-transaction.d/10-house-branch',
];

// Whether THIS clone is armed (`core.hooksPath` pointing at `.githooks`) is
// deliberately never read here. ADR 0008: machine-local state is reported by
// `house doctor`, which asks `arm-git-hooks.sh --probe` (or, in a session where
// `house` is not on PATH, `--floor-status` below); the checker answers
// for the repo, so every clone of the same commit must get the same verdict.
// A checker that read git config would fail CI on a fresh runner and pass on
// the machine that armed itself once, which is the opposite of a gate.
function checkGuardFloor(ctx, d) {
  const findings = [];
  const warnings = [];
  const github = isPlainObject(d.modules) ? d.modules.github : undefined;
  // #246: the recorded choice decides what an absent floor means. "floor" says
  // the floor IS the guard, so absent is a defect; "remote" says the server is,
  // so an absent floor is the recorded state and not a warning.
  const by = (guardRecord(d) || {}).by;
  const absent = (where, message) => {
    if (by === 'floor') findings.push(mk('guard', where, null, 'floor', `guard.by is "floor", so the floor must be vendored, and it is not: ${message}`));
    else if (by !== 'remote') warnings.push(mk('guard', where, null, 'floor', message));
  };
  if (isPlainObject(github) && github.enabled === false) {
    absent('house.json',
      'branchPolicy is "pr" but the github module is off, so the git-hook floor is not vendored here: `.githooks/pre-commit`, `.githooks/pre-push`, `.githooks/reference-transaction` and their `.d/10-house-branch` guards come from that module. Nothing in this repo refuses a commit or a push on a protected branch when no session is in the loop. Enable the github module and run `house render --apply`, or keep it off and record what enforces the policy instead (a server-side ruleset, or a `deviations` entry saying why the floor is not wanted).');
    return { findings, warnings };
  }
  const modes = gitIndexModes(ctx.repoRoot, GUARD_FLOOR_FILES);
  const present = GUARD_FLOOR_FILES.filter((p) => modes.has(p) && existsSync(join(ctx.repoRoot, p)));
  const missing = GUARD_FLOOR_FILES.filter((p) => !present.includes(p));
  // A floor that is entirely absent is a WARNING: every repo adopted before
  // the floor shipped has none of these, and a warning is what tells that repo
  // to re-render without failing its gate on the day it upgrades.
  //
  // A floor that is PARTLY there is a FINDING. The files arrive together, from
  // one render, so a repo holding some of them was rendered and has since lost
  // the rest: a deleted `house-lib.sh` fails every commit closed, a deleted
  // `pre-push.d/10-house-branch` leaves the push path open, and neither is the
  // "has not upgraded yet" state the warning exists to be kind about.
  // Render writes the floor to disk and the index only learns of it at `git add`.
  // A floor that is on disk but unstaged is still not vendored where CI looks (the
  // committed state), so the verdict stands, but the cause is a missing stage and
  // sending the reader to re-render would be false.
  const unstaged = missing.filter((p) => existsSync(join(ctx.repoRoot, p)));
  // ADR 0027: the floor is vendored and armed under either policy, and what it
  // is for differs: under "pr" its branch guard, under "direct" its other hooks.
  const pr = d.branchPolicy === 'pr';
  const lead = pr ? 'branchPolicy is "pr"' : `branchPolicy is "${d.branchPolicy}" with the github module on`;
  const purpose = pr
    ? 'Those hooks are what refuses a commit or a push on a protected branch when no session is watching (ADR 0013)'
    : 'Under this policy their branch guard stands down, but their dispatchers are what run the secrets hooks under `.githooks/pre-commit.d/` (ADR 0027)';
  if (missing.length && present.length === 0 && unstaged.length) {
    absent('.githooks',
      `${lead} and the git-hook floor is rendered on disk but not staged: ${unstaged.map((p) => `\`${p}\``).join(', ')} ${unstaged.length === 1 ? 'is' : 'are'} missing from the index, so a commit or CI would not carry the floor. Run \`git add .githooks/\` and commit it.`);
  } else if (missing.length && present.length === 0) {
    absent('.githooks',
      `${lead} but the git-hook floor is not vendored here: ${missing.map((p) => `\`${p}\``).join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing from the index. ${purpose}, and a repo rendered before the floor shipped has none of them. Run \`house render --apply\` to vendor them, then arm them once per clone: \`git config core.hooksPath "$(pwd)/.githooks"\` (render and every session start arm them too; \`house doctor\` reports whether this clone is armed).`);
  } else if (missing.length) {
    findings.push(mk('guard', '.githooks', null, 'floor',
      `the git-hook floor is vendored here but incomplete: ${missing.map((p) => `\`${p}\``).join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing from the index while the rest of the floor is present. One render writes all ${GUARD_FLOOR_FILES.length} files, so this repo had them and lost some. Each one is load-bearing: \`house-lib.sh\` is sourced by all three guards, which exit non-zero when the source fails, so a missing library fails every commit closed; a missing \`.d/10-house-branch\` leaves that path silently open. Restore them with \`house render --apply\` and commit the result.`));
  }
  for (const p of present) {
    const mode = modes.get(p);
    if (mode !== '100755') {
      findings.push(mk('guard', p, null, 'floor',
        `the git-hook floor file \`${p}\` is tracked with mode ${mode}, not 100755. Git silently skips a hook it cannot execute, and the house dispatcher rescues a \`.d\` guard that lost the bit only by running it under \`bash\` and warning on every run, so a floor file tracked 100644 either stops enforcing the branch policy in every fresh clone or nags in every one. The mode travels in the index, so this is a repo defect a PR fixes and not machine state: \`chmod +x ${p} && git update-index --chmod=+x ${p}\` (or \`house render --apply\`, which restores the bit), then commit the mode.`));
      continue;
    }
    if (!hookBodyIsSubstantive(safeRead(join(ctx.repoRoot, p)))) {
      findings.push(mk('guard', p, null, 'floor',
        `the git-hook floor file \`${p}\` is vendored but does nothing: every line is blank, a comment, or a bare \`exit 0\`. A hook that exits 0 for every commit is a floor in name only, and the repo reports a branch policy it does not enforce. Restore the vendored copy with \`house render --apply\`, or, if this file is meant to be the repo's own guard, give it a real body.`));
    }
  }
  return { findings, warnings };
}

// ADR 0015: one verdict line per declared target, as info, since a verdict is
// not a defect. Printed only when house.json declares `targets`, so a repo on
// the implicit ["claude-code"] reads exactly what it read before. Findings are
// only what a repo can fix: codex or gemini with no block in AGENTS.md (when
// the lock records one, tamper owns the report), and gemini left unwired.
const TARGET_AGENT_NAMES = { codex: 'Codex', gemini: 'Gemini CLI' };
// Targets whose agent loads the house-rules plugin: its SessionStart hook arms the floor.
const PLUGIN_HOOK_NOTES = {
  codex: 'the house-rules plugin SessionStart hook arms the floor once installed and trusted; no tool-call hook',
};
function geminiReadsAgents(repoRoot) {
  if (/^\s*@(\.\/)?AGENTS\.md\s*$/m.test(safeRead(join(repoRoot, 'GEMINI.md')))) return true;
  try {
    const j = JSON.parse(readFileSync(join(repoRoot, '.gemini', 'settings.json'), 'utf8'));
    const f = isPlainObject(j) && isPlainObject(j.context) ? j.context.fileName : undefined;
    return (Array.isArray(f) ? f : [f]).includes('AGENTS.md');
  } catch { return false; }
}
function checkTargets(ctx, d) {
  const findings = [];
  const info = [];
  if (!Array.isArray(d.targets)) return { findings, info };
  const targets = TARGETS.filter((t) => d.targets.includes(t));
  const pr = d.branchPolicy === 'pr';
  for (const t of targets) {
    info.push(mk('guard', 'house.json', null, 'target', t === 'claude-code'
      ? `claude-code: instructions via .claude/rules/house/ (loaded by path); guard = ${pr ? 'PreToolUse hook plus git floor' : 'none (branchPolicy direct)'}; load = verifiable (InstructionsLoaded; \`house doctor\` reports it)`
      : `${t}: instructions via AGENTS.md block; guard = ${pr ? `git floor plus remote ruleset (${PLUGIN_HOOK_NOTES[t] || 'no native hook yet'})` : 'none (branchPolicy direct; no native hook yet)'}; load = unverified (${TARGET_AGENT_NAMES[t]} fires no load event)`));
  }
  if (targets.includes('codex') || targets.includes('gemini')) {
    const lockHasBlock = (readLockEntries(ctx.repoRoot) || []).some((e) => isPlainObject(e) && e.path === 'AGENTS.md' && e.kind === 'block');
    const abs = join(ctx.repoRoot, 'AGENTS.md');
    if (!lockHasBlock && (!existsSync(abs) || agentsBlock(safeRead(abs)).status === 'absent')) {
      findings.push(mk('guard', 'AGENTS.md', null, 'target', `targets names ${targets.filter((t) => t !== 'claude-code').join(' and ')}, which read the house rules only through the house-managed block in AGENTS.md, and there is none. Run \`house render --apply\` to write it; your own AGENTS.md text is kept.`));
    }
  }
  const geminiSpecial = targets.includes('gemini') ? specialFileKind(join(ctx.repoRoot, 'GEMINI.md')) : null;
  if (geminiSpecial) {
    findings.push(mk('guard', 'GEMINI.md', null, 'target', `GEMINI.md is ${geminiSpecial}, not a regular file; refusing to open it, so whether it points at AGENTS.md is unknown. Replace it with a file.`));
  } else if (targets.includes('gemini') && !geminiReadsAgents(ctx.repoRoot)) {
    findings.push(mk('guard', 'GEMINI.md', null, 'target', 'targets names gemini, but Gemini CLI reads GEMINI.md, not AGENTS.md, and nothing here points it at AGENTS.md. Add an `@AGENTS.md` import line to GEMINI.md (`house render --apply` writes one when GEMINI.md is absent), or name "AGENTS.md" in `.gemini/settings.json` context.fileName.'));
  }
  return { findings, info };
}

// `--floor-status` (#266): the one read of machine state in this file, and a
// separate mode, never part of a family run (ADR 0008 above). In a session
// `house` is not on PATH and the PreToolUse guard refuses to scan some
// hooks-path reads, so an agent had no way to learn whether the pre-commit
// floor (secret scanning included) ran on what it committed. This answers with
// `git config` through child_process, so no command text is involved. It
// reports and exits 0 on every machine: a CI runner is never armed, so CI must
// not fail on it. Byte-identity is checked against the LOCK's hashes, not the
// installed plugin's copy; the guard's own armed test takes that copy, or the
// one merged on the remote's default branch (ADR 0029).
function floorStatus(repoRoot) {
  if (!repoRoot) {
    return { armed: false, basis: 'lock', reason: 'not inside a git work tree', hooksPath: null, hooksPathResolves: false, filesMatchLock: false, mismatched: [], missing: [], unlocked: [], hooksDirMatchesHead: false, dirExtra: [], dirAbsent: [], gitVersionOk: false };
  }
  const gitOut = (args, cwd = repoRoot) => {
    try { return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
  };
  const real = (p) => { try { return realpathSync(p); } catch { return null; } };
  const hooksPath = gitOut(['config', '--get', 'core.hooksPath']) || null;
  // A linked worktree reads its hooks path from the main checkout's config, so
  // the floor it owns may be the main checkout's.
  const common = gitOut(['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const mainRoot = common && basename(common) === '.git' ? dirname(common) : repoRoot;
  let owner = null;
  let hooksDir = join(repoRoot, '.githooks');
  if (hooksPath) {
    const resolved = hooksPath.startsWith('~') ? join(homedir(), hooksPath.slice(1)) : resolve(repoRoot, hooksPath);
    const rp = real(resolved);
    for (const root of [repoRoot, mainRoot]) {
      const rf = real(join(root, '.githooks'));
      if (rp && rf && rp === rf) { owner = root; hooksDir = resolved; break; }
    }
  }
  const hooksPathResolves = owner !== null;

  const hashes = loadLockManagedHashes(repoRoot);
  const mismatched = [];
  const missing = [];
  const unlocked = [];
  for (const p of GUARD_FLOOR_FILES) {
    const abs = join(hooksDir, p.slice('.githooks/'.length));
    let st = null;
    try { st = statSync(abs); } catch { /* absent */ }
    if (!st || !st.isFile()) { missing.push(p); continue; }
    // access(X_OK), what git and the guard's -x ask: a group-only or other-only
    // execute bit does not make the hook runnable for this user.
    try { accessSync(abs, fsConstants.X_OK); } catch { mismatched.push(p); continue; }
    const want = hashes.get(p);
    if (want === undefined) { unlocked.push(p); continue; }
    try {
      if (sha256Hex(managedBody(readFileSync(abs, 'utf8'))) !== want) mismatched.push(p);
    } catch { mismatched.push(p); }
  }
  const filesMatchLock = missing.length === 0 && mismatched.length === 0 && unlocked.length === 0;

  // The regular files on disk under the hooks dir against the tree at HEAD,
  // plus a clean status: an ignored or planted file is exactly what to catch.
  let hooksDirMatchesHead = false;
  const dirExtra = [];
  const dirAbsent = [];
  if (owner) {
    const tracked = new Set((gitOut(['ls-tree', '-r', '--name-only', 'HEAD', '--', '.githooks'], owner) || '').split('\n').filter(Boolean));
    const onDisk = new Set();
    const walk = (dir, prefix) => {
      let ents = [];
      try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (e.isDirectory()) walk(join(dir, e.name), `${prefix}${e.name}/`);
        else if (e.isFile()) onDisk.add(`${prefix}${e.name}`);
      }
    };
    walk(hooksDir, '.githooks/');
    for (const f of onDisk) if (!tracked.has(f)) dirExtra.push(f);
    for (const f of tracked) if (!onDisk.has(f)) dirAbsent.push(f);
    const status = gitOut(['status', '--porcelain', '--untracked-files=all', '--', '.githooks'], owner);
    hooksDirMatchesHead = dirExtra.length === 0 && dirAbsent.length === 0 && status === '';
  }

  const ver = (gitOut(['--version']) || '').match(/(\d+)\.(\d+)/);
  const gitVersionOk = !!ver && (Number(ver[1]) > 2 || (Number(ver[1]) === 2 && Number(ver[2]) >= 28));
  const armed = hooksPathResolves && filesMatchLock && hooksDirMatchesHead && gitVersionOk;
  return { armed, basis: 'lock', reason: null, hooksPath, hooksPathResolves, filesMatchLock, mismatched, missing, unlocked, hooksDirMatchesHead, dirExtra, dirAbsent, gitVersionOk };
}

function formatFloorStatus(s) {
  const lines = [`floor: ${s.armed ? 'ARMED' : 'NOT ARMED'}${s.reason ? ` (${s.reason})` : ''}`];
  lines.push(`  core.hooksPath: ${s.hooksPath === null ? '(unset)' : s.hooksPath}${s.hooksPathResolves ? ' (this repo\'s .githooks)' : s.hooksPath === null ? '' : ' (not this repo\'s .githooks)'}`);
  const bad = [...s.missing.map((p) => `${p} (missing)`), ...s.mismatched.map((p) => `${p} (edited or not executable)`), ...s.unlocked.map((p) => `${p} (not in the lock)`)];
  lines.push(`  floor files match the lock: ${s.filesMatchLock ? 'yes' : `NO: ${bad.join(', ')}`}`);
  lines.push(`  hooks dir matches HEAD: ${s.hooksDirMatchesHead ? 'yes' : s.hooksPathResolves ? `NO${s.dirExtra.length ? `; not tracked: ${s.dirExtra.join(', ')}` : ''}${s.dirAbsent.length ? `; absent on disk: ${s.dirAbsent.join(', ')}` : ''}` : 'not checked (hooks path is not this repo\'s floor)'}`);
  lines.push(`  git 2.28 or newer: ${s.gitVersionOk ? 'yes' : 'NO (reference-transaction cannot cover history)'}`);
  lines.push('  Byte-identity is checked against the lock, not the installed plugin. A CI runner is never armed; this mode always exits 0, so CI must not gate on it.');
  if (!s.armed) lines.push('  To arm: `house render --apply`, or set the hooks path to this repo\'s .githooks from the main checkout.');
  return lines.join('\n');
}

// #888: this family judges the working tree, which is what the next commit will
// carry, while the hooks read HEAD first. With an uncommitted edit the two can
// differ, so say which one governs. Only whether an edit exists is asked, never
// what HEAD's policy is: that reading has one home, house-lib.sh (ADR 0027).
function uncommittedHouseInfo(repoRoot) {
  let out = '';
  try {
    out = execFileSync('git', ['diff', '--name-only', '--diff-filter=M', 'HEAD', '--', 'house.json'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { /* no commit yet: the hooks read the working tree too */ }
  if (!out.trim()) return [];
  return [mk('guard', 'house.json', null, 'guard', 'house.json has uncommitted edits. This check reads the working tree; the git hooks and the plugin\'s guard read house.json at HEAD, so the committed branch policy governs until the edit is committed, and on a protected branch until it lands there (ADR 0027).')];
}

function checkGuard(ctx) {
  const warnings = [];
  const d = ctx.house.data;
  if (!isPlainObject(d)) return { findings: [], warnings };
  const tgt = checkTargets(ctx, d);
  tgt.info.push(...uncommittedHouseInfo(ctx.repoRoot));
  if (d.branchPolicy !== 'pr') {
    // ADR 0027: under "direct" the session verdicts have nothing to guard, but
    // the floor is still armed for its other hooks (the secrets scaffolds among
    // them), so a vendored floor is held to the same integrity checks. With the
    // github module off there is no floor and nothing to say.
    const github = isPlainObject(d.modules) ? d.modules.github : undefined;
    if (isPlainObject(github) && github.enabled === false) return { findings: tgt.findings, warnings, info: tgt.info };
    const floor = checkGuardFloor(ctx, d);
    return { findings: [...tgt.findings, ...floor.findings], warnings: [...warnings, ...floor.warnings], info: tgt.info };
  }
  const hookPath = join(ctx.repoRoot, '.claude', 'hooks', 'no-direct-master.sh');
  const repoHook = localGuardHookIsSubstantive(ctx.repoRoot);
  const stubHook = !repoHook && existsSync(hookPath);
  const settingsPreHook = settingsHasPreToolUseHook(ctx.repoRoot);
  // The three session-time verdicts, unchanged. Exactly one of them can fire,
  // and the floor verdict below is independent of all three: the text scan and
  // the git hooks answer different questions and a repo needs both.
  if (stubHook && !settingsPreHook && !guardRecord(d)) {
    warnings.push(mk('guard', '.claude/hooks/no-direct-master.sh', null, 'guard',
      'branchPolicy is "pr" and this repo-local guard file exists but does nothing: every line is blank, a comment, or a bare `exit 0`. It is not a guard; the plugin\'s hook enforces the policy whether or not it exists. Either give the file a real guard body, or delete it.'));
  } else if (!repoHook && !settingsPreHook && !guardRecord(d)) {
    warnings.push(mk('guard', 'house.json', null, 'guard',
      'branchPolicy is "pr" but no reachable branch guard was found in the repo: no `.claude/hooks/no-direct-master.sh`, no PreToolUse hook in `.claude/settings.json`, and no recorded guard choice. Wire a PreToolUse hook, vendor the hook file, or record the guard with a dated why: `"guard": {"by": "plugin", "decided": "YYYY-MM-DD", "why": "..."}` in house.json. "plugin" fits a solo repo; a team repo where the plugin is not installed for everyone records "floor" (the vendored git hooks plus remote branch protection; the checker then requires the floor to be vendored) or "remote" (the server alone; the checker cannot verify it). `house doctor` shows whether the choice is recorded. The session-time scan is only half of it: the git-hook floor under `.githooks/` is what holds when no session is in the loop, and it is reported separately below.'));
  }
  const floor = checkGuardFloor(ctx, d);
  const info = [...(tgt.info || [])];
  const rec = guardRecord(d);
  if (rec && rec.by === 'remote') {
    const floorAbsent = gitIndexModes(ctx.repoRoot, GUARD_FLOOR_FILES).size === 0;
    info.push(mk('guard', 'house.json', null, 'guard', `guard.by is "remote" (decided ${rec.decided}): the server's branch protection is recorded as the guard. This checker cannot see branch protection, so the record is taken on trust; confirm the ruleset in the host's settings.${floorAbsent ? ' The git-hook floor is not vendored here, so the server is the only guard when no session is in the loop.' : ''}`));
  }
  return { findings: [...tgt.findings, ...floor.findings], warnings: [...warnings, ...floor.warnings], info };
}

// ── CLI / orchestration ──────────────────────────────────────────────────

function parseColoadFloor(v) {
  if (/^\d+$/.test(v || '')) return Number(v);
  process.stderr.write(`house check: --coload-floor needs a non-negative integer (got ${JSON.stringify(v ?? '')}); ignoring it\n`);
  return null;
}

function parseArgs(argv) {
  const out = { only: null, json: false, acceptLengths: false, repo: null, floorStatus: false, coloadFloor: null, coloadFor: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--accept-lengths') out.acceptLengths = true;
    else if (a === '--floor-status') out.floorStatus = true;
    else if (a === '--repo') out.repo = argv[++i];
    else if (a.startsWith('--repo=')) out.repo = a.slice('--repo='.length);
    else if (a.startsWith('--coload-floor=')) out.coloadFloor = parseColoadFloor(a.slice('--coload-floor='.length));
    else if (a === '--coload-floor') out.coloadFloor = parseColoadFloor(argv[++i]);
    else if (a.startsWith('--coload-for=')) out.coloadFor = a.slice('--coload-for='.length);
    else if (a === '--coload-for') out.coloadFor = argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? '' : argv[++i];
    else if (a === '--only') out.only = (argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith('--only=')) out.only = a.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean);
  }
  return out;
}

function formatLine(f) {
  const loc = f.line ? `${f.path}:${f.line}` : f.path;
  return `${loc} [${f.kind}] ${f.message}`;
}

function report({ families, results, findings, warnings, info, scannedDocs, coloadWorst, coloadSets, coloadBytes, coloadFloor, json }) {
  if (json) {
    console.log(JSON.stringify({ findings, warnings, info, scannedDocs, coloadWorst, coloadSets, coloadBytes }, null, 2));
    return;
  }
  for (const fam of families) {
    const r = results[fam];
    if (!r) continue;
    if (r.skipped) { console.log(`== ${fam} == (skipped: house.json unusable)`); continue; }
    // Info lines (ADR 0015's per-target verdict) print but never count: the
    // summary below tallies findings and warnings only.
    const famInfo = arr(r.info);
    if (r.findings.length === 0 && r.warnings.length === 0 && famInfo.length === 0) continue;
    console.log(`== ${fam} ==`);
    for (const f of r.findings) console.log(formatLine(f));
    for (const w of r.warnings) console.log(`${formatLine(w)}  (warning)`);
    for (const i of famInfo) console.log(`${formatLine(i)}  (info)`);
  }
  if (coloadFloor !== null && results.coload && !results.coload.skipped) {
    console.log(`== coload sets >= ${coloadFloor} lines ==`);
    if (coloadSets.length === 0) console.log('(none)');
    for (const s of coloadSets) console.log(`co-load ${s.sum} lines on ${s.paths} path(s), e.g. ${s.path}, from: ${s.rules.map((r) => `${r.file} (${r.lines})`).join(', ')}`);
  }
  const famSummaries = families
    .map((f) => {
      const r = results[f] || { findings: [], warnings: [] };
      const bits = [];
      if (r.findings.length) bits.push(`${r.findings.length} finding(s)`);
      if (r.warnings.length) bits.push(`${r.warnings.length} warning(s)`);
      return bits.length ? `${f}: ${bits.join(', ')}` : null;
    })
    .filter(Boolean);
  console.log('');
  console.log(`Summary: ${findings.length} finding(s), ${warnings.length} warning(s)${famSummaries.length ? ` -- ${famSummaries.join('; ')}` : ''}`);
  if (findings.length) {
    // A refusal that does not name its remedies gets worked around instead of
    // fixed. Every family's finding resolves one of these three ways.
    console.log('');
    console.log('Fix a finding one of three ways:');
    console.log('  1. change the document, so it describes what the code actually does');
    console.log('  2. change the code, so the document was right all along');
    console.log('  3. record the exception with its reason: a `docs-drift-ignore` marker for a token,');
    console.log('     a house.json `deviations` entry for a policy, a `ratchetRaises` entry for a limit');
    console.log('     (a ratchetRaises entry applies on the next run, with nothing else to run)');
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  let families = ALL_FAMILIES.slice();
  if (args.only) {
    const unknown = args.only.filter((f) => !ALL_FAMILIES.includes(f));
    if (unknown.length) process.stderr.write(`house check: ignoring unknown --only name(s): ${unknown.join(', ')}\n`);
    families = args.only.filter((f) => ALL_FAMILIES.includes(f));
  }

  if (args.floorStatus) {
    let root = null;
    try { root = args.repo ? resolve(process.cwd(), args.repo) : git(process.cwd(), ['rev-parse', '--show-toplevel']).trim(); } catch { /* not a work tree */ }
    const s = floorStatus(root);
    console.log(args.json ? JSON.stringify({ floorStatus: s }, null, 2) : formatFloorStatus(s));
    return;
  }

  let repoRoot;
  if (args.repo) {
    repoRoot = resolve(process.cwd(), args.repo);
  } else {
    try {
      repoRoot = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
    } catch (e) {
      process.stderr.write(`house check: not a git repository and no --repo given (${e.message})\n`);
      process.exit(2);
    }
  }

  const house = loadHouseJson(repoRoot);
  const houseUnusable = !house.present || house.data === null;
  const needsHouse = families.some((f) => NEEDS_HOUSE_JSON.has(f));

  // #151: a file still in the index but gone from disk (a removal not yet
  // staged, as `house disable` and render's orphan sweep leave) is not a
  // document to check: read as empty, it failed every required section. One
  // extra `git ls-files --deleted` call, not a stat per path. Tamper reads the
  // lock, not this list, so a managed file the lock names stays `[missing]`.
  const deletedFromDisk = new Set(gitLsFilesZ(repoRoot, ['--deleted']));
  const allTracked = gitLsFilesZ(repoRoot).filter((f) => !deletedFromDisk.has(f));
  // Untracked and not ignored: what the next `add -A` would stage. A check that
  // judges a new file by its content reads it, so a run before staging agrees
  // with the run after: drift (#251), the em dash scan in shape (#304), coload
  // (#664), and workflows, minutes and agent-config (#957). A family that does
  // not read it stays on the tracked set.
  const untracked = gitLsFilesZ(repoRoot, ['--others', '--exclude-standard']);

  const ctx = {
    repoRoot, house, houseUnusable, allTracked, untracked, json: args.json,
    acceptLengths: args.acceptLengths, familiesRun: new Set(families),
    pendingRatchetTighten: [], coloadFloor: args.coloadFloor,
    rulesListLocked: lockRecordsRulesList(repoRoot),
  };

  if (args.coloadFor !== null) {
    const fail = (msg) => { process.stderr.write(`house check: ${msg}\n`); process.exitCode = 2; };
    if (args.coloadFor === '') return fail('--coload-for needs a path (repo-relative, or absolute inside the repo)');
    if (houseUnusable) return fail('--coload-for needs a usable house.json; none was found');
    const r = coloadFor(ctx, args.coloadFor);
    if (r.error) return fail(`--coload-for: ${r.error}`);
    if (args.json) console.log(JSON.stringify({ coloadFor: r }, null, 2));
    else {
      console.log(`== co-load for ${r.path} ==`);
      if (r.rules.length === 0) console.log(`no rule loads on ${r.path}`);
      for (const x of r.rules) console.log(`${x.file} (${x.lines})`);
      console.log(`total: ${r.sum} lines (ceiling ${r.ceiling})`);
    }
    return;
  }

  if (args.acceptLengths && !args.json) console.log('note: --accept-lengths is no longer needed; a ratchetRaises entry applies on its own. The flag is accepted and does nothing.');

  const results = {};
  const allFindings = [];
  const allWarnings = [];
  const allInfo = [];
  let scannedDocs = [];
  let coloadWorst = null;
  let coloadSets = [];
  let coloadBytes = null;

  for (const fam of families) {
    if (NEEDS_HOUSE_JSON.has(fam) && houseUnusable) {
      const findings = fam === 'manifest' && house.special
        ? [mk('manifest', 'house.json', null, 'manifest', `house.json is ${house.special}, not a regular file; refusing to open it. Replace it with a file.`)]
        : [];
      results[fam] = findings.length ? { findings, warnings: [] } : { findings, warnings: [], skipped: true };
      allFindings.push(...findings);
      continue;
    }
    let r;
    switch (fam) {
      case 'drift': r = checkDrift(ctx); scannedDocs = r.scanned || []; break;
      case 'todo': r = checkTodo(ctx); break;
      case 'tamper': r = checkTamper(ctx); break;
      case 'behind': r = checkBehind(ctx); break;
      case 'shape': r = checkShape(ctx); break;
      case 'lengths': r = checkLengths(ctx); break;
      case 'coload': r = checkCoload(ctx); coloadWorst = r.worst || null; coloadSets = r.sets || []; coloadBytes = r.bytesSet || null; break;
      case 'manifest': r = checkManifest(ctx); break;
      case 'minutes': r = checkMinutes(ctx); break;
      case 'guard': r = checkGuard(ctx); break;
      case 'workflows': r = checkWorkflows(ctx); break;
      case 'agent-config': r = checkAgentConfig(ctx); break;
      case 'lockfile': r = checkLockfile(ctx); break;
      default: r = { findings: [], warnings: [] };
    }
    results[fam] = r;
    allFindings.push(...r.findings);
    allWarnings.push(...r.warnings);
    allInfo.push(...arr(r.info));
  }

  maybeWriteRatchet(ctx, allFindings.length);

  report({ families, results, findings: allFindings, warnings: allWarnings, info: allInfo, scannedDocs, coloadWorst, coloadSets, coloadBytes, coloadFloor: args.coloadFloor, json: args.json });

  let exitCode = 0;
  if (houseUnusable && needsHouse) exitCode = 2;
  else if (allFindings.length > 0) exitCode = 1;
  // Not process.exit: a piped stdout is async and an exit here cuts the report
  // off at the pipe buffer (#165).
  process.exitCode = exitCode;
}

main();
