'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {prepare,mskDate,upcoming,lastGame,countdown,nMonth,hasPhase,hasVenue,eventIcs,foldLine,gamesWord,finishHint,venueInfo}=require('../app.js');
const make=(o={})=>prepare({id:'m-1',start:'2026-12-20T19:00:00+03:00',home:true,opponent:'Команда',status:'scheduled',scoreFor:null,scoreAgainst:null,venue:null,url:null,...o});
const now=new Date('2026-12-20T15:00:00Z');
test('Moscow date boundary rather than browser timezone',()=>{
assert.equal(mskDate(new Date('2026-12-31T21:05:00Z')),'2027-01-01');
assert.equal(make({start:'2026-12-31T21:05:00Z'}).month,'2027-01');
});
test('date-only kept as date; no invented start, duration or past result',()=>{
const d=make({start:'2026-12-20'});assert(d.dateOnly);assert(upcoming(d,now));assert(!upcoming(d,new Date('2026-12-20T21:00:00Z')));
assert.match(countdown(d,now),/Время начала уточняется/);
assert.match(eventIcs(d,'https://example.test/a','2026-12-17'),/DTSTART;VALUE=DATE:20261220\r\n/);assert.doesNotMatch(eventIcs(d,null,'2026-12-17'),/DTEND|DURATION/);
});
test('timed events turn from future to waiting, not automatically into finals',()=>{
const g=make();assert(upcoming(g,now));assert.equal(countdown(g,now),'До вбрасывания: 1 ч');
assert.equal(hasPhase(g,'upcoming',new Date('2026-12-20T16:00:00Z')),false);
assert.equal(hasPhase(g,'finished',new Date('2026-12-20T17:00:00Z')),false);
assert.equal(lastGame([g],now),null);
});
test('no cancelled/postponed games in nearest list and correct venue selection',()=>{
assert(!upcoming(make({status:'postponed'}),now));assert(hasVenue(make(),'home'));assert(!hasVenue(make(),'away'));
assert(hasVenue(make({home:false}),'away'));assert(hasVenue(make({home:false}),'all'));
});
test('strict input checks and zero goals are handled',()=>{
assert.equal(make({start:'2026-02-31'}),null);assert.equal(make({start:'2026-12-20T19:00:00'}),null);
assert.equal(make({status:'final',scoreFor:0,scoreAgainst:1}).hasScore,true);
assert.equal(make({home:undefined}),null);assert.equal(make({opponent:null}),null);
});
test('calendar arrows cross year boundaries, declension',()=>{
assert.equal(nMonth('2026-12',1),'2027-01');assert.equal(nMonth('2027-01',-1),'2026-12');
assert.deepEqual([1,2,5,11,21].map(gamesWord),['матч','матча','матчей','матчей','матч']);
});
test('valid ICS escapes line injection, folds UTF8 by octets, generates stable UID and correct UTC',()=>{
const g=make({opponent:'команда '.repeat(20)+'; \n,X',venue:'Москва, Лёд; 1',url:'javascript:alert(1)'}),ics=eventIcs(g,'https://example.test/path','2026-12-01T10:00:00Z');
for(const line of ics.split('\r\n'))assert(Buffer.byteLength(line)<=75);
const whole=ics.replace(/\r\n /g,'');assert.match(whole,/DTSTART:20261220T160000Z\r\n/);assert.match(whole,/UID:m-1@led-kazani/);
assert.match(whole,/DTSTAMP:20261201T100000Z/);assert.match(whole,/LOCATION:Москва\\, Лёд\\; 1/);
assert.match(whole,/URL:https:\/\/example.test\/path/);assert.doesNotMatch(whole,/javascript:|\r\n,X/);
assert.equal(foldLine('😀'.repeat(100)).replace(/\r\n /g,''),'😀'.repeat(100));
});

