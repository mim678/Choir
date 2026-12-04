'use client';
import {tr,type CollectiveType} from '@/lib/i18n.mjs';

import React,{useMemo,useState} from 'react';
import {DEFAULT_TIMEZONE,deviceTimezone,timezoneLabel,timezoneOptions} from '@/lib/timezones.mjs';

export function TimezoneField({value,disabled=false,collectiveType}:{value?:string;disabled?:boolean;collectiveType?:CollectiveType|''}){
 const [detected,setDetected]=useState<string|null>(()=>deviceTimezone());
 const [zone,setZone]=useState(()=>value||detected||DEFAULT_TIMEZONE);
 const [message,setMessage]=useState('');
 const options=useMemo(()=>timezoneOptions(zone,detected),[zone,detected]);
 function detect(){
  const next=deviceTimezone();setDetected(next);
  if(next){setZone(next);setMessage(tr("Пояс устройства выбран. Нажмите «Сохранить»."))}
  else setMessage(tr("Не удалось определить часовой пояс. Выберите его из списка."));
 }
 return <div className="timezone-field">
  <label className="field"><span>{tr("Часовой пояс")}</span><select aria-label={tr("Часовой пояс")} name="timezone" value={zone} disabled={disabled} onChange={e=>{setZone(e.target.value);setMessage('')}}>{options.map(t=><option key={t} value={t}>{timezoneLabel(t)}</option>)}</select></label>
  {value&&<button type="button" disabled={disabled} onClick={detect}>{tr("Определить по устройству")}</button>}
  <p className="footnote">{detected?`${value?tr("На устройстве"):tr("Автоматически определён")}: ${timezoneLabel(detected)}.`:tr("Определить пояс устройства не удалось. Выберите часовой пояс вручную.")} {collectiveType!==''&&tr(" Общий для всего коллектива. Время спевок не пересчитывается.",[],undefined,collectiveType)}</p>
  {message&&<p className="footnote" role="status">{message}</p>}
 </div>;
}
