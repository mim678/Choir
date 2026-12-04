import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ChevronLeft,Copy,Users} from 'lucide-react';
import {tr} from '@/lib/i18n.mjs';
import {SECTIONS,permissionsAt,hasAccess} from '@/lib/permissions.mjs';

type Access=Record<string,string>;
type Grants=Record<string,Access>;
type Collective={id:string;name:string};
type Helper={id:string;grants:Grants;pausedGrants?:Grants;labels:Record<string,string>};
type Invite={token:string;sourceId:string;label:string;grants:Grants;pausedGrants?:Grants};
type Directory={collectives:Collective[];helpers:Helper[];invites:Invite[]};
type Props={choirId:string;busy:boolean;command:(type:string,payload:any,sourceId?:string)=>Promise<boolean>;
 request:(path:string,body?:any)=>Promise<any>;notify:(text:string)=>void;back:()=>void};
const levels:Record<string,string>={none:'Нет доступа',view:'Только просмотр',edit:'Просмотр и редактирование',custom:'По разделам'};
const helperName=(helper:Helper)=>Object.values(helper.labels).find(Boolean)||'';

function preset(access:Access){
 for(const level of ['none','view','edit']){
  if(SECTIONS.every(([key])=>access[key]===level||(key==='statistics'&&level==='edit'&&access[key]==='view')))return level;
 }
 return 'custom';
}
function CollectiveField({choir,value,paused,onChange,toggle}:{choir:Collective;value:Access;paused?:Access;onChange:(value:Access)=>void;toggle:(enabled:boolean)=>void}){
 const displayed=paused||value;
 return <fieldset className="collective-access"><legend>{choir.name}</legend>
  <label className="toggle-row"><span>{tr('Доступ к коллективу')}</span><input type="checkbox" checked={hasAccess(value)} onChange={e=>toggle(e.target.checked)}/></label>
  {paused&&<p className="muted">{tr('Доступ закрыт. При включении восстановятся указанные ниже права.')}</p>}
  <label className="field"><span>{tr('Все разделы')}</span><select aria-label={choir.name} value={preset(value)} onChange={e=>{
   const level=e.target.value;
   if(level==='none'){toggle(false);return}
   onChange({...permissionsAt(level),statistics:level==='edit'?'view':level});
  }}>{Object.entries(levels).map(([level,label])=><option key={level} value={level} disabled={level==='custom'}>{tr(label)}</option>)}</select></label>
  <div className="permission-fields">{SECTIONS.map(([key,label])=><label className="field" key={key}>
   <span>{tr(label)}</span><select aria-label={tr('Доступ: ')+tr(label)} disabled={!!paused} value={key==='statistics'&&displayed[key]==='edit'?'view':displayed[key]}
    onChange={e=>onChange({...value,[key]:e.target.value})}>
    {['none','view',...(key==='statistics'?[]:['edit'])].map(level=><option key={level} value={level}>{tr(levels[level])}</option>)}
   </select></label>)}</div>
 </fieldset>;
}

type CardProps={title:string;overview?:string;choirs:Collective[];initialLabel:string;initialGrants:Grants;initialPaused?:Grants;busy:boolean;kind:'new'|'invite'|'helper';
 save:(grants:Grants,label:string,paused:Grants)=>Promise<boolean>;remove?:()=>void};
function AccessCard({title,overview,choirs,initialLabel,initialGrants,initialPaused,busy,kind,save,remove}:CardProps){
 const [label,setLabel]=useState(initialLabel),[grants,setGrants]=useState(initialGrants),[paused,setPaused]=useState<Grants>(initialPaused||{}),[visited,setVisited]=useState(false);
 function update(id:string,value:Access,remember?:Access){
  setGrants(current=>({...current,[id]:value}));
  setPaused(current=>{const next={...current};if(remember)next[id]=remember;else delete next[id];return next});
 }
 return <details className="assistant-card" onToggle={e=>{if(e.currentTarget.open)setVisited(true)}}>
  <summary><span>{title}</span>{overview&&<small>{overview}</small>}</summary>
  {visited&&<form onSubmit={async e=>{e.preventDefault();const card=e.currentTarget.closest('details');if(await save(grants,label,paused)&&card)card.open=false}}>
   <fieldset className="assistant-form" disabled={busy}><label className="field"><span>{tr(kind==='new'?'Имя для списка помощников':'Имя помощника')}</span>
    <input value={label} maxLength={120} onChange={e=>setLabel(e.target.value)}/></label>
    {choirs.map(choir=><CollectiveField key={choir.id} choir={choir} value={grants[choir.id]||permissionsAt('none')}
     paused={paused[choir.id]} onChange={value=>update(choir.id,value)} toggle={enabled=>{
      if(enabled)update(choir.id,paused[choir.id]||permissionsAt('view'));
      else update(choir.id,permissionsAt('none'),grants[choir.id]);
     }}/>)}
    <div className="button-row"><button className="primary" disabled={kind!=='helper'&&!Object.values(grants).some(hasAccess)}>{tr(kind==='new'?'Создать приглашение':'Сохранить права')}</button>
     {remove&&<button type="button" onClick={remove}>{tr('Убрать доступ везде')}</button>}
    </div></fieldset></form>}
 </details>;
}

