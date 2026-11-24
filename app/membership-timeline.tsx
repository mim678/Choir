import {tr,translated,uiLocale} from '@/lib/i18n.mjs';
import React from 'react';

const dateText=(d:string)=>new Date(d+'T12:00:00').toLocaleDateString(uiLocale(),{day:'numeric',month:'long',year:'numeric'});
export function transitionLabel(h:any){
 if(h.status==='paused')return tr("Начало паузы");
 if(h.status==='left')return tr("Выбыл");
 if(h.previousStatus==='paused')return tr("Вернулся с паузы");
 if(h.previousStatus==='left')return tr("Вернулся в состав");
 return h.level==='trial'?tr("Активный · испытательный срок"):tr("Активный");
}
export function MembershipTimeline({history,expanded=false}:{history?:any[];expanded?:boolean}){
 if(!history?.length)return null;
 return <details className="membership-timeline" open={expanded}><summary>{tr("История состава")}</summary><ol>{history.map((h,i)=><li key={i} className={'membership-'+h.status}><time dateTime={h.from}>{dateText(h.from)}</time><span>{transitionLabel(h)}</span>{h.inferred&&<small>{tr("По архиву отметок")}</small>}</li>)}</ol></details>;
}
