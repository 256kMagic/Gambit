"""One-shot local document preview. Only text is returned, never files or media."""
import io
import json
import logging
import os
import posixpath
import re
import stat
import sys
import warnings
import zipfile
from xml.etree import ElementTree
from xml.parsers import expat
from pathlib import Path
from urllib.parse import unquote, urlsplit

MIB = 1024 * 1024
MAX_CHARS = 120_000
PAGES, SHEETS, ROWS, COLS = 80, 24, 500, 64
BAD = "This file is damaged or its contents do not match its extension."
LIMIT = "This document exceeds the safe preview limits. Save a smaller copy."
LOCKED = "This document is encrypted. Save an unlocked copy to preview it."
LEGACY = "This binary Office version is unsupported. Export to DOCX, XLSX, PPTX or PDF."
ODF = dict(odt="text", ods="spreadsheet", odp="presentation",
           ott="text-template", ots="spreadsheet-template", otp="presentation-template")
OFFICE = {
    "docx": "wordprocessingml.document", "docm": "word.document.macroEnabled",
    "dotx": "wordprocessingml.template", "dotm": "word.template.macroEnabledTemplate",
    "pptx": "presentationml.presentation", "pptm": "powerpoint.presentation.macroEnabled",
    "ppsx": "presentationml.slideshow", "ppsm": "powerpoint.slideshow.macroEnabled",
    "potx": "presentationml.template", "potm": "powerpoint.template.macroEnabled",
    "xlsx": "spreadsheetml.sheet", "xlsm": "excel.sheet.macroEnabled",
    "xltx": "spreadsheetml.template", "xltm": "excel.template.macroEnabled",
}
OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"


class Refused(Exception):
    pass


class Enough(Exception):
    pass


def check(ok, message=BAD):
    if not ok:
        raise Refused(message)


def clean(value):
    return re.sub(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]", "", value)


class Preview:
    def __init__(self, ext):
        self.ext, self.detail = ext, "Document text"
        self.parts, self.used, self.truncated = [], 0, False
        self.has_text = False

    def add(self, value, *, header=False):
        value = clean(value).strip()
        if not value:
            return
        self.has_text |= not header
        if header:
            value = ("\n" if self.used else "") + "[" + " ".join(value.split())[:140] + "]"
        line = value + "\n"
        self.parts.append(line[:MAX_CHARS - self.used])
        self.used += len(line)
        if self.used > MAX_CHARS:
            self.truncated = True
            raise Enough

    def section(self, name):
        self.add(name, header=True)

    def result(self):
        check(self.has_text, "No readable text was found. Scans and images need OCR first.")
        return dict(format=self.ext, text="".join(self.parts).strip(),
                    detail=self.detail + (". Preview truncated at a safety limit." if self.truncated else "."),
                    truncated=self.truncated)


def local(name):
    return name.rsplit("}", 1)[-1]


def attr(node, key, default=""):
    return next((v for k, v in node.attrib.items() if local(k) == key), default)


def internal(base, ref):
    target = urlsplit(ref)
    check(not target.scheme and not target.netloc and not target.query)
    path = unquote(target.path)
    check(path and "\\" not in path and ":" not in path and "\x00" not in path)
    name = posixpath.normpath(posixpath.join(posixpath.dirname(base), path)).lstrip("/")
    check(name and name != ".." and not name.startswith("../"))
    return name


