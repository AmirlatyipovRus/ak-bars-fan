"""Entry-point smoke test. Requires Python Playwright, Chromium and a built _site/.
Run: python tests/browser-smoke.py [--chromium /path/to/chromium] [--shots qa/]
No fixture is ever written to data/ or _site/. The optional one-match export
scenario uses an isolated context / network interception, clearly marked below.
"""
import argparse
from datetime import datetime, date, timezone, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import socket
import tempfile
import threading
from urllib.parse import urlparse, quote
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
MSK = timezone(timedelta(hours=3))


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if not self.server.online:
            self.connection.shutdown(socket.SHUT_RDWR)
            self.connection.close()
            return
        return super().do_GET()

    def log_message(self, fmt, *args):
        pass


def local_day(g):
    return (date.fromisoformat(g['start']) if len(g['start']) == 10 else
            datetime.fromisoformat(g['start']).astimezone(MSK).date())


def pending(g, now):
    if g['status'] != 'scheduled':
        return False
    return (local_day(g) >= now.astimezone(MSK).date() if len(g['start']) == 10 else
            datetime.fromisoformat(g['start']) > now)


def expected_start(g):
    if len(g['start']) == 10:
        return 'DTSTART;VALUE=DATE:' + g['start'].replace('-', '')
    return 'DTSTART:' + datetime.fromisoformat(g['start']).astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ')


def read_ics(path):
    raw = Path(path).read_bytes()
    assert b'\r\nBEGIN:VEVENT\r\n' in raw and raw.endswith(b'END:VCALENDAR\r\n')
    assert all(len(line) <= 75 for line in raw.split(b'\r\n')), 'overlength ICS physical line'
    return raw.replace(b'\r\n ', b'').decode('utf-8')


def verify_rows(page, matches):
    rows = page.locator('.game-row')
    assert rows.count() == len(matches), (rows.count(), len(matches), page.locator('#games').text_content())
    for i, g in enumerate(matches):
        row = rows.nth(i)
        assert row.locator('.game-main strong').text_content() == g['opponent']
        assert row.locator('.game-date strong').text_content() == local_day(g).strftime('%d')
        assert ('Дома' if g['home'] else 'В гостях') in row.locator('.game-main small').text_content()
        if g['status'] == 'final' and isinstance(g.get('scoreFor'), int):
            assert re.sub(r'\s', '', row.locator('.game-side strong').text_content()) == '%s:%s' % (g['scoreFor'], g['scoreAgainst'])


def snapshot(page, shots, name, full=False):
    if shots:
        page.screenshot(path=str(shots / (name + '.png')), full_page=full, animations='disabled')


def no_overflow(page):
    dimensions = page.evaluate('''() => ({vw:innerWidth, doc:document.documentElement.scrollWidth,
      body:document.body.scrollWidth})''')
    assert dimensions['doc'] <= dimensions['vw'] + 1 and dimensions['body'] <= dimensions['vw'] + 1, dimensions


