"""Build an offline HTML with embedded shaders, styles and compressed elevation."""
import argparse
from base64 import b64encode
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path)
args = parser.parse_args()

page = (root / "index.template.html").read_text(encoding="utf-8")
for marker, name in [("STYLE", "style.css"), ("APP", "earth.js")]:
    page = page.replace(f"<!-- {marker} -->", (root / name).read_text(encoding="utf-8"))
data = b64encode((root / "elevation.bin.gz").read_bytes()).decode("ascii")
page = page.replace("<!-- ELEVATION -->", data)
args.output.write_text(page, encoding="utf-8")
