import {songCatalog} from './song-catalog.mjs';
const key=value=>value.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru').replace(/ё/g,'е');
const references=new Map(songCatalog.map(song=>[`${song.volume}:${song.number}`,song.title]));

// Only explicit references are reformatted. A bare name can describe a different
// arrangement; neither a volume nor a number may be inferred from its title.
export function formatSongTitle(value) {
 const title=value.trim();
 const match=title.match(/^(.*?)\s*\(?\s*(?:([123])\s*том(?:а)?\s*№?\s*|т\.?\s*([123])\s*№\s*)(\d+[а-яa-z]?)\s*\)?$/iu);
 if(!match||!match[1].trim())return title;
 const volume=match[2]||match[3],number=match[4].toLocaleLowerCase('ru'),name=match[1].trim();
 const supplied=references.get(`${volume}:${number}`);
 return `${supplied&&key(supplied)===key(name)?supplied:name} (т.${volume} №${number})`;
}