def check_page(browser, url, data, server, shots, label, w, h):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, has_touch=w < 600,
                              is_mobile=w < 600, device_scale_factor=1, locale='ru-RU',
                              timezone_id='America/Los_Angeles', accept_downloads=True)
    page = ctx.new_page()
    errors, local_http_errors = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('response', lambda r: local_http_errors.append((r.status, r.url)) if r.url.startswith(url) and r.status >= 400 else None)
    page.goto(url, wait_until='networkidle')
    page.wait_for_function("document.querySelector('#data-updated')?.textContent.includes('МСК')")
    now = datetime.fromtimestamp(page.evaluate('Date.now()') / 1000, tz=timezone.utc)
    games = sorted(data['games'], key=lambda g: (local_day(g), g['start']))
    future = [g for g in games if pending(g, now)]
    finished = [g for g in games if g['status'] == 'final' and local_day(g) <= now.astimezone(MSK).date()]
    focus = future[0] if future else finished[-1] if finished else None
    if focus:
        assert focus['opponent'] in page.locator('#hero-title').text_content()
        assert ('Ближайший матч' if future else 'Последний известный результат') in page.locator('#hero-kicker').text_content()
        if not future and isinstance(focus.get('scoreFor'), int):
            assert f"{focus['scoreFor']}:{focus['scoreAgainst']}" in re.sub(r'\s', '', page.locator('#hero-note').text_content())
        if future and len(focus['start']) > 10:
            clock = page.locator('#hero-clock')
            rendered_time = clock.text_content() if clock.count() else page.locator('#hero-meta').text_content()
            assert datetime.fromisoformat(focus['start']).astimezone(MSK).strftime('%H:%M') in rendered_time
    assert page.locator('#hero-ics').is_visible() == bool(future)
    assert 'неофициальный' in page.locator('footer').text_content().lower()
    source = page.locator('#schedule-source').get_attribute('href')
    assert urlparse(source).scheme == 'https' and urlparse(source).netloc == urlparse(data['sourceUrl']).netloc
    no_overflow(page)
    snapshot(page, shots, label + '-top')
    snapshot(page, shots, label + '-full', full=True)
    def month_matches():
        displayed = page.locator('[data-day]').first.get_attribute('data-day')[:7]
        return [g for g in games if local_day(g).isoformat()[:7] == displayed]
    current = month_matches()
    verify_rows(page, current)
    if future:
        with page.expect_download() as dl:
            page.locator('#hero-ics').click()
        single = read_ics(dl.value.path())
        assert dl.value.suggested_filename.endswith('.ics') and single.count('BEGIN:VEVENT') == 1
        assert expected_start(future[0]) in single and future[0]['opponent'] in single
    for venue, home in [('home', True), ('away', False)]:
        page.locator('#venue-filter').select_option(venue)
        verify_rows(page, [g for g in current if g['home'] is home])
    page.locator('#venue-filter').select_option('all')
    for status in ('finished', 'upcoming'):
        page.locator('#status-filter').select_option(status)
        verify_rows(page, [g for g in current if (g['status'] == 'final' if status == 'finished' else pending(g, now))])
    page.locator('#status-filter').select_option('all')
    marks = page.locator('.calendar-day.has-game')
    if marks.count():
        day = marks.first.get_attribute('data-day')
        page.locator('[data-day="'+day+'"]').click()
        verify_rows(page, [g for g in current if local_day(g).isoformat() == day])
        assert page.locator('[data-day="'+day+'"]').get_attribute('aria-pressed') == 'true'
        page.locator('[data-day="'+day+'"]').click()
        verify_rows(page, current)
    if page.locator('.calendar-day:not(.has-game)').count():
        page.locator('.calendar-day:not(.has-game)').first.click()
        verify_rows(page, [])
        assert 'нет' in page.locator('#games .game-empty').text_content().lower()
    page.locator('#reset-calendar').click()
    start_month = page.locator('#month-title').text_content()
    direction = '#prev-month' if page.locator('#prev-month').is_enabled() else '#next-month'
    if page.locator(direction).is_enabled():
        page.locator(direction).click()
        assert page.locator('#month-title').text_content() != start_month
        verify_rows(page, month_matches())
        page.locator('#reset-calendar').click()
        assert page.locator('#month-title').text_content() == start_month
    if label == 'desktop':
        # Independently walk the whole official feed, not just the landing month.
        while page.locator('#prev-month').is_enabled():
            page.locator('#prev-month').click()
        walked, months = 0, 0
        while True:
            batch = month_matches()
            verify_rows(page, batch)
            walked += len(batch)
            months += 1
            if not page.locator('#next-month').is_enabled():
                break
            assert months < 60, 'Unexpectedly unbounded month navigation'
            page.locator('#next-month').click()
        assert walked == len(games), (walked, len(games))
        page.locator('#reset-calendar').click()
        print(f'{walked} real rows verified across {months} calendar months', flush=True)
    page.locator('#iphone details').nth(1).locator('summary').click()
    assert page.locator('#calendar-subscribe').is_visible()
    assert page.locator('#calendar-subscribe').get_attribute('href') == url.replace('http:', 'webcal:') + 'calendar.ics'
    with page.expect_download() as dl:
        page.locator('a[download][href$="calendar.ics"]').click()
    full_cal = read_ics(dl.value.path())
    assert full_cal.count('BEGIN:VEVENT') == len(games)
    events = [event.split('END:VEVENT')[0] for event in full_cal.split('BEGIN:VEVENT')[1:]]
    by_uid = {re.search('UID:([^\r\n]+)', e).group(1):e for e in events}
    assert len(by_uid) == len(games), 'duplicate event UID in downloaded subscription'
    for g in games:
        uid = quote(str(g['id']), safe="~()*!.'-") + '@led-kazani.calendar'
        event = by_uid[uid]
        assert expected_start(g) in event and g['opponent'] in event
        if g['status'] == 'final' and isinstance(g.get('scoreFor'), int):
            assert f"{g['scoreFor']}:{g['scoreAgainst']}" in event
        else:
            assert 'Результат для' not in event
    page.locator('#iphone details').first.locator('summary').click()
    no_overflow(page)
    snapshot(page, shots, label + '-guide')
    page.wait_for_function('!!navigator.serviceWorker.controller', timeout=15000)
    scope = page.evaluate('navigator.serviceWorker.ready.then(r=>r.scope)')
    assert scope == url, scope
    server.online = False
    try:
        ctx.set_offline(True)
        offline_page = ctx.new_page()
        offline_page.goto(url, wait_until='networkidle')
        offline_page.wait_for_function("document.querySelector('#offline-note')?.textContent.includes('Нет сети')")
        assert offline_page.locator('#data-updated').text_content() == page.locator('#data-updated').text_content()
        if focus:
            assert focus['opponent'] in offline_page.locator('#hero-title').text_content()
        verify_rows(offline_page, current)
        assert offline_page.locator('.hero-art img').evaluate('e=>e.complete && e.naturalWidth>0')
        assert offline_page.evaluate("getComputedStyle(document.querySelector('.hero')).display") != 'inline'
        no_overflow(offline_page)
        snapshot(offline_page, shots, label + '-offline')
    finally:
        server.online = True
        ctx.set_offline(False)
    assert not errors and not local_http_errors, (errors, local_http_errors)
    print(f'{label} {w}x{h}: {len(current)} opening-month games; {len(games)} subscription events; next={future[0]["opponent"] if future else "none"}; real offline second tab + filters/day/reset; no overflow or page errors', flush=True)
    ctx.close()


