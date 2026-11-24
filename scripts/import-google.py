#!/usr/bin/env python3
"""Convert a read-only Sheets includeGridData snapshot to a reviewed import bundle.
Usage: python scripts/import-google.py /secure/snapshot.json /secure/import.json
No network access, no writes to the source spreadsheet, no fuzzy identity matching.
"""
import collections, datetime as dt, hashlib, json, os, sys
source=json.load(open(sys.argv[1])); members={}; events={}; marks={}; totals={}; warnings=[]
def value(row,c):
 cells=row.get('values',[])
 return cells[c].get('formattedValue','').strip() if c<len(cells) else ''
def ident(prefix,s): return prefix+hashlib.sha256(s.encode()).hexdigest()[:24]
for sheet in source['sheets']:
 year=sheet['properties']['title'].strip()
 if not year.isdigit(): continue
 rows=sheet['data'][0]['rowData'];end=next(i for i,r in enumerate(rows) if value(r,0).startswith('Кол-во пришедших'))
 stop=next(i for i,c in enumerate(rows[1]['values']) if c.get('formattedValue')=='Процент')
 counts=collections.Counter();seen=set()
 for r,row in enumerate(rows[3:end],4):
  name=value(row,0)
  if not name: continue
  if name in seen: raise ValueError(f'Duplicate name in {year}, row {r}: manual mapping required')
  seen.add(name)
  mid=ident('m-',name)
  if mid not in members:members[mid]={'id':mid,'name':name,'voice':'','history':[]}
 for c in range(1,stop):
  cell=rows[1]['values'][c];number=cell.get('effectiveValue',{}).get('numberValue')
  if number is None: warnings.append(f'{year}: столбец {c+1}: дата не распознана');continue
  date=(dt.date(1899,12,30)+dt.timedelta(days=int(number))).isoformat();eid=ident('e-',date);known={};cancel=False
  for r,row in enumerate(rows[3:end],4):
   name=value(row,0);v=value(row,c)
   if not name:continue
   if v in ('✓','—','О'):
    mid=ident('m-',name);known[mid]=['absent' if v=='—' else 'present',v=='О',None];counts[v]+=1
    history=members[mid]['history']
    if not history or date<history[0]['from']:members[mid]['history']=[{'from':date,'status':'active','level':'main','scope':'all','reason':'Начало известных отметок из таблицы; дату вступления нужно проверить'}]
   elif 'спевки не было' in v.lower(): cancel=True
   elif v: warnings.append(f'{year}: строка {r}, столбец {c+1}: неизвестное значение «{v}», отметка не перенесена')
  if known or cancel:
   if eid in events: raise ValueError(f'Duplicate event date {date}: manual mapping required')
   events[eid]={'id':eid,'date':date,'time':'19:00','kind':'rehearsal','title':'Спевка (история)','source':'import','status':'held' if known else 'cancelled','reason':'В исходной таблице: «спевки не было»; причина не указана' if cancel and not known else ''}
   marks[eid]=known
  else:counts['empty_dates']+=1
 totals[year]=dict(counts)
for m in members.values():
 if not m['history']:m['history']=[{'from':dt.date.today().isoformat(),'status':'paused','level':'main','scope':'all','reason':'Нет отметок в исходной таблице; статус требует проверки'}];warnings.append('Есть участники без отметок: временно исключены из ожидаемого состава до проверки')
warnings[:0]=['Время исторических спевок условное (19:00): исходник содержит только даты.','Паузы, уходы и вступления нельзя восстановить по пустым клеткам. Проверьте состав после импорта.','Полностью пустые даты не импортированы как проведённые. Проценты считаются по известным отметкам.','Причины старых отмен неизвестны: сохранено «спевки не было».','Участники сопоставлены только по точному имени. Переименования требуют проверки.']
out={'format':'choir-import-v1','members':list(members.values()),'events':sorted(events.values(),key=lambda e:e['date']),'marks':marks,'warnings':warnings,'source_totals':totals}
fd=os.open(sys.argv[2],os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
with os.fdopen(fd,'w') as f:json.dump(out,f,ensure_ascii=False)
print(json.dumps({'members':len(members),'events':len(events),'totals':totals,'warnings':len(warnings)},ensure_ascii=False))
