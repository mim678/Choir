import {tr} from './i18n.mjs';
export const DEFAULT_TIMEZONE='Europe/Moscow';
const COMMON_ZONES={
 'Europe/Kaliningrad':'Калининград','Europe/Moscow':'Москва','Europe/Samara':'Самара',
 'Asia/Yekaterinburg':'Екатеринбург','Asia/Omsk':'Омск','Asia/Novosibirsk':'Новосибирск',
 'Asia/Krasnoyarsk':'Красноярск','Asia/Irkutsk':'Иркутск','Asia/Yakutsk':'Якутск',
 'Asia/Vladivostok':'Владивосток','Asia/Magadan':'Магадан','Asia/Kamchatka':'Камчатка',
 'Europe/Minsk':'Минск','Europe/Kyiv':'Киев','Europe/Kiev':'Киев','Asia/Almaty':'Алматы',
 'Asia/Tashkent':'Ташкент','Asia/Bishkek':'Бишкек','Asia/Tbilisi':'Тбилиси',
 'Asia/Yerevan':'Ереван','Asia/Baku':'Баку','Europe/Berlin':'Берлин',
 'Europe/London':'Лондон','America/New_York':'Нью-Йорк','UTC':'Всемирное время'
};
export function validTimezone(value){
 if(typeof value!=='string'||!value||value.length>100)return false;
 try{new Intl.DateTimeFormat('en',{timeZone:value});return true}catch{return false}
}
export function deviceTimezone(){
 try{const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;return validTimezone(zone)?zone:null}catch{return null}
}
export function timezoneOptions(...extra){
 let supported=[];
 try{supported=Intl.supportedValuesOf('timeZone')}catch{}
 return [...new Set([...Object.keys(COMMON_ZONES),...extra,...supported])].filter(validTimezone);
}
export function timezoneLabel(zone){return COMMON_ZONES[zone]?`${tr(COMMON_ZONES[zone])} — ${zone}`:zone.replaceAll('_',' ')}
