"""Pull the exact wording of each live class/event page into JSON (overview, facts, included list, note, course info, policy).
Usage: python3 -I extract_live.py <text dir> <out.json>"""
import json
import re
import sys

T = sys.argv[1]
PAGES = {
    'classes/wheel-throwing': 'classes__wheel-throwing-beginners',
    'classes/wheel-throwing-intermediate': 'classes__wheel-throwing-intermediate',
    'classes/hand-building': 'classes__hand-building',
    'classes/drop-in': 'classes__drop-in',
    'classes/kids-pottery': 'classes__kids-pottery',
    'classes/paint': 'classes__paint',
    'classes/private-class': 'classes__private-class',
    'classes/open-studio-pass': 'classes__self-guided',
    'events/birthday-party': 'event-workshop__birthday-party-pottery',
    'events/private-group-events': 'event-workshop__private-group-events',
    'events/hand-building-workshop': 'event-workshop__hand-building-workshop',
    'events/nerikomi-workshop': 'event-workshop__nerikomi-workshop',
    'events/advanced-throwing': 'event-workshop__advanced-throwing',
}
BIO = ('Tolu is a ceramic artist and researcher', 'Formally trained in ceramic arts, Tolu', 'Today, he continues to teach')
out = {}
for slug, f in PAGES.items():
    L = [l for l in open(f"{T}/{f}.txt", encoding="utf-8").read().split("\n") if l.strip()]
    def idx(pred, start=0):
        for i in range(start, len(L)):
            if pred(L[i]):
                return i
        return -1
    d = {}
    d['heading'] = next(l[3:] for l in L if l.startswith('## '))
    a = idx(lambda l: l == '### Service Overview')
    b = idx(lambda l: l.startswith('View full'), a)
    d['overview'] = L[a + 1:b]
    facts = []
    for label in ('### DURATION', '### Group size', '### Format'):
        i = idx(lambda l, label=label: l == label)
        val = L[i + 1] if i >= 0 and not L[i + 1].startswith('#') else ''
        facts.append([label[4:].capitalize() if label != '### DURATION' else 'Duration', val])
    d['facts'] = facts
    i = idx(lambda l: l in ('## Instructor', '## Included in the session'))
    d['includedTitle'] = L[i][3:]
    items, j = [], i + 1
    while j < len(L) and not L[j].startswith('## $') and L[j] != 'Pricing':
        if L[j].startswith('• '):
            items.append(L[j][2:])
        j += 1
    d['included'] = items
    k = idx(lambda l: l.startswith('## $'), j)
    m = idx(lambda l: l.startswith('## Transparent pricing'), k)
    start = (m if m > 0 else k) + 1
    note = idx(lambda l: not l.startswith(('#', 'Book Now', 'Back to', 'Contact Us', 'Pricing', 'Starting Price')), start)
    d['note'] = L[note]
    c = idx(lambda l: l == '### Course Info')
    p = idx(lambda l: l in ('### Refund & Rescheduling Policy', '### Booking Policy'), c)
    summary = [x[5:] for x in L[c + 1:p] if x.startswith('#### ') and x[5:] != '•']
    paras = [re.sub(r'^• ', '', x) for x in L[c + 1:p] if not x.startswith('#### ')]
    # a sentence the page broke over two lines ("…reach out to us at tolu@…com" / "so we can discuss options.")
    merged = []
    for x in paras:
        if merged and (merged[-1].endswith('@potterybytolu.com') or x[0].islower()):
            merged[-1] += ' ' + x
        else:
            merged.append(x)
    d['details'] = {'title': 'Course Info', 'summary': ' · '.join(summary), 'paragraphs': merged,
                    'policyTitle': L[p][4:], 'policy': L[p + 1:p + 3]}
    out[slug] = d
json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for s, d in out.items():
    print(s, '|', d['heading'], '| facts', d['facts'], '| included', len(d['included']), '| note:', d['note'][:60], '| info', d['details']['summary'], len(d['details']['paragraphs']), '|', d['details']['policyTitle'])
