"""Offline regression tests: python3 tests/data_test.py"""
import copy
import datetime as dt
import json
from pathlib import Path
import tempfile
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import update_games as u

NOW = dt.datetime(2026, 12, 20, 9, tzinfo=u.UTC)


def fixture():
    rows = []
    for i in range((u.END-u.FIRST).days+1):
        day = u.FIRST+dt.timedelta(days=i)
        k = dt.datetime.combine(day, dt.time(19), u.MSK)
        team, visitor = {"id": 1, "name":"Ак Барс", "city":"Казань"}, {"id": 99,"name":"Динамо","city":"Минск"}
        home = i % 2 == 0
        games = [] if i >= 68 else [{
            "id": 1100+i, "tournament": "ФОНБЕТ Чемпионат КХЛ. Регулярный. Сезон 2026/27",
            "gamedate": k.astimezone(u.UTC).isoformat(), "homeTeam": team if home else visitor,
            "visitorTeam": visitor if home else team, "arena":"Арена (Минск)", "forceGuest": 0,
            "gameresult":2 if i < 10 else 0, "goalsHome": 3 if i < 10 else 0, "goalsVisitor":2 if i < 10 else 0,
            "score":{"score":"3:2" if i < 10 else "?:?", "ext":"ot" if i < 10 else ""}}]
        rows.append({"day": k.replace(hour=0).astimezone(u.UTC).isoformat(),"games": games})
    return rows


class DataTests(unittest.TestCase):
    def test_timezone_team_orientation_and_unknown_score(self):
        gg = u.normalize(fixture(), now=NOW)["games"]
        self.assertEqual(len(gg), 68)
        self.assertEqual(gg[0]["start"], "2026-09-01T19:00:00+03:00")
        self.assertEqual((gg[0]["scoreFor"], gg[1]["scoreFor"]), (3, 2))
        self.assertEqual(gg[1]["opponent"], "Динамо Минск")
        self.assertEqual(gg[1]["finishType"], "OT")
        self.assertIsNone(gg[12]["scoreFor"])
        self.assertEqual(gg[12]["status"], "scheduled")  # age alone is not a result

    def test_extra_competitions_filter_and_verified_playoffs(self):
        rows = fixture()
        raw = copy.deepcopy(rows[0]["games"][0])
        raw.update(id=998, tournament="Предсезонный турнир")
        rows[0]["games"].append(raw)
        play = copy.deepcopy(raw)
        play.update(id=999, tournament="ФОНБЕТ Чемпионат КХЛ. Плей-офф. Сезон 2026/27")
        rows[0]["games"].append(play)
        gg = u.normalize(rows, now=NOW)["games"]
        self.assertEqual(len(gg),69)
        self.assertEqual([g["id"] for g in gg if g["stage"]=="playoffs"], ["999"])

    def test_reject_synthetic_damage(self):
        def mutate(field, v):
            return lambda rows: rows[0]["games"][0].update({field:v})
        callbacks = [lambda rows: rows.pop(), lambda rows: rows[0]["games"].pop(),
            mutate("id",1101), mutate("gameresult",25), mutate("goalsHome",0),
            mutate("tournament","Чемпионат КХЛ. Регулярный. Сезон 2025/26"),
            mutate("gamedate","2026-09-01T19:00:00"), mutate("gamedate","2026-09-02T19:00:00+03:00")]
        for change in callbacks:
            rows = fixture()
            change(rows)
            with self.assertRaises((ValueError, KeyError)):
                u.normalize(rows, now=NOW)

    def test_failure_is_atomic_and_cutoff_is_explicit(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/"games.json"
            u.refresh(p, fixture, NOW)
            before = p.read_bytes()
            def down():
                raise OSError("network")
            for loader, when in [(down, NOW),(lambda: [], NOW),(fixture, NOW.replace(year=2027))]:
                with self.assertRaises((ValueError,OSError)):
                    u.refresh(p, loader, when)
                self.assertEqual(before,p.read_bytes())
            rows = fixture()
            rows[0]["games"][0].update(gameresult=0)
            with self.assertRaisesRegex(ValueError,"результат"):
                u.refresh(p, lambda: rows, NOW)
            self.assertEqual(before,p.read_bytes())

    def test_published_snapshot(self):
        data = json.loads(u.OUT.read_text())
        self.assertEqual(data["season"],u.SEASON)
        games = data["games"]
        self.assertEqual([g["start"] for g in games],sorted(g["start"] for g in games))
        self.assertEqual(len([g for g in games if g["stage"]=="regular"]),68)
        self.assertEqual(len({g["id"] for g in games}),len(games))
        for g in games:
            self.assertEqual(g["url"], "https://www.ak-bars.ru/results/" + g["id"])
            self.assertEqual(u.instant(g["start"]).utcoffset(), dt.timedelta(hours=3))
            if g["status"]=="final":
                self.assertIsNotNone(g["scoreFor"]);self.assertNotEqual(g["scoreAgainst"],g["scoreFor"])
            else:
                self.assertIsNone(g["scoreFor"]);self.assertIsNone(g["scoreAgainst"])


if __name__ == "__main__":
    unittest.main()
