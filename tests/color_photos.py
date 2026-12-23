"""Local WebGL contact sheets from the masks produced by compare_masks.py."""
import sys
from flask import request, send_file
from brush import ROOT, app, main

folder = ROOT / "test"
masks = folder / "m3" / "cuda"
out = folder / "color"
out.mkdir(exist_ok=True)
photos = {int(p.stem): p for p in folder.iterdir()
          if p.stem.isdigit() and (masks / f"{p.stem}-m3.png").exists()}

@app.get("/source/<int:n>")
def source(n):
    return send_file(photos[n])

@app.get("/alpha/<int:n>")
def alpha(n):
    return send_file(masks / f"{n}-m3.png")

@app.post("/sheet/<int:n>")
def sheet(n):
    if n not in photos or request.mimetype != "image/png":
        return "", 400
    (out / f"{n}.png").write_bytes(request.data)
    return ""

def page():
    html = (ROOT / "static/index.html").read_text(encoding="utf8")
    script = (ROOT / "tests/color_photos.js").read_text(encoding="utf8")
    run = f"contactSheets({sorted(photos)}).catch(e=>e.stack).then(body=>fetch('/result',{{method:'POST',body}}))"
    return html.replace("</body>", "<script>" + script + run + "</script></body>")

def gallery():
    html = """<!doctype html><html lang="it"><meta charset="utf-8">
<title>HairMask · Confronto colore</title>
<style>
body{background:#151515;color:#eee;font:15px system-ui;margin:0}
header{position:sticky;top:0;background:#222;display:grid;grid-template-columns:repeat(4,1fr);
text-align:center;padding:12px 0;z-index:1}
figure{margin:0 auto 24px}img{width:100%;display:block}
summary{cursor:pointer;color:#a8ccff;padding:10px 16px}
figcaption{padding:10px 16px;color:#ccc}
</style>
<header><b>Originale</b><b>2.0 · Bruno</b><b>9.0 · Biondo chiarissimo</b><b>4.0 → 8.43 · Rame dorato</b></header>
"""
    for n in sorted(photos):
        html += f'<figure><figcaption>Foto {n}</figcaption><img src="{n}.png" alt="Foto {n}">'
        if (out / "prima" / f"{n}.png").exists():
            html += f'<details><summary>Resa precedente</summary><img src="prima/{n}.png" alt="Prima"></details>'
        html += '</figure>'
    (out / "index.html").write_text(html + "</html>", encoding="utf8")


if __name__ == "__main__":
    if not photos:
        sys.exit("Run tests/compare_masks.py --m3 first")
    app.view_functions["test_page"] = page
    app.view_functions["info"] = lambda: {"device":"cpu"}
    main()
    gallery()
