"""Reduce the NOAA global 60 arc-second GeoTIFF to a regular signed-meter grid."""
import argparse
import gzip
from pathlib import Path

import numpy as np
import tifffile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("geotiff", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()

with tifffile.TiffFile(args.geotiff) as tif:
    page = tif.pages[0]
    geo = tif.geotiff_metadata
    if (
        page.shape != (10800, 21600)
        or not np.allclose(geo["ModelTiepoint"], [0, 0, 0, -180, 90, 0])
        or not np.allclose(geo["ModelPixelScale"], [1 / 60, 1 / 60, 1])
    ):
        raise ValueError("Expected a global, north-up NOAA ETOPO 60-second tile.")
    source = page.asarray()
    nodata = float(page.tags[42113].value)

# Each destination cell covers exactly 15 × 15 source cells.
blocks = source.reshape(720, 15, 1440, 15)
valid = np.isfinite(blocks) & (blocks != nodata)
counts = valid.sum(axis=(1, 3))
if not counts.all():
    raise ValueError("At least one destination cell has no valid samples.")
totals = np.sum(blocks, axis=(1, 3), where=valid, dtype=np.float64)
meters = np.rint(totals / counts).astype("<i2")
args.output.write_bytes(gzip.compress(meters.tobytes(), mtime=0))
print(f"{meters.shape[1]}×{meters.shape[0]}, {meters.min()} to {meters.max()} m")
for label, lat, lon in [("Himalaya", 28, 86), ("Andes", -16, -69), ("Pacific", 10, -140)]:
    row, col = int((90 - lat) * 4), int((lon + 180) * 4)
    print(label, int(meters[row, col]))
