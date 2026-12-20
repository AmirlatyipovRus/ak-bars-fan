import test from 'node:test';
import assert from 'node:assert/strict';
import {generate,fold} from '../scripts/calendar.mjs';
test('subscription is stable, UTC, preserves local date when time unknown, and announces no synthetic score',()=>{
 const d={updatedAt:'2026-01-21T07:09:10+03:00',games:[{id:'one',start:'2026-02-01T19:00:00+03:00',opponent:'Команда; X',home:false,status:'scheduled'},{id:'two',start:'2026-02-02',opponent:'Клуб',home:true,status:'postponed'}]};
 const file=generate(d), unfolded=file.replace(/\r\n /g,'');
 assert.ok(unfolded.includes('DTSTART:20260201T160000Z'));assert.ok(unfolded.includes('DTSTART;VALUE=DATE:20260202'));
 assert.ok(unfolded.includes('STATUS:TENTATIVE'));assert.ok(unfolded.includes('Команда\\; X — Ак Барс'));
 assert.ok(!unfolded.includes('Результат для'));assert.ok(!unfolded.includes('DTEND'));assert.match(file,/\r\nEND:VCALENDAR\r\n$/);assert.match(file,/UID:one@led-kazani.calendar/);
 for(const l of file.split('\r\n'))assert.ok(Buffer.byteLength(l)<=75);
 assert.equal(fold('я'.repeat(90)).replace(/\r\n /g,''),'я'.repeat(90));
});
