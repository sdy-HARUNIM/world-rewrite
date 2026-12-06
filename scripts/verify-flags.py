"""Validate the local static flag catalog and its closed SVG drawing vocabulary."""
from pathlib import Path
import json
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SVG = "{http://www.w3.org/2000/svg}"
XLINK = "{http://www.w3.org/1999/xlink}"
XML = "{http://www.w3.org/XML/1998/namespace}"
TAGS = set("svg path g use circle clipPath ellipse radialGradient stop defs linearGradient rect style".split())
ATTRS = set("""aria-label class clip-path clip-rule clipPathUnits color color-rendering cx cy d fill
fill-opacity fill-rule font-family font-size font-weight fx fy gradientTransform gradientUnits height href
id image-rendering letter-spacing offset opacity overflow paint-order preserveAspectRatio r rx ry shape-rendering
stop-color stop-opacity stroke stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width
style text-rendering transform version viewBox width word-spacing x x1 x2 y y1 y2""".split())
CSS_PROPERTIES = set("""fill fill-rule fill-opacity stroke stroke-width stroke-dasharray stroke-dashoffset
stroke-miterlimit stroke-linecap stroke-linejoin stroke-opacity opacity paint-order display stop-color
font-variant-caps font-variant-alternates font-feature-settings font-variation-settings font-variant-ligatures
font-variant-numeric font-variant-position solid-color solid-opacity enable-background isolation line-height
shape-padding white-space -inkscape-stroke -inkscape-font-specification text-orientation text-decoration-style
text-transform mix-blend-mode text-align text-indent text-decoration-line text-decoration-color""".split())
LOCAL_URL = re.compile(r"url\(#[\w.-]+\)")

def declarations(css):
    for part in filter(str.strip, css.split(";")):
        key, sep, value = part.partition(":")
        if not sep or key.strip() not in CSS_PROPERTIES or not re.fullmatch(r"[\w\s#.%,'\"-]+", value.strip()):
            raise ValueError("Unrecognized SVG style declaration")

def verify(path):
    raw = path.read_bytes()
    raw.decode("utf-8")
    if b"\0" in raw:
        raise ValueError("Expected UTF-8 SVG")
    body = re.sub(rb"^<\?xml\s+version=\"1.0\"(?:\s+encoding=\"UTF-8\")?\s*\?>", b"", raw, flags=re.I)
    if b"<!" in body or b"<?" in body:
        raise ValueError("XML declarations, entities and processing instructions are forbidden")
    root = ET.fromstring(body)
    if root.tag != SVG + "svg" or not (root.get("viewBox") or (root.get("width") and root.get("height"))):
        raise ValueError("Missing SVG dimensions")
    for el in root.iter():
        if el.tag not in {SVG + tag for tag in TAGS}:
            raise ValueError("Unsupported SVG element")
        for key, value in el.attrib.items():
            if key not in ATTRS and key not in (XLINK+"href", XML+"space"):
                raise ValueError(f"Unsupported attribute {key}")
            if key in ("href", XLINK+"href") and not re.fullmatch(r"#[\w.-]+", value):
                raise ValueError("Non-local link")
            stripped = LOCAL_URL.sub("", value)
            if re.search(r"url\s*\(|[\\@:;<>]|/\*|[a-z]+://", stripped, re.I) and key != "style":
                raise ValueError(f"Unsupported reference in {key}")
            if key == "style":
                declarations(value)
        if el.tag == SVG + "style":
            css = el.text or ""
            rule = re.compile(r"\s*\.[\w-]+(?:\s*,\s*\.[\w-]+)*\s*\{([^{}]*)\}\s*")
            while css:
                match = rule.match(css)
                if not match:
                    raise ValueError("Unsupported stylesheet")
                declarations(match[1])
                css = css[match.end():]

if __name__ == "__main__":
    defaults = json.loads((ROOT / "src/data/flags/defaults.json").read_text())
    countries = json.loads((ROOT / "src/data/world/countries.json").read_text())
    if set(defaults) != {c["id"] for c in countries}:
        raise ValueError("Flag catalog does not cover founding countries")
    paths = sorted((ROOT / "public/flags").glob("*.svg"))
    if {p.stem for p in paths} != set(defaults.values()) | {"unavailable"}:
        raise ValueError("Flag asset/catalog mismatch")
    for path in paths:
        try:
            verify(path)
        except ValueError as error:
            raise ValueError(f"{path.name}: {error}") from error
    print(f"{len(defaults)} country mappings, {len(paths)} verified local SVG files")
