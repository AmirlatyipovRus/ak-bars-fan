/*
 * Optional local smoke test of the actual index.html on a GitHub-Pages-like
 * subpath. Synthetic records are supplied only in this browser test, never to the site.
 * Requires playwright and chromium (CHROMIUM_PATH can override its path).
 */
'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const {prepare,previousMeeting}=require('../app.js');
const root=path.resolve(__dirname,'..');
const base={home:true,status:'scheduled',scoreFor:null,scoreAgainst:null,venue:null,url:null};
const fixture={updatedAt:'2026-12-20T08:00:00Z',sourceUrl:'https://example.test/fixture',games:[
 {...base,id:'a',start:'2026-12-18T19:00:00+03:00',opponent:'Тест 1',status:'final',scoreFor:2,scoreAgainst:1},
 {...base,id:'b',start:'2026-12-21T19:00:00+03:00',opponent:'Тест 2',home:false},
 {...base,id:'c',start:'2027-01-03',opponent:'Тест 3'}
]};
const mime={'.html':'text/html;charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
(async()=>{
  const server=http.createServer(async(req,res)=>{
    const prefix='/ak-bars-fan/',rel=new URL(req.url,'http://127.0.0.1').pathname;
    if(!rel.startsWith(prefix)){res.writeHead(404);res.end();return;}
    const file=path.resolve(root,rel.slice(prefix.length)||'index.html');
    if(!file.startsWith(root+path.sep)){res.writeHead(404);res.end();return;}
    try {const b=await fs.readFile(file);res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream'});res.end(b);}
    catch{res.writeHead(404);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--disable-dev-shm-usage']});
    const origin='http://127.0.0.1:'+server.address().port+'/ak-bars-fan/';
    for(const width of [390,1280]){
      const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'}),page=await ctx.newPage();
      const pageErrors=[];page.on('pageerror',err=>pageErrors.push(err.message));
      await page.clock.install({time:new Date('2026-12-20T09:00:00Z')});
      await page.route('**/data/games.json',r=>r.fulfill({json:fixture}));
      await page.goto(origin);await page.locator('#hero-title').filter({hasText:'Тест 2'}).waitFor();
      assert.equal(await page.locator('#games .game-row').count(),2);
      assert.match(await page.locator('#hero-note').textContent(),/До вбрасывания/);
      assert.equal(await page.locator('#hero-meta').textContent(),'В гостях');
      assert.match(await page.locator('#hero-date-board').getAttribute('aria-label'),/21 декабря 2026.*19:00 МСК/);
      assert.equal(await page.locator('#hero-clock').textContent(),'19:00');
      assert.doesNotMatch(await page.locator('#summary-text').textContent(),/2 : 1|Тест 1/);
      assert.match(await page.locator('#summary-title').textContent(),/1 победа/);
      assert.equal(await page.locator('.form-chip.is-win').count(),1);
      const downloaded=page.waitForEvent('download');await page.locator('#hero-ics').click();const dl=await downloaded;
      const str=await fs.readFile(await dl.path(),'utf8');assert(str.includes('DTSTART:20261221T160000Z'));
      await page.locator('#venue-filter').selectOption('away');assert.equal(await page.locator('#games .game-row').count(),1);
      await page.locator('#status-filter').selectOption('finished');assert.equal(await page.locator('#games .game-row').count(),0);
      assert.match(await page.locator('#games').textContent(),/Матчей по этим условиям нет/);
      await page.locator('#reset-calendar').click();assert.equal(await page.locator('#games .game-row').count(),2);
      await page.locator('[data-day="2026-12-18"]').click();assert.equal(await page.locator('#games .game-row').count(),1);
      await page.locator('[data-day="2026-12-18"]').click();assert.equal(await page.locator('#games .game-row').count(),2);
      await page.locator('#next-month').click();assert.match(await page.locator('#month-title').textContent(),/Январь 2027/);
      assert.match(await page.locator('#games').textContent(),/Время уточняется/);
      assert.equal(await page.locator('#calendar-subscribe').getAttribute('href'),origin.replace('http:','webcal:')+'calendar.ics');
      await page.locator('#hero-details').click();
      const dlg=page.locator('#match-dialog');
      await dlg.waitFor();
      assert.match(await dlg.textContent(),/Тест 2 — Ак Барс/);
      assert.match(await dlg.locator('.match-dialog-kicker').textContent(),/Предстоит/);
      await page.keyboard.press('Escape');
      await dlg.waitFor({state:'hidden'});
      await page.waitForFunction(()=>document.activeElement?.id==='hero-details');
      await page.locator('#latest-details').click();
      await dlg.waitFor();
      assert.match(await dlg.locator('.match-dialog-result').textContent(),/2 : 1/);
      assert.match(await dlg.locator('.match-dialog-history').textContent(),/ранней очной встречи нет/);
      await page.locator('#match-dialog-close').click();
      await page.locator('#search-filter').fill('Тест');
      assert.equal(await page.locator('#games .game-row').count(),3);
      assert.match(await page.locator('#calendar-status').textContent(),/по всему сезону/);
      await page.locator('#venue-filter').selectOption('away');
      assert.equal(await page.locator('#games .game-row').count(),1);
      await page.locator('#search-filter').fill('несуществующая команда');
      assert.match(await page.locator('#games').textContent(),/Ничего не нашли/);
      await page.locator('#reset-calendar').click();
      assert.equal(await page.locator('#search-filter').inputValue(),'');
      assert.equal(await page.locator('#calendar-grid .calendar-day[tabindex="0"]').count(),2);
      assert.equal(await page.locator('#calendar-grid .calendar-day[tabindex="-1"]').count(),29);
      await page.locator('[data-day="2026-12-18"]').focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>document.activeElement?.dataset.day==='2026-12-19');
      await page.keyboard.press('Enter');
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-pressed')==='true');
      await page.locator('#reset-calendar').click();
      const star=page.locator('#games [data-match=b] .game-favorite');
      await star.click();assert.equal(await star.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('#favorites-games [data-match=b]').count(),1);
      await page.reload();await page.locator('#favorites-games [data-match=b]').waitFor();
      assert.equal(await page.locator('#favorites-count').textContent(),'1');
      await page.locator('#favorites-games [data-match=b] .game-title-button').click();
      await dlg.locator('.game-favorite').click();
      assert.equal(await dlg.locator('.game-favorite').getAttribute('aria-pressed'),'false');
      await page.keyboard.press('Escape');
      await page.waitForFunction(()=>document.activeElement?.id==='favorites-heading');
      assert.match(await page.locator('#favorites-games').textContent(),/Пока ни одного матча/);
      if(width===390){
        await page.clock.fastForward(new Date('2026-12-21T16:01:00Z').getTime()-await page.evaluate(()=>Date.now()));
        assert.match(await page.locator('#hero-title').textContent(),/Тест 2/);
        assert.equal(await page.locator('#hero-kicker').textContent(),'Ждём результат');
        assert.match(await page.locator('#hero-note').textContent(),/Старт по расписанию: 19:00 МСК. Подтверждённого счёта пока нет./);
        assert.equal(await page.locator('#hero-ics').isVisible(),false);
      }
      assert.deepEqual(pageErrors,[]);await ctx.close();
      console.log('PASS '+width+'px: v1 interactions + dialog/Escape, past score, season search, keyboard calendar, favorite persistence/removal');
    }
    const p=await browser.newPage({serviceWorkers:'block'});await p.route('**/data/games.json',r=>r.fulfill({status:503,body:'unavailable'}));await p.goto(origin);
    await p.locator('#offline-note').filter({hasText:'Не удалось загрузить'}).waitFor();assert.equal(await p.locator('#hero-ics').isVisible(),false);await p.close();
    console.log('PASS: no made-up match when data unavailable');
    const real=require('../data/games.json').games.map(prepare);
    const target=real.find(g=>g.status==='final'&&g.hasScore&&g.finishType!=='RT'&&previousMeeting(real,g,new Date('2030-01-01')));
    assert(target,'Expected a recorded matchup that went to OT/SO');
    const prev=previousMeeting(real,target,new Date('2030-01-01'));
    const page=await browser.newPage({serviceWorkers:'block'});await page.goto(origin);
    await page.locator('#search-filter').fill(target.opponent);
    await page.locator('#games [data-match="'+target.id+'"] .game-title-button').click();
    const d=page.locator('#match-dialog');
    assert.match(await d.locator('.match-dialog-result').textContent(),target.finishType==='OT'?/овертайме/:/буллитам/);
    const previous=await d.locator('.match-dialog-history p').textContent();
    assert(previous.includes(new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric'}).format(prev.date)));
    assert.equal(await d.getByRole('link',{name:/протокол/}).getAttribute('href'),target.url);
    assert.equal(await d.locator('.game-ics').count(),0);
    await page.close();
    console.log('PASS actual schedule: official match '+target.id+', strict previous matchup '+prev.id+', protocol and OT/SO verified');
  } finally {if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(err=>{console.error(err);process.exitCode=1;});
