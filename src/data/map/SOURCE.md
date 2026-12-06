# Natural Earth 1:50m Admin 0 – Map Units

2026-12-05에 [Natural Earth 1:50m Cultural Vectors](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/)에서 Map Units의 릴리스 번호를 확인하고 [5.1.1 배포 ZIP](https://naturalearth.s3.amazonaws.com/5.1.1/50m_cultural/ne_50m_admin_0_map_units.zip)을 사용했다. ZIP 안의 `ne_50m_admin_0_map_units.VERSION.txt`도 5.1.1이다. 해상도는 1:50,000,000이며 기본 경계는 Natural Earth의 de facto 표현이다.

Natural Earth가 배포하는 벡터 지도는 Public Domain이며 수정과 전자 재배포가 가능하다. 이 조건은 외부 지도 데이터에 적용된다. 게임 소스의 라이선스는 별도 결정 사항이다. [공식 이용 조건](https://www.naturalearthdata.com/about/terms-of-use/)

| 파일 | 바이트 | SHA-256 |
|---|---:|---|
| 원본 ZIP | 816908 | `f449ec126985e5aab30aea4b439c2d9eb0c5d40bd722fc1036ad3b6477e25cdd` |
| ZIP 내부 .shp | 1623932 | `6516849ff791927f0d5f5e1cdc003267d10d1ba50497e143e712071584c5efc3` |
| world.geojson | 3727737 | `96c97712cfe429d7614b92cc6a6b6e8f7318ea0efbe8a83be919f10373a40b80` |

## 재현

저장소 루트에서 GDAL/OGR 3.10.3 Python 바인딩과 Python 3.13.5로 변환했다. 빌드는 저장소에 포함된 결과 파일을 사용한다.

```sh
curl -fL https://naturalearth.s3.amazonaws.com/5.1.1/50m_cultural/ne_50m_admin_0_map_units.zip -o /tmp/ne-map-units-5.1.1.zip
/usr/bin/python3 scripts/convert-map.py /tmp/ne-map-units-5.1.1.zip src/data/map/world.geojson
sha256sum src/data/map/world.geojson
```

변환기는 원본 ZIP 해시를 확인하고 Shapefile의 WGS84 경도·위도를 RFC 7946 FeatureCollection에 기록한다. 좌표의 반올림, 단순화, 지형 합치기, 관점별 필터링을 하지 않는다. 평면 부호 면적에 따라 외곽 링은 반시계, 내부 링은 시계 방향으로 정렬한다. 원본 순서로 Feature 265개를 읽고 265개를 출력했다. Polygon 138개, MultiPolygon 127개에 외곽 링 1,628개와 내부 링 13개가 있다. 닫힘 좌표 포함 총 100,218개 위치다.

원본 속성 중 NE_ID, GU_A3, ADM0_A3, SOV_A3, GEOUNIT, CONTINENT를 보존한다. `ne-<NE_ID>`는 이 릴리스의 렌더링 키다. Map Unit은 독립국·게임 국가·게임 영토·소유권과 일대일 대응하지 않는다. 예를 들어 프랑스 본토 FXX와 프랑스령 기아나 GUF는 원본 그대로 각각 그린다.

## 검증과 한계

OGR로 원본과 결과를 다시 열어 NE_ID, 도형 종류, 파트·링 수와 **모든 좌표열**이 방향 반전 이외에는 같은지 대조했다. 두 파일 모두 개별 Feature에 대한 GEOS 평면 IsValid 검사를 통과했다. 전체 구획 간 겹침·틈의 부재나 국제법상 국경을 보증하는 위상 검증은 수행하지 않았다.

7개 대륙에 형상이 있으며 원본의 바티칸, 나우루, 투발루 등도 보존했다. 부베섬(3.36, −54.42), 웨이크섬(166.64, 19.29), 클리퍼턴섬(−109.2167, 10.3), 베이커섬(−176.48, 0.19)은 각각 해당 지점에서 경위도 ±0.1° 범위를 조회했을 때 원본 도형이 없었다. 누락 목록은 전수 목록이 아니다. 1:50m로 일반화된 해안선과 기기 픽셀 크기 때문에 포함된 섬도 육안으로 구별하기 어려울 수 있다.

d3-geo 3.1.2(ISC), @types/d3-geo 3.1.1(MIT)를 사용한다. 렌더링 시 각 링의 구면 면적과 외곽·내부 역할로 d3 방향을 판정한다. 세계 전체 Sphere에 맞춘 정거원통도법과 d3의 날짜변경선 절단을 적용하며 저장된 좌표는 변경하지 않는다.
