import {calendar} from './domain.mjs';
import {songTitles,titleKey} from './repertoire.mjs';
import {formatSongTitle} from './song-title-format.mjs';
export const canonicalConductorName=n=>String(n).trim().replace(/\s+/g,' ');
export const splitConductors=value=>String(value||'').split(/[,;/]+/).map(n=>n.trim().replace(/\s+/g,' ')).filter(Boolean).map(canonicalConductorName);
export function conductorNames(state){
 const names=new Map(),removed=new Set((state.removedConductors||[]).map(titleKey));
 for(const value of [...(state.conductors||[]),...(state.repertoire?.meetings||[]).flatMap(m=>m.items.flatMap(i=>[...splitConductors(i.rehearsedBy),...splitConductors(i.conductedBy)]))]){const n=canonicalConductorName(value);if(n&&!names.has(titleKey(n)))names.set(titleKey(n),n);}
 return [...names.values()].filter(n=>!removed.has(titleKey(n))).sort((a,b)=>a.localeCompare(b,'ru'));
}
export function repertoireStatistics(state,year,asOf){
 const all=state.repertoire?.meetings||[],events=new Map();
 for(const y of new Set(all.map(m=>m.date.slice(0,4))))for(const e of calendar(state,y+'-01-01',y+'-12-31'))if(e.repertoireId)events.set(e.repertoireId,e);
 const songs=new Map(),conductors=new Map(conductorNames(state).map(name=>[titleKey(name),{name,rehearsal:0,service:0,rehearsalSongs:new Set(),serviceSongs:new Set()}]));
 for(const title of songTitles(state.repertoire)){const name=formatSongTitle(title),key=titleKey(name);if(!songs.has(key))songs.set(key,{title:name,rehearsal:0,service:0,totalRehearsal:0,totalService:0,lastService:null,lastRehearsal:null})}
 let rehearsalMeetings=0,serviceMeetings=0;
 for(const m of all){
  if(m.date>asOf||m.participation==='no'||!events.has(m.id)||events.get(m.id).status==='cancelled')continue;
  const inYear=m.date.startsWith(String(year)+'-'),seen=new Set(),credits=new Set();
  if(inYear&&m.items.length){if(m.kind==='service')serviceMeetings++;else rehearsalMeetings++;}
  for(const item of m.items){
   const key=titleKey(formatSongTitle(item.title)),song=songs.get(key),kind=m.kind;
   if(!seen.has(key)){seen.add(key);song[kind==='service'?'totalService':'totalRehearsal']++;if(inYear)song[kind]++;const field=kind==='service'?'lastService':'lastRehearsal';if(!song[field]||song[field]<m.date)song[field]=m.date;}
   if(inYear)for(const name of splitConductors(kind==='service'?(item.conductedBy||item.rehearsedBy):(item.rehearsedBy||item.conductedBy))){const nk=titleKey(name),credit=nk+'|'+key;if(credits.has(credit))continue;credits.add(credit);if(!conductors.has(nk))conductors.set(nk,{name,rehearsal:0,service:0,rehearsalSongs:new Set(),serviceSongs:new Set()});const c=conductors.get(nk);c[kind]++;c[kind+'Songs'].add(key)}
  }
 }
 const d=new Date(asOf+'T12:00:00Z'),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-6);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));const cutoff=d.toISOString().slice(0,10);
 const list=[...songs.values()].sort((a,b)=>a.title.localeCompare(b.title,'ru'));
 return {songs:list,top:list.filter(s=>s.service||s.rehearsal).sort((a,b)=>b.service-a.service||b.rehearsal-a.rehearsal||a.title.localeCompare(b.title,'ru')),stale:list.filter(s=>s.lastService&&s.lastService<cutoff).sort((a,b)=>a.lastService.localeCompare(b.lastService)),cutoff,rehearsalMeetings,serviceMeetings,conductors:[...conductors.values()].map(c=>({...c,rehearsalSongs:c.rehearsalSongs.size,serviceSongs:c.serviceSongs.size}))};
}
