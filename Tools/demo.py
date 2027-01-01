"""Make a single offline file, including exactly the scripts shipped with iOS."""
from pathlib import Path
from sys import argv
root = Path(__file__).resolve().parent.parent
html = (root / "Web/index.html").read_text()
for key, name in (("CORE", "Shared/core.js"), ("NUTRITION", "Shared/nutrition.js"), ("UI", "Web/app.js")):
    src = (root / name).read_text()
    assert "</script" not in src.lower()
    token = f"/* {key} */"
    assert html.count(token) == 1
    html = html.replace(token, src)
path = root / "Demo.html"
if "--check" in argv:
    assert path.read_bytes() == html.encode(), "Demo.html is stale"
else:
    path.write_bytes(html.encode())
print(f"Demo.html ready · {len(html.encode()):,} bytes")
