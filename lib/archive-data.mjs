import {canView,visibleState} from './permissions.mjs';
import {collectiveType} from './collective-type.mjs';
import {statistics,date,DomainError} from './domain.mjs';
import {choirAnalytics} from './choir-analytics.mjs';
// A complete data snapshot, excluding login credentials and live invitation/share tokens.
/** @param {any} state @param {any} options */
export function exportArchive(state,{access,owner=false,revision=0,songTitles=[],singingTitles=[],from,to,exportedAt=new Date().toISOString()}){
 date(from);date(to);if(from>to)throw new DomainError('Начало периода позже конца');
 const s=visibleState(state,access,owner),asOf=new Intl.DateTimeFormat('en-CA',{timeZone:state.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(exportedAt));
 const archive={format:'choir-import-v1',archiveVersion:2,exportedAt,asOf,revision,name:s.name,collectiveType:collectiveType(s),timezone:s.timezone,lateEnabled:s.lateEnabled,
  scope:owner?'all':'permitted-sections',sections:Object.keys(access).filter(k=>canView(access,k)),period:{from,to},
  members:s.members,events:s.events,schedules:s.schedules,marks:s.marks};
 if(canView(access,'repertoire'))Object.assign(archive,{repertoire:s.repertoire,conductors:s.conductors,removedConductors:s.removedConductors,songTitles});
 if(canView(access,'singing'))Object.assign(archive,{singing:s.singing,singingTitles});
 if(canView(access,'statistics')){
  const stats=statistics(state,from,to),source={...state,repertoire:s.repertoire,singing:s.singing};
  archive.statistics={...stats,analytics:choirAnalytics(source,stats,{asOf})};
 }
 if(owner){archive.audit=s.audit;archive.assistants=s.editors.map(id=>({id,label:s.editorLabels?.[id]||'',permissions:s.editorPermissions?.[id]||null}));archive.sharing={enabled:s.share.enabled,names:s.share.names};}
 return archive;
}
