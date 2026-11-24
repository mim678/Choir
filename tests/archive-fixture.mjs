import {initial} from '../lib/domain.mjs';
export function sample(members=12,days=12){
 const s=initial('Архив хора «Созвучие»');s.lateEnabled=true;
 s.members=Array.from({length:members},(_,i)=>({id:'m'+i,name:'Участник '+String(i+1).padStart(3,'0')+(i===0?' Александра Константинопольская-Рождественская':''),voice:['Сопрано','Альт','Тенор','Бас'][i%4],history:[{from:'2025-01-01',status:'active',level:'main',reason:'Дата вступления подтверждена'}]}));
 s.events=Array.from({length:days},(_,i)=>({id:'e'+i,date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),time:i%2?'19:00':'10:00',kind:i%2?'rehearsal':'service',source:'extra',title:'Встреча',status:i===2?'cancelled':i===3?'planned':'held',reason:i===2?'Отмена из-за погодных условий':''}));
 s.marks=Object.fromEntries(s.events.map(e=>[e.id,Object.fromEntries(s.members.filter((m,i)=>i%8!==7).map((m,i)=>[m.id,[i%3?'present':'absent',i===1,i===1?7:null]]))]));
 s.repertoire={meetings:s.events.map((e,i)=>({id:'r'+i,eventId:e.id,date:e.date,time:e.time,kind:e.kind,participation:'yes',notes:i===0?'Полное примечание о репетиции. '.repeat(100)+'КОНЕЦПРИМЕЧАНИЯ':'',items:Array.from({length:i===0?30:2},(_,j)=>({id:'i'+j,title:j===0?'Благослови, душа моя, Господа и не забывай всех благодеяний Его':'Произведение '+j+(i===1?' длинное название'.repeat(20):''),rehearsedBy:'Иван Васильевич',conductedBy:'Александр Иванович'}))})),titles:['Название без исполнений'],imports:[]};
 s.singing={regents:['Регент'],pianists:['Пианист'],days:[{id:'d',date:'2026-01-01',regent:'Регент',pianist:'Пианист',items:[{id:'i',value:'1'},{id:'j',value:'Песня общего пения'}]}]};
 return s;
}
