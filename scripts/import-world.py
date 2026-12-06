"""Build the checked-in world seed from the pinned review archive (Python 3, offline)."""
import csv
import hashlib
import io
import json
import re
import sys
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src/data/world"
REVIEW_SHA = "55d6fcfa5c44226cdf4bc84fe3986ea0f03787e75bcef6b9b9c9ee2d3354007f"
MAP_SHA = "96c97712cfe429d7614b92cc6a6b6e8f7318ea0efbe8a83be919f10373a40b80"
DEFERRED = {"ABH", "SOS", "TRN"}
SCOPES = {"일반": "general", "해외·자치": "overseas", "개별 예외": "exception"}
# Only these units have an explicit DEC-009 display override.
REPRESENTATIVES = dict(RUS="RUS", MAR="MAR", ISR="ISR", TWN="TWN", KOS="KOS",
                       CYN="NCY", SOL="SML", GAZ="PSE", WEB="PSE", FLK="GBR")
DISPUTED = set("TWN KOS CYN SOL GAZ WEB SAH FLK SGS IOT MYT KAS".split())
PALETTE = ["#c2a979", "#8bbab2", "#c39296", "#abaf7a", "#e0be89", "#9da6c4",
           "#bda1bc", "#c69c78", "#92b18e", "#d6a992", "#94b5cf", "#b4a289", "#ccc98f"]
# Differentiate adjacent states with similar source colors on the initial map.
COLOR_OVERRIDES = {"KOR": "#d8b173", "PRK": "#8babc1", "PSE": "#bda0bc",
                   "ISR": "#95b590", "SADR": "#bfab88"}

def require(condition, message):
    if not condition:
        raise ValueError(message)

def read_csv(archive, name):
    with archive.open(name + ".csv") as stream:
        return list(csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig", newline=""),
                                   strict=True))

def index(rows, column):
    result = {r[column]: r for r in rows}
    require("" not in result and len(result) == len(rows), f"Empty or duplicate {column}")
    return result

def save(name, rows):
    # One named record per line keeps diffs local to the changed entity.
    lines = [json.dumps(r, ensure_ascii=False, allow_nan=False) for r in rows]
    (DATA / (name + ".json")).write_text("[\n" + ",\n".join(lines) + "\n]\n", encoding="utf-8")

def relation(row, ids):
    code, context = row["GU_A3"], row["지리·헌정 문맥 참조"]
    kind = None
    if code in ("COK", "NIU"):
        kind, context = "free-association", "NZL"
    elif code in ("JEY", "GGY", "IMN"):
        kind = "crown-dependency"
    elif code in ("ABW", "CUW", "SXM"):
        kind = "kingdom-country"
    elif code in ("GUF", "REU", "GLP", "MTQ", "MYT", "NLY"):
        kind = "integrated-overseas"
    elif code in ("GRL", "FRO", "ALD", "PMD", "PAZ", "HKG", "MAC", "PNB", "TZZ", "SRV"):
        kind = "autonomy"
    elif row["검토 분류"] == "해외·자치" or code in ("SGS", "IOT", "FLK", "ATF"):
        kind = "overseas"
    if kind:
        return dict(kind=kind, relatedCountryId=ids[context],
                    localAdministration=row["원본 구획명"] if kind in (
                        "kingdom-country", "crown-dependency", "free-association", "autonomy") else None)
    return None

def territory(row, ids):
    code, geometry = row["GU_A3"], row["지형 식별자"]
    owner, control = row["소유국 후보"], row["지배국 후보"]
    claims = row["전체 구획 주장 당사자 후보"].split()
    require(len(claims) == len(set(claims)), f"Duplicate claim on {geometry}")
    scope = SCOPES[row["검토 분류"]]
    status = "assigned" if owner else "unresolved"
    if code == "ATA":
        status = "special"
    elif code in DISPUTED:
        status = "disputed"
    elif row["영토 분류 후보"] == "본토·부분 예외" or code in ("MAR", "ATF"):
        status = "mixed"
    display = REPRESENTATIVES.get(code)
    policy = "representative" if display else ("owner" if owner else "neutral")
    return dict(id=ids[geometry], geometryId=geometry, unitCode=code, name=row["원본 구획명"],
                mappingClass=scope, territoryType=row["영토 분류 후보"],
                ownerId=ids[owner] if owner else None, controllerId=ids[control] if control else None,
                claimantIds=[ids[key] for key in claims], displayPolicy=policy,
                displayCountryId=ids[display] if display else None, ownershipStatus=status,
                controlStatus="assigned" if control else ("special" if code == "ATA" else "unresolved"),
                protection="antarctic-treaty" if code == "ATA" else None,
                constitution=relation(row, ids), parentTerritoryId=None,
                note=row["출처 판단 근거"] if scope != "일반" or code in ("BHF", "BIS") else None,
                sourceKeys=row["출처"].split())

