#!/usr/bin/env python3
"""Read-only conversion of the owner's quarterly repertoire Sheets snapshot.
Every nonempty body cell is accounted for. Source text is retained on its meeting.
Usage: python3 scripts/import-repertoire.py snapshot.json bundle.json [conductors.json]
"""
import collections
import datetime as dt
import hashlib
import json
import os
import re
import sys

MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь']
NOTE = re.compile(r'^(?:\(|спевк|неделя молитвы|отмен|.*хор не пел|.*собрания не было|гости\b|свадьба\b|дирижировал\b|играл\b|семинар\b|тематическ|молод[её]жь\b|приезжал\b|подрост|братск|проводила тематическое|участие (?:младших|курсантов)|духовой оркестр|праздник жатвы|справки не было|семейное$|участвовал детский хор|краевое подростковое|вечером играл|крещение$|старшая группа проводила|церковный лагерь|благословение детей|утро гости|жатва$|утром:|вечером:|страстной четверг|освящение$|рукоположение$|утром тематическое|вознесение$)', re.I)

def ident(value):
    return 'rep-' + hashlib.sha256(value.encode()).hexdigest()[:24]

def convert(source, conductors=()):
    conductors = set(conductors)
    meetings, warnings, covered = [], [], set()
    summaries = []
    for sheet in source['sheets']:
        prop = sheet['properties']; sid = prop['sheetId']; label = prop['title']
        year = int(re.match(r'^(\d{4})', label)[1])
        rows = sheet['data'][0]['rowData']
        def value(r, c):
            cells = rows[r].get('values', [])
            return cells[c].get('formattedValue', '') if c < len(cells) else ''
        def cell(r,c):
            return chr(65+c)+str(r+1)
        header = next(r for r in range(4) if value(r,0).strip() in MONTHS)
        footer = next(r for r in range(header+2,len(rows)) if value(r,0).strip()=='И' and value(r,2).strip()=='В')
        summaries.append({'sheet':label,'cells':[value(footer,c) for c in range(12)]})
        for c in range(0,12,2):
            month = MONTHS.index(value(header,(c//4)*4).strip())+1
            kind = 'service' if c%4==0 else 'rehearsal'
            expected_weekday = 6 if kind=='service' else 3
            starts = [r for r in range(header+2,footer) if re.fullmatch(r'\d{1,2}', value(r,c).strip())]
            for idx,start in enumerate(starts):
                end = starts[idx+1] if idx+1<len(starts) else footer
                date = dt.date(year,month,int(value(start,c).strip()))
                mid = ident(f'{sid}:{cell(start,c)}')
                source_rows, items, notes = [], [], []
                local_warnings = []
                if date.weekday()!=expected_weekday:
                    local_warnings.append('Число в исходнике не совпадает с днём недели колонки; сохранено исходное число.')
                    warnings.append({'date':date.isoformat(),'sheet':label,'cell':cell(start,c),'reason':local_warnings[-1]})
                covered.add((sid,start,c))
                for r in range(start,end):
                    for col in (c,c+1):
                        raw = value(r,col)
                        if not raw.strip() or (r==start and col==c): continue
                        key = (sid,r,col)
                        assert key not in covered, key
                        covered.add(key)
                        source_rows.append({'cell':cell(r,col),'text':raw})
                        clean = raw.strip().strip('"').strip()
                        match = re.search(r'\(\s*([^().]*)\s*\)?\.?\s*$',clean)
                        conductor = match[1].strip() if match and match[1].strip() in conductors else ''
                        title = clean[:match.start()].strip() if conductor else clean
                        if not title or NOTE.search(clean):
                            notes.append(raw.strip()); continue
                        items.append({'id':ident(f'{sid}:{cell(r,col)}'), 'title':title,
                                      'rehearsedBy':conductor if kind=='rehearsal' else '',
                                      'conductedBy':conductor if kind=='service' else ''})
                text = '\n'.join(notes)
                # A partial morning/evening absence never cancels the other repertoire.
                no = bool(re.search(r'спевки не было|утром и вечером хор не пел|отменили',text,re.I))
                meetings.append({'id':mid,'date':date.isoformat(),'kind':kind,'label':'',
                    'participation':'yes' if items else 'no' if no else 'unknown','notes':text,'items':items,
                    'source':{'sheet':label,'sheetId':sid,'dateCell':cell(start,c),'rows':source_rows,'warnings':local_warnings}})
        missing = [(cell(r,c),value(r,c)) for r in range(header+2,footer) for c in range(len(rows[r].get('values',[]))) if value(r,c).strip() and (sid,r,c) not in covered]
        if missing: raise ValueError(f'Unassigned cells in {label}: {missing}')
    return {'format':'choir-repertoire-v1','sourceId':source['spreadsheetId'],'meetings':sorted(meetings,key=lambda m:(m['date'],m['id'])),
            'warnings':warnings,'sourceSummaries':summaries,'sourceTitle':source['properties']['title'],
            'coverage':{'bodyCells':len(covered),'dates':len(meetings),'textCells':sum(len(m['source']['rows']) for m in meetings)}}

if __name__=='__main__':
    conductors = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else []
    bundle=convert(json.load(open(sys.argv[1])), conductors)
    with os.fdopen(os.open(sys.argv[2],os.O_CREAT|os.O_TRUNC|os.O_WRONLY,0o600),'w') as f:
        json.dump(bundle,f,ensure_ascii=False,separators=(',',':'))
    print(json.dumps({'coverage':bundle['coverage'],'works':sum(len(m['items']) for m in bundle['meetings']),'notes':sum(bool(m['notes']) for m in bundle['meetings']),'warnings':bundle['warnings']},ensure_ascii=False))
