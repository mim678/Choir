// Maintenance for one person recorded under successive surnames.
// Never guess how to resolve conflicting marks or manually recorded phases.
export function mergeSequentialMembers(state,sourceId,targetId){
 const s=structuredClone(state),source=s.members.find(m=>m.id===sourceId),target=s.members.find(m=>m.id===targetId);
 if(!source||!target||sourceId===targetId)throw Error('Нужны две разные существующие записи');
 if(source.voice!==target.voice)throw Error('Партии различаются: требуется ручная проверка');
 const start=[...target.history].sort((a,b)=>a.from.localeCompare(b.from))[0];
 if(!start||start.status!=='active')throw Error('Нет начала участия в новой записи');
 if(source.history.some(h=>h.from>=start.from&&!h.inferred))throw Error('Конфликт ручной истории состава');
 const history=[...source.history.filter(h=>h.from<start.from),...target.history].sort((a,b)=>a.from.localeCompare(b.from));
 let moved=0,existing=0;
 for(const [eventId,marks] of Object.entries(s.marks)){
  if(marks[targetId])existing++;
  if(!marks[sourceId])continue;
  if(marks[targetId])throw Error('Пересекающиеся отметки: '+eventId);
  const event=s.events.find(e=>e.id===eventId);
  if(!event||event.date>=start.from)throw Error('Отметка вне последовательных периодов: '+eventId);
  marks[targetId]=marks[sourceId];delete marks[sourceId];moved++;
 }
 target.history=history;
 target.mergedSources=[...(target.mergedSources||[]),source];
 s.members=s.members.filter(m=>m.id!==sourceId);
 return {state:s,summary:{sourceId,targetId,sourceName:source.name,targetName:target.name,moved,existing,total:moved+existing,handoff:start.from}};
}
