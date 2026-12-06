"""Convert the pinned Natural Earth archive; runs offline with GDAL's Python bindings."""
import hashlib
import json
import math
import sys
from pathlib import Path
from osgeo import ogr

ARCHIVE_SHA = "f449ec126985e5aab30aea4b439c2d9eb0c5d40bd722fc1036ad3b6477e25cdd"
FIELDS = ("NE_ID", "GU_A3", "ADM0_A3", "SOV_A3", "GEOUNIT", "CONTINENT")


def polygon_coordinates(polygon):
    rings = []
    for index, ring in enumerate(polygon):
        points = [(x, y) for x, y, *_ in ring.GetPoints()]
        if len(points) < 4 or points[0] != points[-1]:
            raise ValueError("Invalid source ring")
        # Translate before summing to preserve precision for tiny islands.
        x0, y0 = points[0]
        area = math.fsum((x-x0)*(v-y0) - (u-x0)*(y-y0)
                         for (x, y), (u, v) in zip(points, points[1:]))
        if not area:
            raise ValueError("Zero-area source ring")
        if (area > 0) != (index == 0):
            points.reverse()
        rings.append(points)
    return rings


def convert(archive, output):
    if hashlib.sha256(archive.read_bytes()).hexdigest() != ARCHIVE_SHA:
        raise ValueError("Source ZIP does not match the pinned 5.1.1 release")
    ogr.UseExceptions()
    dataset = ogr.Open(f"/vsizip/{archive.resolve()}")
    layer = dataset.GetLayerByName("ne_50m_admin_0_map_units")
    features = []
    for record in layer:
        shape = record.GetGeometryRef()
        kind = shape.GetGeometryName()
        if kind == "POLYGON":
            geometry = {"type": "Polygon", "coordinates": polygon_coordinates(shape)}
        elif kind == "MULTIPOLYGON":
            geometry = {"type": "MultiPolygon", "coordinates": [polygon_coordinates(p) for p in shape]}
        else:
            raise ValueError(f"Unexpected source geometry {kind}")
        properties = {key: record[key] for key in FIELDS}
        features.append({"type": "Feature", "id": f"ne-{record['NE_ID']}",
                         "properties": properties, "geometry": geometry})
    if len({f["id"] for f in features}) != layer.GetFeatureCount():
        raise ValueError("Missing or duplicate source ID")
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8", newline="\n") as stream:
        stream.write('{"type":"FeatureCollection","features":[\n')
        stream.write(",\n".join(json.dumps(f, separators=(",", ":"), ensure_ascii=False,
                                           allow_nan=False) for f in features))
        stream.write("\n]}\n")


if __name__ == "__main__":
    convert(Path(sys.argv[1]), Path(sys.argv[2]))