class Package:
    """No extraction. Read only known parts. Bound metadata, inflation and XML nodes."""
    def __init__(self, archive):
        self.archive = archive
        self.remaining, self.nodes = 48 * MIB, 450_000
        seen, total = set(), 0
        for info in archive.infolist():
            name = info.filename
            check(not info.flag_bits & 1, LOCKED)
            check(name == info.orig_filename and name.casefold() not in seen and
                  not name.startswith("/") and "\\" not in name and ":" not in name and
                  ".." not in name.split("/") and not stat.S_ISLNK(info.external_attr >> 16))
            seen.add(name.casefold())
            total += info.file_size
            check(len(seen) <= 5000 and total <= 128 * MIB and
                  info.file_size <= max(MIB, 500 * info.compress_size), LIMIT)

    def read(self, name):
        info = self.archive.getinfo(name)
        check(info.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED))
        check(info.file_size <= min(self.remaining, 12 * MIB), LIMIT)
        self.remaining -= info.file_size
        return self.archive.read(info)

    def xml(self, name, expected=None):
        data = self.read(name)
        builder = ElementTree.TreeBuilder()
        depth = 0

        def qualified(tag):
            return "{" + tag if "}" in tag else tag

        def start(tag, attrs):
            nonlocal depth
            depth += 1
            self.nodes -= 1
            check(self.nodes >= 0 and depth <= 120 and len(attrs) <= 256, LIMIT)
            builder.start(qualified(tag), {qualified(k): v for k, v in attrs.items()})

        def end(tag):
            nonlocal depth
            builder.end(qualified(tag))
            depth -= 1

        parser = expat.ParserCreate(namespace_separator="}")
        parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
        parser.StartDoctypeDeclHandler = lambda tag, _, __, subset: check(
            expected == "html" and tag == "html" and not subset)
        parser.EntityDeclHandler = lambda *_: check(False)
        parser.ExternalEntityRefHandler = lambda *_: check(False)
        parser.StartElementHandler = start
        parser.EndElementHandler = end
        parser.CharacterDataHandler = builder.data
        parser.Parse(data, True)
        root = builder.close()
        check(not expected or local(root.tag) == expected)
        return root

    def links(self, main, kind):
        folder, name = posixpath.split(main)
        root = self.xml(folder + "/_rels/" + name + ".rels", "Relationships")
        return {item.get("Id"): internal(main, item.get("Target")) for item in root
                if item.get("TargetMode", "Internal") == "Internal"
                and item.get("Type", "").endswith("/" + kind)}


def paragraphs(root, out):
    # Only text runs, never field instructions, deleted text or embedded objects.
    def runs(item):
        if local(item.tag) not in {"del", "instrText", "object"}:
            yield item
            for child in item:
                yield from runs(child)

    for para in root.iterfind(".//{*}p"):
        parts = []
        for item in runs(para):
            tag = local(item.tag)
            if tag == "t" and item.text:
                parts.append(item.text)
            elif tag in {"tab", "br", "cr"}:
                parts.append("\t" if tag == "tab" else "\n")
        out.add("".join(parts))


def rich_string(item):
    return "".join(n.text or "" for n in item.iterfind(".//{*}t"))


def spreadsheet(pkg, main, book, out):
    out.detail = "Visible sheets and rows, stored values only. Formulas are never evaluated"
    links = pkg.links(main, "worksheet")
    strings = []
    if "xl/sharedStrings.xml" in pkg.archive.NameToInfo:
        root = pkg.xml("xl/sharedStrings.xml", "sst")
        strings = [rich_string(s) for s in root.findall("{*}si")]
    for index, sheet in enumerate(book.iterfind(".//{*}sheet"), 1):
        if index > SHEETS:
            out.truncated = True
            break
        if sheet.get("state", "visible") != "visible":
            continue
        out.section(f"Sheet {index} · {sheet.get('name', '')}")
        page = pkg.xml(links[attr(sheet, "id")], "worksheet")
        for number, row in enumerate(page.iterfind(".//{*}row"), 1):
            if number > ROWS:
                out.truncated = True
                break
            if row.get("hidden") in {"1", "true"}:
                continue
            values = []
            for col, c in enumerate(row.iterfind("{*}c"), 1):
                if col > COLS:
                    out.truncated = True
                    break
                kind = c.get("t", "n")
                value = c.findtext("{*}v") or ""
                if kind == "s":
                    check(value.isdecimal() and int(value) < len(strings))
                    value = strings[int(value)]
                elif kind == "inlineStr":
                    value = rich_string(c)
                elif kind == "b" and value:
                    value = "TRUE" if value == "1" else "FALSE"
                if not value and c.find("{*}f") is not None:
                    value = "(formula without saved result)"
                if value:
                    ref = c.get("r", f"#{col}")
                    if len(value) > 4096:
                        value, out.truncated = value[:4096], True
                    values.append(ref[:16] + ": " + value)
            if values:
                out.add("Row " + row.get("r", str(number))[:10] + " | " + " | ".join(values))


