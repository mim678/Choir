import {tr,translated,uiLocale} from '@/lib/i18n.mjs';
import React from 'react';

// Fixed 0–100 scale, shared by every report and unaffected by filtering.
export function percentStyle(value:number|null):React.CSSProperties {
 if(value===null)return {};
 const percent=Math.max(0,Math.min(100,value));
 const stops=[{at:0,rgb:[255,82,82]},{at:50,rgb:[255,240,190]},{at:60,rgb:[223,241,213]},{at:100,rgb:[40,207,106]}];
 const index=percent<=50?0:percent<=60?1:2;
 const start=stops[index],end=stops[index+1],mix=(percent-start.at)/(end.at-start.at);
 const rgb=start.rgb.map((channel,i)=>Math.round(channel+(end.rgb[i]-channel)*mix));
 return {'--percent-color':`rgb(${rgb.join(', ')})`} as React.CSSProperties;
}
export function AttendancePercent({value}:{value:number|null}) {
 return <span className={'attendance-percent'+(value===null?' percent-empty':'')} style={percentStyle(value)} title={value===null?tr("Нет данных для расчёта"):tr("{0}% посещаемость",[value])}>{value===null?'—':value+'%'}</span>;
}
export function PercentScale(){return <div className="percent-scale" aria-label={tr("Цветовая шкала посещаемости: 0% — красный, 50% — бледно-жёлтый, 60% — светло-зелёный, 100% — зелёный")}><span>{tr("Посещаемость")}</span><div><i aria-hidden="true"/><span><b>0%</b><b>60%</b><b>100%</b></span></div></div>}
