"""QA for the v2 entry point; no fixture changes. Run after node scripts/build.mjs:
python3 tests/browser-v2.py --chromium /path/to/chromium [--shots qa/v2-local]
"""
import argparse
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import ThreadingHTTPServer
import importlib.util
import json
from pathlib import Path
import tempfile
import threading
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

SPEC = importlib.util.spec_from_file_location('browser_smoke', Path(__file__).with_name('browser-smoke.py'))
base = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(base)


def is_day_focused(page, day):
    return page.evaluate('document.activeElement?.dataset.day') == day


def check_features(browser, url, data, server, shots, label, width, height):
    context = browser.new_context(
        viewport={'width': width, 'height': height}, device_scale_factor=1, locale='ru-RU',
        timezone_id='America/Los_Angeles', is_mobile=width < 600, has_touch=width < 600,
        accept_downloads=True)
    page = context.new_page()
    errors, http_errors = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('response', lambda r: http_errors.append((r.status, r.url)) if r.url.startswith(url) and r.status >= 400 else None)
    response = page.goto(url, wait_until='networkidle')
    assert response.status == 200 and urlparse(page.url).path == '/ak-bars-fan/'
    expect(page.locator('#data-updated')).to_contain_text('МСК')
    expect(page.locator('#site-title')).to_contain_text('Казани')
    expect(page.locator('#hero-details')).to_be_visible()
    assert page.locator('.hero-art img').evaluate('e=>e.complete && e.naturalWidth>0')
    now = datetime.fromtimestamp(page.evaluate('Date.now()')/1000, tz=timezone.utc)
    games = sorted(data['games'], key=lambda g: (base.local_day(g), g['start']))
    finals = [g for g in games if g['status']=='final' and base.local_day(g) <= now.astimezone(base.MSK).date()]
    pending = [g for g in games if base.pending(g, now)]
    focus = pending[0] if pending else finals[-1]
    expected_score = f"{finals[-1]['scoreFor']} : {finals[-1]['scoreAgainst']}"
    expect(page.locator('#hero-title')).to_contain_text(focus['opponent'])
    expect(page.locator('#latest-score')).to_have_text(expected_score)
    expect(page.locator('#latest-meta')).to_contain_text(finals[-1]['opponent'])
    if pending and len(focus['start']) > 10:
        expect(page.locator('#hero-clock')).to_have_text(datetime.fromisoformat(focus['start']).astimezone(base.MSK).strftime('%H:%M'))
        expect(page.locator('#hero-day')).to_have_text(str(base.local_day(focus).day))
    assert page.locator('#top-game').bounding_box()['y'] < height
    recap_y = page.locator('#recap-heading').bounding_box()['y']
    if width in (390,1440):
        score_box = page.locator('#latest-score').bounding_box()
        assert score_box['y']+score_box['height'] < height, ('score below fold', score_box, height)
    base.no_overflow(page)
    base.snapshot(page, shots, label+'-top')
    base.snapshot(page, shots, label+'-full', full=True)

    # Real sequential keyboard navigation starts on the visible skip link.
    page.keyboard.press('Tab')
    expect(page.locator('.skip')).to_be_focused()
    first = page.locator('.calendar-day.has-game').first
    first.focus()
    day = first.get_attribute('data-day')
    tomorrow = (base.date.fromisoformat(day)+timedelta(days=1)).isoformat()
    page.keyboard.press('ArrowRight')
    assert is_day_focused(page, tomorrow)
    page.keyboard.press('ArrowLeft')
    assert is_day_focused(page, day)
    page.keyboard.press('Enter')
    expect(page.locator(f'[data-day="{day}"]')).to_have_attribute('aria-pressed','true')
    base.verify_rows(page,[g for g in games if base.local_day(g).isoformat()==day])
    page.keyboard.press('Enter')
    expect(page.locator(f'[data-day="{day}"]')).to_have_attribute('aria-pressed','false')

    # Search spans the whole season; run it with mixed case, then narrow filters.
    search = page.locator('#search-filter')
    rival = focus['opponent']
    rivals = [g for g in games if g['opponent']==rival]
    search.fill(rival.upper())
    expect(page.locator('#calendar-status')).to_contain_text('по всему сезону')
    ids = {x.get_attribute('data-match') for x in page.locator('#games .game-row').all()}
    assert ids=={str(g['id']) for g in rivals}, (ids,rivals)
    assert len({base.local_day(g).month for g in rivals})>1, 'sample must span months'
    page.locator('#venue-filter').select_option('away')
    assert {x.get_attribute('data-match') for x in page.locator('#games .game-row').all()} == {str(g['id']) for g in rivals if not g['home']}
    page.locator('#venue-filter').select_option('all')
    search.fill('точноотсутствующийxqq')
    expect(page.locator('#games .game-empty')).to_contain_text('Ничего не нашли')
    page.locator('#search-clear').click()
    expect(search).to_have_value('')
    expect(search).to_be_focused()
    assert 'по всему сезону' not in page.locator('#calendar-status').text_content()

    # Real upcoming and most recent result, official link + first/last-match history.
    dialog = page.locator('#match-dialog')
    close = page.locator('#match-dialog-close')
    hero = page.locator('#hero-details')
    hero.focus()
    hero.press('Enter')
    expect(dialog).to_be_visible()
    expect(close).to_be_focused()
    expect(page.locator('#match-dialog-title')).to_contain_text(rival)
    prior = [g for g in rivals if g['status']=='final' and base.local_day(g)<base.local_day(focus)]
    if prior:
        expect(dialog.locator('.match-dialog-history')).to_contain_text(f"{prior[-1]['scoreFor']} : {prior[-1]['scoreAgainst']}")
    else:
        expect(dialog.locator('.match-dialog-history')).to_contain_text('Более ранней очной встречи нет')
    expect(dialog.locator('.match-source')).to_have_attribute('href', focus['url'])
    base.no_overflow(page)
    base.snapshot(page, shots, label+'-details')
    page.keyboard.press('Tab')
    assert page.evaluate('document.querySelector("#match-dialog").contains(document.activeElement)')
    page.keyboard.press('Escape')
    expect(dialog).not_to_be_visible()
    expect(hero).to_be_focused()

    latest = page.locator('#latest-details')
    latest.click()
    expect(dialog).to_be_visible()
    expect(dialog.locator('.match-dialog-result')).to_contain_text(expected_score if finals[-1]['home'] else f"{finals[-1]['scoreAgainst']} : {finals[-1]['scoreFor']}")
    expect(dialog.get_by_role('link', name='Официальный протокол')).to_have_attribute('href', finals[-1]['url'])
    if finals[-1]['id'] == '61436':
        expect(dialog.get_by_role('region',name='По периодам')).to_be_visible()
        expect(dialog.get_by_role('link',name='Хронология КХЛ')).to_have_attribute('href','https://video.khl.ru/events/3101768/')
        assert dialog.locator('.period-cell dd').all_text_contents() == ['1:0','1:2','0:0','1:0']
    close.click()
    expect(latest).to_be_focused()

    # First meeting of the season has an honest empty history.
    search.fill(games[0]['opponent'])
    first_match = page.locator(f'#games [data-match="{games[0]["id"]}"] .game-title-button')
    first_match.click()
    expect(dialog.locator('.match-dialog-history')).to_contain_text('Более ранней очной встречи нет')
    page.keyboard.press('Escape')
    expect(first_match).to_be_focused()
    page.locator('#search-clear').click()

    favorites = page.locator('#favorites-games')
    hero_star = page.locator('#hero-favorite')
    expect(favorites).to_contain_text('Пока ни одного матча')
    hero_star.click()
    expect(hero_star).to_have_attribute('aria-pressed', 'true')
    expect(favorites.locator('.game-row')).to_have_count(1)
    expect(favorites).to_contain_text(rival)
    expect(page.locator('#favorites-feedback')).to_contain_text('Матч сохранён')
    page.reload(wait_until='networkidle')
    expect(hero_star).to_have_attribute('aria-pressed', 'true')
    expect(favorites.locator('.game-row')).to_have_count(1)

    # Go offline for a brand-new tab; origin server refuses network independently.
    page.wait_for_function('!!navigator.serviceWorker.controller', timeout=15000)
    assert page.evaluate('navigator.serviceWorker.ready.then(r=>r.scope)') == url
    server.online = False
    try:
        context.set_offline(True)
        offline = context.new_page()
        offline.goto(url,wait_until='networkidle')
        expect(offline.locator('#offline-note')).to_contain_text('Нет сети')
        expect(offline.locator('#hero-title')).to_contain_text(rival)
        expect(offline.locator('#latest-score')).to_have_text(expected_score)
        expect(offline.locator('#favorites-games .game-row')).to_have_count(1)
        offline.locator('#hero-details').click()
        expect(offline.locator('#match-dialog')).to_be_visible()
        offline.keyboard.press('Escape')
        base.no_overflow(offline)
        base.snapshot(offline, shots, label+'-offline')
        offline.close()
    finally:
        server.online = True
        context.set_offline(False)
    page.bring_to_front()

    star = favorites.locator('.game-favorite')
    star.focus()
    star.press('Space')
    expect(favorites).to_contain_text('Пока ни одного матча')
    expect(page.locator('#favorites-heading')).to_be_focused()
    expect(hero_star).to_have_attribute('aria-pressed', 'false')
    expect(page.locator('#favorites-feedback')).to_contain_text('Матч убран из сохранённых')
    page.reload(wait_until='networkidle')
    expect(favorites).to_contain_text('Пока ни одного матча')
    expect(hero_star).to_have_attribute('aria-pressed', 'false')
    assert not errors and not http_errors, (errors,http_errors)
    print(f'{label} {width}x{height}: top, focus, match details and two empty states, season search, saves + reload/offline; no horizontal overflow; recap heading y={recap_y:.0f}/{height}',flush=True)
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium')
    parser.add_argument('--shots', type=Path)
    opt = parser.parse_args()
    if opt.shots: opt.shots.mkdir(parents=True,exist_ok=True)
    build = base.ROOT/'_site'
    data = json.loads((build/'data/games.json').read_text())
    assert (build/'sw.js').is_file() and len(data['games']) > 0
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        (Path(tmp)/'ak-bars-fan').symlink_to(build,target_is_directory=True)
        srv=ThreadingHTTPServer(('127.0.0.1',0),partial(base.Handler,directory=tmp))
        srv.online=True
        threading.Thread(target=srv.serve_forever,daemon=True).start()
        url=f'http://127.0.0.1:{srv.server_port}/ak-bars-fan/'
        browser=pw.chromium.launch(executable_path=opt.chromium or None,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
        try:
            print('Chromium', browser.version,flush=True)
            for label,w,h in [('desktop',1440,900),('mobile',390,844),('small',320,640)]:
                check_features(browser,url,data,srv,opt.shots,label,w,h)
        finally:
            browser.close()
            srv.shutdown()
            srv.server_close()

if __name__=='__main__':
    main()
