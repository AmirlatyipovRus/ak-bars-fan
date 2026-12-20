import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const esc=s=>String(s??'').replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
const utc=s=>new Date(s).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
const isoDay=s=>/^\d{4}-\d{2}-\d{2}$/.test(s);
export function fold(s){
  const lines=[];let line='',bytes=0;
  for(const ch of s){const len=Buffer.byteLength(ch);if(bytes+len>75){lines.push(line);line=' ';bytes=1;}line+=ch;bytes+=len;}
  return [...lines,line].join('\r\n');
}
export function generate(data) {
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Led Kazani//Ak Bars Games//RU','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Лёд Казани · Ак Барс','X-WR-TIMEZONE:Europe/Moscow','REFRESH-INTERVAL;VALUE=DURATION:PT6H','X-PUBLISHED-TTL:PT6H'];
  // No made-up finish times. A single-date fixture is explicitly marked as all-day.
  for(const g of data.games){
    if (!g.start||!g.id||!g.opponent)continue;
    const teams=g.home?'Ак Барс — '+g.opponent:g.opponent+' — Ак Барс';
    const date=isoDay(g.start);
    lines.push('BEGIN:VEVENT','UID:'+encodeURIComponent(g.id)+'@led-kazani.calendar','DTSTAMP:'+utc(data.updatedAt),date?'DTSTART;VALUE=DATE:'+g.start.replace(/-/g,''):'DTSTART:'+utc(g.start),'SUMMARY:'+esc(teams+(g.status==='postponed'?' · перенесён':'')), 'STATUS:'+(g.status==='postponed'?'TENTATIVE':'CONFIRMED'),'TRANSP:TRANSPARENT');
    if(g.venue)lines.push('LOCATION:'+esc(g.venue));
    const desc=[g.home?'Домашний матч «Ак Барса».':'Выездной матч «Ак Барса».',date?'Время начала не объявлено.':'',g.status==='final'&&Number.isInteger(g.scoreFor)&&Number.isInteger(g.scoreAgainst)?'Результат для «Ак Барса»: '+g.scoreFor+':'+g.scoreAgainst+'.':'','Неофициальный календарь; расписание может измениться.'].filter(Boolean).join(' ');
    lines.push('DESCRIPTION:'+esc(desc));
    const src=g.url||data.sourceUrl;try{const u=new URL(src);if(u.protocol==='https:')lines.push('URL:'+u.href);}catch{}
    lines.push('END:VEVENT');
  }
  return [...lines,'END:VCALENDAR',''].map(fold).join('\r\n')
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const d=JSON.parse(readFileSync(new URL('../data/games.json',import.meta.url)));
  writeFileSync(new URL('../calendar.ics',import.meta.url),generate(d));
}
