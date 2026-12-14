"""Render one local document page or an image as an inert preview."""
import sys
import io
import os
import base64
import json
import math
import warnings


def render(filename, number):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 32_000_000
    warnings.simplefilter("error", Image.DecompressionBombWarning)
    if os.stat(filename).st_size > 128 * 1024 ** 2:
        raise ValueError()
    if number:
        import pypdfium2 as pdf
        document = pdf.PdfDocument(filename)
        count = len(document)
        if not (1 <= number <= count):
            raise ValueError()
        page = document[number - 1]
        w, h = page.get_size()
        if not (0 < w < 100000 and 0 < h < 100000):
            raise ValueError()
        bitmap = page.render(scale=min(2, 1750/max(w, h)), draw_annots=False)
        image = bitmap.to_pil()
    else:
        image = Image.open(filename, formats=["TIFF","PNG","JPEG","BMP","WEBP","GIF","ICO","AVIF","TGA","PSD","PPM"])
        count = 1
    image.thumbnail((1750, 1750))
    output = io.BytesIO()
    image.convert("RGB").save(output, "JPEG", quality=89)
    return dict(pages=count, image=base64.b64encode(output.getvalue()).decode("ascii"))


def isolate(event, args):
    if event.startswith(("socket.", "subprocess.", "os.exec", "os.spawn", "os.system", "os.startfile")):
        raise PermissionError()


if __name__ == "__main__":
    sys.addaudithook(isolate)
    try:
        print(json.dumps(render(sys.argv[1], int(sys.argv[2]))))
    except Exception:
        print(json.dumps({"error": "This page could not be rendered. Check the format, size and password protection."}))
