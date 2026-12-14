"""Synthetic inputs for the offline Electron test. No personal files required."""
from pathlib import Path
import sys, struct, zipfile
import docx, pptx, openpyxl
from PIL import Image
from reportlab.pdfgen import canvas

d = Path(sys.argv[1])
d.mkdir(parents=True, exist_ok=True)
w = docx.Document()
w.add_heading("Local Word preview", 1)
w.add_paragraph("Sample sentence for a reviewed excerpt.")
w.save(d / 'letter.docx')
s = pptx.Presentation()
slide = s.slides.add_slide(s.slide_layouts[0])
slide.shapes.title.text = "Presentation example"
s.save(d / 'slides.pptx')
x = openpyxl.Workbook()
x.active.append(['Region', 'Price'])
x.active.append(['West', 14])
x.save(d / 'sheet.xlsx')
pdf = canvas.Canvas(str(d / 'atlas.pdf'))
for i in (1, 2):
    pdf.drawString(72, 680, 'Page rendering fixture ' + str(i))
    pdf.showPage()
pdf.save()
Image.new('RGB', (188, 120), 'skyblue').save(d/'photo.png')
(d/'log.txt').write_text('Hello, Gambit\n' + '漢字'.join(['paragraph'] * 19000), encoding='utf-8')
(d/'private-name.qzx').write_bytes(b'\x00\xaf\xffPRIVATE_STRING\x00'*12)
with zipfile.ZipFile(d/'archive.zip', 'w') as z:
    z.writestr('readme.txt','private archive contents')
(d/'sample.pcap').write_bytes(struct.pack('<IHHIIII',0xa1b2c3d4,2,4,0,0,65535,1)+struct.pack('<IIII',1,0,10,10)+b'SECRETPCAP')