function overview(choirs:Collective[],grants:Grants){
 return choirs.filter(c=>hasAccess(grants[c.id])).map(c=>c.name+' · '+tr(levels[preset(grants[c.id])])).join(' / ')||tr('Нет доступа');
}
export function AssistantAccess({choirId,busy,command,request,notify,back}:Props){
 const [directory,setDirectory]=useState<Directory|null>(null),[saving,setSaving]=useState(false),[error,setError]=useState(''),[created,setCreated]=useState(0);
 const path='choirs/'+choirId+'/assistants';
 const panel=useRef<HTMLElement>(null),sequence=useRef(0),writing=useRef(false);
 const refresh=useCallback(async()=>{
  const version=++sequence.current;
  try{const data=await request(path);if(version===sequence.current){setDirectory(data);setError('')}}
  catch(e:any){if(version===sequence.current)setError(e.message)}
 },[path,request]);
 useEffect(()=>{
  const refreshIdle=()=>{if(!writing.current&&document.visibilityState==='visible'&&!panel.current?.querySelector('details[open]'))void refresh()};
  void refresh();window.addEventListener('focus',refreshIdle);
  const timer=setInterval(refreshIdle,30000);
  return()=>{sequence.current++;clearInterval(timer);window.removeEventListener('focus',refreshIdle)};
 },[refresh]);

 async function change(action:()=>Promise<boolean>,message:string){
  if(writing.current)return false;
  writing.current=true;++sequence.current;setSaving(true);setError('');
  try{if(!await action())return false;notify(tr(message));return true}
  catch(e:any){setError(e.message);return false}
  finally{writing.current=false;setSaving(false)}
 }
 function saveHelper(helper:Helper,grants:Grants,label:string,pausedGrants:Grants={},remove=false){
  return change(async()=>{setDirectory(await request(path,{userId:helper.id,before:helper,grants,pausedGrants,label,remove}));return true},
   remove?'Доступ помощника закрыт':'Права помощника сохранены');
 }
 function saveInvite(grants:Grants,label:string,pausedGrants:Grants,invite?:Invite,enabled=true){
  const sourceId=invite?.sourceId||choirId;
  return change(async()=>{
   if(!await command('invite',{enabled,label,collectives:grants,pausedGrants,permissions:grants[sourceId]||permissionsAt('none'),token:invite?.token,before:invite},sourceId))return false;
   if(!invite)setCreated(n=>n+1);
   await refresh();return true;
  },!enabled?'Приглашение отключено':invite?'Права помощника сохранены':'Приглашение создано');
 }
 const blocked=busy||saving;
 return <section ref={panel} className="assistants-page">
  <button className="text-button" onClick={back}><ChevronLeft size={17}/>{tr('Настройки')}</button>
  <div className="page-title"><h1>{tr('Помощники дирижёра')}</h1></div>
  {error&&<p role="alert">{error}</p>}
  {directory||error?<button className="text-button" disabled={blocked} onClick={refresh}>{tr('Обновить настройки')}</button>:<p role="status">{tr('Загрузка…')}</p>}
  {directory&&<>
   <div className="panel settings-card new-assistant"><AccessCard key={created} kind="new" title={tr('Новое приглашение')}
    initialLabel="" initialGrants={{[choirId]:permissionsAt('view')}} choirs={directory.collectives} busy={blocked} save={(g,l,p)=>saveInvite(g,l,p)}/></div>
   <section className="panel settings-card"><h2><Users size={20}/> {tr('Помощники')} ({directory.helpers.length})</h2>
    {!directory.helpers.length&&<p className="muted">{tr('Здесь появятся помощники, которые приняли приглашение.')}</p>}
    {directory.helpers.map((helper,index)=><AccessCard key={JSON.stringify(helper)} kind="helper" title={helperName(helper)||tr('Помощник ')+(index+1)}
     overview={overview(directory.collectives,helper.grants)} initialLabel={helperName(helper)} initialGrants={helper.grants} initialPaused={helper.pausedGrants} choirs={directory.collectives} busy={blocked}
     save={(g,l,p)=>saveHelper(helper,g,l,p)} remove={()=>{if(window.confirm(tr('Убрать доступ помощника ко всем вашим коллективам?')))void saveHelper(helper,helper.grants,helperName(helper),{},true)}}/>)}
   </section>
   {!!directory.invites.length&&<section className="panel settings-card"><h2>{tr('Ожидают принятия')} ({directory.invites.length})</h2>
    {directory.invites.map((invite,index)=>{
     const link=location.origin+'/?invite='+invite.token;
     return <div className="assistant-invite" key={invite.token}>
      <AccessCard key={JSON.stringify(invite)} kind="invite" title={invite.label||tr('Помощник ')+(index+1)} overview={overview(directory.collectives,invite.grants)}
       initialLabel={invite.label} initialGrants={invite.grants} initialPaused={invite.pausedGrants} choirs={directory.collectives} busy={blocked} save={(g,l,p)=>saveInvite(g,l,p,invite)}/>
      <input aria-label={tr('Ссылка приглашения')} readOnly value={link} onFocus={e=>e.target.select()}/>
      <div className="button-row"><button onClick={async()=>{try{await navigator.clipboard.writeText(link);notify(tr('Приглашение скопировано'))}catch{notify(tr('Выделите и скопируйте ссылку из поля'))}}}><Copy size={16}/>{tr('Скопировать приглашение')}</button>
       <button disabled={blocked} onClick={()=>saveInvite(invite.grants,invite.label,invite.pausedGrants||{},invite,false)}>{tr('Отключить приглашение')}</button></div>
     </div>;
    })}
   </section>}
  </>}
 </section>;
}
