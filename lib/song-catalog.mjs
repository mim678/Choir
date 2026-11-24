// Shared reference catalogue. Only add songs supplied and verified by the owner.
import volume1 from './songs/christian-songs-volume-1.json' with {type:'json'};
import volume2 from './songs/christian-songs-volume-2.json' with {type:'json'};
import volume3 from './songs/christian-songs-volume-3.json' with {type:'json'};
import gantovnikTitles from './songs/gantovnik.json' with {type:'json'};
import issueTitles from './songs/issues-1-6.json' with {type:'json'};
import udelTitles from './songs/prekrasny-udel.json' with {type:'json'};
export const songCatalog=[volume1,volume2,volume3].flatMap((songs,index)=>songs.map(({number,title})=>({volume:index+1,number,title})));
export const catalogTitles=[...songCatalog.map(({volume,number,title})=>`${title} (т.${volume} №${number})`),...gantovnikTitles,...issueTitles,...udelTitles];
