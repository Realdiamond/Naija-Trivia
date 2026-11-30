"""Check that every sentence from the live potterybytolu.com pages (saved Nov 24 2026 in live-text/) appears word-for-word on the new site.
Usage: python3 -I tests/wording/compare_words.py tests/wording/live-detail.json tests/wording/live-text <base url>"""
import html
import json
import re
import sys
import urllib.request

live = json.load(open(sys.argv[1], encoding="utf-8"))
T, BASE = sys.argv[2], sys.argv[3]
norm = lambda s: re.sub(r"\s+", " ", html.unescape(s).replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')).strip()


def page(path):
    raw = urllib.request.urlopen(urllib.request.Request(BASE + path, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/130 Safari/537.36"})).read().decode("utf-8")
    raw = re.sub(r"<(script|style)\b.*?</\1>", " ", raw, flags=re.S)
    raw = re.sub(r"<[^>]+>", " ", raw)
    return norm(raw)


def check(path, sentences):
    txt = page(path)
    miss = [s for s in sentences if norm(s) not in txt]
    print(f"{'OK  ' if not miss else 'MISS'} {path}: {len(sentences) - len(miss)}/{len(sentences)} passages found")
    for m in miss:
        print("      not found:", m[:150])
    return len(miss)


# the client's answers to the wording questions (Nov 24 2026, see docs/WORDING-CHANGES.md): expected text is changed to match
DECIDED = [("This 2-hour session", "This 1½-hour session"), ("Over six weeks", "Over four weeks"),
           ("Each class runs for 1 hr 10 mins", "Each class runs for 1½ hours"), ("since 2005", "since 2011"),
           ("Fun weekly pottery projects", "A fun pottery project")]
# Paint only: the booking system takes 5 people per session (owner, Nov 30 2026)
PAINT = [("works best for groups of 2–12 people", "takes up to 5 people per session"),
         ("For group bookings of more than 10 people, please CONTACT US directly", "For groups of more than 5 people, please CONTACT US directly")]
decide = lambda s, extra=(): [__import__("functools").reduce(lambda t, r: t.replace(*r), list(DECIDED) + list(extra), x) for x in s]
NEW_TEXT = {"classes/paint"}  # Paint has its own Course Info now (the live text was about birthdays)

bad = 0
for slug, d in live.items():
    # fact boxes and the two lines the script deliberately corrected are listed in docs/WORDING-CHANGES.md
    paras = [] if slug in NEW_TEXT else d["details"]["paragraphs"]
    s = [x for x in d["overview"] if not x.startswith("couple or two")] + d["included"] + [d["note"]] + paras + d["details"]["policy"]
    bad += check("/" + slug, decide(s, PAINT if slug == "classes/paint" else ()))
lines = lambda f: [l for l in open(f"{T}/{f}.txt", encoding="utf-8").read().split("\n")]
section = lambda f, a, b: [l.lstrip("• ").strip() for l in lines(f)[lines(f).index(a) + 1:lines(f).index(b)] if l.strip() and not l.startswith("#") and l.strip() != "•"]
bad += check("/refund-policy", [l for l in lines("refund_returns") if l and not l.startswith(("#", "Refund and", "POTTERYBYTOLU"))])
bad += check("/glaze-lab", section("glaze-lab", "### 20,000 Glaze Recipe Research Project", "Reserve a Spot") + section("glaze-lab", "### How the cohort works", "##### Season Focus") + section("glaze-lab", "### Glaze Exploration", "Reserve a Spot"))
bad += check("/about", ["My name is Tolu, and I've been throwing clay since 2011.", "In 2019, I opened Pottery by Tolu Studio in Winnipeg with one simple goal", "A studio should feel like a home.", "Come say hello — the kettle's always on."])
bad += check("/contact", ["Book a class, enquire about a private experience, ask about our studio services, or just say hello.", "For urgent bookings or same-week availability, mention it in your message and we'll prioritise your enquiry."])
bad += check("/feedback", ["Do you have any feedback we can use to improve our service to you?", "This form is completely anonymous. We do not collect names or email addresses here."])
bad += check("/gift-cards", ["Experience gift cards redeemable for any class, workshop, or open studio session.", "A beautifully designed digital gift card is delivered instantly or on a date you choose.", "Currently we issue digital gift cards only.", "they can be transferred to another person at any time."])
bad += check("/open-studio", ["Independent making time with two options: Open Studio (No Keep) for studio-only work", "This option is focused on learning and repetition. Pieces made during these sessions are not kept.",
                             "Once the first session is used, the full 4-hour booking becomes fixed and the second session cannot be rescheduled.", "Participants may bring their own clay or purchase 5 pounds of clay from the studio as needed."])
bad += check("/", ["A trusted ceramics studio offering hands-on classes, workshops, and studio access designed to support your journey from beginner to advanced maker.", "Share the magic of making pottery."])
bad += check("/events", ["Explore our calendar of one-time classes, special workshops with guest artists, and unique studio events."])
print("TOTAL MISSING:", bad)
