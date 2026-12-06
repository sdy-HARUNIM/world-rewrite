# 초기 국가 국기

2026-12-06에 확인한 평면 SVG의 도안과 비율을 유지합니다. Flagpedia 200개는 원본 바이트와 일치하며, Commons 파일 2개는 CRLF를 LF로 통일하고 XML 요소·속성·내용 일치를 검사했습니다.
초기 국가 ID별 기본 에셋은 [defaults.json](defaults.json)에 기록하며, 파일 위치는
`public/flags/<에셋 ID>.svg`입니다. 초기 국가 202개에 실존 국기 202개를 연결했습니다.
미등록 국가는 0개이며, 알 수 없는 참조 또는 로딩 실패에는 별도의 로컬 `unavailable.svg`를 사용합니다.

| 에셋 | 수량 | 실제 파일 및 이용 조건 |
|---|---:|---|
| `fp-<code>` | 200 | [Flagpedia 벡터 배포 페이지](https://flagpedia.net/download/vector)가 상업·비상업 이용 가능한 퍼블릭 도메인으로 표시한 [SVG ZIP](https://flagcdn.com/svg.zip)의 `<code>.svg` |
| `commons-ncy` | 1 | [북키프로스 파일 설명](https://commons.wikimedia.org/wiki/File:Flag_of_the_Turkish_Republic_of_Northern_Cyprus.svg) · [원본](https://upload.wikimedia.org/wikipedia/commons/1/1e/Flag_of_the_Turkish_Republic_of_Northern_Cyprus.svg) |
| `commons-sml` | 1 | [소말릴란드 파일 설명 및 퍼블릭 도메인 표기](https://commons.wikimedia.org/wiki/File:Flag_of_Somaliland.svg) · [원본](https://upload.wikimedia.org/wikipedia/commons/4/4d/Flag_of_Somaliland.svg) |

ZIP SHA-256은 `583b0f866eb43634733a60e3e4f8685f34d76c63f250e18dbbb6932e18bb47d7`입니다.
북키프로스·소말릴란드 원본 SHA-256은 각각 `414ee6b521d39f3679ffd1321bbfde1ca4288f8dac8cb951fae38667687beafc`,
`8457c77f4b50ed3980ac47fb355034ef8814b347d8bba8051b08b0e40a76b5d9`입니다.

`commons-ncy`는 Commons 파일 이력의 **2021-07-11 07:22:07 UTC** 버전입니다.
최초 SVG 작성자는 **Dbenbenn**, 사용한 버전의 수정·업로드는 **Mike Rohsopht**이며,
이전 버전의 기여자는 파일 이력에서 확인할 수 있습니다. 설명 페이지의 **PD-simple** 표기와
별도로 라이선스 섹션에 **CC BY-SA 4.0**이 명시되어 있어 이 저장소는 해당 SVG를
CC BY-SA 4.0 조건으로 재배포합니다. 원본에서 바뀐 부분은 CRLF를 LF로 통일한 줄바꿈뿐이며,
도안·비율·SVG 요소 및 속성은 그대로입니다.
[확인한 Commons 페이지와 파일 이력](https://commons.wikimedia.org/w/index.php?title=File:Flag_of_the_Turkish_Republic_of_Northern_Cyprus.svg&oldid=1301256150#filehistory) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

코소보는 공급원의 `xk`, 사하라 아랍 민주 공화국은 `eh` 도안을 사용합니다.
아프가니스탄 `af`는 공급원이 설명하는 UN 대표용 삼색기로, 표시 시 해당 기준을 병기합니다.
[코소보](https://flagpedia.net/kosovo) · [서사하라 도안 설명](https://flagpedia.net/western-sahara) · [아프가니스탄](https://flagpedia.net/afghanistan)

`python3 scripts/verify-flags.py`는 국가 매핑, 파일 집합 및 모든 SVG의 XML 요소·속성·스타일·참조를 검사합니다.
현재 국기 참조를 우선 해석하고, 참조가 비어 있으면 고정 초기 국가 ID의 기본 에셋을 찾습니다.
이미지는 정보창을 열 때 로컬 경로에서 로드합니다.
