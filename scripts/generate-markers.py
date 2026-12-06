"""Generate DEV-004 touch anchors from the pinned Natural Earth land geometry (GDAL/OGR)."""
import json
from collections import Counter
from pathlib import Path

from osgeo import ogr

root = Path(__file__).resolve().parents[1] / "src/data"
territories = json.loads((root / "world/territories.json").read_text())
owner_counts = Counter(t["ownerId"] for t in territories)
by_geometry = {t["geometryId"]: t for t in territories}
features = json.loads((root / "map/world.geojson").read_text())["features"]
markers = []
for feature in features:
    t = by_geometry[feature["id"]]
    owner = t["ownerId"]
    if not owner or owner_counts[owner] != 1 or t["displayPolicy"] != "owner":
        continue
    geometry = ogr.CreateGeometryFromJson(json.dumps(feature["geometry"]))
    polygon = max(geometry, key=lambda p: p.GetArea()) if geometry.GetGeometryName() == "MULTIPOLYGON" else geometry
    if polygon.GetArea() * (390 * 0.984 / 360) ** 2 > 0.06:
        continue
    point = polygon.PointOnSurface()
    assert polygon.Contains(point)
    markers.append({"geometryId": t["geometryId"], "countryId": owner,
                    "longitude": round(point.GetX(), 7), "latitude": round(point.GetY(), 7)})
(root / "map/markers.json").write_text(json.dumps(markers, indent=2) + "\n")
