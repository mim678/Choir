import {tr,translated,uiLocale} from '@/lib/i18n.mjs';
import React,{useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {matchingTitles} from '@/lib/repertoire.mjs';

export function SongTitleInput({value,titles,label,multiline=false,inputMode,describedBy,onChange}:{value:string;titles:string[];label:string;multiline?:boolean;inputMode?:'numeric'|'text';describedBy?:string;onChange:(value:string)=>void}){
 const id=useId(),[open,setOpen]=useState(false),[active,setActive]=useState(-1);
 const textarea=useRef<HTMLTextAreaElement>(null);
 function resize(){const el=textarea.current;if(el){el.style.height='auto';el.style.height=el.scrollHeight+'px'}}
 useLayoutEffect(resize,[value,multiline]);
 useEffect(()=>{
  const el=textarea.current;if(!el)return;
  let width=el.clientWidth;
  const observer=new ResizeObserver(()=>{if(el.clientWidth!==width){width=el.clientWidth;resize()}});
  observer.observe(el);return()=>observer.disconnect();
 },[multiline]);
 const pointerStart=useRef({x:0,y:0});
 const options=matchingTitles(titles,value) as string[],visible=open&&options.length>0;
 useEffect(()=>{if(visible&&active>=0)document.getElementById(id+'-'+active)?.scrollIntoView({block:'nearest'})},[active,visible,id]);
 function choose(title:string){onChange(title);setOpen(false);setActive(-1)}
 const controlProps:React.InputHTMLAttributes<HTMLInputElement>&React.TextareaHTMLAttributes<HTMLTextAreaElement>={
  role:'combobox','aria-label':label,'aria-describedby':describedBy,inputMode,'aria-autocomplete':'list','aria-expanded':visible,'aria-controls':visible?id:undefined,'aria-activedescendant':visible&&active>=0?id+'-'+active:undefined,autoComplete:'off',value,maxLength:500,
  onFocus:()=>setOpen(true),onBlur:()=>{setOpen(false);setActive(-1)},onChange:e=>{onChange(e.target.value.replace(/[\r\n]+/g,' '));setOpen(true);setActive(-1)},onKeyDown:e=>{
   if(e.key==='Escape'){e.preventDefault();setOpen(false);setActive(-1)}
   else if((e.key==='ArrowDown'||e.key==='ArrowUp')&&options.length){e.preventDefault();setOpen(true);setActive(n=>n<0?(e.key==='ArrowDown'?0:options.length-1):(n+(e.key==='ArrowDown'?1:-1)+options.length)%options.length)}
   else if(e.key==='Enter'&&visible&&active>=0&&active<options.length){e.preventDefault();choose(options[active])}
   else if(e.key==='Enter'&&multiline)e.preventDefault();
  }
 };
 return <div className="song-title-input">
  {multiline?<textarea {...controlProps} ref={textarea} rows={1}/>:<input {...controlProps}/>}
  {visible&&<div id={id} role="listbox" aria-label={tr("Сохранённые песни")} className="song-title-options">{options.map((title,index)=><div key={title} id={id+'-'+index} role="option" aria-selected={active===index} onPointerDown={e=>{pointerStart.current={x:e.clientX,y:e.clientY};e.preventDefault()}} onPointerUp={e=>{if(e.pointerType!=='mouse'&&Math.hypot(e.clientX-pointerStart.current.x,e.clientY-pointerStart.current.y)<10){e.preventDefault();choose(title)}}} onClick={()=>choose(title)}>{title}</div>)}</div>}
 </div>;
}
