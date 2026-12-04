import React,{useEffect,useRef,useState} from 'react';
import {Trash2} from 'lucide-react';
import {tr} from '@/lib/i18n.mjs';

type Props={name:string;disabled:boolean;onDelete:()=>Promise<void>};

export function DeleteCollective({name,disabled,onDelete}:Props){
 const dialog=useRef<HTMLDialogElement>(null),cancel=useRef<HTMLButtonElement>(null);
 const [step,setStep]=useState(0),[deleting,setDeleting]=useState(false);
 const active=step>0;
 useEffect(()=>{
  const modal=dialog.current;
  if(active)modal?.showModal();
  return ()=>modal?.close();
 },[active]);
 useEffect(()=>{if(active)cancel.current?.focus()},[step,active]);
 async function confirm(){
  if(disabled||deleting)return;
  if(step<3){setStep(step+1);return;}
  setDeleting(true);
  try{await onDelete()}finally{setStep(0);setDeleting(false)}
 }
 return <>
  <button type="button" className="collective-delete-start" disabled={disabled} onClick={()=>setStep(1)}>
   <Trash2 size={16} aria-hidden="true"/>{tr("Удалить коллектив")}
  </button>
  {active&&<dialog ref={dialog} className="modal collective-delete-dialog" aria-labelledby="collective-delete-title" aria-describedby="collective-delete-step collective-delete-detail"
   onCancel={e=>{e.preventDefault();if(!deleting)setStep(0)}}>
   <p id="collective-delete-step" aria-live="polite">{tr("Подтверждение {0} из 3",[step])}</p>
   <h2 id="collective-delete-title">{tr("Удалить коллектив «{0}»?",[name])}</h2>
   <p id="collective-delete-detail" aria-live="polite">{step===1?tr("Все заполненные данные этого коллектива будут удалены."):step===2?tr("Карточки участников, расписание, отметки и вся история коллектива будут удалены. Продолжить?"):tr("Это последнее подтверждение. После удаления восстановить коллектив и его данные в приложении будет невозможно.")}</p>
   <div className="modal-actions">
    <button ref={cancel} type="button" disabled={deleting} onClick={()=>setStep(0)}>{tr("Отмена")}</button>
    <button type="button" className={step===3?'danger':'primary'} disabled={disabled||deleting}
     onClick={e=>{if(e.detail<=1)void confirm()}}>
     {deleting?tr("Удаляем…"):step===1?tr("Да, продолжить"):step===2?tr("Да, подтверждаю"):tr("Удалить навсегда")}
    </button>
   </div>
  </dialog>}
 </>;
}