def isolated_export_test(browser, url):
    # Synthetic response ONLY in a new browser context, without service workers.
    # This exercises single-match export even if the club has no scheduled game.
    ctx = browser.new_context(service_workers='block', accept_downloads=True)
    page = ctx.new_page()
    g = {'id': 'qa-only', 'opponent': 'Тестовый соперник', 'home': False,
         'status': 'scheduled', 'start': '2099-01-02T00:15:00+03:00'}
    page.route('**/data/games.json', lambda route: route.fulfill(json={'games': [g], 'sourceUrl': 'https://example.org/', 'updatedAt': '2098-12-01T10:00:00Z'}))
    page.goto(url)
    with page.expect_download() as dl:
        page.locator('#hero-ics').click()
    ics = read_ics(dl.value.path())
    assert ics.count('BEGIN:VEVENT') == 1 and 'DTSTART:20990101T211500Z' in ics and 'SUMMARY:Тестовый соперник — Ак Барс' in ics
    print('Isolated synthetic export: single-event file, away ordering and UTC date rollover correct; production data never modified.', flush=True)
    ctx.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', help='Use an already installed Chromium binary')
    parser.add_argument('--shots', type=Path, help='Directory for private screenshots')
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    build = ROOT / '_site'
    data = json.loads((build / 'data/games.json').read_text())
    assert (build / 'sw.js').is_file() and len(data['games']) > 0
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        (Path(tmp) / 'ak-bars-fan').symlink_to(build, target_is_directory=True)
        srv = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=tmp))
        srv.online = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{srv.server_port}/ak-bars-fan/'
        browser = pw.chromium.launch(executable_path=args.chromium or None, args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
        try:
            print('Chromium', browser.version, flush=True)
            for label, w, h in [('desktop', 1440, 900), ('mobile', 390, 844), ('small', 320, 640)]:
                check_page(browser, url, data, srv, args.shots, label, w, h)
            isolated_export_test(browser, url)
        finally:
            browser.close()
            srv.shutdown()
            srv.server_close()

if __name__ == '__main__':
    main()