def office(pkg, out, family_hint=False):
    ext = out.ext
    main, root = {"d": ("word/document.xml", "document"), "p": ("ppt/presentation.xml", "presentation"),
                  "x": ("xl/workbook.xml", "workbook")}[ext[0]]
    kinds = pkg.xml("[Content_Types].xml", "Types")
    types = [node.get("ContentType") for node in kinds if node.get("PartName") == "/" + main]
    for candidate, kind in OFFICE.items():
        if candidate != ext and not (family_hint and candidate[0] == ext[0]):
            continue
        prefix = "ms-" if candidate.endswith("m") else "openxmlformats-officedocument."
        if types == ["application/vnd." + prefix + kind + ".main+xml"]:
            out.ext = ext = candidate
            break
    else:
        raise Refused(BAD)
    doc = pkg.xml(main, root)
    if root == "document":
        out.detail = "Main document text, excluding headers, footers and media"
        out.section("Document")
        paragraphs(doc.find("{*}body"), out)
    elif root == "workbook":
        spreadsheet(pkg, main, doc, out)
    else:
        out.detail = "Slide text in presentation order, excluding speaker notes"
        links = pkg.links(main, "slide")
        for i, slide in enumerate(doc.iterfind(".//{*}sldId"), 1):
            if i > PAGES:
                out.truncated = True
                break
            key = next(v for k, v in slide.attrib.items() if k.endswith("}id"))
            page = pkg.xml(links[key], "sld")
            if page.get("show", "1") not in ("0", "false"):
                out.section(f"Slide {i}")
                paragraphs(page, out)
    if ext.endswith("m"):
        out.detail += ". Macros ignored"

def visible(node):
    """Collect visible text in reading order. Never load images, links or scripts."""
    parts = []

    def visit(item):
        tag = local(item.tag).lower()
        if tag in {"script", "style", "head", "iframe", "object", "embed", "binary-data",
                   "annotation", "tracked-changes", "svg", "noscript", "template", "form"}:
            return
        if "hidden" in item.attrib or item.get("aria-hidden") == "true":
            return
        if tag in {"br", "line-break"}:
            parts.append("\n")
        if tag in {"s", "tab"} and item.tag.startswith("{urn:oasis:"):
            parts.append(" ")
        if item.text:
            parts.append(item.text)
        for child in item:
            visit(child)
            if child.tail:
                parts.append(child.tail)
        if tag in {"p", "h", "div", "li", "tr", "td", "h1", "h2", "h3", "h4", "h5", "h6"}:
            parts.append("\n")

    visit(node)
    return "\n".join(line.strip() for line in "".join(parts).splitlines() if line.strip())


def opendocument(pkg, out, family_hint=False):
    kind = ODF[out.ext]
    mime = pkg.read("mimetype")
    if family_hint and mime == ("application/vnd.oasis.opendocument." + kind + "-template").encode():
        kind += "-template"
        out.ext = next(key for key, value in ODF.items() if value == kind)
    check(mime == ("application/vnd.oasis.opendocument." + kind).encode())
    if "META-INF/manifest.xml" in pkg.archive.NameToInfo:
        check(pkg.xml("META-INF/manifest.xml", "manifest").find(".//{*}encryption-data") is None, LOCKED)
    root = pkg.xml("content.xml", "document-content")
    body = root.find("{*}body/{*}" + kind.split("-")[0])
    check(body is not None)
    if kind.startswith("text"):
        out.section("Document")
        out.add(visible(body))
    elif kind.startswith("presentation"):
        out.detail = "Slide text"
        for index, slide in enumerate(body.iterfind("{*}page"), 1):
            if index > PAGES:
                out.truncated = True
                break
            out.section(f"Slide {index}")
            out.add(visible(slide))
    else:
        out.detail = "Stored cell values. Repeated rows and cells appear once. Formulas are never evaluated"
        for index, sheet in enumerate(body.iterfind("{*}table"), 1):
            if index > SHEETS:
                out.truncated = True
                break
            if attr(sheet, "display") == "false":
                continue
            out.section(f"Sheet {index} · {attr(sheet, 'name')}")
            for number, row in enumerate(sheet.iterfind(".//{*}table-row"), 1):
                if number > ROWS:
                    out.truncated = True
                    break
                if attr(row, "visibility") in {"collapse", "filter"}:
                    continue
                values = []
                for col, cell in enumerate(row.iterfind("{*}table-cell"), 1):
                    if col > COLS:
                        out.truncated = True
                        break
                    value = visible(cell) or attr(cell, "value") or attr(cell, "string-value")
                    values.append(value)
                if any(values):
                    out.add(f"Row {number} | " + " | ".join(values))


