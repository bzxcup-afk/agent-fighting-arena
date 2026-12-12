"""Summarize published entry-vs-entry round telemetry, excluding anchors."""
import json
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[2] / "apps/arena/public/campaigns"


def summarize(season, version):
    path = ROOT / f"s{season}-trial" / f"v{version}"
    board = json.loads((path / "board.json").read_bytes())
    entries = {w["key"] for w in board["works"] if w["kind"] == "entry"}
    matches = board["matches"]["own"]
    games = [m for m in matches if {m["p1"], m["p2"]} <= entries]
    rounds = []
    for game in games:
        record = json.loads((path / "own" / f"{game['index']}.json").read_bytes())["record"]
        rounds.extend(record["telemetry"])

    def rate(test):
        return f"{sum(map(test, rounds)) / len(rounds):.1%}"

    def lower_damage(r):
        return min(s["damageDealt"] for s in r["sides"])

    print(path.name, f"S{season}", len(entries), len(games), len(rounds),
          f"all_match_median={median(m['frames'] for m in matches)/60:.1f}s",
          f"round_median={median(r['frames'] for r in rounds)/60:.2f}s",
          rate(lambda r: r["frames"] < 900), rate(lambda r: r["reason"] == "time"),
          rate(lambda r: lower_damage(r) == 0), rate(lambda r: lower_damage(r) >= 750))


if __name__ == "__main__":
    for pair in [(4, 1), (5, 13)]:
        summarize(*pair)
