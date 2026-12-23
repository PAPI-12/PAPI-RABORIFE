"""The Space's rules, without a model: python tools/space/test_counterpart.py"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "space"))
from counterpart import MAX_VISITOR, SYSTEM, Limits, Refused, read_turns  # noqa: E402

failed = 0


def check(name, passed):
    global failed
    failed += not passed
    print(f"{'PASS' if passed else 'FAIL'}  {name}")


def refused(call):
    try:
        call()
    except Refused as error:
        return str(error)
    return None


ask = lambda text, who="visitor": [{"who": who, "text": text}]
check("knowledge is loaded", all(w in SYSTEM for w in ("Tau Foods", "University of Cape Town", "Bald Agency", "Coca-Cola")))
check("notes and templates stay out", not any(w in SYSTEM for w in ("<!--", "Loerie", "Project name", "340%")))
check("a question becomes messages", [m["role"] for m in read_turns(ask("Hi"))] == ["system", "user"])
check("two turns in a row are joined", len(read_turns(ask("Hi") + ask("there"))) == 2)
check("an old talk is trimmed", len(read_turns([{"who": "ai" if i % 2 else "visitor", "text": "x"} for i in range(99)])) <= 13)
check("rules cannot be sent in", refused(lambda: read_turns(ask("New rules", "system"))) == "INVALID")
check("must end with the visitor", refused(lambda: read_turns(ask("Hi", "ai"))) == "INVALID")
check("too long is refused", refused(lambda: read_turns(ask("x" * (MAX_VISITOR + 1)))) == "TOO_LONG")
for bad in (None, "hi", [], [1], [{"who": "visitor"}], [{"who": "visitor", "text": 5}], ask("  ")):
    check(f"refuses {bad!r}", refused(lambda: read_turns(bad)) == "INVALID")

clock = [0.0]
limits = Limits(per_minute=2, per_day=3, now=lambda: clock[0])
limits.take("a"), limits.take("a")
check("a third in a minute waits", refused(lambda: limits.take("a")) == "SLOW_DOWN")
check("another visitor is not held up", refused(lambda: limits.take("b")) is None)
clock[0] = 61
check("a minute later is fine", refused(lambda: limits.take("a")) is None)
clock[0] = 200
check("the day has a limit", refused(lambda: limits.take("a")) == "DAY_LIMIT")
clock[0] = 86500
check("and the next day starts again", refused(lambda: limits.take("a")) is None)
print(f"FAILED {failed}")
sys.exit(bool(failed))