def convert(path):
    require(hashlib.sha256(path.read_bytes()).hexdigest() == REVIEW_SHA, "Review ZIP hash")
    with ZipFile(path) as archive:
        require(archive.testzip() is None, "ZIP integrity")
        countries = index(read_csv(archive, "countries"), "검토용 참조")
        units = index(read_csv(archive, "territories"), "지형 식별자")
        sources = index(read_csv(archive, "sources"), "출처 키")
    require((len(countries), len(units), len(sources)) == (205, 265, 52), "Review counts")
    map_bytes = (ROOT / "src/data/map/world.geojson").read_bytes()
    require(hashlib.sha256(map_bytes).hexdigest() == MAP_SHA, "Map hash")
    geom = index(json.loads(map_bytes)["features"], "id")
    require(geom.keys() == units.keys(), "Geometry coverage")
    require(Counter(r["검토 분류"] for r in units.values()) ==
            {"일반": 179, "해외·자치": 45, "개별 예외": 41}, "Mapping counts")

    with (ROOT / "scripts/world-ids.csv").open(newline="", encoding="utf-8") as stream:
        ids = {k: r["game_id"] for k, r in index(list(csv.DictReader(stream)), "source_key").items()}
    active = countries.keys() - DEFERRED
    require(len(active) == 202 and ids.keys() == active | units.keys(), "Fixed ID coverage")
    for prefix, keys in (("c", active), ("t", units)):
        require({ids[key] for key in keys} == {f"{prefix}-{n}" for n in range(1, len(keys)+1)},
                f"Invalid fixed {prefix} IDs")

    colors = {key: Counter() for key in active}
    for key, row in units.items():
        props = geom[key]["properties"]
        require(all(str(v) == row[k if k != "GEOUNIT" else "원본 구획명"] for k, v in props.items())
                and geom[key]["geometry"]["type"] == row["도형"], f"Changed unit {key}")
        context = row["지리·헌정 문맥 참조"]
        if context:
            require(context in countries, f"Unknown context {context}")
        if context in active and int(row["MAPCOLOR13"]) in range(1, 14):
            colors[context][int(row["MAPCOLOR13"])] += 1
    records, deferred = [], []
    for ref, row in countries.items():
        for field in ("관련 지형 식별자와 GU_A3", "다른 연계 구획에서의 전역 역할 후보",
                      "추가 관련 구획 (부분·조약·협정·원본 주석 포함, 권리 부여 아님)"):
            for item in filter(None, row[field].split("; ")):
                key, code, *_ = item.split()
                require(key in units and units[key]["GU_A3"] == code, f"Country backlink {ref}")
        if ref in DEFERRED:
            deferred.append(dict(reference=ref, name=row["초기 표시 국호 후보"],
                                 relatedGeometryIds=re.findall(r"ne-\d+", row["관련 지형 식별자와 GU_A3"]),
                                 note=row["지위·판단 근거"]))
            continue
        # Break ties on the color number, independently of input row order.
        color = min(colors[ref], key=lambda n: (-colors[ref][n], n))
        name = "바티칸 시국" if ref == "VAT" else row["초기 표시 국호 후보"]
        base = "Vatican City State" if ref == "VAT" else row["기본 국호 후보 (원어 자료의 영문명)"]
        records.append(dict(id=ids[ref], sourceRef=ref, baseName=base, currentName=name,
                            color=COLOR_OVERRIDES.get(ref, PALETTE[color-1]),
                            politicalClass=row["정치 실체 분류 후보"] if ref != "VAT" else "바티칸 시국",
                            recognitionNote=row["지위·판단 근거"] if ref != "VAT" else "UN 비회원 옵서버의 명칭은 교황청이다.",
                            codes=dict(iso2=row["현실 ISO A2"] or None, iso3=row["현실 ISO A3"] or None,
                                       m49=row["UN M49"] or None)))
    for row in [*units.values(), *countries.values()]:
        require(set(row["출처"].split()) <= sources.keys(), "Unknown source")
    territories = [territory(row, ids) for row in units.values()]
    for record in records + territories:
        for key in ("ownerId", "controllerId", "displayCountryId"):
            require(record.get(key) is None or record[key].startswith("c-"), "Invalid country link")
    DATA.mkdir(exist_ok=True)
    save("countries", sorted(records, key=lambda r: int(r["id"][2:])))
    save("territories", sorted(territories, key=lambda r: int(r["id"][2:])))
    save("deferred", sorted(deferred, key=lambda r: r["reference"]))
    save("sources", [dict(key=k, url=sources[k]["URL"]) for k in sorted(sources)])
    print(f"{len(records)} countries, {len(deferred)} deferred, {len(territories)} territories")

if __name__ == "__main__":
    convert(Path(sys.argv[1]))
