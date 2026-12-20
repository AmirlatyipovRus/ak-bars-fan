/* Лёд Казани. All published times and calendar-day boundaries are Moscow time. */
(() => {
  'use strict';
  const ZONE = 'Europe/Moscow';
  const fmt = (options) => new Intl.DateTimeFormat('ru-RU', {timeZone: ZONE, ...options});
  const timeFmt = fmt({hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
  const longFmt = fmt({day:'numeric', month:'long', year:'numeric'});
  const midFmt = fmt({day:'numeric', month:'long'});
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
  function selectHero(games,now) {
    const next=games.find(g=>upcoming(g,now))||null, today=mskDate(now);
    if(next?.day===today)return {game:next,waiting:false};
    const todayUnconfirmed=games.findLast(g=>g.day===today && g.status==='scheduled' && !g.hasScore && !g.dateOnly && g.date<=now);
    return todayUnconfirmed?{game:todayUnconfirmed,waiting:true}:{game:next||lastGame(games,now),waiting:false};
  }
  function lastGame(games,now) {
    const past = games.filter(g=>g.status==='final' && g.day<=mskDate(now));
    return past[past.length-1] || null;
  }
  const normalizedText = s => String(s ?? '').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  function oneEdit(a,b){
    if(a===b||Math.abs(a.length-b.length)>1)return false;
    if(a.length>b.length)[a,b]=[b,a];
    let i=0;while(i<a.length&&a[i]===b[i])i++;
    if(a.length!==b.length)return a.slice(i)===b.slice(i+1);
    return a.slice(i+1)===b.slice(i+1) ||
      (a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
  }
  function opponentSuggestion(raw,names){
    const q=normalizedText(raw);if(q.length<4||q.length>48||/\d/.test(q))return null;
    const matches=[...new Set(names)].filter(name=>{
      const full=normalizedText(name), terms=q.includes(' ')?[full]:full.split(' ');
      return terms.filter(x=>x.length>=4).some(x=>oneEdit(x,q));
    });
    return matches.length===1?matches[0]:null;
  }
  function before(a,b) {
    // When either team/date has no time, we know only the day order.
    return a.day < b.day || (a.day === b.day && !a.dateOnly && !b.dateOnly && a.date < b.date);
  }
  function previousMeeting(games,g,now=new Date()) {
    const past=games.filter(h=>h.id!==g.id && h.status==='final' && normalizedText(g.opponent)===normalizedText(h.opponent) &&
      before(h,g) && (h.dateOnly ? h.day<=mskDate(now) : h.date<=now));
    return past.sort((a,b)=>a.day.localeCompare(b.day)||a.date-b.date).at(-1)||null;
  }
  function matchSearch(g,q) {
    const terms=normalizedText(q).split(' ').filter(Boolean);
    const text=normalizedText([g.opponent,g.city,g.venue,'Ак Барс',g.day,midFmt.format(g.date),g.home?'дома домашний':'в гостях выездной'].filter(Boolean).join(' '));
    return terms.every(t=>text.includes(t));
  }
  const FAV_KEY='led-kazani:favorites:v1';
  function readCalendarView(storage,key){
    try{
      const v=JSON.parse(storage.getItem(key)||'null');
      if(!v||typeof v!=='object'||Array.isArray(v))return null;
      const month=/^\d{4}-(0[1-9]|1[0-2])$/.test(v.month)?v.month:null;
      const day=typeof v.day==='string'&&dayOnly(v.day)&&v.day.slice(0,7)===month&&
        Number.isFinite(+asDay(v.day))&&mskDate(asDay(v.day))===v.day?v.day:null;
      return {month,day,search:typeof v.search==='string'?v.search.slice(0,100):'',
        venue:['all','home','away'].includes(v.venue)?v.venue:'all',
        phase:['all','upcoming','finished'].includes(v.phase)?v.phase:'all'};
    }catch{return null;}
  }
  function readFavorites(storage) {
    try {
      const raw=JSON.parse(storage.getItem(FAV_KEY)||'[]');
      return new Set(Array.isArray(raw)?raw.filter(x=>typeof x==='string' && x.length && x.length<=128).slice(0,200):[]);
    }catch{return new Set();}
  }
  function writeFavorites(storage,items) {try{storage.setItem(FAV_KEY,JSON.stringify([...items]));return true;}catch{return false;}}
  // Verified venue cities only. Never infer a timezone from the club name.
  const VENUE_ZONES=Object.freeze({
    'Астана':['Asia/Almaty','в Астане'], 'Уфа':['Asia/Yekaterinburg','в Уфе'],
    'Магнитогорск':['Asia/Yekaterinburg','в Магнитогорске'], 'Челябинск':['Asia/Yekaterinburg','в Челябинске'],
    'Екатеринбург':['Asia/Yekaterinburg','в Екатеринбурге'], 'Омск':['Asia/Omsk','в Омске'],
    'Новосибирск':['Asia/Novosibirsk','в Новосибирске'], 'Владивосток':['Asia/Vladivostok','во Владивостоке'],
    'Хабаровск':['Asia/Vladivostok','в Хабаровске'], 'Тольятти':['Europe/Samara','в Тольятти']
  });
  function venueLocalTime(g){
    if(g.dateOnly||g.status==='postponed'||!g.venue||!g.date)return '';
    const place=Object.hasOwn(VENUE_ZONES,g.city)?VENUE_ZONES[g.city]:null;
    if(!place)return '';
    const [timeZone,where]=place;
    try{
      const hour=new Intl.DateTimeFormat('ru-RU',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(g.date);
      const full={year:'numeric',month:'long',day:'numeric'};
      const localDate=new Intl.DateTimeFormat('ru-RU',{timeZone,...full}).format(g.date);
      const msk=fmt(full).format(g.date);
      if(hour===timeFmt.format(g.date)&&localDate===msk)return '';
      return (localDate===msk?'':localDate.replace(/\s*г\.$/,'')+' · ')+hour+' '+where;
    }catch{return '';}
  }
  function arenaMapLink(g){
    if(typeof g.venue!=='string'||!g.venue.trim()) return null;
    const query=venueInfo(g).replace(/[«»]/g,'').replace(/ · /g,', ');
    const url=new URL('https://www.google.com/maps/search/');
    url.searchParams.set('api','1');url.searchParams.set('query',query);
    return url.href;
  }
  function officialMatchLink(g) {
    const href=safeLink(g.url),id=String(g.id);
    if(!href||!/^\d+$/.test(id))return null;
    const url=new URL(href);
    if(url.protocol!=='https:'||url.port||!['ak-bars.ru','www.ak-bars.ru'].includes(url.hostname)||
      !['/results/'+id,'/results/'+id+'/'].includes(url.pathname))return null;
    return 'https://www.ak-bars.ru/results/'+id;
  }
  function streakText(records) {
    const mostRecent=records.at(-1);
    if(!mostRecent?.hasScore)return '';
    const sign=g=>Math.sign(g.scoreFor-g.scoreAgainst), last=sign(mostRecent);
    let streak=0, oneGoal=true;
    for(let i=records.length-1;i>=0;i--){
      const g=records[i];if(!g.hasScore||last!==sign(g))break;
      streak++;oneGoal=oneGoal&&Math.abs(g.scoreFor-g.scoreAgainst)===1;
    }
    if(streak<2||last===0)return '';
    const types=last===1?['победа','победы','побед']:['поражение','поражения','поражений'];
    return streak+' '+word(streak,types)+' подряд'+(oneGoal?', в каждой игре разница в одну шайбу':'')+'.';
  }
  function scoreByPeriods(g,entry){
    if(g.status!=='final'||!g.hasScore||entry?.date!==g.day||entry?.opponent!==g.opponent)return null;
    const scores=entry?.scores;
    if(!Array.isArray(scores)||scores.length!==(g.finishType==='OT'?4:3)||g.finishType==='SO')return null;
    const source=safeLink(entry.source);
    if(!source||new URL(source).origin!=='https://video.khl.ru')return null;
    if(!scores.every(p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isInteger(x)&&x>=0&&x<50)))return null;
    const totals=scores.reduce(([fa,aa],[f,a])=>[fa+f,aa+a],[0,0]);
    if(totals[0]!==g.scoreFor||totals[1]!==g.scoreAgainst)return null;
    if(g.finishType==='OT'&&scores[3][0]+scores[3][1]!==1)return null;
    return {scores,source};
  }
  function matchStatus(g,now) {
    if(g.status==='final')return 'Завершён';
    if(g.status==='postponed')return 'Перенесён';
    return upcoming(g,now)?'Предстоит':'Ждём официальный результат';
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
  function icsLines(g,src,updated) {
    const match = g.home ? 'Ак Барс — '+g.opponent : g.opponent+' — Ак Барс';
    const stamp = new Date(updated); const url = safeLink(g.url) || safeLink(src);
    const uid = encodeURIComponent(String(g.id||g.start+'-'+g.opponent+'-'+g.home))+'@led-kazani.calendar';
    const lines=['BEGIN:VEVENT','UID:'+uid,'DTSTAMP:'+utcIcs(Number.isNaN(stamp.getTime())?new Date():stamp),
      'TRANSP:TRANSPARENT',g.dateOnly?'DTSTART;VALUE=DATE:'+g.day.replace(/-/g,''):'DTSTART:'+utcIcs(g.date),'SUMMARY:'+escIcs(match),
      'DESCRIPTION:'+escIcs((g.dateOnly?'Время начала уточняется. ':'')+(g.home?'Домашний матч «Ак Барса».':'Выездной матч «Ак Барса».')+' Расписание может измениться.')];
    if(venueInfo(g)) lines.push('LOCATION:'+escIcs(venueInfo(g)));
    if(url) lines.push('URL:'+url);
    lines.push('END:VEVENT');return lines;
  }
  function eventsIcs(list,src,updated) {
    return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Led Kazani//Match Calendar RU//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH',
      ...list.flatMap(g=>icsLines(g,src,updated)),'END:VCALENDAR'].map(foldLine).join('\r\n')+'\r\n';
  }
  function eventIcs(g,src,updated){return eventsIcs([g],src,updated);}
  const api = {prepare, mskDate, upcoming, lastGame, selectHero, countdown, nMonth, hasPhase, hasVenue, eventIcs, eventsIcs, foldLine, gamesWord, finishHint, venueInfo, previousMeeting, matchSearch, opponentSuggestion, readCalendarView, readFavorites, writeFavorites, matchStatus, officialMatchLink, arenaMapLink, venueLocalTime, scoreByPeriods, streakText};
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  if(typeof document==='undefined') return;
  const $ = id=>document.getElementById(id);
  const txt = (el,s)=>{if(el) el.textContent=s;};
  const hide = (el,yes)=>{if(el) el.hidden=yes;};
  const node=(tag,cls,s)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(s!=null)txt(el,s);return el;};
  function icon(id) {
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');
    svg.setAttribute('aria-hidden','true');use.setAttribute('href','#'+id);svg.append(use);return svg;
  }
  const venueLabel=g=>g.home?'Дома':'В гостях';
  const winType = g=>!g.hasScore||g.scoreFor===g.scoreAgainst?'neutral':g.scoreFor>g.scoreAgainst?'win':'loss';
  const result = g=>({neutral:g.hasScore?'Ничья':'Без счёта',win:'Победа',loss:'Поражение'}[winType(g)]);
  const shortTime=g=>g.dateOnly?'Время уточняется':timeFmt.format(g.date)+' МСК';
  const cardScore=g=>g.scoreFor+' : '+g.scoreAgainst;
  const minute = 60000;
  let games=[],data={},loaded=false,loadError=false,month=mskDate(new Date()).slice(0,7),day=null,venue='all',phase='all',heroGame=null,feedChangedAt=0;
  const viewKey='led-kazani:calendar-view:v1:'+location.pathname.replace(/index\.html$/,'');
  function viewStorage(){try{return window.sessionStorage;}catch{return null;}}
  let directMatchHandled=false, savedView=null;
  let t, loading=false, search='', favorites=new Set(), heroDisplayed=null, latestDisplayed=null, dialogGameId=null, dialogOpener=null, dialogOpenerKey=null;
  function storage() { try{return window.localStorage;}catch{return null;} }
  const gameById=id=>games.find(g=>String(g.id)===String(id));
  function focusKey(button) {
    return button?.dataset?.gameId?{id:button.dataset.gameId,group:button.closest('#favorites-games')?'favorites':'games',kind:button.dataset.focusKind}:null;
  }
  function lookupFocus(key) {
    const group=key&&$(key.group==='favorites'?'favorites-games':'games');
    return group ? [...group.querySelectorAll('[data-game-id]')].find(x=>x.dataset.gameId===key.id&&x.dataset.focusKind===key.kind) : null;
  }
  function favoriteState(button,g,words=false) {
    if(!button || !g)return;
    const id=String(g.id),on=favorites.has(id);
    button.dataset.gameId=id;button.dataset.focusKind='favorite';
    button.setAttribute('aria-pressed',String(on));
    button.setAttribute('aria-label',(words?'Мои матчи: ':'')+(on?'Убрать матч':'Сохранить матч')+' с командой «'+g.opponent+'»');
    button.title=on?'Убрать из «Моих матчей»':'В «Мои матчи»';
    if(words)txt(button,on?'★ Сохранён':'☆ Запомнить матч');
    else button.replaceChildren(node('span','favorite-icon',on?'★':'☆'));
  }
  function favoriteButton(g,words=false) {
    const b=node('button','game-favorite');b.type='button';favoriteState(b,g,words);
    b.onclick=()=>toggleFavorite(g,b);return b;
  }
  function icsButton(g,words=false) {
    const b=node('button','game-ics');b.type='button';b.dataset.gameId=String(g.id);b.dataset.focusKind='ics';b.append(icon('i-calendar'));
    if(words)b.append(document.createTextNode(' Добавить в календарь'));
    b.setAttribute('aria-label','Добавить матч с '+g.opponent+' в календарь');b.title='Добавить в календарь';
    b.onclick=()=>exportFrom(g,b);return b;
  }
  function detailButton(g,cls,label) {
    const b=node('button',cls,label);b.type='button';b.dataset.gameId=String(g.id);b.dataset.focusKind='details';
    b.setAttribute('aria-haspopup','dialog');b.onclick=()=>openMatch(g.id,b);return b;
  }
  function toggleFavorite(g,origin) {
    const id=String(g.id), wasSaved=favorites.has(id),fromFavorites=Boolean(origin?.closest('#favorites-games'));
    if(!wasSaved && favorites.size>=200) {
      txt($('favorites-feedback'),'Уже сохранено 200 матчей. Удали один, чтобы сохранить новый.');return;
    }
    if(wasSaved)favorites.delete(id);else favorites.add(id);
    const persisted=writeFavorites(storage(),favorites);
    const beforeFocus=fromFavorites?focusKey(origin):null;
    renderFavorites(new Date());
    for(const b of document.querySelectorAll('.game-favorite[data-game-id]')) if(b.dataset.gameId===id)
      favoriteState(b,g,Boolean(b.closest('#match-dialog')));
    if(fromFavorites)(lookupFocus(beforeFocus)||$('favorites-games')?.querySelector('button')||$('favorites-heading')||$('search-filter'))?.focus({preventScroll:true});
    txt($('favorites-feedback'),(wasSaved?'Матч убран из сохранённых.':'Матч сохранён.')+(persisted?'':' В этом браузере изменения сохранятся только до закрытия страницы.'));
  }
  function renderFavorites(now) {
    const batch=$('favorites-ics'), importHint=$('favorites-import-help');
    if(batch){
      const available=games.filter(g=>favorites.has(String(g.id))&&upcoming(g,now));
      hide(batch,!available.length);batch.disabled=!available.length;
      if(importHint && !available.length){hide(importHint,true);txt(importHint,'');}
    }
    const list=$('favorites-games');
    if(!list)return;
    const visible=games.filter(g=>favorites.has(String(g.id)));
    visible.sort((a,b)=>Number(upcoming(b,now))-Number(upcoming(a,now))||(upcoming(a,now)?a.date-b.date:b.date-a.date));
    txt($('favorites-count'),String(visible.length));
    const jump=$('favorites-jump');
    if(jump)jump.dataset.count=String(visible.length);
    list.replaceChildren(...visible.map(g=>calCell(g,now,true)));
    if(!visible.length) {
      const li=node('li','game-empty');
      li.append(node('strong',null,favorites.size?'В этом сезоне нет сохранённых матчей':'Пока ни одного матча'),
        node('p',null,favorites.size?'Матчи прошлых сезонов могут не входить в текущее расписание.':'Нажми на звезду рядом с игрой — она появится здесь.'));
      list.append(li);
    }
  }
  function shareControls(g) {
    const wrap=node('div','share-row');
    const copy=node('button','match-share','Скопировать ссылку');copy.type='button';
    const id=String(g.id), url=new URL(location.href);
    url.search='';url.hash='';url.searchParams.set('game',id);
    const notice=node('p','match-share-status');notice.setAttribute('role','status');
    const manual=node('input','match-share-url');manual.type='url';manual.readOnly=true;
    manual.setAttribute('aria-label','Прямая ссылка на матч');manual.value=url.href;manual.hidden=true;
    manual.addEventListener('focus',()=>manual.select());
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(url.href);notice.textContent='Ссылка скопирована';}
      catch{manual.hidden=false;manual.focus();manual.select();notice.textContent='Скопируй выделенную прямую ссылку';}
    };
    wrap.append(copy,notice,manual);return wrap;
  }
  let periodNotes=null;
  function showPeriods(g,box){
    if(g.status!=='final')return;
    periodNotes??=fetch('./data/periods.json',{cache:'no-cache'}).then(r=>r.ok?r.json():{}).catch(()=>{periodNotes=null;return {};});
    periodNotes.then(notes=>{
      if(!box.isConnected||dialogGameId!==String(g.id)||!notes||!Object.hasOwn(notes,String(g.id)))return;
      const verified=scoreByPeriods(g,notes[String(g.id)]);if(!verified)return;
      const block=node('section','match-periods');block.setAttribute('aria-label','По периодам');
      const list=node('dl','period-grid');
      verified.scores.forEach(([f,a],i)=>{
        const cell=node('div','period-cell');
        cell.append(node('dt',null,i===3?'Овертайм':(i+1)+' период'),node('dd',null,f+':'+a));list.append(cell);
      });
      const guide=node('p','period-guide','Голы в каждом периоде; «Ак Барс» первым.');
      const source=node('a','match-source','Хронология КХЛ');source.href=verified.source;source.target='_blank';source.rel='noopener noreferrer';
      block.append(node('h3',null,'По периодам'),guide,list,source);
      box.after(block);
    });
  }
  function openMatch(id,opener) {
    const g=gameById(id),dialog=$('match-dialog'),body=$('match-dialog-content');
    if(!g||!dialog||!body)return false;
    const now=new Date(), past=previousMeeting(games,g,now), status=matchStatus(g,now), source=officialMatchLink(g);
    if(!dialog.open){dialogOpener=opener||document.activeElement;dialogOpenerKey=focusKey(dialogOpener);}
    dialogGameId=String(g.id);
    const title=node('h2','match-dialog-title',g.home?'Ак Барс — '+g.opponent:g.opponent+' — Ак Барс');title.id='match-dialog-title';
    const meta=node('p','match-dialog-meta',[longFmt.format(g.date).replace(/\s*г\.$/,''),g.status==='postponed'?'Исходная дата':shortTime(g),venueLabel(g),venueInfo(g)].filter(Boolean).join(' · '));
    const box=node('div','match-dialog-result');
    const orderScore=g.home?cardScore(g):g.scoreAgainst+' : '+g.scoreFor;
    const score=g.status==='final'?(g.hasScore?orderScore:'Счёт пока не опубликован'):g.status==='postponed'?'Новая дата уточняется':upcoming(g,now)?countdown(g,now):'Итог пока не опубликован';
    box.append(node('strong',null,score));if(g.status==='final'&&g.hasScore)box.append(node('small',null,[result(g),finishHint(g)].filter(Boolean).join(' ')));
    const history=node('div','match-dialog-history');
    history.append(node('h3',null,'Предыдущая очная встреча'));
    if(past) {
      const desc=node('p',null,longFmt.format(past.date)+(past.hasScore?' · «Ак Барс» '+cardScore(past)+' «'+past.opponent+'» · '+[result(past),finishHint(past)].filter(Boolean).join(' '):' · Счёт не опубликован.'));
      history.append(desc);
    } else history.append(node('p',null,'Более ранней очной встречи нет в доступном расписании.'));
    const local=venueLocalTime(g);
    if(local)meta.append(document.createElement('br'),node('strong','match-local-time',local));
    const mapURL=arenaMapLink(g);
    if(mapURL){
      const map=node('a','match-arena-link','Арена на карте');
      map.href=mapURL;map.target='_blank';map.rel='noopener noreferrer';
      meta.append(document.createElement('br'),map);
    }
    const actions=node('div','match-dialog-actions');
    actions.append(favoriteButton(g,true));
    if(upcoming(g,now))actions.append(icsButton(g,true));
    if(source) {
      const a=node('a','match-source',g.status==='final'?'Официальный протокол':'Матч на сайте клуба');
      a.href=source;a.target='_blank';a.rel='noopener noreferrer';actions.append(a);
    } else if(safeLink(data.sourceUrl)){
      const a=node('a','match-source','Официальное расписание');
      a.href=safeLink(data.sourceUrl);a.target='_blank';a.rel='noopener noreferrer';actions.append(a);
    }
    body.replaceChildren(node('p','match-dialog-kicker',status),title,meta,box,history,actions);
    body.append(shareControls(g));
    showPeriods(g,box);
    dialog.scrollTop=0;
    if(!dialog.open){dialog.showModal();$('match-dialog-close')?.focus();}
    return true;
  }
  window.AkBarsApp=Object.freeze({openMatch,getData:()=>loaded?data:null});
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
  function exportFrom(g,button){
    if(!downloadGame(g))return;
    const container=button.closest('#match-dialog-content')||button.closest('.game-row')||button.closest('.hero-copy');
    if(!container)return;
    let hint=container.querySelector('.calendar-import-help');
    if(!hint){
      hint=node('p','calendar-import-help');hint.setAttribute('role','status');
      hint.setAttribute('aria-atomic','true');
      const actions=container.querySelector('.match-dialog-actions');
      if(actions)actions.after(hint);else container.append(hint);
    }
    hint.textContent='Открой файл .ics из загрузок и подтверди добавление в приложении календаря.';
  }
  function downloadGame(g) {
    if(!g || !upcoming(g,new Date()))return;
    downloadIcs(eventIcs(g,data.sourceUrl,data.updatedAt),'Ак Барс — '+g.opponent.replace(/[<>:"/\\|?*\x00-\x1f]/g,'').slice(0,70)+' — '+g.day+'.ics');
    return true;
  }
  function downloadIcs(content,name) {
    const blob = new Blob([content],{type:'text/calendar;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=node('a');
    a.href=url;a.download=name;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),120000);return true;
  }
  function renderHero(now) {
    const {game:g,waiting}=selectHero(games,now);
    const pending=g&&upcoming(g,now)?g:null;heroGame=pending;heroDisplayed=g;
    hide($('hero-details'),!g);
    const star=$('hero-favorite');hide(star,!g);if(g)favoriteState(star,g);
    const board=$('hero-date-board');
    const dateAndTime=g?[longFmt.format(g.date).replace(/\s*г\.$/,''),pending||waiting?shortTime(g):''].filter(Boolean).join(' · '):'';
    const hasDateBoard=Boolean((pending||waiting)&&board&&$('hero-day')&&$('hero-month')&&$('hero-clock'));
    hide(board,!hasDateBoard);
    if(hasDateBoard){
      txt($('hero-day'),String(Number(g.day.slice(-2))));txt($('hero-month'),midFmt.format(g.date).replace(/^\d+\s*/,''));
      txt($('hero-clock'),g.dateOnly?'—':timeFmt.format(g.date));txt($('hero-clock-label'),g.dateOnly?'ВРЕМЯ УТОЧНЯЕТСЯ':'МСК');
      board.setAttribute('role','group');board.setAttribute('aria-label',dateAndTime);for(const n of board.children)n.setAttribute('aria-hidden','true');
    }
    const btn=$('hero-ics');
    hide(btn,!pending);if(btn) btn.disabled=!pending;
    if(!g) {
      txt($('hero-kicker'),loaded?'Расписание клуба':'Календарь команды');
      txt($('hero-title'),'Ак Барс');if($('hero-title'))delete $('hero-title').dataset.opponent;txt($('hero-meta'),loaded?'Новые матчи пока не объявлены':'Казань · Хоккей');
      txt($('hero-note'),loaded?'Загляни позже или сверься с календарём клуба.':loadError?'Расписание пока недоступно.':'Загружаем расписание…');return;
    }
    const root=$('hero-title');
    if(root && root.dataset.opponent !== g.opponent) {root.replaceChildren(node('span',null,'Ак Барс'), node('span','hero-opponent','× '+g.opponent));root.dataset.opponent=g.opponent;}
    txt($('hero-kicker'),waiting?'Ждём результат':pending?'Ближайший матч':'Последний известный результат');
    txt($('hero-meta'),[hasDateBoard?'':dateAndTime,venueLabel(g),venueInfo(g)].filter(Boolean).join(' · '));
    txt($('hero-note'),waiting?'Старт по расписанию: '+shortTime(g)+'. Подтверждённого счёта пока нет.':pending?countdown(g,now):g.hasScore?[result(g),finishHint(g)].filter(Boolean).join(' ')+' · '+cardScore(g)+' (голы «Ак Барса» первыми)':'Матч завершён. Официальный счёт уточняется.');
  }
  function renderSummary(now) {
    const latest=lastGame(games,now), finals=games.filter(g=>g.status==='final'&&(g.dateOnly?g.day<=mskDate(now):g.date<=now));
    const form=finals.filter(g=>g.hasScore).slice(-5);
    latestDisplayed=latest;
    hide($('latest-details'),!latest);
    txt($('latest-score'),latest?.hasScore?cardScore(latest):'—');
    txt($('latest-meta'),latest?['«Ак Барс» — «'+latest.opponent+'»',midFmt.format(latest.date),[result(latest),finishHint(latest)].filter(Boolean).join(' ')].join(' · '):'Официального результата пока нет.');
    const strip=$('form-strip');if(strip)strip.replaceChildren();
    if(latest) {
      const n=form.filter(g=>winType(g)==='win').length;
      txt($('summary-title'),form.length ? n+' '+winWord(n)+' '+(form.length===1?'за последний матч':'за последние '+form.length+' '+gamesWord(form.length)) : 'Последний матч завершён');
      const scored=form.reduce((sum,g)=>sum+g.scoreFor,0), conceded=form.reduce((sum,g)=>sum+g.scoreAgainst,0);
      txt($('summary-text'),streakText(finals)||(form.length>1?'На этом отрезке забили '+scored+', пропустили '+conceded+'.':form.length?'Форма появится после следующих матчей.':'Сводка появится, когда опубликуют официальный счёт.'));
      if(strip) form.forEach(g=>{const type=winType(g),a=node('span','form-chip is-'+type,type==='win'?'В':type==='loss'?'П':'Н');a.title=a.ariaLabel=longFmt.format(g.date)+' · «Ак Барс» '+cardScore(g)+' '+g.opponent+' · '+result(g);strip.append(a);});
    } else {
      const g=nearest(now);
      txt($('summary-title'),g?'За чем следить':'Перед первым вбрасыванием');
      txt($('summary-text'),g?(g.home?'Следующий матч «Ак Барс» сыграет дома.':'Следующая остановка «Ак Барса» — выездной матч.')+' Соперник: '+g.opponent+'. После финальной сирены здесь появится форма команды.':'Когда в расписании появятся завершённые матчи, здесь будет короткая сводка без таблиц и сложных терминов.');
    }
  }
  function calCell(g,now,fullDate=false) {
    const li=node('li','game-row'),date=node('div','game-date'),body=node('div','game-main'),side=node('div','game-side');
    li.dataset.match=String(g.id);
    date.append(node('strong',null,fullDate ? midFmt.format(g.date) : g.day.slice(-2)),node('small',null,weekdayFmt.format(g.date).replace('.','')));
    const title=node('strong');
    title.append(detailButton(g,'game-title-button',g.opponent));
    body.append(title,node('small',null,[venueLabel(g),venueInfo(g)].filter(Boolean).join(' · ')));
    if(g.status==='final') {
      side.append(node('strong',null,g.hasScore?cardScore(g):'—'),node('small',null,[result(g),finishHint(g)].filter(Boolean).join(' ')));
      if(g.hasScore)side.title=side.ariaLabel='«Ак Барс» '+cardScore(g)+' '+g.opponent;
    } else if(g.status==='postponed') side.append(node('strong',null,'Перенос'),node('small',null,'Дата уточняется'));
    else if(upcoming(g,now)) side.append(node('strong',null,g.dateOnly?'—':timeFmt.format(g.date)),node('small',null,g.dateOnly?'Время уточняется':'МСК'));
    else side.append(node('strong',null,'—'),node('small',null,'Ждём результат'));
    li.append(date,body,side);
    const actions=node('div','game-row-actions');
    actions.append(favoriteButton(g));
    if(upcoming(g,now))actions.append(icsButton(g));
    li.append(actions);return li;
  }
  function bounds(now) {
    const months=games.map(g=>g.month).concat(mskDate(now).slice(0,7)).sort();
    return [months[0],months[months.length-1]];
  }
  function renderCalendar(now) {
    if(loaded){try{viewStorage().setItem(viewKey,JSON.stringify({month,day,search,venue,phase}));}catch{}}

    const filtered=games.filter(g=>g.month===month&&hasVenue(g,venue)&&hasPhase(g,phase,now));
    const searching=normalizedText(search).length>0;
    const show = searching ? games.filter(g=>hasVenue(g,venue)&&hasPhase(g,phase,now)&&matchSearch(g,search)).sort((a,b)=>
      Number(upcoming(b,now))-Number(upcoming(a,now))||(upcoming(a,now)?a.date-b.date:b.date-a.date)
    ) : day?filtered.filter(g=>g.day===day):filtered;
    hide($('search-clear'),!search.length);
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
        b.tabIndex=marks.has(d)?0:-1;
        b.onclick=()=>{clearSearch();day=d===day?null:d;renderCalendar(new Date());};
        b.onkeydown=e=>{
          const move={ArrowRight:1,ArrowLeft:-1,ArrowDown:7,ArrowUp:-7}[e.key];
          if(move===undefined)return;
          e.preventDefault();
          const ts=asDay(d);ts.setUTCDate(ts.getUTCDate()+move);
          const target=mskDate(ts),nextMonth=target.slice(0,7);
          if(nextMonth<min||nextMonth>max)return;
          if(nextMonth!==month){month=nextMonth;day=null;clearSearch();renderCalendar(new Date());}
          grid.querySelector('[data-day="'+target+'"]')?.focus({preventScroll:true});
        };
        frag.append(b);
      }
      grid.replaceChildren(frag);
      if(focus)grid.querySelector('[data-day="'+focus+'"]')?.focus({preventScroll:true});
    }
    const list=$('games');
    if(list) {
      const oldFocus=list.contains(document.activeElement)?focusKey(document.activeElement):null;
      list.replaceChildren(...show.map(g=>calCell(g,now,searching)));
      if(oldFocus)lookupFocus(oldFocus)?.focus({preventScroll:true});
      if(!show.length){const li=node('li','game-empty');
        li.append(node('strong',null,searching?'Ничего не нашли':day?'В этот день матчей нет':!loaded?loadError?'Расписание недоступно':'Загружаем расписание…':'Матчей по этим условиям нет'),
          node('p',null,searching?'Проверь название команды или города либо измени фильтры.':day?'Повторно нажми на дату, чтобы увидеть все игры месяца.':!loaded&&loadError?'Открой официальное расписание по ссылке внизу.':'Выбери другой месяц или измени фильтры.'));
        if(searching){
          const suggestion=opponentSuggestion(search,games.filter(g=>hasVenue(g,venue)&&hasPhase(g,phase,now)).map(g=>g.opponent));
          if(suggestion){
            const use=node('button','empty-next-match search-suggestion','Искать: «'+suggestion+'»');
            use.type='button';use.onclick=()=>{
              search=suggestion;const field=$('search-filter');if(field)field.value=search;
              renderCalendar(new Date());const cap=$('calendar-status');
              if(cap){cap.tabIndex=-1;cap.focus();}
            };
            li.append(use);
          }
        }
        if(!day&&!searching){
          const futureMatch=games.find(g=>g.month>month && hasVenue(g,venue)&&hasPhase(g,phase,now));
          if(futureMatch){
            const go=node('button','empty-next-match','К следующей подходящей игре · '+midFmt.format(futureMatch.date));
            go.type='button';
            go.onclick=()=>{
              month=futureMatch.month;
              renderCalendar(new Date());
              const caption=$('calendar-status');
              if(caption){caption.tabIndex=-1;caption.focus();}
            };
            li.append(go);
          }
        }
        list.append(li);}
    }
    txt($('calendar-status'),(day&&!searching?longFmt.format(asDay(day))+' · ':'')+show.length+' '+gamesWord(show.length)+(searching?' по всему сезону':day?'':' в месяце')+' · время МСК'+(show.some(g=>g.status==='final'&&g.hasScore)?' · в счёте «Ак Барс» первым':''));
  }
  function render(now=new Date()) {renderHero(now);renderCalendar(now);renderFavorites(now);renderSummary(now);refreshStatus(now);}
  function clearSearch() {
    search='';const field=$('search-filter');if(field)field.value='';
  }
  function resetMonth(now,anyLast=false) {
    const focus=nearest(now) || lastGame(games,now) || (anyLast?games[games.length-1]:null);
    month=focus?.month||mskDate(now).slice(0,7);day=null;
  }
  async function load() {
    if(loading) return;
    loading=true;let changed=false;
    try {
      const response=await fetch('./data/games.json',{cache:'no-cache'});
      if(!response.ok)throw Error('http');
      const raw=await response.json();if(!Array.isArray(raw?.games))throw Error('format');
      const normalized=raw.games.map(prepare);
      if(normalized.some(g=>!g))throw Error('invalid game');
      const first=!loaded;changed=first||raw.updatedAt!==data.updatedAt||JSON.stringify(raw.games)!==JSON.stringify(data.games);
      if(!changed){loadError=false;return;}
      games=normalized.sort((a,b)=>a.day.localeCompare(b.day)||a.date-b.date);data=raw;loaded=true;loadError=false;feedChangedAt=Date.parse(raw.updatedAt||'');
      if(first){
        const today=new Date();resetMonth(today,true);
        const [min,max]=bounds(today);
        if(savedView?.month&&min<=savedView.month&&savedView.month<=max){month=savedView.month;day=savedView.day;}
      }
      const s=$('schedule-source'),href=safeLink(raw.sourceUrl);if(s&&href)s.href=href;
    } catch {loadError=true;}
    finally{
      loading=false;
      if(changed||!loaded){render();if(changed){
        window.dispatchEvent(new CustomEvent('akbars:games',{detail:data}));
        if(!directMatchHandled){
          directMatchHandled=true;
          const linked=new URL(location.href).searchParams.get('game');
          if(linked)openMatch(linked,$('hero-details'));
        }
      }}
      else refreshStatus();
    }
  }
  function start() {
    const p=$('prev-month'),n=$('next-month'),vf=$('venue-filter'),sf=$('status-filter'),r=$('reset-calendar'),b=$('hero-ics'),sub=$('calendar-subscribe');
    favorites=readFavorites(storage());
    const q=$('search-filter'),clear=$('search-clear'),dialog=$('match-dialog');
    savedView=readCalendarView(viewStorage(),viewKey);
    if(savedView){
      search=savedView.search;venue=savedView.venue;phase=savedView.phase;
      if(q)q.value=search;if(vf)vf.value=venue;if(sf)sf.value=phase;
    }

    if(p)p.onclick=()=>{clearSearch();month=nMonth(month,-1);day=null;renderCalendar(new Date());};
    if(n)n.onclick=()=>{clearSearch();month=nMonth(month,1);day=null;renderCalendar(new Date());};
    if(q)q.oninput=()=>{search=q.value.slice(0,100);renderCalendar(new Date());};
    if(clear)clear.onclick=()=>{clearSearch();q?.focus();renderCalendar(new Date());};
    if(vf)vf.onchange=()=>{venue=vf.value;day=null;renderCalendar(new Date());};
    if(sf)sf.onchange=()=>{phase=sf.value;day=null;renderCalendar(new Date());};
    if(r)r.onclick=()=>{clearSearch();venue=phase='all';if(vf)vf.value='all';if(sf)sf.value='all';resetMonth(new Date(),true);renderCalendar(new Date());};
    if(b)b.onclick=()=>exportFrom(heroGame,b);
    if($('hero-details'))$('hero-details').onclick=e=>{if(heroDisplayed)openMatch(heroDisplayed.id,e.currentTarget);};
    if($('hero-favorite'))$('hero-favorite').onclick=e=>{if(heroDisplayed)toggleFavorite(heroDisplayed,e.currentTarget);};
    if($('latest-details'))$('latest-details').onclick=e=>{if(latestDisplayed)openMatch(latestDisplayed.id,e.currentTarget);};
    if($('favorites-heading'))$('favorites-heading').tabIndex=-1;
    if($('favorites-ics'))$('favorites-ics').onclick=()=>{
      const now=new Date(), visible=games.filter(g=>favorites.has(String(g.id))&&upcoming(g,now));
      if(!visible.length)return;
      downloadIcs(eventsIcs(visible,data.sourceUrl,data.updatedAt),'Ак Барс — избранные предстоящие матчи.ics');
      const help=$('favorites-import-help');
      if(help){hide(help,false);txt(help,'Открой файл .ics из загрузок и подтверди добавление. В файле: '+visible.length+' '+gamesWord(visible.length)+'.');}
    };
    if($('match-dialog-close'))$('match-dialog-close').onclick=()=>dialog?.close();
    dialog?.addEventListener('close',()=>{
      const origin=dialogOpener,key=dialogOpenerKey,id=dialogGameId;
      dialogOpener=null;dialogOpenerKey=null;dialogGameId=null;
      const back=origin?.isConnected&&!origin.hidden?origin:lookupFocus(key)||(key?.group==='favorites'?$('favorites-heading'):null)||lookupFocus({id,group:'games',kind:'details'})||$('search-filter')||$('hero-details');
      back?.focus({preventScroll:true});
    });
    window.addEventListener('storage',e=>{if(e.key!==FAV_KEY&&e.key!==null)return;favorites=readFavorites(storage());renderFavorites(new Date());
      for(const button of document.querySelectorAll('.game-favorite[data-game-id]')){
        const match=gameById(button.dataset.gameId);
        if(match)favoriteState(button,match,Boolean(button.closest('#match-dialog')));
      }
    });
    if(sub){const url=new URL('./calendar.ics',document.baseURI);sub.href=url.href.replace(/^https?:\/\//,'webcal://');}
    window.addEventListener('offline',()=>refreshStatus());window.addEventListener('online',load);
    render();load();
    // Update the countdown, without dismissing keyboard focus in the calendar.
    t=setInterval(()=>{if(!document.hidden){const now=new Date(),old=heroGame;renderHero(now);refreshStatus(now);if(old!==heroGame){renderCalendar(now);renderFavorites(now);renderSummary(now);}window.dispatchEvent(new CustomEvent('akbars:clock',{detail:now}));}},minute);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
    window.addEventListener('pagehide',evt=>{if(!evt.persisted)clearInterval(t);});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
