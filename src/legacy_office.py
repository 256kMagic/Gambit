"""Read-only Office 97–2003 preview. No conversion, embedded object or code paths."""
import io
import struct


def u16(buf, at):
    return struct.unpack_from("<H", buf, at)[0]


def u32(buf, at):
    return struct.unpack_from("<I", buf, at)[0]


def _word(stream, out, check, locked, unsupported, limit):
    # MS-DOC FibBase, FibRgLw97, FibRgFcLcb97 and CLX. Restrict extraction
    # to ccpText in the active story. Never sweep bytes for printable content.
    doc = stream("WordDocument")
    check(u16(doc, 0) == 0xA5EC)
    flags = u16(doc, 10)
    check(not flags & 0x8100, locked)
    check(0x00C1 <= u16(doc, 2) <= 0x0112 and u16(doc, 32) == 14 and
          u16(doc, 62) == 22 and u16(doc, 152) >= 34, unsupported)
    first, last, end = u32(doc, 24), u32(doc, 28), u32(doc, 76)
    check(426 <= first <= last <= len(doc) and end <= len(doc))
    table = stream("1Table" if flags & 0x0200 else "0Table")
    at, length = struct.unpack_from("<II", doc, 154 + 8 * 33)
    check(length and at + length <= len(table))
    clx = table[at:at + length]
    at = 0
    while clx[at] == 1:
        at += 3 + u16(clx, at + 1)
    check(clx[at] == 2)
    size = u32(clx, at + 1)
    at += 5
    check(at + size == len(clx) and size >= 16 and (size - 4) % 12 == 0)
    pieces = (size - 4) // 12
    check(pieces <= 50_000, limit)
    check(u32(clx, at) == 0 and u32(clx, at + 4 * pieces) >= end)
    offset = at + 4 * (pieces + 1)
    parts = []
    for i in range(pieces):
        start, stop = struct.unpack_from("<II", clx, at + i * 4)
        check(stop >= start)
        if start >= end:
            break
        if start >= 120_000:
            out.truncated = True
            break
        fc = u32(clx, offset + i * 8 + 2)
        check(not fc & 0x80000000)
        compressed = bool(fc & 0x40000000)
        address = fc & 0x3fffffff
        if compressed:
            check(address % 2 == 0)
            address //= 2
        width = 1 if compressed else 2
        check(first <= address and address + width * (min(stop, end) - start) <= last)
        count = min(stop, end, 120_000) - start
        value = doc[address:address + count * width]
        parts.append(value.decode("cp1252" if compressed else "utf-16-le", "replace"))
    out.truncated |= end > 120_000
    visible, fields = [], []
    for char in "".join(parts):
        if char == "\x13":
            check(len(fields) < 32, limit)
            fields.append(False)
        elif char == "\x14" and fields:
            fields[-1] = True
        elif char == "\x15" and fields:
            fields.pop()
        elif all(fields):
            visible.append({"\r": "\n", "\x07": "\t", "\v": "\n", "\f": "\n"}.get(char, char))
    out.detail = "Word main story, including stored field results. Revision visibility is unavailable"
    out.section("Document")
    out.add("".join(visible))


def _excel(stream, out, check, locked, unsupported, limit):
    import xlrd
    book = stream("Workbook")
    check(book[:2] == b"\x09\x08" and u16(book, 4) == 0x0600 and u16(book, 6) == 5,
          unsupported)
    check(len(book) <= 12 * 1024 * 1024, limit)
    out.detail = "Excel stored values. Formulas are never evaluated"
    try:
        with xlrd.open_workbook(file_contents=book, on_demand=True, ragged_rows=True,
                                logfile=io.StringIO()) as workbook:
            out.truncated = workbook.nsheets > 24
            for index in range(min(workbook.nsheets, 24)):
                sheet = workbook.sheet_by_index(index)
                if not sheet.visibility:
                    out.section(f"Sheet {index + 1} · {sheet.name}")
                    out.truncated |= sheet.nrows > 500 or sheet.ncols > 64
                    for r in range(min(sheet.nrows, 500)):
                        values = []
                        for c in range(min(sheet.row_len(r), 64)):
                            cell = sheet.cell(r, c)
                            if cell.ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK):
                                continue
                            value = cell.value
                            if cell.ctype == xlrd.XL_CELL_DATE:
                                value = xlrd.xldate_as_datetime(value, workbook.datemode).isoformat()
                            elif cell.ctype == xlrd.XL_CELL_BOOLEAN:
                                value = "TRUE" if value else "FALSE"
                            elif cell.ctype == xlrd.XL_CELL_ERROR:
                                value = xlrd.error_text_from_code.get(value, "(error)")
                            values.append(f"{xlrd.cellname(r, c)}: {value}")
                        if values:
                            out.add(f"Row {r+1} | " + " | ".join(values))
                workbook.unload_sheet(index)
    except xlrd.XLRDError as error:
        check(False, locked if "encrypt" in str(error).lower() else unsupported)


