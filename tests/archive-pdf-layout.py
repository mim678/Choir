# Run after archive-pdf.test.mjs; requires PyMuPDF.
import fitz,json
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'outputs/compact-pdf-1736/pdf'
result=[]
for file in sorted(root.glob('*.pdf')):
 d=fitz.open(file);errors=[];text='';minfont=100
 for n,p in enumerate(d):
  lines=p.get_text('dict')['blocks'];text+=p.get_text()
  for b in lines:
   for l in b.get('lines',[]):
    for s in l['spans']:
     x0,y0,x1,y1=s['bbox'];minfont=min(minfont,s['size'])
     if x0<25*72/25.4-1 or x1>p.rect.width-12*72/25.4+1 or y0<0 or y1>p.rect.height-5*72/25.4:errors.append({'page':n+1,'bbox':s['bbox'],'text':s['text'][:60]})
  assert f'{n+1} / {len(d)}' in p.get_text(), (file,n,'footer')
  assert '01.01.2026' in p.get_text(),(file,n,'header')
 assert 'Созвучие' in text,(file,'Cyrillic missing')
 if file.name=='repertoire.pdf':
  assert 'КОНЕЦПРИМЕЧАНИЯ' in text,(file,'long note lost')
  assert not any(x in text for x in ['Собрания','Квартальная таблица','Сформировано:','ревизия','В каждой ячейке']), (file,'unwanted text')
 result.append({'file':file.name,'pages':len(d),'size':[round(d[0].rect.width,2),round(d[0].rect.height,2)],'min_font':minfont,'errors':errors[:20],'error_count':len(errors)})
 for index in [0,len(d)//2,len(d)-1]:
  if file.name in ['attendance-70-31.pdf','repertoire.pdf','singing.pdf']:
   d[index].get_pixmap(matrix=fitz.Matrix(1.4,1.4)).save(root.parent/(file.stem+'-'+str(index+1)+'.png'))
print(json.dumps(result,ensure_ascii=False,indent=2));(root.parent/'pdf-geometry.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
assert not any(x['error_count'] for x in result),'PDF geometry failures'
