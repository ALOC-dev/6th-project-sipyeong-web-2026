import io
import json
import sys
import zipfile

MAX_ROWS = 10000
MAX_COLUMNS = 64
MAX_PAGES = 50


def spreadsheet(data):
    from openpyxl import load_workbook

    # Validate before XML decompression; compressed input itself is limited by Node.
    with zipfile.ZipFile(data) as archive:
        entries = archive.infolist()
        if len(entries) > 2000 or sum(entry.file_size for entry in entries) > 64 * 1024 * 1024:
            raise ValueError("Spreadsheet expanded size exceeds limit")
        if any(entry.flag_bits & 1 for entry in entries):
            raise ValueError("Encrypted spreadsheet is unsupported")
    data.seek(0)
    workbook = load_workbook(data, read_only=True, data_only=True, keep_links=False)
    try:
        result = []
        total_rows = 0
        if len(workbook.sheetnames) > 32:
            raise ValueError("Too many worksheets")
        for sheet in workbook:
            sheet.reset_dimensions()
            rows = []
            for row in sheet.iter_rows(max_col=MAX_COLUMNS, values_only=True):
                total_rows += 1
                if total_rows > MAX_ROWS:
                    raise ValueError("Too many spreadsheet rows")
                rows.append(list(row))
            result.append({"name": sheet.title, "rows": rows})
        return result
    finally:
        workbook.close()


def pdf(data):
    import pdfplumber

    with pdfplumber.open(data) as document:
        if len(document.pages) > MAX_PAGES:
            raise ValueError("Too many PDF pages")
        result = []
        for page in document.pages:
            tables = page.extract_tables() or [[]]
            for index, table in enumerate(tables):
                result.append({"name": str(page.page_number), "rows": table,
                               "text": page.extract_text() or "" if index == 0 else ""})
        return result


if __name__ == "__main__":
    try:
        extract = {"xlsx": spreadsheet, "pdf": pdf}[sys.argv[1]]
        result = extract(io.BytesIO(sys.stdin.buffer.read()))
        sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False, default=str).encode("utf-8"))
    except ImportError:
        sys.exit(3)
    except Exception:
        sys.exit(2)