def epub(pkg, out):
    check(pkg.read("mimetype") == b"application/epub+zip")
    check("META-INF/encryption.xml" not in pkg.archive.NameToInfo, LOCKED)
    container = pkg.xml("META-INF/container.xml", "container")
    name = internal("", container.find(".//{*}rootfile").get("full-path"))
    book = pkg.xml(name, "package")
    pages = {i.get("id"): i.get("href") for i in book.iterfind(".//{*}item")
             if i.get("media-type") == "application/xhtml+xml"}
    out.detail = "Book text in reading order, excluding media"
    for index, item in enumerate(book.iterfind(".//{*}itemref"), 1):
        if index > PAGES:
            out.truncated = True
            break
        if item.get("idref") not in pages:
            out.truncated = True
            continue
        page = pkg.xml(internal(name, pages[item.get("idref")]), "html")
        out.section(f"Chapter {index}")
        out.add(visible(page.find("{*}body")))


def pdf(data, out):
    check(re.match(rb"%PDF-[12]\.\d", data) and b"%%EOF" in data[-4096:])
    import pypdf.filters
    # Disable external decoder helpers. Restrict both individual filters and
    # aggregate decoded data cached by the reader across pages and font maps.
    original = pypdf.filters.decode_stream_data
    remaining = 48 * MIB

    def bounded(stream):
        nonlocal remaining
        decoded = original(stream)
        remaining -= len(decoded)
        check(remaining >= 0, LIMIT)
        return decoded

    pypdf.filters.decode_stream_data = bounded
    try:
        with pypdf.apply_configuration(
                jbig2dec_binary=None, stream_filters_maximum_length=4,
                maximum_declared_stream_length=32 * MIB, array_based_stream_maximum_output_length=8 * MIB,
                zlib_maximum_output_length=8 * MIB, zlib_maximum_recovery_input_length=32768,
                brotli_maximum_output_length=8 * MIB, lzw_maximum_output_length=8 * MIB,
                run_length_maximum_output_length=8 * MIB, stream_decoding_work_maximum_length=32 * MIB,
                page_tree_maximum_page_entries=5000, xform_maximum_invocations_per_extraction=150):
            doc = pypdf.PdfReader(io.BytesIO(data))
            check(not doc.is_encrypted, LOCKED)
            count = len(doc.pages)
            out.detail = f"Text layer from {count} PDF page{'s' if count != 1 else ''}, without OCR"
            out.truncated = count > PAGES
            for i in range(min(count, PAGES)):
                out.section(f"Page {i + 1}")
                value = doc.pages[i].extract_text() or ""
                check(remaining >= 0, LIMIT)
                if not value.strip():
                    out.section("No text layer on this page")
                else:
                    out.add(value)
    finally:
        pypdf.filters.decode_stream_data = original


RTF_TOKEN = re.compile(rb"\\(?:([A-Za-z]{1,40})(-?\d{1,9})? ?|'([a-fA-F0-9]{2})|(.))|([{}])|([^\\{}\r\n]+)|[\r\n]", re.S)
SKIP = set("fonttbl colortbl stylesheet info generator pict object objdata fldinst filetbl header footer "
           "datastore xmlopen xmlclose listtable listoverridetable pntext nonshppict shppict "
           "themedata colorschememapping annotation footnote latentstyles flddata".split())
SPECIAL = {"par": "\n", "line": "\n", "tab": "\t", "cell": "\t", "row": "\n",
           "emdash": "—", "endash": "–", "bullet": "•", "lquote": "‘", "rquote": "’",
           "ldblquote": "“", "rdblquote": "”", "~": " ", "_": "-", "{": "{", "}": "}", "\\": "\\"}


