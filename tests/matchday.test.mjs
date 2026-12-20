import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';

// Load as a browser module even on Node configurations that treat files ending in .js as CommonJS.
const src = await readFile(new URL('../js/matchday.js', import.meta.url), 'utf8');
const {matchdayStory, renderMatchday} = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
const data = JSON.parse(await readFile(new URL('../data/games.json',import.meta.url), 'utf8'));
const whenever = value => new Date(value);
const game = (fields={}) => ({
  id:'1',start:'2026-12-23T17:00:00+03:00',opponent:'Барыс',home:false,status:'scheduled',
  venue:'«Барыс Арена» (Астана)',scoreFor:null,scoreAgainst:null,finishType:null,
  url:'https://www.ak-bars.ru/results/1',...fields
});
const sample = [
  game({home:true,id:'2',start:'2026-11-18T19:00:00+03:00',status:'final',scoreFor:4,scoreAgainst:3,finishType:'OT'}),
  game({id:'3',start:'2026-12-21T19:00:00+03:00',status:'final',opponent:'Лада',scoreFor:1,scoreAgainst:2,finishType:'SO'}),
  game(),
  game({id:'4',home:true,start:'2026-12-25T19:00:00+03:00',opponent:'Нефтехимик',venue:'Татнефть Арена'})
];

test('actual snapshot passes through to editorial without fixing dates in CI', () => {
  const now=whenever(data.updatedAt);
  const knownScheduled=data.games.filter(g=>g.status==='scheduled' && g.start.length>10)
    .find(g=>whenever(g.start)>now);
  const brief=matchdayStory(data,now);
  if (knownScheduled) {
    assert.ok(brief.lead.includes('«Ак Барс»'));
    assert.equal(new URL(brief.links[0].href).origin,'https://www.ak-bars.ru');
  } else {
    assert.ok(brief.lead);
  }
  assert.ok(brief.notes.length<=3);
  assert.equal(brief.links[1].href,'https://www.ak-bars.ru/tickets');
});

test('preview, scheduled time reached, result, and Moscow calendar day transitions', () => {
  const match = at => matchdayStory({games:sample},whenever(at));
  const preview = match('2026-12-22T21:59:59Z');
  assert.match(preview.lead, /^Сегодня:.*17:00 МСК/);
  assert.match(preview.notes[0].text, /4:3 в овертайме.*на льду соперника/);
  assert.match(preview.notes[1].text, /25 декабря, 19:00 МСК/);
  assert.equal(preview.notes.length, 2);
  assert.match(match('2026-12-23T14:00:00Z').lead, /^«Барыс».*Подтверждённого счёта пока нет/);
  assert.match(match('2026-12-23T20:59:00Z').lead, /«Барыс».*Подтверждённого счёта пока нет/);
  assert.match(match('2026-12-23T21:00:00Z').lead, /«Ак Барс» — «Нефтехимик»/);
  const completed = sample.map(g => g.id==='1'?{...g,status:'final',scoreFor:6,scoreAgainst:5,finishType:'SO'}:g);
  assert.match(matchdayStory({games:completed},whenever('2026-12-23T16:30:00Z')).lead,/выиграл 6:5 по буллитам/);
});

test('road-trip note counts only known away games until the first home date, even after scheduled puck drop', () => {
  const away = [
    game({id:'5',start:'2026-12-24T11:00:00+03:00',opponent:'Трактор',city:'Челябинск'}),
    game({id:'6',start:'2026-12-24T18:00:00+03:00',opponent:'Автомобилист',city:null}),
    game({id:'7',start:'2026-12-24T22:00:00+03:00',opponent:'Торпедо',city:'Нижний Новгород'}),
    game({id:'8',start:'2026-12-26T14:00:00+03:00',opponent:'Лада',city:'Тольятти'}),
  ];
  const all = {games:[...sample,...away]};
  const before = whenever('2026-12-23T12:00:00Z');
  const atStart = whenever('2026-12-23T14:00:00Z');
  const card = (x, now=before) => matchdayStory(x,now).notes.find(n=>n.title==='Выездная серия');
  assert.match(card(all).text,/4 выезда.*Челябинск и «Автомобилист»/);
  assert.equal(card(all,atStart).text,card(all).text);
  assert.doesNotMatch(card(all).text,/Нижний Новгород|Тольятти|по буллитам/);
  assert.equal(card({games:all.games.filter(g=>g.id!=='4')}),undefined);
  assert.equal(card({games:sample}),undefined);
  assert.equal(card(all,whenever('2026-12-25T10:00:00Z')),undefined);
});

test('unknown times and postponement do not turn into dummy scores or invented dates', () => {
  const now=whenever('2026-12-23T18:00:00Z');
  assert.match(matchdayStory({games:[game({start:'2026-12-23'})]},now).lead,/Сегодня:.*время уточняется/);
  assert.match(matchdayStory({games:[game({status:'postponed'})]},now).lead,/Матч перенесён/);
  assert.match(matchdayStory({games:[game({start:'2026-02-31'})]},now).lead,/нет новых подтверждённых дат/);
  assert.equal(matchdayStory({},now).notes.length,0);
  assert.doesNotMatch(matchdayStory({games:[game({scoreFor:0,scoreAgainst:0})]},now).lead,/0:0|LIVE|идёт матч/i);
});

test('only canonical exact official links; otherwise labeled generic destinations', () => {
  for (const url of ['javascript:evil()','https://ak-bars.ru.example/results/1','https://www.ak-bars.ru/results/2','https://attacker@www.ak-bars.ru/results/1',null]) {
    const links=matchdayStory({games:[game({url})]},whenever('2026-12-23T10:00:00Z')).links;
    assert.deepEqual(links,[
      {label:'Календарь клуба',href:'https://www.ak-bars.ru/calendar'},
      {label:'Билеты на домашние игры',href:'https://www.ak-bars.ru/tickets'}
    ]);
  }
});

test('DOM content is text, static links are safe, focusable nodes persist when brief is unchanged', () => {
  const fake = tag => ({
    tag,children:[],
    append(...newChildren) { this.children.push(...newChildren); },
    replaceChildren(...newChildren) { this.children = newChildren; }
  });
  const lead=fake('p'), notes=fake('div'), links=fake('div');
  const root={
    getElementById(id){return {'matchday-lead':lead,'matchday-notes':notes,'matchday-links':links}[id];},
    createElement:fake
  };
  const now=whenever('2026-12-23T11:00:00Z');
  const db={games:[game({opponent:'<img onerror=x>'})]};
  renderMatchday(db,{root,now});
  assert.match(lead.textContent,/<img onerror=x>/);
  assert.equal(lead.children.length,0);
  assert.equal(links.children[0].rel,'noopener noreferrer');
  const first=links.children[0];
  renderMatchday(db,{root,now});
  assert.equal(links.children[0],first);
});
