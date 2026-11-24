import {tr,translated,uiLocale} from '@/lib/i18n.mjs';
import React,{useState} from 'react';
import {Pencil,Trash2} from 'lucide-react';
import {conductorNames} from '@/lib/repertoire-statistics.mjs';
export function Conductors({state,busy,command}:{state:any;busy:boolean;command:(type:string,payload:any)=>Promise<boolean>}){
 const [name,setName]=useState(''),[saved,setSaved]=useState(''),[editing,setEditing]=useState<string|null>(null),[draft,setDraft]=useState(''),[removing,setRemoving]=useState<string|null>(null);
 return <section className="panel conductor-roster" aria-label={tr("Дирижёры")}><h2>{tr("Дирижёры")}</h2><p className="muted">{tr("Изменяйте имена и убирайте из списка тех, кто больше не дирижирует.")}</p>
  <div className="conductor-list">{conductorNames(state).map((current:string)=><article className="conductor-card" key={current} aria-label={tr("Дирижёр: ")+current}>
   <div className="conductor-card-heading"><strong>{current}</strong><div className="conductor-card-actions">
    <button type="button" className="icon-button" disabled={busy} aria-label={tr("Редактировать дирижёра ")+current} title={tr("Редактировать")} onClick={()=>{setEditing(current);setDraft(current);setRemoving(null);setSaved('')}}><Pencil size={18}/></button>
    <button type="button" className="icon-button conductor-delete" disabled={busy} aria-label={tr("Удалить дирижёра ")+current} title={tr("Удалить")} onClick={()=>{setRemoving(current);setEditing(null);setSaved('')}}><Trash2 size={18}/></button>
   </div></div>
   {editing===current&&<form onSubmit={async e=>{e.preventDefault();if(await command('conductorEdit',{before:current,name:draft})){setEditing(null);setSaved(tr("Имя дирижёра изменено"))}}}>
    <label className="field"><span>{tr("Новое имя дирижёра")}</span><input autoFocus value={draft} required maxLength={200} disabled={busy} onChange={e=>setDraft(e.target.value)}/></label>
    <p className="footnote">{tr("Имя обновится и в ранее записанном репертуаре.")}</p>
    <button className="primary" disabled={busy||!draft.trim()}>{tr("Сохранить имя")}</button><button type="button" disabled={busy} onClick={()=>setEditing(null)}>{tr("Отмена")}</button>
   </form>}
   {removing===current&&<div className="hint" role="alert"><p>{tr("Удалить ")}{current} {tr(" из списка выбора? Прошлые исполнения и статистика сохранятся.")}</p><div className="button-row"><button type="button" disabled={busy} onClick={()=>setRemoving(null)}>{tr("Оставить")}</button><button type="button" className="danger" disabled={busy} onClick={async()=>{if(await command('conductorDelete',{before:current})){setRemoving(null);setSaved(tr("Дирижёр удалён из списка"))}}}>{tr("Удалить из списка")}</button></div></div>}
  </article>)}</div>
  <form onSubmit={async e=>{e.preventDefault();if(await command('conductorAdd',{name})){setName('');setSaved(tr("Дирижёр добавлен"))}}}><label className="field"><span>{tr("Имя дирижёра")}</span><input value={name} maxLength={200} required disabled={busy} onChange={e=>{setName(e.target.value);setSaved('')}} placeholder={tr("Имя")}/></label><button className="primary" disabled={busy||!name.trim()}>{tr("Добавить дирижёра")}</button></form><p role="status">{saved}</p><p className="footnote">{tr("Имена доступны при заполнении произведений. Этот список не предоставляет доступ к кабинету.")}</p>
 </section>;
}
