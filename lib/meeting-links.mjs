// One-to-one legacy reconciliation; explicit links always win over date/kind matches.
export function linkedCalendar(events,meetings){
 const result=events.map(e=>({...e})),used=new Set();
 const sorted=[...meetings.filter(m=>m.eventId),...meetings.filter(m=>!m.eventId)];
 for(const m of sorted){
  let e=m.eventId?result.find(e=>e.id===m.eventId):result.find(e=>e.id==='repertoire:'+m.id);
  if(!e&&!m.eventId)e=result.find(e=>!used.has(e.id)&&!e.deleted&&e.date===m.date&&e.kind===m.kind);
  if(!e){e={id:m.eventId||'repertoire:'+m.id,date:m.date,time:m.time||'19:00',kind:m.kind,title:m.label||(m.kind==='service'?'Собрание':'Спевка'),source:'repertoire',status:'planned',reason:''};result.push(e)}
  if(used.has(e.id))continue;
  used.add(e.id);e.repertoireId=m.id;
 }
 return result.filter(e=>!e.deleted).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)||a.id.localeCompare(b.id));
}
export function calendarMeetings(state,events){
 const stored=state.repertoire?.meetings||[];
 return events.filter(e=>['service','rehearsal'].includes(e.kind)).map(e=>{
  const m=stored.find(m=>m.id===e.repertoireId);
  return {...(m||{id:'event:'+e.id,date:e.date,kind:e.kind,label:e.title,participation:'unknown',notes:'',items:[]}),eventId:e.id,time:e.time,eventStatus:e.status,eventReason:e.reason};
 });
}
