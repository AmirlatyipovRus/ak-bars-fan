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
