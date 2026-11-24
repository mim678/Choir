import {tr,translated,uiLocale} from '@/lib/i18n.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {SongTitleInput} from './song-title-input';
import {songIdentity} from '@/lib/repertoire.mjs';
import {formatSongTitle} from '@/lib/song-title-format.mjs';

export function RepertoireTitleEditor({before,titles,catalog,meetings,busy,error,onClose,onSave}:{before:string;titles:string[];catalog:string[];meetings:any[];busy:boolean;error:string;onClose:()=>void;onSave:(title:string)=>Promise<void>}){
 const dialog=useRef<HTMLDialogElement>(null),[value,setValue]=useState(before),[attempted,setAttempted]=useState(false);
 const title=formatSongTitle(value).replace(/\s+/g,' '),merged=catalog.find(t=>songIdentity(t)===songIdentity(title)&&songIdentity(t)!==songIdentity(before));
 const count=meetings.filter(m=>m.items.some((i:any)=>songIdentity(i.title)===songIdentity(before))).length;
 useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close()},[]);
 useEffect(()=>{if(value===before)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[value,before]);
 return <dialog ref={dialog} className="modal repertoire-title-dialog" aria-labelledby="repertoire-title-heading" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
  <h2 id="repertoire-title-heading">{tr("Изменить название")}</h2>
  <p className="muted">«{before}»</p>
  <form onSubmit={async e=>{e.preventDefault();setAttempted(true);await onSave(title)}}>
   <fieldset disabled={busy}>
    <div className="field"><span>{tr("Новое название")}</span><SongTitleInput label={tr("Новое название произведения")} value={value} titles={titles} multiline onChange={setValue}/></div>
    <p>{tr("Название изменится во всём календаре этого хора: встреч — ")}{count}{tr(". Общий репертуар и статистика обновятся вместе.")}</p>
    {merged&&<p className="hint" role="status">{tr("Произведение «")}{merged}{tr("» уже есть. Записи объединятся под одним названием. В статистике повтор в одной встрече считается один раз.")}</p>}
    <p className="muted">{tr("Даты, дирижёры и все записи исполнений сохранятся.")}</p>
    {attempted&&error&&<p role="alert" className="alert">{tr(error)}</p>}
    <div className="modal-actions"><button type="button" onClick={onClose}>{tr("Отмена")}</button><button className="primary" disabled={!title||title===before}>{busy?tr("Сохраняем…"):merged?tr("Объединить и сохранить"):tr("Сохранить во всём календаре")}</button></div>
   </fieldset>
  </form>
 </dialog>;
}
