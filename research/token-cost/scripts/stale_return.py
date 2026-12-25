"""Run three ways back into a stale session and print what each request cost.

    python3 -I stale_return.py run <transcript.jsonl> <questions.txt> <handoff.txt> <outdir> <repo dir>
    python3 -I stale_return.py table <transcript.jsonl> <outdir>

`run` spends money (about $4 for a 220k-token session on Opus 5.6). It never writes to the
transcript: arms A and B resume it with --fork-session, and arm C starts fresh from the handoff.
A = plain resume, B = /compact first, C = handoff. Each arm gets the questions, then three short
follow-ups, in one session. Every result is saved as <outdir>/<arm><n>.json. Exits 1 when an arm
fails or an arm other than B holds a compaction.
"""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

MODEL = 'claude-opus-5-6'
P = (4, 5, 8, 0.2, 20)  # in, w5, w1, read, out per MTok, the claude-opus-5-6 row of plugins/house/scripts/cost-report.mjs
RULES = 'Answer from what is already in this conversation. Call no tool. Where it is not there, write "not in history".\n\n'
FOLLOWUPS = ['What was the last piece of work finished? Two sentences.',
             'Which open item would you pick up first, and why? Two sentences.',
             'Which files, issues or pull requests does that item touch? A short list.']


def ask(prompt, extra, cwd, out):
    cmd = ['claude', '-p', '--model', MODEL, '--output-format', 'json', '--permission-mode', 'plan',
           '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}'] + extra
    r = subprocess.run(cmd, input=prompt, capture_output=True, text=True, cwd=cwd, env={**os.environ, 'DISABLE_AUTO_COMPACT': '1'})
    if r.returncode != 0: raise RuntimeError('%s: exit %d: %s %s' % (out, r.returncode, r.stdout[-800:], r.stderr[-800:]))
    d = json.loads(r.stdout)
    if isinstance(d, list): d = [e for e in d if e.get('type') == 'result'][-1]  # a stale task notification can add an empty result before the answer's
    if d.get('is_error'): raise RuntimeError('%s: %s' % (out, r.stdout[-800:]))
    with open(out, 'w') as f: json.dump(d, f, indent=1)
    return d['session_id']


def arm(name, first, steps, cwd, outdir):
    sid = None
    for i, prompt in enumerate(steps):
        sid = ask(prompt, first if sid is None else ['--resume', sid], cwd, os.path.join(outdir, '%s%d.json' % (name, i)))
    return sid


def boundaries(path):
    n = 0
    for line in open(path, errors='replace'):
        if '"compact_boundary"' not in line: continue
        try: n += json.loads(line).get('subtype') == 'compact_boundary'
        except Exception: pass
    return n


def run(transcript, questions, handoff, outdir, cwd):
    os.makedirs(outdir, exist_ok=True)
    source = os.path.splitext(os.path.basename(transcript))[0]
    before = boundaries(transcript)
    q = RULES + open(questions).read()
    fork = ['--resume', source, '--fork-session']
    arms = {'A': (fork, [q] + FOLLOWUPS), 'B': (fork, ['/compact', q] + FOLLOWUPS),
            'C': ([], ['A handoff from an earlier session:\n\n' + open(handoff).read() + '\n\n' + q] + FOLLOWUPS)}
    with ThreadPoolExecutor(3) as pool:
        jobs = {n: pool.submit(arm, n, first, steps, cwd, outdir) for n, (first, steps) in arms.items()}
        bad = 0
        for n, job in jobs.items():
            try: sid = job.result()
            except Exception as err: print(n, 'FAILED', err); bad = 1; continue
            got = boundaries(os.path.join(os.path.dirname(transcript), sid + '.jsonl'))
            want = {'A': before, 'B': before + 1, 'C': 0}[n]
            print(n, sid, 'compactions', got, 'expected', want)
            bad |= got != want
    return bad


def totals(usage):
    u = usage.get(MODEL, {}); w1 = u.get('cacheCreationEphemeral1hInputTokens', 0)
    return (u.get('inputTokens', 0), u.get('cacheCreationInputTokens', 0) - w1, w1, u.get('cacheReadInputTokens', 0), u.get('outputTokens', 0),
            sum(m['costUSD'] for m in usage.values()))


def table(transcript, outdir):
    """Each row is a difference of running totals: a fork starts from the source session's, and /compact fills in no other field."""
    states = [json.loads(l) for l in open(transcript, errors='replace') if l.startswith('{"type":"cost-state"')]
    start = totals(states[-1]['modelUsage'])
    print('| Request | Input | Write 5m | Write 1h | Read | Output | Cost | Priced from tokens | Arm so far |\n|---|---|---|---|---|---|---|---|---|')
    files = sorted(x for x in os.listdir(outdir) if x[0] in 'ABC' and x.endswith('.json'))
    for f in files:
        base = (0,) * 6 if f[0] == 'C' else start
        if f[1] == '0': prev = base
        now = totals(json.load(open(os.path.join(outdir, f)))['modelUsage'])
        t = [a - b for a, b in zip(now, prev)]; prev = now
        print('| %s | %s | $%.3f | $%.3f | $%.3f |' % (f[:-5], ' | '.join(f'{x:,}' for x in t[:5]), t[5], sum(a * b for a, b in zip(t, P)) / 1e6, now[5] - base[5]))


if len(sys.argv) == 7 and sys.argv[1] == 'run': sys.exit(run(*sys.argv[2:]))
elif len(sys.argv) == 4 and sys.argv[1] == 'table': table(*sys.argv[2:])
else: sys.exit(__doc__)