test('overtime and shootout labels only for explicit markers; city/arena strings deduped',()=>{
assert.equal(finishHint(make({finishType:'OT'})),'в овертайме');assert.equal(finishHint(make({finishType:'SO'})),'по буллитам');
assert.equal(finishHint(make()),'');assert.equal(finishHint(make({finishType:'RT'})),'');
assert.equal(venueInfo(make({city:'Казань',venue:'Татнефть Арена'})),'Казань · Татнефть Арена');
assert.equal(venueInfo(make({city:'Сочи',venue:'Сочи'})),'Сочи');assert.equal(venueInfo(make()),'');
});
test('previous meeting is strictly earlier; do not infer order on date-only ties or report future finals',()=>{
const {previousMeeting}=require('../app.js');
const final=(id,start)=>make({id,start,status:'final',scoreFor:3,scoreAgainst:1});
const target=final('target','2026-12-20T21:00:00+03:00');
const earlier=final('earlier','2026-12-20T09:00:00+03:00');
const dateOnly=final('unknown-order','2026-12-20');
const simultaneous=final('tie','2026-12-20T18:00:00Z');
const old=final('old','2026-09-11');
const future=final('not-observed','2026-12-20T20:00:00+03:00');
const other=make({id:'other',start:'2026-12-20T10:00:00+03:00',opponent:'Другая',status:'final'});
assert.equal(previousMeeting([target,earlier,old,future,other,dateOnly,simultaneous],target,now)?.id,'earlier');
assert.equal(previousMeeting([target,earlier,old,future,other,simultaneous],dateOnly,now)?.id,'old');
assert.equal(previousMeeting([target,simultaneous],target,now),null);
});
test('search honors ё, case, punctuation, and can match more than one field',()=>{
const {matchSearch}=require('../app.js'),g=make({opponent:'Куньлунь Ред Стар',city:'Ёлки-Палки',venue:'Ледовая арена «Север»'});
assert(matchSearch(g,'ред ЕЛКИ север'));assert(matchSearch(g,'елки-палки'));assert(!matchSearch(g,'ред казань'));
});
test('favorite storage survives serialization; malformed or unavailable storage does not crash',()=>{
const {readFavorites,writeFavorites}=require('../app.js');
let raw='["42",null,13,"42"]';const storage={getItem:k=>raw,setItem:(k,v)=>{raw=v;}};
assert.deepEqual([...readFavorites(storage)],['42']);assert(writeFavorites(storage,new Set(['10','11'])));
assert.deepEqual([...readFavorites(storage)],['10','11']);raw='invalid json';assert.deepEqual([...readFavorites(storage)],[]);
assert(!writeFavorites(null,new Set()));assert.deepEqual([...readFavorites(null)],[]);
});
test('real season records contain exact official game ids and historic meetings',()=>{
const snapshot=require('../data/games.json');
const {previousMeeting,matchSearch}=require('../app.js');
const real=snapshot.games.map(prepare);
assert(real.every(Boolean));assert(real.some(g=>g.status==='final'));
const withHistory=real.find(g=>previousMeeting(real,g,new Date('2030-01-01'))&&g.url?.startsWith('https://www.ak-bars.ru/results/'));
assert(withHistory);const h=previousMeeting(real,withHistory,new Date('2030-01-01'));
assert(h.day<withHistory.day);assert.equal(h.opponent,withHistory.opponent);assert.notEqual(h.id,withHistory.id);
assert(matchSearch(withHistory,withHistory.opponent));assert.match(eventIcs(withHistory,snapshot.sourceUrl,snapshot.updatedAt),/URL:https:\/\/www.ak-bars.ru\/results\//);
});
test('form reports a factually contiguous streak and stops at missing scores',()=>{
const {streakText}=require('../app.js');
const win=make({status:'final',scoreFor:3,scoreAgainst:2});
const loss=make({status:'final',scoreFor:0,scoreAgainst:2});
const missing=make({status:'final'});
assert.match(streakText([loss,win,win]),/^2 победы подряд/);
assert.match(streakText([win,loss,loss]),/^2 поражения подряд/);
assert.equal(streakText([win,missing,win]),'');
});
test('match details only use exact canonical club protocol URLs',()=>{
const {officialMatchLink}=require('../app.js');
assert.equal(officialMatchLink(make({id:'123',url:'https://ak-bars.ru/results/123/?x=1'})),'https://www.ak-bars.ru/results/123');
assert.equal(officialMatchLink(make({id:'123',url:'https://ak-bars.ru/results/124'})),null);
assert.equal(officialMatchLink(make({id:'123',url:'https://ak-bars.ru.evil.test/results/123'})),null);
});
test('hero retains today after the 17:00 puck drop until a result is confirmed',()=>{
const {selectHero}=require('../app.js');
const early=make({id:'early',start:'2026-12-20T17:00:00+03:00'});
const later=make({id:'later',start:'2026-12-20T19:00:00+03:00'});
const tomorrow=make({id:'tomorrow',start:'2026-12-21T17:00:00+03:00'});
const before=new Date('2026-12-20T13:59:59Z'),after=new Date('2026-12-20T14:00:00Z');
assert.deepEqual(selectHero([early,tomorrow],before),{game:early,waiting:false});
assert.deepEqual(selectHero([early,tomorrow],after),{game:early,waiting:true});
assert.deepEqual(selectHero([early,later,tomorrow],after),{game:later,waiting:false});
const final=prepare({...early,status:'final',scoreFor:2,scoreAgainst:1});
assert.deepEqual(selectHero([final,tomorrow],after),{game:tomorrow,waiting:false});
assert.deepEqual(selectHero([early,tomorrow],new Date('2026-12-20T21:00:00Z')),{game:tomorrow,waiting:false});
});

test('arena map only searches published arena names and known city; no invented address',()=>{
 const {arenaMapLink}=require('../app.js');
 const t=new URL(arenaMapLink({venue:'ЛДС «Татнефть Арена» (Казань)',city:'Казань'}));
 assert.equal(t.origin,'https://www.google.com');
 assert.equal(t.pathname,'/maps/search/');
 assert.equal(t.searchParams.get('query'),'ЛДС Татнефть Арена (Казань)');
 assert.equal(arenaMapLink({city:'Казань'}),null);
});

test('venue time is labeled and includes shifted date; unknown and Moscow locations stay single',()=>{
 const {prepare,venueLocalTime}=require('../app.js');
 const row=(start,city)=>prepare({id:'s',start,status:'scheduled',home:false,opponent:'Команда',venue:'Арена',city});
 assert.equal(venueLocalTime(row('2026-12-23T17:00:00+03:00','Астана')),'19:00 в Астане');
 assert.match(venueLocalTime(row('2026-12-23T20:00:00+03:00','Владивосток')),/24 декабря 2026.*03:00 во Владивостоке/);
 assert.equal(venueLocalTime(row('2026-12-23T17:00:00+03:00','Казань')),'');
 assert.equal(venueLocalTime(row('2026-12-23T17:00:00+03:00','Неизвестно')),'');
 assert.equal(venueLocalTime(row('2026-12-23','Астана')),'');
});

test('search correction requires a unique one-edit match within the candidate teams',()=>{
 const {opponentSuggestion}=require('../app.js');
 const teams=['Салават Юлаев','Нефтехимик','Динамо Москва','Динамо Минск'];
 assert.equal(opponentSuggestion('салват',teams),'Салават Юлаев');
 assert.equal(opponentSuggestion('салваат юлаев',teams),'Салават Юлаев');
 assert.equal(opponentSuggestion('динама',teams),null);
 assert.equal(opponentSuggestion('радар 13',teams),null);
 assert.equal(opponentSuggestion('снегокат',teams),null);
 assert.equal(opponentSuggestion('салват',['Нефтехимик']),null);
});

test('batch export uses one VCALENDAR, stable UIDs and both UTC start times',()=>{
 const {prepare, eventsIcs}=require('../app.js');
 const starts=['2026-12-23T17:00:00+03:00','2027-01-03T17:00:00+03:00'];
 const rows=starts.map((start,i)=>prepare({id:i+1,start,opponent:'Тест',home:!i,status:'scheduled'}));
 const ics=eventsIcs(rows,null,'2026-12-20T08:00:00Z');
 assert.equal(ics.match(/BEGIN:VCALENDAR/g).length,1);
 assert.equal(ics.match(/BEGIN:VEVENT/g).length,2);
 assert.match(ics,/DTSTART:20261223T140000Z/);assert.match(ics,/DTSTART:20270103T140000Z/);
 assert.equal(new Set([...ics.matchAll(/UID:(.*)/g)].map(x=>x[1])).size,2);
});

test('calendar view restores only validated tab-local filters and month',()=>{
 const {readCalendarView}=require('../app.js');
 const read=v=>readCalendarView({getItem:()=>JSON.stringify(v)},'x');
 assert.deepEqual(read({month:'2026-12',day:'2026-12-23',search:'Нефтехимик',venue:'away',phase:'finished'}),
   {month:'2026-12',day:'2026-12-23',search:'Нефтехимик',venue:'away',phase:'finished'});
 assert.deepEqual(read({month:'2026-02',day:'2026-02-31',search:123,venue:'other',phase:'bogus'}),
   {month:'2026-02',day:null,search:'',venue:'all',phase:'all'});
 assert.equal(read(null),null);
 assert.equal(readCalendarView({getItem(){throw Error()}},'x'),null);
});

test('only sourced complete period splits matching the official final score are rendered',()=>{
 const {prepare,scoreByPeriods}=require('../app.js');
 const data=require('../data/games.json'),notes=require('../data/periods.json');
 const g=prepare(data.games.find(g=>g.id==='61436'));
 assert.deepEqual(scoreByPeriods(g,notes['61436']).scores,[[1,0],[1,2],[0,0],[1,0]]);
 assert.equal(scoreByPeriods({...g,scoreFor:4},notes['61436']),null);
 assert.equal(scoreByPeriods({...g,status:'scheduled'},notes['61436']),null);
 assert.equal(scoreByPeriods(g,{...notes['61436'],source:'https://video.khl.ru.other.com/'}),null);
 assert.equal(scoreByPeriods(g,{...notes['61436'],scores:[[1,0],[1,0],[0,2],[1,0]]})?.scores.length,4);
 assert.equal(scoreByPeriods(g,{...notes['61436'],scores:[[1,0],[1,2],[0,0],[0,1]]}),null);
});