def rtf(data, out):
    check(re.match(rb"\{\\rtf1(?!\d)", data))
    check(len(data) <= 8 * MIB, LIMIT)
    out.detail = "Rich text without embedded objects or formatting"
    out.section("Document")
    stack, hidden, uc, encoding = [], False, 1, "cp1252"
    offset = fallback = size = 0
    pieces = []
    for _ in range(400_000):
        if offset == len(data):
            break
        m = RTF_TOKEN.match(data, offset)
        check(m)
        offset = m.end()
        word, num, hexval, symbol, brace, raw = m.groups()
        if brace:
            fallback = 0
            if brace == b"{":
                check(len(stack) < 128, LIMIT)
                stack.append((hidden, uc, encoding))
            else:
                check(stack)
                hidden, uc, encoding = stack.pop()
                if not stack:
                    check(not data[offset:].strip())
                    break
            continue
        key = (word or symbol or b"").decode("latin1")
        if key == "bin":
            length = int(num)
            check(0 <= length <= len(data) - offset)
            offset += length
            continue
        if hidden:
            continue
        if key in SKIP or key == "*" or (key == "v" and num != b"0"):
            hidden = True
            continue
        if key == "uc":
            uc = int(num)
            check(0 <= uc <= 16)
            continue
        if key == "ansicpg":
            check(int(num) in range(1250, 1259), "This RTF encoding is unsupported. Save as DOCX.")
            encoding = "cp" + str(int(num))
            continue
        if key == "u":
            value = chr(int(num) & 0xffff)
            fallback = uc
        else:
            if hexval:
                raw = bytes.fromhex(hexval.decode())
            if raw:
                check(b"\0" not in raw)
                value = raw.decode(encoding, "replace")
            else:
                value = SPECIAL.get(key, "")
            if fallback:
                skip = min(fallback, len(value))
                fallback -= skip
                value = value[skip:]
        if value:
            pieces.append(value)
            size += len(value)
            if size > MAX_CHARS:
                out.truncated = True
                break
    else:
        raise Refused(LIMIT)
    check(not stack or out.truncated)
    text = "".join(pieces).encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")
    out.add(text)

def extract(path, detected=None):
    raw = os.fspath(path)
    check(raw and not raw.startswith(("\\\\", "//")) and ":" not in os.path.splitdrive(raw)[1],
          "Choose a local file.")
    path = Path(os.path.abspath(raw))
    # The host can identify a container by bytes, even for a renamed file.
    # Its hint only selects a parser. That parser must still verify the format.
    ext = detected.lower() if detected else path.suffix.lower()[1:]
    if ext in ("xlsb", "pps", "dot", "pot", "xlt"):
        raise Refused(LEGACY)
    check(ext in OFFICE or ext in ODF or ext in ("doc", "xls", "ppt", "ole", "pdf", "epub", "rtf"),
          "Unsupported document format.")
    for part in (*reversed(path.parents), path):
        info = part.lstat()
        check(not stat.S_ISLNK(info.st_mode) and not getattr(info, "st_file_attributes", 0) & 1024,
              "Choose a local file without linked folders.")
    check(stat.S_ISREG(info.st_mode))
    check(info.st_size <= 32 * MIB, LIMIT)
    with path.open("rb") as source:
        data = source.read(32 * MIB + 1)
    check(len(data) == info.st_size)
    out = Preview(ext)
    try:
        if ext in ("doc", "xls", "ppt", "ole"):
            from legacy_office import read_legacy
            check(data.startswith(OLE))
            read_legacy(data, ext, out, check, LOCKED, LEGACY, LIMIT)
        elif ext == "rtf":
            rtf(data, out)
        elif ext == "pdf":
            pdf(data, out)
        else:
            if data.startswith(OLE):
                raise Refused(LOCKED if "EncryptedPackage".encode("utf-16le") in data else LEGACY)
            check(data.startswith(b"PK\x03\x04"))
            check(data.count(b"PK\x01\x02") <= 5000, LIMIT)
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                pkg = Package(archive)
                if ext == "epub":
                    epub(pkg, out)
                elif ext in ODF:
                    opendocument(pkg, out, bool(detected) and ext in ("odt", "ods", "odp"))
                else:
                    office(pkg, out, bool(detected) and ext in ("docx", "pptx", "xlsx"))
    except Enough:
        pass
    return out.result()


def preview(path, detected=None):
    try:
        return extract(path, detected)
    except Refused as error:
        return {"error": str(error)}
    except ImportError:
        return {"error": "The local document reader is unavailable for this format."}
    except (MemoryError, RecursionError):
        return {"error": LIMIT}
    except Exception:
        return {"error": BAD}


def isolated(event, args):
    if event.startswith(("socket.", "subprocess.", "os.exec", "os.spawn", "os.system", "os.startfile")):
        raise PermissionError()


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    warnings.simplefilter("ignore")
    sys.addaudithook(isolated)
    result = preview(*sys.argv[1:]) if len(sys.argv) in (2, 3) else {"error": BAD}
    print(json.dumps(result, ensure_ascii=False))
