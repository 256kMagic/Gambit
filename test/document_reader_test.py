"""Local fixture-only checks, including real OOXML/PDF writers and synthetic CFB files."""
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src"
DEPS = ROOT / "dist" / "tools" / "gambit-docs"
sys.path[:0] = [str(SOURCE), str(DEPS)]
import document_reader as reader


def zipped(entries, compression=zipfile.ZIP_STORED):
    target = io.BytesIO()
    with zipfile.ZipFile(target, "w", compression=compression) as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    return target.getvalue()


def cfb(streams):
    """Minimal Compound File with 4096-byte streams and no MiniFAT."""
    free, end, fat = 0xffffffff, 0xfffffffe, 0xfffffffd
    header = bytearray(512)
    header[:8] = reader.OLE
    struct.pack_into("<HHHHH", header, 24, 62, 3, 0xfffe, 9, 6)
    struct.pack_into("<IIIIIIII", header, 44, 1, 0, 0, 4096, end, 0, end, 0)
    struct.pack_into("<109I", header, 76, 1, *([free] * 108))
    directory = bytearray(512)
    sectors, links = [], [end, fat]
    for i, (name, data) in enumerate([("Root Entry", b""), *streams.items()]):
        start = 2 + 8 * (i - 1)
        entry = i * 128
        title = (name + "\0").encode("utf-16le")
        directory[entry:entry + len(title)] = title
        struct.pack_into("<HBBIII", directory, entry + 64, len(title), 2 if i else 5, 1, free,
                         i + 1 if 0 < i < len(streams) else free, free if i else 1)
        struct.pack_into("<IQ", directory, entry + 116, start if i else end, 4096 if i else 0)
        if i:
            assert len(data) <= 4096
            sectors.append(data.ljust(4096, b"\0"))
            links.extend([*range(start + 1, start + 8), end])
    return bytes(header + directory + struct.pack("<128I", *links, *([free] * (128 - len(links))))) + b"".join(sectors)


def doc_binary(encrypted=False):
    word = bytearray(4096)
    msg = b"Visible \x13SECRET FIELD\x14result\x15\r"
    second = "Café".encode("utf-16-le")
    word[1024:1024+len(msg)] = msg
    word[2048:2048+len(second)] = second
    word[3000:3007] = b"DELETED"
    struct.pack_into("<HH", word, 0, 0xa5ec, 0xc1)
    struct.pack_into("<H", word, 10, 0x300 if encrypted else 0x200)
    struct.pack_into("<II", word, 24, 1024, 3050)
    for pos, value in [(32, 14), (62, 22), (152, 93)]:
        struct.pack_into("<H", word, pos, value)
    struct.pack_into("<I", word, 76, len(msg) + 4)
    plc = struct.pack("<IIIHIHHIH", 0, len(msg), len(msg) + 4, 0, 0x40000000 + 2048, 0, 0, 2048, 0)
    clx = struct.pack("<BI", 2, len(plc)) + plc
    struct.pack_into("<II", word, 418, 0, len(clx))
    return cfb({"1Table": clx, "WordDocument": word})


def ppt_binary():
    def rec(kind, data, bits=0):
        return struct.pack("<HHI", bits, kind, len(data)) + data
    slide = rec(1006, b"", 15)
    outline = rec(1011, struct.pack("<I", 2) + b"\0"*16) + rec(3999, b"\0"*4) + rec(4008, b"Active")
    doc = rec(1000, rec(4080, outline, 15), 15)
    old = rec(4000, "DELETED".encode("utf-16le"))
    records = old + doc + slide
    directory = rec(6002, struct.pack("<III", 2 << 20 | 1, len(old), len(old + doc)))
    edit = rec(4085, struct.pack("<7I", 0, 0, 0, len(records), 1, 3, 0))
    user = rec(4086, struct.pack("<III", 20, 0xe391c05f, len(records + directory)) + b"\0"*8)
    return cfb({"Current User": user, "PowerPoint Document": records + directory + edit})


def xls_binary():
    def record(kind, data=b""):
        return struct.pack("<HH", kind, len(data)) + data

    def bof(kind):
        return record(0x809, struct.pack("<4HII", 0x600, kind, 0xdbb, 1997, 0x41, 6))

    def bound(at):
        return record(0x85, struct.pack("<IBBBB", at, 0, 0, 4, 0) + b"Demo")

    eof = record(0xa)
    intro = bof(5) + record(0x42, struct.pack("<H", 1200))
    cell = record(0x203, struct.pack("<HHHd", 0, 0, 0, 42.0))
    book = intro + bound(len(intro + bound(0) + eof)) + eof + bof(0x10) + cell + eof
    return cfb({"Workbook": book})


