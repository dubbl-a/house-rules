# What instruction text each session and agent was handed: at start, and on demand when it touched a file.
# Reads the `instructions` and `nested_memory` records of the transcripts, so it counts bytes Claude received, not file sizes.
# PROJECT_GLOB is one project folder pattern or several split by commas. --since YYYY-MM-DD sets the window.
import collections, glob, json, os, statistics as st, sys
from concurrent.futures import ProcessPoolExecutor

HOME = os.path.expanduser('~/.claude')
SINCE = sys.argv[sys.argv.index('--since') + 1] if '--since' in sys.argv else '0000'

def label(path):
    p = path or '?'
    if '/.claude/rules/house/' in p: return 'house ' + os.path.basename(p)
    if '/.claude/rules/' in p: return "repo's own rules"
    if p.startswith(HOME + '/projects/'): return 'memory index'
    if p.startswith(HOME): return 'user CLAUDE.md'
    return os.path.basename(p)

def size(content):
    text = content.get('content') if isinstance(content, dict) else content
    return len(str(text or '').encode())

def scan(f):
    kind = 'main' if '/subagents/' not in f else 'workflow agent' if '/workflows/' in f else 'subagent'
    first, start, later = None, [], collections.Counter()
    for line in open(f, errors='replace'):
        if '"attachment"' not in line and first: continue
        try: r = json.loads(line)
        except ValueError: continue
        first = first or r.get('timestamp')
        a = r.get('attachment')
        if not isinstance(a, dict): continue
        if a.get('type') == 'instructions':
            start.append([(label(x.get('path')), size(x.get('content'))) for x in a.get('files') or [] if isinstance(x, dict)])
        elif a.get('type') == 'nested_memory': later[label(a.get('path'))] += size(a.get('content'))
    return (kind, start, later) if first and first[:10] >= SINCE else None

if __name__ == '__main__':
    files = [f for p in os.environ['PROJECT_GLOB'].split(',') for f in glob.glob(f'{HOME}/projects/{p}/**/*.jsonl', recursive=True)
             if ('/subagents/' not in f or os.path.basename(f).startswith('agent-')) and (SINCE == '0000' or os.path.getmtime(f) >= __import__('time').mktime(__import__('time').strptime(SINCE, '%Y-%m-%d')))]
    with ProcessPoolExecutor(max_workers=max(1, (os.cpu_count() or 3) // 3)) as ex: rows = [r for r in ex.map(scan, sorted(set(files)), chunksize=16) if r]
    for kind in ('main', 'subagent', 'workflow agent'):
        mine = [r for r in rows if r[0] == kind]
        records = [s for r in mine for s in r[1]]
        by, later = collections.Counter(), collections.Counter()
        for s in records:
            for name, n in s: by[name] += n
        for r in mine: later.update(r[2])
        show = lambda c: ', '.join(f'{k} {100 * v / max(1, sum(c.values())):.1f}%' for k, v in c.most_common(8))
        print(f'{kind}: {len(mine)}; at start {sum(by.values()) / 1e6:.1f} MB, median {st.median([sum(n for _, n in s) for s in records] or [0]):.0f} bytes a record: {show(by)}')
        print(f'    on demand {sum(later.values()) / 1e6:.1f} MB: {show(later)}')
