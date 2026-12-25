"""Print a digest of one transcript: user and assistant text and tool names, no tool output.

    python3 -I stale_digest.py <transcript.jsonl> > digest.txt
"""
import json, sys

n = 0
for line in open(sys.argv[1], errors='replace'):
    try: e = json.loads(line)
    except Exception: continue
    if e.get('isSidechain') or e.get('type') not in ('user', 'assistant'): continue
    content = (e.get('message') or {}).get('content')
    if isinstance(content, str): content = [{'type': 'text', 'text': content}]
    parts = []
    for b in content or []:
        if b.get('type') == 'text' and b.get('text', '').strip(): parts.append(b['text'].strip())
        elif b.get('type') == 'tool_use': parts.append('[tool %s: %s]' % (b.get('name'), str((b.get('input') or {}).get('description', ''))[:120]))
    if not parts: continue
    n += 1
    print('#%d %s%s %s\n%s\n' % (n, e['type'].upper(), ' (injected)' if e.get('isMeta') else '', (e.get('timestamp') or '')[:16], '\n'.join(parts)))
