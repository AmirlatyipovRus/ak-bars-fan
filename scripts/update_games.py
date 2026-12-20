#!/usr/bin/env python3
"""Refresh the first team's published game facts. No tokens or runtime dependencies."""
import datetime as dt
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.request import Request, urlopen

MSK = dt.timezone(dt.timedelta(hours=3))
UTC = dt.timezone.utc
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/games.json"
CLUB = "https://www.ak-bars.ru"
API = "https://api.ak-bars.ru/portal/calendar"
# A new competition is never assumed to have the previous season's format.
SEASON_YEAR = 2026
SEASON = "2026/27"
FIRST = dt.date(SEASON_YEAR, 9, 1)
END = dt.date(SEASON_YEAR + 1, 6, 30)
SOURCE = f"{API}?club_id=1&language_id=ru&date_from={FIRST}&date_to={END}"
MAX_SIZE = 3_000_000


def need(v, message):
    if not v:
        raise ValueError(message)


def instant(s):
    v = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    need(v.tzinfo is not None, "В источнике нет часового пояса")
    return v.astimezone(MSK)


def name(s):
    need(isinstance(s, str) and 0 < len(s.strip()) <= 200, "Ожидалось непустое название")
    return " ".join(s.split())


def parse_game(raw, day, now):
    tournament = name(raw["tournament"]).casefold()
    if "чемпионат кхл" not in tournament:
        return None  # exhibitions, youth and other competitions
    need(SEASON in tournament, "Неожиданный сезон КХЛ")
    if "регулярн" in tournament:
        stage = "regular"
    elif "плей-офф" in tournament or "плей офф" in tournament:
        stage = "playoffs"
    else:
        raise ValueError("Неизвестный этап КХЛ")
    h, a = raw["homeTeam"], raw["visitorTeam"]
    teamh = h["id"] == 1 and h["name"] == "Ак Барс"
    teama = a["id"] == 1 and a["name"] == "Ак Барс"
    need(teamh != teama, "Матч не идентифицирован как игра основной команды")
    # We distinguish KHL table designations from a home match at a different venue.
    opponent = a if teamh else h
    opp = name(opponent["name"])
    if opp == "Динамо":
        opp += " " + name(opponent["city"])
    kickoff = instant(raw["gamedate"])
    need(kickoff.date() == day, "Дата игры не совпала с днём календаря")
    gameid = raw["id"]
    need(type(gameid) is int and gameid > 0, "Некорректный номер матча")
    result = raw["gameresult"]
    need(type(result) is int and result in (0, 1, 2, 3), "Неизвестный статус результата")
    score_for = score_against = finish = None
    status = "scheduled"
    if result:
        hg, ag = raw["goalsHome"], raw["goalsVisitor"]
        need(type(hg) is int and type(ag) is int and 0 <= hg < 100 and 0 <= ag < 100
             and hg != ag and raw["score"]["score"] == f"{hg}:{ag}", "Неподтверждённый итоговый счёт")
        need(kickoff <= now, "Матч в будущем помечен как завершённый")
        status = "final"
        score_for, score_against = (hg, ag) if teamh else (ag, hg)
        finish = {1: "RT", 2: "OT", 3: "SO"}[result]
    venue = name(raw["arena"]) if raw.get("arena") else None
    city_match = re.search(r"\(([^()]+)\)$", venue or "")
    return {"id": str(gameid), "start": kickoff.isoformat(timespec="seconds"), "home": teamh,
            "opponent": opp, "status": status, "scoreFor": score_for, "scoreAgainst": score_against,
            "venue": venue, "city": city_match.group(1) if city_match else None,
            "finishType": finish, "stage": stage, "url": f"{CLUB}/results/{gameid}"}


def normalize(rows, old=None, now=None):
    now = now or dt.datetime.now(UTC)
    need(isinstance(rows, list) and rows, "Пустая/неверная выгрузка календаря")
    days = set()
    games = []
    for row in rows:
        day = instant(row["day"]).date()
        need(day not in days and FIRST <= day <= END, "Дубликат или посторонняя дата")
        days.add(day)
        need(isinstance(row["games"], list), "Некорректная запись дня")
        for raw in row["games"]:
            game = parse_game(raw, day, now)
            if game is not None:
                games.append(game)
    need(len(days) == (END - FIRST).days + 1, "Неполный ответ: отсутствуют дни")
    byid = {g["id"]: g for g in games}
    need(len(byid) == len(games), "Повтор ID матча")
    regular = [g for g in games if g["stage"] == "regular"]
    need(len(regular) == 68 and sum(g["home"] for g in regular) == 34,
         "Неполный или неожиданно изменившийся чемпионат (ожидалось 68 матчей, 34 дома)")
    if old:
        need(old.get("season") == SEASON, "Нельзя перезаписать другой сезон")
        for g in old["games"]:
            if g["status"] == "final":
                need(byid.get(g["id"], {}).get("status") == "final", "Пропал уже известный результат")
    return {"season": SEASON, "updatedAt": now.astimezone(UTC).isoformat(timespec="seconds"),
            "sourceUrl": CLUB + "/calendar", "games": sorted(games, key=lambda g: (g["start"], g["id"]))}


def fetch():
    req = Request(SOURCE, headers={"Accept": "application/json", "User-Agent": "AkBarsFanCalendar/1.0"})
    with urlopen(req, timeout=60) as r:
        need(r.status == 200 and r.headers.get_content_type() == "application/json", "Источник вернул не JSON")
        raw = r.read(MAX_SIZE + 1)
    need(len(raw) <= MAX_SIZE, "Слишком большой ответ")
    return json.loads(raw)


def refresh(dest=OUT, loader=fetch, now=None):
    now = now or dt.datetime.now(UTC)
    if now.astimezone(MSK).date() > END:
        raise ValueError(f"Сезон {SEASON} закрыт. Настройте и проверьте следующий сезон; старый сохранён.")
    old = json.loads(dest.read_text()) if dest.exists() else None
    data = normalize(loader(), old, now)
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=dest.parent, delete=False) as f:
            tmp = Path(f.name)
            f.write(payload)
        os.chmod(tmp, 0o644)
        os.replace(tmp, dest)
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)
    return data


if __name__ == "__main__":
    try:
        output = refresh()
        print(f"Календарь {output['season']}: {len(output['games'])} матчей, проверено {output['updatedAt']}")
    except (OSError, ValueError, TypeError, KeyError) as err:
        print(f"Обновление пропущено, предыдущий снимок не изменён: {err}", file=sys.stderr)
        sys.exit(1)
