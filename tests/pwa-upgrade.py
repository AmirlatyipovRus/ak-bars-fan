"""Install the previous GitHub Pages build, reject a broken update, then upgrade and open offline.
Usage: python3 tests/pwa-upgrade.py PATH_TO_PREVIOUS_SITE /path/to/chromium
Requires Python Playwright, Chromium, and the current _site/ built by scripts/build.mjs.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import re
import sys
import threading
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CURRENT = ROOT / '_site'
OLD = Path(sys.argv[1]).resolve()

def version(directory):
    shell = (directory / 'sw.js').read_text()
    return re.search(r"CACHE=PREFIX\+'([^']+)'", shell)[1]

class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        relative = urlparse(path).path.removeprefix('/ak-bars-fan/').lstrip('/')
        return str(self.server.source / relative)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        if self.server.invalid_feed and urlparse(self.path).path.endswith('data/games.json'):
            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{"games":[],"updatedAt":"2026-12-20T08:30:00Z"}')
        else:
            super().do_GET()

    def log_message(self, *_):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
server.source, server.invalid_feed = OLD, False
threading.Thread(target=server.serve_forever, daemon=True).start()
prefix = 'led-kazani:/ak-bars-fan/:'
old, new = prefix + version(OLD), prefix + version(CURRENT)
assert old != new
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[2], args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    context=browser.new_context()
    page=context.new_page()
    address=f'http://127.0.0.1:{server.server_port}/ak-bars-fan/'
    page.goto(address)
    page.wait_for_function('!!navigator.serviceWorker.controller')
    assert old in page.evaluate('caches.keys()')
    page.evaluate('() => { window.previousController = navigator.serviceWorker.controller }')
    server.source=CURRENT
    server.invalid_feed=True
    broken=page.evaluate("""async () => {
      const r=await navigator.serviceWorker.getRegistration();
      await new Promise((resolve,reject) => {
        const t=setTimeout(()=>reject(new Error('worker state timeout')), 5000);
        const listener=()=>{const w=r.installing;if (w)w.addEventListener('statechange',()=>{if(w.state==='redundant'||w.state==='activated'){clearTimeout(t);r.removeEventListener('updatefound',listener);resolve(w.state);}});};
        r.addEventListener('updatefound',listener);
        r.update().catch(e=>{clearTimeout(t);reject(e)});
      });
      return caches.keys();
    }""")
    assert old in broken and new not in broken, broken
    server.invalid_feed=False
    page.evaluate('(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); })()')
    page.wait_for_function('(newer) => caches.keys().then(keys=>keys.includes(newer))',arg=new)
    page.wait_for_function('(older) => caches.keys().then(keys=>!keys.includes(older))',arg=old)
    page.wait_for_function('navigator.serviceWorker.controller && navigator.serviceWorker.controller !== window.previousController')
    context.set_offline(True)
    fresh=context.new_page()
    assert fresh.goto(address).status==200
    fresh.wait_for_function("document.querySelector('#hero-clock-label')?.textContent.includes('МСК') && document.querySelector('#hero-date-board')?.hidden === false")
    assert fresh.locator('#matchday-title').count()==1
    assert fresh.locator('#search-filter').count()==1
    assert fresh.locator('#offline-note').is_visible()
    print('Previous worker preserved on bad update; replacement installed; new matchday and search opened offline.')
    browser.close()
server.shutdown()
