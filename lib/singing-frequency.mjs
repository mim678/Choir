// The scale always starts at zero; search and sorting do not change its maximum.
export function singingFrequency(count,maximum){
 const ratio=maximum>0?Math.max(0,Math.min(1,count/maximum)):0;
 return {percent:ratio*100,hue:ratio*140};
}
