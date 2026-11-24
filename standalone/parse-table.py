"""Untrusted spreadsheets: bounded parsing only, no formulas, macros or external links executed."""
import csv
import datetime
import io
import json
import resource
import sys
import zipfile

resource.setrlimit(resource.RLIMIT_AS, (384 * 1024 * 1024,) * 2)
resource.setrlimit(resource.RLIMIT_CPU, (20, 20))
MAX_CELLS = 20000
MAX_TEXT = 300000


def parse(data, extension):
    sheets, count = [], 0
    def cell(address, value, formula=False, fill=None):
        nonlocal count
        if (value is None or value == '') and not fill:
            return None
        if value is None:
            value = ''
        if isinstance(value, (datetime.datetime, datetime.date)):
            value = value.isoformat()
        if not isinstance(value, (str, int, float, bool)):
            value = str(value)
        if len(str(value)) > 8000:
            raise ValueError('В ячейке больше 8000 символов. Сократите текст и загрузите файл снова.')
        count += 1
        if count > MAX_CELLS:
            raise ValueError('В файле больше 20 000 заполненных ячеек. Разделите таблицу на несколько запросов.')
        return {'cell': address, 'value': value, **({'formula': True} if formula else {}), **({'fill': fill} if fill else {})}
    if extension == '.xlsx':
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            if len(entries) > 3000 or sum(x.file_size for x in entries) > 50 * 1024 * 1024:
                raise ValueError('Распакованная таблица слишком большая. Сохраните нужные листы отдельным файлом.')
            if any(x.flag_bits & 1 or 'vbaproject' in x.filename.lower() for x in entries):
                raise ValueError('Файлы с шифрованием или макросами не поддерживаются.')
            if any(x.filename.startswith('xl/externalLinks/') for x in entries):
                raise ValueError('Таблица содержит внешние связи. В копии файла замените их значениями.')
        import openpyxl
        book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=False, keep_links=False)
        try:
            if len(book.worksheets) > 30:
                raise ValueError('Не более 30 листов в одном файле.')
            for index, sheet in enumerate(book.worksheets):
                cells = []
                # Ignore bogus Excel dimensions but bound both width and scanned rows.
                sheet.reset_dimensions()
                for row_number, row in enumerate(sheet.iter_rows(), 1):
                    if row_number > 10000 or len(row) > 1000:
                        raise ValueError('Таблица выходит за пределы 10 000 строк или 1000 столбцов. Удалите лишнее оформление в копии файла.')
                    for c in row:
                        fill = None
                        if getattr(c, 'has_style', False) and c.fill.patternType == 'solid':
                            color = c.fill.fgColor
                            candidate = f'{color.type}:{color.value}'
                            if candidate not in ['rgb:00000000', 'rgb:00FFFFFF', 'rgb:FFFFFFFF', 'indexed:64']:
                                fill = candidate
                        if c.value is None and not fill:
                            continue
                        parsed = cell(c.coordinate, c.value, c.data_type == 'f', fill)
                        if parsed:
                            cells.append(parsed)
                sheets.append({'index': index, 'name': sheet.title, 'hidden': sheet.sheet_state != 'visible', 'cells': cells})
        finally:
            book.close()
    else:
        from openpyxl.utils import get_column_letter
        try:
            raw = data.decode('utf-8-sig')
        except UnicodeDecodeError:
            raw = data.decode('cp1251')
        if '\x00' in raw:
            raise ValueError('Нужен текстовый CSV/TSV в UTF-8 или Windows-1251.')
        if extension == '.tsv':
            delimiter = '\t'
        else:
            try:
                delimiter = csv.Sniffer().sniff(raw[:10000], delimiters=',;\t').delimiter
            except csv.Error:
                delimiter = ';' if ';' in raw else ','
        cells = []
        csv.field_size_limit(10000)
        for row_number, row in enumerate(csv.reader(io.StringIO(raw), delimiter=delimiter), 1):
            if row_number > 10000 or len(row) > 1000:
                raise ValueError('Не более 10 000 строк и 1000 столбцов в файле.')
            for col, value in enumerate(row, 1):
                parsed = cell(f'{get_column_letter(col)}{row_number}', value, value.startswith('='))
                if parsed:
                    cells.append(parsed)
        sheets.append({'index': 0, 'name': 'Таблица', 'hidden': False, 'cells': cells})
    if not count:
        raise ValueError('В файле нет заполненных ячеек.')
    result = {'sheets': sheets, 'cellCount': count}
    if len(json.dumps(result, ensure_ascii=False)) > MAX_TEXT:
        raise ValueError('В таблице слишком много текста. Разделите её на несколько запросов.')
    return result

if __name__ == '__main__':
    try:
        data = sys.stdin.buffer.read(10 * 1024 * 1024 + 1)
        if len(data) > 10 * 1024 * 1024:
            raise ValueError('Файл должен быть не больше 10 МБ.')
        print(json.dumps(parse(data, sys.argv[1]), ensure_ascii=False, allow_nan=False))
    except ValueError as exc:
        print(json.dumps({'error': str(exc)}, ensure_ascii=False))
        sys.exit(1)
    except Exception:
        print(json.dumps({'error': 'Не удалось прочитать таблицу. Откройте её в Excel или Google Таблицах и сохраните копию в XLSX без пароля.'}, ensure_ascii=False))
        sys.exit(1)
