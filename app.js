/* Лёд Казани. All published times and calendar-day boundaries are Moscow time. */
(() => {
  'use strict';
  const ZONE = 'Europe/Moscow';
  const fmt = (options) => new Intl.DateTimeFormat('ru-RU', {timeZone: ZONE, ...options});
  const timeFmt = fmt({hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
  const longFmt = fmt({day:'numeric', month:'long', year:'numeric'});
  const weekdayFmt = fmt({weekday:'short'});
  const monthFmt = fmt({month:'long', year:'numeric'});
  const partsFmt = new Intl.DateTimeFormat('en-CA', {timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
  const dayOnly = s => /^\d{4}-\d{2}-\d{2}$/.test(s);
  function mskDate(d) {
    const p = Object.fromEntries(partsFmt.formatToParts(d).map(x => [x.type,x.value]));
    return [p.year,p.month,p.day].join('-');
  }
  const asDay = str => new Date(str+'T12:00:00+03:00');
  const cap = s => s.charAt(0).toLocaleUpperCase('ru')+s.slice(1);
  function finishHint(g) { return ({OT:'в овертайме',SO:'по буллитам'})[g.finishType]||''; }
  function venueInfo(g) {
    const city=typeof g.city==='string'?g.city.trim():'', arena=typeof g.venue==='string'?g.venue.trim():'';
    if(city && arena && !arena.toLocaleLowerCase('ru').includes(city.toLocaleLowerCase('ru')))return city+' · '+arena;
    return arena||city;
  }
  function safeLink(input) { try { const u = new URL(input); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; } }
  function prepare(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.opponent !== 'string' || !raw.opponent.trim() ||
        typeof raw.home !== 'boolean' || !['final','scheduled','postponed'].includes(raw.status) ||
        typeof raw.start !== 'string') return null;
    const dateOnly = dayOnly(raw.start);
    if (!dateOnly && !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+\-]\d\d:\d\d)$/.test(raw.start)) return null;
    const date = dateOnly ? asDay(raw.start) : new Date(raw.start);
    if (!Number.isFinite(date.getTime()) || dateOnly && mskDate(date)!==raw.start) return null;
    const day = dateOnly ? raw.start : mskDate(date);
    return {...raw,opponent:raw.opponent.trim(), date, day, dateOnly, month:day.slice(0,7),
      hasScore:Number.isInteger(raw.scoreFor) && raw.scoreFor>=0 && Number.isInteger(raw.scoreAgainst) && raw.scoreAgainst>=0};
  }
  function upcoming(g,now) {return g.status==='scheduled' && (g.dateOnly ? g.day>=mskDate(now) : g.date.getTime()>now.getTime());}
  function lastGame(games,now) {
    const past = games.filter(g=>g.status==='final' && g.day<=mskDate(now));
    return past[past.length-1] || null;
  }
  function word(n,opts) {const k=n%100,j=n%10; return opts[k>10&&k<20?2:j===1?0:j>1&&j<5?1:2];}
  const gamesWord = n => word(n,['матч','матча','матчей']);
  const winWord = n => word(n,['победа','победы','побед']);
  function countdown(game,now) {
    if (game.dateOnly) return game.day===mskDate(now) ? 'Игра сегодня. Время начала уточняется.' : 'Точное время начала пока не объявлено.';
    const mins=Math.ceil((game.date-now)/60000);
    if (mins<=0) return 'Ждём официального результата.';
    const days=Math.floor(mins/1440), hrs=Math.floor((mins%1440)/60), m=mins%60;
    if(days) return 'До вбрасывания: '+days+' '+word(days,['день','дня','дней'])+(hrs?' '+hrs+' ч':'');
    if(hrs) return 'До вбрасывания: '+hrs+' ч'+(m?' '+m+' мин':'');
    return 'До вбрасывания: '+m+' мин';
  }
  function nMonth(key,step) {
    const [y,m] = key.split('-').map(Number), d = new Date(Date.UTC(y,m-1+step,1,12));
    return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');
  }
  const hasPhase = (g,phase,now) => phase==='all' || (phase==='upcoming' && upcoming(g,now)) || (phase==='finished' && g.status==='final');
  const hasVenue = (g,venue) => venue==='all' || (venue==='home' ? g.home : !g.home);
  const escIcs = s => String(s).replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'');
  const utcIcs = d => d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  function foldLine(line) {
    const enc=new TextEncoder(); let out='',used=0;
    for(const c of line) {const n=enc.encode(c).length;if(used+n>75){out+='\r\n ';used=1;}out+=c;used+=n;}
    return out;
  }
  function eventIcs(g,src,updated) {
    const match = g.home ? 'Ак Барс — '+g.opponent : g.opponent+' — Ак Барс';
    const stamp = new Date(updated); const url = safeLink(g.url) || safeLink(src);
    const uid = encodeURIComponent(String(g.id||g.start+'-'+g.opponent+'-'+g.home))+'@led-kazani.calendar';
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Led Kazani//Match Calendar RU//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','BEGIN:VEVENT','UID:'+uid,'DTSTAMP:'+utcIcs(Number.isNaN(stamp.getTime())?new Date():stamp),
      'TRANSP:TRANSPARENT',g.dateOnly?'DTSTART;VALUE=DATE:'+g.day.replace(/-/g,''):'DTSTART:'+utcIcs(g.date),'SUMMARY:'+escIcs(match),
      'DESCRIPTION:'+escIcs((g.dateOnly?'Время начала уточняется. ':'')+(g.home?'Домашний матч «Ак Барса».':'Выездной матч «Ак Барса».')+' Расписание может измениться.')];
    if(venueInfo(g)) lines.push('LOCATION:'+escIcs(venueInfo(g)));
    if(url) lines.push('URL:'+url);
    lines.push('END:VEVENT','END:VCALENDAR');
    return lines.map(foldLine).join('\r\n')+'\r\n';
  }
  const api = {prepare, mskDate, upcoming, lastGame, countdown, nMonth, hasPhase, hasVenue, eventIcs, foldLine, gamesWord, finishHint, venueInfo};
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  if(typeof document==='undefined') return;
  const $ = id=>document.getElementById(id);
  const txt = (el,s)=>{if(el) el.textContent=s;};
  const hide = (el,yes)=>{if(el) el.hidden=yes;};
  const node=(tag,cls,s)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(s!=null)txt(el,s);return el;};
  const venueLabel=g=>g.home?'Дома':'В гостях';
  const winType = g=>!g.hasScore||g.scoreFor===g.scoreAgainst?'neutral':g.scoreFor>g.scoreAgainst?'win':'loss';
  const result = g=>({neutral:g.hasScore?'Ничья':'Без счёта',win:'Победа',loss:'Поражение'}[winType(g)]);
  const shortTime=g=>g.dateOnly?'Время уточняется':timeFmt.format(g.date)+' МСК';
  const cardScore=g=>g.scoreFor+' : '+g.scoreAgainst;
  const minute = 60000;
  let games=[],data={},loaded=false,loadError=false,month=mskDate(new Date()).slice(0,7),day=null,venue='all',phase='all',heroGame=null,feedChangedAt=0;
  let t, loading=false;
  function refreshStatus(now=new Date()) {
    const net=$('offline-note'), upd=$('data-updated');
    const valid=Number.isFinite(feedChangedAt) && feedChangedAt!==0;
    if(upd) txt(upd,valid ? 'Обновлено: '+longFmt.format(new Date(feedChangedAt))+' · '+timeFmt.format(new Date(feedChangedAt))+' МСК' : 'Дата обновления неизвестна');
    const stale=valid && (now.getTime()-feedChangedAt)>48*60*minute;
    const msg=!navigator.onLine ? (loaded?'Нет сети. Показано последнее сохранённое расписание.':'Нет сети. Открой сайт с интернетом, чтобы загрузить расписание.') :
      loadError ? (loaded?'Не удалось обновить расписание. Показана последняя доступная версия.':'Не удалось загрузить расписание. Можно открыть календарь клуба.') :
      stale ? 'Данные старше двух дней. Время или результат могли измениться: сверься с календарём клуба.' : '';
    if(net){txt(net,msg);hide(net,!msg);}
  }
  function nearest(now) {return games.find(g=>upcoming(g,now))||null;}
  function downloadGame(g) {
    if(!g || g.status!=='scheduled')return;
    const blob = new Blob([eventIcs(g,data.sourceUrl,data.updatedAt)],{type:'text/calendar;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=node('a');
    a.href=url;a.download='Ак Барс — '+g.opponent.replace(/[<>:"/\\|?*\x00-\x1f]/g,'').slice(0,70)+' — '+g.day+'.ics';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),120000);
  }
  function renderHero(now) {
    const pending = nearest(now);
    const g=pending||lastGame(games,now);heroGame=pending;
    const btn=$('hero-ics');
    hide(btn,!pending);if(btn) btn.disabled=!pending;
    if(!g) {
      txt($('hero-kicker'),loaded?'Расписание клуба':'Календарь команды');
      txt($('hero-title'),'Ак Барс');txt($('hero-meta'),loaded?'Новые матчи пока не объявлены':'Казань · Хоккей');
      txt($('hero-note'),loaded?'Загляни позже или сверься с календарём клуба.':loadError?'Расписание пока недоступно.':'Загружаем расписание…');return;
    }
    const root=$('hero-title');
    if(root) root.replaceChildren(node('span',null,'Ак Барс'), node('span','hero-opponent','× '+g.opponent));
    txt($('hero-kicker'),pending?'Ближайший матч':'Последний известный результат');
    txt($('hero-meta'),longFmt.format(g.date).replace(/\s*г\.$/,'')+' · '+(pending?shortTime(g)+' · ':'')+venueLabel(g));
    txt($('hero-note'),pending?countdown(g,now):g.hasScore?[result(g),finishHint(g)].filter(Boolean).join(' ')+' · '+cardScore(g)+' (голы «Ак Барса» первыми)':'Матч завершён. Официальный счёт уточняется.');
  }
  function renderSummary(now) {
    const latest=lastGame(games,now), form=games.filter(g=>g.status==='final'&&g.day<=mskDate(now)&&g.hasScore).slice(-5);
    const strip=$('form-strip');if(strip)strip.replaceChildren();
    if(latest) {
      const n=form.filter(g=>winType(g)==='win').length;
      txt($('summary-title'),form.length ? n+' '+winWord(n)+' '+(form.length===1?'за последний матч':'за последние '+form.length+' '+gamesWord(form.length)) : 'Последний матч завершён');
      txt($('summary-text'), latest.hasScore ?
        'Последняя игра: «Ак Барс» '+cardScore(latest)+' «'+latest.opponent+'». '+[result(latest),latest.home?'дома':'на выезде',finishHint(latest)].filter(Boolean).join(' ')+'.' :
        'Последняя встреча с командой «'+latest.opponent+'» завершена. Итоговый счёт пока не опубликован.');
      const next=nearest(now), previousMeeting=next&&games.filter(g=>g.status==='final'&&g.hasScore&&g.day<=mskDate(now)&&g.opponent===next.opponent).at(-1);
      if(previousMeeting && latest!==previousMeeting) {
        const hook=' Следующий соперник: «'+next.opponent+'». Прошлая встреча этих команд: '+cardScore(previousMeeting)+' (голы казанцев указаны первыми).';
        const s=$('summary-text'); if(s)s.append(document.createTextNode(hook));
      }
      if(strip) form.forEach(g=>{const type=winType(g),a=node('span','form-chip is-'+type,type==='win'?'В':type==='loss'?'П':'Н');a.title=a.ariaLabel=longFmt.format(g.date)+' · «Ак Барс» '+cardScore(g)+' '+g.opponent+' · '+result(g);strip.append(a);});
    } else {
      const g=nearest(now);
      txt($('summary-title'),g?'За чем следить':'Перед первым вбрасыванием');
      txt($('summary-text'),g?(g.home?'Следующий матч «Ак Барс» сыграет дома.':'Следующая остановка «Ак Барса» — выездной матч.')+' Соперник: '+g.opponent+'. После финальной сирены здесь появится форма команды.':'Когда в расписании появятся завершённые матчи, здесь будет короткая сводка без таблиц и сложных терминов.');
    }
  }
  function calCell(g,now) {
    const li=node('li','game-row'),date=node('div','game-date'),body=node('div','game-main'),side=node('div','game-side');
    date.append(node('strong',null,g.day.slice(-2)),node('small',null,weekdayFmt.format(g.date).replace('.','')));
    body.append(node('strong',null,g.opponent),node('small',null,[venueLabel(g),venueInfo(g)].filter(Boolean).join(' · ')));
    if(g.status==='final') {
      side.append(node('strong',null,g.hasScore?cardScore(g):'—'),node('small',null,[result(g),finishHint(g)].filter(Boolean).join(' ')));
      if(g.hasScore)side.title=side.ariaLabel='«Ак Барс» '+cardScore(g)+' '+g.opponent;
    }
    else if(g.status==='postponed') side.append(node('strong',null,'Перенос'),node('small',null,'Дата уточняется'));
    else if(upcoming(g,now)) side.append(node('strong',null,g.dateOnly?'—':timeFmt.format(g.date)),node('small',null,g.dateOnly?'Время уточняется':'МСК'));
    else side.append(node('strong',null,'—'),node('small',null,'Ждём результат'));
    li.append(date,body,side);
    if(upcoming(g,now)){const b=node('button','game-ics');b.type='button';const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');svg.setAttribute('aria-hidden','true');use.setAttribute('href','#i-calendar');svg.append(use);b.append(svg);b.setAttribute('aria-label','Добавить матч с '+g.opponent+' в календарь');b.title='Добавить в календарь';b.onclick=()=>downloadGame(g);li.append(b);}
    return li;
  }
  function bounds(now) {
    const months=games.map(g=>g.month).concat(mskDate(now).slice(0,7)).sort();
    return [months[0],months[months.length-1]];
  }
  function renderCalendar(now) {
    const filtered=games.filter(g=>g.month===month&&hasVenue(g,venue)&&hasPhase(g,phase,now));
    const show = day?filtered.filter(g=>g.day===day):filtered;
    const [min,max]=bounds(now),p=$('prev-month'),n=$('next-month');
    if(p)p.disabled=month<=min;if(n)n.disabled=month>=max;
    const reset=$('reset-calendar');
    if(reset&&reset.firstChild?.nodeType===3)reset.firstChild.nodeValue=(nearest(now)?'К ближайшей игре':lastGame(games,now)?'К последней игре':'К текущему месяцу')+' ';
    txt($('month-title'),cap(monthFmt.format(asDay(month+'-01')).replace(/\s*г\.$/,'')));
    const grid=$('calendar-grid');
    if(grid){
      const focus = grid.contains(document.activeElement)?document.activeElement?.dataset.day:null;
      const frag=document.createDocumentFragment(), marks=new Set(filtered.map(g=>g.day)), today=mskDate(now);
      const [yr,mo]=month.split('-').map(Number);
      const first=(new Date(Date.UTC(yr,mo-1,1)).getUTCDay()+6)%7, len=new Date(Date.UTC(yr,mo,0)).getUTCDate();
      for(let i=0;i<first;i++){const blank=node('span','day-blank');blank.setAttribute('aria-hidden','true');frag.append(blank);}
      for(let i=1;i<=len;i++) {
        const d=month+'-'+String(i).padStart(2,'0'), b=node('button','calendar-day'+(marks.has(d)?' has-game':'')+(d===today?' is-today':''),String(i));
        b.type='button';b.dataset.day=d;b.setAttribute('aria-pressed',String(day===d));b.setAttribute('aria-label',longFmt.format(asDay(d))+(marks.has(d)?', есть матч':', нет матча по выбранным фильтрам'));
        if(d===today)b.setAttribute('aria-current','date');
        b.onclick=()=>{day=d===day?null:d;renderCalendar(new Date());};frag.append(b);
      }
      grid.replaceChildren(frag);
      if(focus)grid.querySelector('[data-day="'+focus+'"]')?.focus({preventScroll:true});
    }
    const list=$('games');
    if(list) {
      list.replaceChildren(...show.map(g=>calCell(g,now)));
      if(!show.length){const li=node('li','game-empty');
        li.append(node('strong',null,day?'В этот день матчей нет':!loaded&&loadError?'Расписание недоступно':'Матчей по этим условиям нет'),
          node('p',null,day?'Повторно нажми на дату, чтобы увидеть все игры месяца.':'Выбери другой месяц или измени фильтры.'));
        list.append(li);}
    }
    txt($('calendar-status'),(day?longFmt.format(asDay(day))+' · ':'')+show.length+' '+gamesWord(show.length)+(day?'':' в месяце')+' · время МСК'+(show.some(g=>g.status==='final'&&g.hasScore)?' · в счёте «Ак Барс» первым':''));
  }
  function render(now=new Date()) {renderHero(now);renderCalendar(now);renderSummary(now);refreshStatus(now);}
  function resetMonth(now,anyLast=false) {
    const focus=nearest(now) || lastGame(games,now) || (anyLast?games[games.length-1]:null);
    month=focus?.month||mskDate(now).slice(0,7);day=null;
  }
  async function load() {
    if(loading) return;
    loading=true;
    try {
      const response=await fetch('./data/games.json',{cache:'no-cache'});
      if(!response.ok)throw Error('http');
      const raw=await response.json();if(!Array.isArray(raw?.games))throw Error('format');
      const normalized=raw.games.map(prepare);
      if(normalized.some(g=>!g))throw Error('invalid game');
      const first=!loaded;games=normalized.sort((a,b)=>a.day.localeCompare(b.day)||a.date-b.date);data=raw;loaded=true;loadError=false;feedChangedAt=Date.parse(raw.updatedAt||'');
      if(first) resetMonth(new Date(),true);
      const s=$('schedule-source'),href=safeLink(raw.sourceUrl);if(s&&href)s.href=href;
    } catch {loadError=true;}
    finally{loading=false;render();}
  }
  function start() {
    const p=$('prev-month'),n=$('next-month'),vf=$('venue-filter'),sf=$('status-filter'),r=$('reset-calendar'),b=$('hero-ics'),sub=$('calendar-subscribe');
    if(p)p.onclick=()=>{month=nMonth(month,-1);day=null;renderCalendar(new Date());};
    if(n)n.onclick=()=>{month=nMonth(month,1);day=null;renderCalendar(new Date());};
    if(vf)vf.onchange=()=>{venue=vf.value;day=null;renderCalendar(new Date());};
    if(sf)sf.onchange=()=>{phase=sf.value;day=null;renderCalendar(new Date());};
    if(r)r.onclick=()=>{venue=phase='all';if(vf)vf.value='all';if(sf)sf.value='all';resetMonth(new Date(),true);renderCalendar(new Date());};
    if(b)b.onclick=()=>downloadGame(heroGame);
    if(sub){const url=new URL('./calendar.ics',document.baseURI);sub.href=url.href.replace(/^https?:\/\//,'webcal://');}
    window.addEventListener('offline',()=>refreshStatus());window.addEventListener('online',load);
    load();
    // Update the countdown, without dismissing keyboard focus in the calendar.
    t=setInterval(()=>{if(!document.hidden){const now=new Date(),old=heroGame;renderHero(now);refreshStatus(now);if(old!==heroGame){renderCalendar(now);renderSummary(now);}}},minute);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
    window.addEventListener('pagehide',evt=>{if(!evt.persisted)clearInterval(t);});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
