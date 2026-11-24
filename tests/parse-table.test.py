import importlib.util
import io
import unittest
import zipfile
import openpyxl
from pathlib import Path
spec=importlib.util.spec_from_file_location('parse_table',Path(__file__).parents[1]/'standalone/parse-table.py')
parser=importlib.util.module_from_spec(spec);spec.loader.exec_module(parser)
class ParserTests(unittest.TestCase):
 def test_csv_encodings_blanks_and_delimiters(self):
  for encoding in ['utf-8-sig','cp1251']:
   p=parser.parse('Имя;01.01.2025;02.01.2025\nАнна;+;\n'.encode(encoding),'.csv')
   self.assertEqual(p['cellCount'],5);self.assertEqual(p['sheets'][0]['cells'][-1]['cell'],'B2')
 def test_colored_blank_preserves_evidence_without_inventing_mark(self):
  w=openpyxl.Workbook();w.active['B2'].fill=openpyxl.styles.PatternFill('solid',fgColor='FF00FF00');b=io.BytesIO();w.save(b)
  p=parser.parse(b.getvalue(),'.xlsx');self.assertEqual(p['sheets'][0]['cells'],[{'cell':'B2','value':'','fill':'rgb:FF00FF00'}])
 def test_tsv(self):
  p=parser.parse('Имя\tДата\nАнна\t2025-01-01'.encode(),'.tsv');self.assertEqual(p['cellCount'],4)
 def test_xlsx_sheets_hidden_dates_and_formulas(self):
  import datetime
  w=openpyxl.Workbook();w.active.title='История';w.active['A1']=datetime.datetime(2025,1,1);w.active['B2']='=TODAY()';w.create_sheet('Скрытый').sheet_state='hidden';w['Скрытый']['C3']='Сохранить';b=io.BytesIO();w.save(b)
  p=parser.parse(b.getvalue(),'.xlsx');self.assertEqual(len(p['sheets']),2);self.assertTrue(p['sheets'][1]['hidden']);self.assertTrue(p['sheets'][0]['cells'][1]['formula']);self.assertEqual(p['sheets'][0]['cells'][0]['value'],'2025-01-01T00:00:00')
 def test_empty_binary_and_cells_limit(self):
  for data in [b'',b'\x00\x01']:
   with self.assertRaises(ValueError):parser.parse(data,'.csv')
  with self.assertRaises(ValueError):parser.parse(('a,b,c\n'*7000).encode(),'.csv')
 def test_external_link_macro_and_zip_bomb(self):
  for name in ['xl/externalLinks/externalLink1.xml','xl/vbaProject.bin']:
   b=io.BytesIO()
   with zipfile.ZipFile(b,'w') as z:z.writestr(name,'test')
   with self.assertRaises(ValueError):parser.parse(b.getvalue(),'.xlsx')
if __name__=='__main__':unittest.main()