class Documents(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(dir=ROOT)
        self.folder = Path(folder.name)
        self.addCleanup(folder.cleanup)

    def file(self, ext, data):
        path = self.folder / ("Local file Ω." + ext)
        path.write_bytes(data)
        return path

    def read(self, ext, data):
        result = reader.preview(self.file(ext, data))
        self.assertEqual(set(result), {"format", "text", "detail", "truncated"}, result.get("error"))
        self.assertEqual(result["format"], ext.lower())
        self.assertLessEqual(len(result["text"]), 120000)
        return result

    def reject(self, ext, data, phrase=""):
        result = reader.preview(self.file(ext, data))
        self.assertEqual(set(result), {"error"})
        self.assertIn(phrase.lower(), result["error"].lower())
        self.assertNotIn(str(self.folder), result["error"])

    def test_real_docx_and_macro_container(self):
        from docx import Document
        target = io.BytesIO()
        doc = Document()
        doc.add_paragraph("Garden café")
        doc.add_table(rows=1, cols=1).cell(0, 0).text = "Inside table"
        doc.save(target)
        self.assertIn("Garden café\nInside table", self.read("docx", target.getvalue())["text"])
        self.reject("docm", target.getvalue())
        with zipfile.ZipFile(target) as archive:
            entries = {k: archive.read(k) for k in archive.namelist()}
        entries["[Content_Types].xml"] = entries["[Content_Types].xml"].replace(
            b"openxmlformats-officedocument.wordprocessingml.document.main",
            b"ms-word.document.macroEnabled.main")
        entries["word/vbaProject.bin"] = b"DO NOT READ ACTIVE CONTENT"
        result = self.read("docm", zipped(entries))
        self.assertNotIn("ACTIVE CONTENT", result["text"])
        self.assertIn("Macros ignored", result["detail"])
        renamed = self.file("unknown", zipped(entries))
        self.assertEqual(reader.preview(renamed, "docx")["format"], "docm")
        self.assertIn("error", reader.preview(renamed, "xlsx"))

    def test_powerpoint_order(self):
        from pptx import Presentation
        doc = Presentation()
        for name in ("One", "Two"):
            doc.slides.add_slide(doc.slide_layouts[0]).shapes.title.text = name
        target = io.BytesIO()
        doc.save(target)
        result = self.read("pptx", target.getvalue())
        self.assertEqual(result["text"], "[Slide 1]\nOne\n\n[Slide 2]\nTwo")

    def test_xlsx_values_limits_and_hidden_sheet(self):
        import openpyxl
        doc = openpyxl.Workbook()
        first = doc.active
        first.append(["Revenue", 40, True, "=UNTRUSTED()"])
        first["A501"] = "Sparse row"
        for i in range(499):
            first.cell(row=i+2, column=1, value=i)
        doc.create_sheet("Hidden").sheet_state = "hidden"
        target = io.BytesIO()
        doc.save(target)
        result = self.read("xlsx", target.getvalue())
        self.assertIn("A1: Revenue | B1: 40 | C1: TRUE | D1: (formula without saved result)", result["text"])
        self.assertNotRegex(result["text"], "Hidden|UNTRUSTED|Sparse row")
        self.assertTrue(result["truncated"])

    def test_real_pdf_encrypted_and_blank(self):
        from reportlab.pdfgen.canvas import Canvas
        import pypdf
        target = io.BytesIO()
        pdf = Canvas(target)
        pdf.drawString(10, 10, "First page")
        pdf.showPage()
        pdf.drawString(10, 10, "Second page")
        pdf.save()
        result = self.read("pdf", target.getvalue())
        self.assertIn("[Page 2]\nSecond page", result["text"])
        empty = pypdf.PdfWriter()
        empty.add_blank_page(width=200, height=200)
        for encrypt in (False, True):
            if encrypt:
                empty.encrypt("fictional")
            stream = io.BytesIO()
            empty.write(stream)
            self.reject("pdf", stream.getvalue(), "encrypted" if encrypt else "OCR")

    def test_binary_office_real_container(self):
        self.assertEqual(self.read("doc", doc_binary())["text"], "[Document]\nVisible result\nCafé")
        self.assertEqual(self.read("ppt", ppt_binary())["text"], "[Slide 1]\nActive")
        self.assertIn("A1: 42", self.read("xls", xls_binary())["text"])
        self.reject("doc", doc_binary(True), "encrypted")
        self.reject("xls", ppt_binary())
        self.reject("ppt", doc_binary())

    def test_detected_format_is_only_a_hint(self):
        path = self.file("wrong", doc_binary())
        self.assertEqual(reader.preview(path, "ole")["format"], "doc")
        self.assertIn("error", reader.preview(path, "ppt"))
        self.assertIn("error", reader.preview(path, "pdf"))
        encrypted = self.file("docx", cfb({"EncryptionInfo": b"", "EncryptedPackage": b""}))
        self.assertIn("encrypted", reader.preview(encrypted, "ole")["error"])
        path = self.file("txt", br"{\rtf1 readable}")
        self.assertEqual(reader.preview(path, "rtf")["format"], "rtf")
        self.assertIn("error", reader.preview(path, "zip"))

    def test_open_document(self):
        for ext, body in (("odt", "<p>Item</p>"),
                          ("odp", "<page><p>Item</p></page>"),
                          ("ods", "<table name='Accounts'><table-row><table-cell><p>Item</p></table-cell></table-row></table>")):
            kind = reader.ODF[ext]
            entries = {"mimetype": "application/vnd.oasis.opendocument." + kind,
                       "content.xml": f"<document-content><body><{kind}>{body}</{kind}></body></document-content>"}
            self.assertIn("Item", self.read(ext, zipped(entries))["text"])
            entries["META-INF/manifest.xml"] = "<manifest><encryption-data/></manifest>"
            self.reject(ext, zipped(entries), "encrypted")

    def test_epub_spine_and_no_remote_content(self):
        entries = {"mimetype": "application/epub+zip",
                   "META-INF/container.xml": '<container><rootfile full-path="OPS/content.opf"/></container>',
                   "OPS/content.opf": '<package><manifest><item id="i" media-type="application/xhtml+xml" href="story.xhtml"/></manifest><spine><itemref idref="i"/></spine></package>',
                   "OPS/story.xhtml": '<!DOCTYPE html><html><body><script>HIDDEN</script><p>Hello <b>reader</b></p></body></html>'}
        self.assertEqual(self.read("epub", zipped(entries))["text"], "[Chapter 1]\nHello reader")
        entries["OPS/content.opf"] = entries["OPS/content.opf"].replace("story.xhtml", "https://example.invalid/")
        self.reject("epub", zipped(entries))

    def test_rtf_escapes_fields_and_truncation(self):
        sample = br"{\rtf1\ansi Hello \'e9 \u937?{\*\fldinst HIDDEN}{\pict\bin4 {ab}}\par World}"
        self.assertEqual(self.read("rtf", sample)["text"], "[Document]\nHello é Ω\nWorld")
        result = self.read("rtf", br"{\rtf1 " + b"x"*150000 + b"}")
        self.assertTrue(result["truncated"])
        self.assertEqual(len(result["text"]), 120000)
        self.reject("rtf", br"{\rtf1 unclosed")

    def test_bombs_mismatch_xxe_and_duplicate_parts(self):
        for ext in ["pdf", "doc", "docx", "xlsx", "pptx", "rtf", "odt", "epub", "xls", "ppt", "bin"]:
            self.reject(ext, b"unrecognized text")
        entries = {"mimetype": b"application/vnd.oasis.opendocument.text"}
        self.reject("odt", zipped({**entries, "content.xml": "<!DOCTYPE x [<!ENTITY e SYSTEM 'file:///x'>]><x>&e;</x>"}))
        self.reject("odt", zipped({**entries, "../content.xml": "x"}))
        self.reject("odt", zipped({**entries, "A": "x", "a": "y"}))
        self.reject("odt", zipped({**entries, "content.xml": b"x" * 2_000_000}, zipfile.ZIP_DEFLATED), "limits")

    def test_cli_contract_isolated(self):
        from reportlab.pdfgen.canvas import Canvas
        target = io.BytesIO()
        pdf = Canvas(target)
        pdf.drawString(10, 10, "Garden")
        pdf.save()
        source = (SOURCE / "document_reader.py").read_bytes()
        wrapper = "import sys;sys.path[:0]=[sys.argv.pop(1),sys.argv.pop(1)];exec(compile(sys.stdin.buffer.read(),'<reader>','exec'))"
        for ext, data, match in (("doc", doc_binary(), "Café"), ("xls", xls_binary(), "42"),
                                 ("ppt", ppt_binary(), "Active"), ("pdf", target.getvalue(), "Garden")):
            with self.subTest(ext=ext):
                path = self.file("renamed", data)
                result = subprocess.run([sys.executable, "-I", "-B", "-S", "-X", "utf8",
                                         "-c", wrapper, str(SOURCE), str(DEPS), str(path), ext],
                                        capture_output=True, timeout=10, check=True, input=source)
                self.assertEqual(result.stderr, b"")
                self.assertIn(match, json.loads(result.stdout)["text"])
                self.assertEqual(len(result.stdout.splitlines()), 1)


if __name__ == "__main__":
    unittest.main()
