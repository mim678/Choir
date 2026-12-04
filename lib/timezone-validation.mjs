export const DEFAULT_TIMEZONE='Europe/Moscow';
export function validTimezone(value){
 if(typeof value!=='string'||!value||value.length>100)return false;
 try{new Intl.DateTimeFormat('en',{timeZone:value});return true}catch{return false}
}
