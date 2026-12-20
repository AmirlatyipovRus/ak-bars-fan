import {readFileSync,writeFileSync,mkdirSync,cpSync,readdirSync,statSync,rmSync,existsSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {generate} from './calendar.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const data=JSON.parse(readFileSync('data/games.json','utf8'));
if(!Array.isArray(data.games)||!data.games.length||!Number.isFinite(Date.parse(data.updatedAt)))throw Error('Нет проверенного снимка матчей');
writeFileSync('calendar.ics',generate(data));
const out='_site';
const files=['index.html','style.css','app.js','pwa.js','manifest.webmanifest','data/games.json','data/periods.json','calendar.ics'];
function walk(dir){if(!existsSync(dir))return;for(const e of readdirSync(dir).sort()){const n=join(dir,e);if(statSync(n).isDirectory())walk(n);else if(/\.(?:png|svg|jpe?g|webp|css|js|woff2?)$/.test(n))files.push(n);}}
['art','assets','icons','js'].forEach(walk);
const template=readFileSync('scripts/sw-template.js','utf8');
const hash=createHash('sha256');hash.update(template);for(const n of files)hash.update(n).update(readFileSync(n));
writeFileSync('sw.js',template.replace('__BUILD__',hash.digest('hex').slice(0,14)).replace('__FILES__',JSON.stringify(files)));
if(existsSync(out))rmSync(out,{force:true,recursive:true});mkdirSync(out);
for(const n of [...files,'sw.js','.nojekyll']){mkdirSync(dirname(resolve(out,n)),{recursive:true});cpSync(n,join(out,n));}
console.log('Готово: '+files.length+' публичных файлов и сервис-воркер в _site/.');