def _powerpoint(stream, out, check, locked, unsupported, limit):
    # Follow the latest MS-PPT UserEditAtom and persist directory chain.
    # Scanning every slide record would expose deleted slides and old edits.
    current = stream("Current User")
    check(u16(current, 2) == 4086)
    token = u32(current, 12)
    check(token != 0xF3D1C4DF, locked)
    check(token == 0xE391C05F, unsupported)
    doc = stream("PowerPoint Document")
    budget = 150_000

    def record(at, stop, expected=None):
        nonlocal budget
        budget -= 1
        check(budget >= 0, limit)
        bits, kind, size = struct.unpack_from("<HHI", doc, at)
        start = at + 8
        check(start + size <= stop and (expected is None or kind == expected))
        return bits, kind, start, start + size

    def children(start, stop):
        while start < stop:
            rec = record(start, stop)
            yield rec
            start = rec[3]

    edit, entries, seen = u32(current, 16), {}, set()
    while edit:
        check(edit not in seen and len(seen) < 128, limit)
        seen.add(edit)
        _, _, start, stop = record(edit, len(doc), 4085)
        check(stop - start >= 28)
        check(stop - start < 32 or u32(doc, start + 28) in (0, 0xffffffff), locked)
        if len(seen) == 1:
            document_id = u32(doc, start + 16)
        directory, edit = u32(doc, start + 12), u32(doc, start + 8)
        _, kind, pos, end = record(directory, len(doc))
        check(kind in (6001, 6002))
        while pos < end:
            packed = u32(doc, pos)
            key, count = packed & 0xfffff, packed >> 20
            pos += 4
            check(count and pos + 4 * count <= end)
            budget -= count
            check(budget >= 0, limit)
            for i in range(count):
                entries.setdefault(key + i, u32(doc, pos + 4 * i))
            pos += count * 4
    check(seen)
    _, _, start, stop = record(entries[document_id], len(doc), 1000)
    out.detail = "PowerPoint active slide text, excluding notes and embedded media"

    def emit(rec):
        _, kind, left, right = rec
        if kind in (4000, 4008):
            check(right - left <= 2 * 1024 * 1024, limit)
            value = doc[left:right].decode("utf-16-le" if kind == 4000 else "latin1")
            out.add(value.replace("\r", "\n").replace("\v", "\n"))

    def shapes(left, right, depth=0):
        check(depth <= 24, limit)
        for rec in children(left, right):
            _, kind, a, b = rec
            if kind in (1036, 0xf002, 0xf003, 0xf004):
                shapes(a, b, depth + 1)
            elif kind == 0xf00d:
                for atom in children(a, b):
                    emit(atom)

    for bits, kind, left, right in children(start, stop):
        if kind != 4080 or bits >> 4:
            continue
        slide_count = 0
        for rec in children(left, right):
            if rec[1] == 1011:
                slide_count += 1
                if slide_count > 80:
                    out.truncated = True
                    return
                check(rec[3] - rec[2] >= 4)
                slide = entries[u32(doc, rec[2])]
                _, _, a, b = record(slide, len(doc), 1006)
                out.section(f"Slide {slide_count}")
                shapes(a, b)
            elif slide_count:
                emit(rec)
        return


def read_legacy(data, ext, out, check, locked, unsupported, limit):
    import olefile
    with olefile.OleFileIO(io.BytesIO(data), raise_defects=olefile.DEFECT_INCORRECT) as file:
        check(not file.exists("EncryptedPackage") and not file.exists("EncryptionInfo"), locked)
        names = (("WordDocument", "doc"), ("Workbook", "xls"), ("PowerPoint Document", "ppt"))
        matches = [kind for name, kind in names if file.exists(name)]
        check(len(matches) == 1 and ext in ("ole", matches[0]), unsupported)
        out.ext = ext = matches[0]

        def stream(name):
            check(file.exists(name) and file.get_type(name) == olefile.STGTY_STREAM)
            size = file.get_size(name)
            check(0 < size <= len(data), limit)
            value = file.openstream(name).read()
            check(len(value) == size)
            return value

        parser = {"doc": _word, "xls": _excel, "ppt": _powerpoint}[ext]
        parser(stream, out, check, locked, unsupported, limit)
