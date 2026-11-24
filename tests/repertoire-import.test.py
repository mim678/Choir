import importlib.util
import unittest
spec=importlib.util.spec_from_file_location('converter','scripts/import-repertoire.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
def row(values):
 return {'values':[{'formattedValue':v} for v in values]}
def snapshot(extra=None):
 return {'spreadsheetId':'fixture','properties':{'title':'Репертуар'},'sheets':[{'properties':{'sheetId':1,'title':'2026 Янв,Фев,Март'},'data':[{'rowData':[
 row(['Январь','','','','Февраль','','','','Март']),row(['Воскресенье','','Четверг','','Воскресенье','','Четверг','','Воскресенье','','Четверг']),
 row(['4','Песня (Дирижёр Второй)','1','спевки не было','1','Песня (Дирижёр Первый)']),
 row(['Вторая (Дирижёр Третий)','','','','(играл оркестр)']),
 row(extra or []),row(['И','2','В','1'])]}]}]}
class ImportTest(unittest.TestCase):
 def test_roles_notes_blank_cells_and_exact_coverage(self):
  data=module.convert(snapshot(), ['Дирижёр Первый', 'Дирижёр Второй']);self.assertEqual(data['coverage'],{'dates':3,'textCells':5,'bodyCells':8})
  dates={m['date']:m for m in data['meetings']};self.assertEqual(dates['2026-01-04']['items'][0]['conductedBy'],'Дирижёр Второй');self.assertEqual(dates['2026-01-01']['participation'],'no');self.assertEqual(dates['2026-02-01']['notes'],'(играл оркестр)')
 def test_unassigned_cell_stops_import(self):
  with self.assertRaisesRegex(ValueError,'Unassigned'):module.convert(snapshot(['','','','','','','lost']))
 def test_date_header_mismatch_is_preserved(self):
  s=snapshot();s['sheets'][0]['data'][0]['rowData'][2]['values'][2]['formattedValue']='2'
  data=module.convert(s);m=next(m for m in data['meetings'] if m['kind']=='rehearsal');self.assertEqual(m['date'],'2026-01-02');self.assertEqual(len(m['source']['warnings']),1)
if __name__=='__main__':unittest.main()
