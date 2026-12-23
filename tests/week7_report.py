"""Turns Scribe week-7 result files (scribe_week7_results_*.json, from the panel's Test > Download results)
into report tables. Usage: python tests/week7_report.py results1.json [results2.json ...]"""
import json, sys, statistics as stats
from collections import defaultdict

def pct(a, b): return f"{100 * a / b:.1f}%" if b else "-"
def med(v): return f"{stats.median(v):.0f}" if v else "-"
def p90(v): return f"{sorted(v)[min(len(v) - 1, int(len(v) * 0.9))]:.0f}" if v else "-"

signs, idle, sents, versions = [], [], [], set()
for path in sys.argv[1:]:
    d = json.load(open(path, encoding="utf-8"))
    versions.add(d.get("version"))
    signs += d.get("signs") or []
    if d.get("idle"): idle.append(d["idle"])
    sents += d.get("sentences") or []

print(f"Scribe week 7 results ({len(sys.argv) - 1} file(s), extension {', '.join(sorted(map(str, versions)))})\n")
if signs:
    n = len(signs)
    right = sum(r["got"] == r["want"] and r["used"] for r in signs)
    print("## Sign test (live, in Meet)\n")
    print("| measure | value |\n|---|---|")
    print(f"| tries | {n} |")
    print(f"| right word shown (top-1, above the sure level) | {pct(right, n)} |")
    print(f"| right word as top guess (any sureness) | {pct(sum(r['got'] == r['want'] for r in signs), n)} |")
    print(f"| right word in top 3 | {pct(sum(any(t.split(' ')[0] == r['want'] for t in r['top3']) for r in signs), n)} |")
    print(f"| wrong word shown | {pct(sum(bool(r['got']) and r['got'] != r['want'] and r['used'] for r in signs), n)} |")
    print(f"| nothing shown (unsure) | {pct(sum(bool(r['got']) and not r['used'] for r in signs), n)} |")
    print(f"| sign not noticed at all | {pct(sum(not r['got'] for r in signs), n)} |")
    d = [r["delayMs"] for r in signs if r.get("delayMs") is not None]
    print(f"| delay: hands stop -> word ready (ms), median / p90 | {med(d)} / {p90(d)} |")
    print(f"| model time (ms), median | {med([r['modelMs'] for r in signs if r.get('modelMs') is not None])} |")
    print(f"| camera fps, median | {med([r['fps'] for r in signs])} |")
    print(f"| MediaPipe time per frame (ms), median | {med([r['mpMs'] for r in signs])} |")
    seen = [r for r in signs if r["got"]]
    ways = [(k, t) for k, t in (("all250", "all 250 signs (My signs off)"), ("list", "my word list"), ("taught", "my word list + taught examples"))
            if seen and all((r.get("ways") or {}).get(k) for r in seen)]
    if ways:
        print("\nSame tries, judged three ways:\n\n| way | right word shown | wrong word shown |\n|---|---|---|")
        for k, t in ways:
            shown = [(r["ways"][k]["word"] == r["want"]) for r in seen if r["ways"][k]["conf"] >= r["threshold"]]
            print(f"| {t} | {pct(sum(shown), n)} | {pct(len(shown) - sum(shown), n)} |")
    per = defaultdict(lambda: [0, 0, defaultdict(int)])
    for r in signs:
        p = per[r["want"]]; p[0] += 1
        if r["got"] == r["want"] and r["used"]: p[1] += 1
        else: p[2][r["got"] or "(nothing)"] += 1
    print("\n| sign | right | most common other result (wrong word, or right but unsure) |\n|---|---|---|")
    for w, (t, ok, saw) in sorted(per.items(), key=lambda kv: -kv[1][1] / kv[1][0]):
        top = max(saw.items(), key=lambda kv: kv[1]) if saw else None
        print(f"| {w} | {ok}/{t} | {f'{top[0]} ({top[1]})' if top else '-'} |")
if idle:
    ms = sum(i["ms"] for i in idle); wrong = sum(sum(p["used"] for p in i["pieces"]) for i in idle)
    cut = sum(len(i["pieces"]) for i in idle)
    print("\n## Idle test (talking, not signing)\n")
    print(f"| minutes | pieces cut | wrong words shown | wrong words per minute |\n|---|---|---|---|")
    print(f"| {ms / 60000:.1f} | {cut} | {wrong} | {wrong / (ms / 60000):.2f} |")
if sents:
    n = len(sents)
    print("\n## Sentence test\n")
    print("| measure | value |\n|---|---|")
    print(f"| sentences | {n} |")
    print(f"| all words right | {pct(sum(s['allWords'] for s in sents), n)} |")
    print(f"| words right | {pct(sum(s['wordsRight'] for s in sents), sum(len(s['want']) for s in sents))} |")
    print(f"| made by on-device AI | {pct(sum('AI' in (s['by'] or '') for s in sents), n)} |")
    for k, name in [("aiMs", "AI time (ms)"), ("captionAfterLastWordMs", "last word -> sentence caption (ms, includes 2 s pause)"),
                    ("voiceMakeMs", "sentence -> speech made (ms)"), ("voiceAfterSentenceMs", "sentence -> voice playing in call (ms)")]:
        v = [s[k] for s in sents if s.get(k) is not None]
        print(f"| {name}, median / p90 | {med(v)} / {p90(v)} |")
    print(f"| voice played into the call | {pct(sum((s.get('voiceReport') or '').startswith('played') for s in sents), n)} |")
    print("\n| wanted | words seen | sentence |\n|---|---|---|")
    for s in sents: print(f"| {' '.join(s['want'])} | {' '.join(s['words'])} | {s['sentence'] or '-'} |")
