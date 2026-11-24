import {tr,translated,uiLocale} from '@/lib/i18n.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {Plus} from 'lucide-react';

export function EventAddMenu({disabled,onSelect}:{disabled?:boolean;onSelect:(kind:'service'|'rehearsal')=>void}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  if(!open)return;
  root.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
  const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false)};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus()}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key)};
 },[open]);
 return <div className="event-add-menu" ref={root} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}>
  <button ref={trigger} type="button" className="icon-button" aria-label={tr("Добавить встречу")} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={()=>setOpen(!open)}><Plus size={21}/></button>
  {open&&<div role="menu" aria-label={tr("Тип встречи")} onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button')),index=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus()}}}>
   {(['service','rehearsal'] as const).map(kind=><button key={kind} type="button" role="menuitem" onClick={()=>{setOpen(false);trigger.current?.focus();onSelect(kind)}}>{kind==='service'?tr("Собрание"):tr("Спевка")}</button>)}
  </div>}
 </div>;
}
