# world-rewrite
Geopolitical Sandbox Simulator

## WORLD : REWRITE — V0.1.0 DEV

DEV-001에서 구성한 최소 웹 개발 환경입니다. 프로젝트명과 개발 버전을 표시합니다.

## 개발 환경

- Node.js 24.x (검증 환경: 24.22.3)
- npm 11.x (검증 환경: 11.19.1)
- React, TypeScript, Vite, Vitest

직접 의존성은 `package.json`에 정확한 버전으로 지정하며, 전체 설치 결과는
`package-lock.json`에 기록합니다. 의존성을 재현할 때는 `npm ci`를 사용합니다.

## 설치 및 실행

```sh
npm ci
npm run dev
```

개발 서버의 기본 주소는 `http://localhost:5173`입니다. 서버가 출력하는 실제 주소를 확인하세요.

## 검사 및 빌드

```sh
npm run typecheck
npm run test
npm run build
git diff --check
```

`npm run test`는 Vitest를 감시 모드 없이 한 번 실행하고 종료합니다.
자동 테스트는 React 화면을 실제 렌더링해 프로젝트명과 버전 표시를 검증합니다.
프로덕션 빌드 결과는 `dist/`에 생성되며 Git에 포함하지 않습니다.

빌드 결과를 로컬에서 확인하려면 다음 명령을 사용합니다.

```sh
npm run preview
```

Cloud 작업 공간의 HTTP 미리보기처럼 외부 연결이 필요한 개발 환경에서는
지정된 포트에 서버를 바인딩할 수 있습니다. 실제 배포 명령은 아닙니다.

```sh
npm run preview -- --host 0.0.0.0 --port 3000 --strictPort
```

아이폰 Safari 실기기 테스트는 별도로 수행해야 합니다. 자동 테스트나 다른 브라우저의
모바일 화면 크기 검사 결과를 아이폰 실기기 검증으로 간주하지 않습니다.

## 코드 구조

```text
src/
  app/       앱 조립 및 화면 렌더링 테스트
  ui/        표시용 React 컴포넌트
  styles/    전역 스타일과 반응형 레이아웃
  main.tsx   브라우저 진입점
```

DEV-002에서는 `src/map/`이 지리 검증과 투영을 담당하고, UI는 완성된 SVG 경로를 표시합니다.
DEV-003의 국가·영토와 저장 상태는 `src/world/`에서 관리합니다.

## 세계 지도

`src/data/map/world.geojson`은 Natural Earth 1:50m Admin 0 Map Units 5.1.1의
265개 구획을 담고 있습니다. 최초 표시 때 로컬 정적 리소스를 읽고 d3-geo 정거원통도법으로
투영한 경로를 재사용합니다. 일반 영토의 색상은 현재 소유국을 따릅니다. 일부 혼합·분쟁 구획은 표시용 대표 국가의 색상이나 중립색을 사용합니다. 경계는 원본의 실효 지배 기준입니다.
작은 섬은 축척상 식별이 어렵고 일부 섬은 원본에 형상이 없습니다.
데이터의 체크섬·변환 명령·수록 한계는 [지도 출처 기록](src/data/map/SOURCE.md)을 참조하세요.

`npm run test`는 실제 지도와 날짜변경선·내부 링·극지방 회귀 사례를 검사합니다.
빌드 미리보기의 `/world-rewrite/`에서 지도와 제목·버전을 확인할 수 있습니다.

## 지도 조작 및 선택

지도에서 한 손가락이나 마우스로 끌어 이동합니다. 두 손가락의 중점, 마우스 휠 위치 또는
확대·축소 버튼을 기준으로 1~8배까지 확대할 수 있습니다. **전체 보기**는 카메라를 초기화합니다.
시작점에서 최대 8 CSS px 이내, 300ms 이내의 탭으로 구획을 선택합니다. 바다 탭 또는
**선택 해제**로 선택을 지울 수 있습니다. 정보창을 접거나 닫으면 선택은 유지됩니다.

흰 외곽선은 선택 국가의 지도 표시 구획, 금색은 직접 선택한 영토입니다. 정보창에서 소유국,
지배국, 전체 구획 주장국, 표시 국가, 헌정·보호 상태를 각각 확인할 수 있습니다. 세로 화면은
하단, 가로 화면은 우측에 정보창이 열립니다. 국가 검색은 초기 202개국의 현재 국호, 한국어
국호, 영문 기본 국호를 지원합니다. 영토가 없는 국가도 검색할 수 있습니다.
[국기 출처 및 기본 매핑](src/data/flags/SOURCE.md)

소형 국가 24곳은 작은 원으로도 선택할 수 있습니다. 390 CSS px 너비의 전체 지도에서
소유 구획이 하나이고 주 섬 또는 주 다각형의 투영 면적이 0.06 px² 이하인 구획을 기준으로
했습니다. 좌표는 기존 지형 중 가장 큰 다각형 내부의 OGR PointOnSurface입니다. 대부분의
겹침은 가까운 마커를 우선하며, 주변 육지를 직접 가리키거나 국가 검색을 이용할 수 있습니다.
대상은 바티칸 시국, 미크로네시아, 마셜 제도, 통가, 싱가포르, 세이셸, 산마리노,
세인트빈센트 그레나딘, 세인트루시아, 세인트키츠 네비스, 팔라우, 니우에, 쿡 제도,
나우루, 모나코, 몰타, 몰디브, 리히텐슈타인, 키리바시, 그레나다, 바베이도스, 바레인,
안도라, 투발루입니다. [좌표](src/data/map/markers.json) · [산출 절차](scripts/generate-markers.py)

기존 지도 및 세계 상태 검증과 카메라·입력·선택 검증은 `npm run test`로 실행합니다.
Chromium과 Python Playwright가 설치된 검증 환경에서는 프로덕션 미리보기 실행 후
`python3 scripts/test-map-browser.py`로 실제 터치·마우스 입력과 모바일 레이아웃을 확인합니다.

## 모바일 성능 진단

배포 후 iPhone의 Safari 앱에서 [진단 주소](https://sdy-harunim.github.io/world-rewrite/?diagnostics=1)를
엽니다. 화면 하단 **성능 진단**에서 측정을 시작한 뒤 패널을 접고 지도를 조작합니다.
측정 종료 후 **결과 복사**를 사용합니다. 자동 복사가 실패하면 결과 텍스트를 직접 선택해 복사할 수 있습니다.
일반 주소에서는 진단 UI와 계측을 사용하지 않습니다. 진단 데이터는 페이지 안에만 보관합니다.

- FPS는 드래그·핀치 중 카메라 갱신에 쓰는 rAF 콜백의 유효 간격 수를 간격 합계(초)로 나눕니다.
  포인터 전환·종료·취소, 100ms를 넘는 입력 간격, 백그라운드 전환에서 기준을 끊습니다.
  P95는 간격의 95백분위이며 긴 프레임은 50ms 초과입니다.
- 선택 지연은 새 국가·영토 선택 확정부터 강조·정보창 DOM 반영 후 첫 rAF까지입니다.
  국기 다운로드·디코딩은 제외합니다. FPS와 선택 지연은 브라우저 기반 추정치입니다.
- 로딩은 요청부터 JSON 파싱까지, 검증 및 SVG 경로 준비, 탐색 시작부터 첫 지도 DOM 반영 후 rAF까지를
  기록합니다. 최초 시도와 마지막 재시도, 준비된 경로 재사용을 구분합니다.
  HTTP 캐시가 사용될 수 있습니다. 로딩 실패 시 **다시 시도**를 누르면 페이지에서 새 요청을 시작합니다.
- 표본은 조작 간격 36,000개, 선택 2,000개까지 기록합니다. 초기화는 조작·선택 표본을 지우고 로딩 결과를 보존합니다.

실기기에서는 일반 드래그, 핀치 확대·축소, 확대 상태 드래그를 각각 10초씩 3회 진행합니다.
국가·영토를 20회 이상 바꾸고 세로·가로를 각각 3회 전환한 뒤 결과를 복사합니다.
로딩은 새로고침으로 3회 확인하고 각 결과를 다음 새로고침 전에 복사합니다.
기종, iOS 버전, 저전력 모드, Safari 독립 앱 사용 여부와 오류는 직접 기록할 수 있습니다.

## 초기 세계 상태

2026-12-06 기준 국가 202개, 별도 보류 실체 3개, 영토 265개를 등록했습니다.
각 영토는 Natural Earth 5.1.1 지형 하나를 참조합니다. 일반 179개, 해외·자치 45개,
개별 예외 41개의 소유국·지배국·전체 구획 주장국·표시 국가를 독립적으로 보존합니다.
UN 회원국 193개와 바티칸 시국·팔레스타인국에 추가 실체 7개가 포함됩니다.
UN 옵서버 명칭인 교황청은 바티칸 시국의 참고 정보에 보존됩니다.
영토 보유 목록은 `ownerId`로 계산합니다. 사하라 아랍 민주 공화국은 초기 소유 영토가 없으며
활동 상태입니다. 시뮬레이션 참여 여부는 별도 미정 값입니다.

러시아·모로코·이스라엘 주요 지형에는 대표색을, 서사하라·시아첸·남극에는
중립색을 적용합니다. 소유 또는 지배의 공란은 미확정·특수 관계를 보존합니다.
남극은 조약 보호를 명시하고 부분 지역의 청구는 주석에 보존합니다.
왕실속령·왕국 구성국·자유연합은 별도의 헌정 관계입니다. [구획별 매핑](src/data/world/territories.json) · [공식 출처 목록](src/data/world/sources.json)

차고스 협정은 2025-05-22 서명됐습니다. 2026-12-06 재확인한 영국 하원 자료에는
미발효로 기록되어 있고 모리셔스 정부의 11월 발표도 비준 추진 중으로 설명합니다.
차고스 구획은 영국 행정, 소유권 보류 및 모리셔스·영국의 주권 입장을 유지합니다.
[영국 하원도서관](https://commonslibrary.parliament.uk/research-briefings/cbp-10512/) · [모리셔스 정부 발표](https://gis.govmu.org/gis/?id=3020&page_id=4042)

초기 데이터는 저장소의 `src/data/world/`에 포함됩니다. 승인된 검토 ZIP의 SHA-256은
`55d6fcfa5c44226cdf4bc84fe3986ea0f03787e75bcef6b9b9c9ee2d3354007f`입니다.
재생성 시 `python3 scripts/import-world.py <검토 ZIP 경로>`를 실행합니다.
변환기는 ZIP·지도 해시와 행·참조·지형 속성을 확인합니다. 초기 순차 ID는
[고정 대응표](scripts/world-ids.csv)에서 읽습니다. 게임 실행과 빌드는 저장소 내부 데이터만 사용합니다.

저장 스키마 1은 원본 지도 버전과 가공 GeoJSON 해시, 국가·영토의 상태, 별도 ID 카운터와
발급 이력을 기록합니다. 발급 후 객체를 아직 만들지 않은 ID도 예약 상태로 남습니다.
복원 시 스키마·지도 버전, 참조, 발급 이력과 조약 보호 상태를 검증합니다.
국가 이름·색상 및 소유권 변경은 SVG 경로 캐시와 독립적입니다.

## 시뮬레이션 엔진 (DEV-006)

`src/simulation/state.ts`의 `SimulationState`는 세계 저장 v1을 `world`에 포함합니다.
시뮬레이션 저장 v1은 `engine-v1`, `ruleset-v1`, 시작일·현재일·완료 틱 수와
`mulberry32-v1`의 초기 시드·현재 상태(uint32)를 함께 검증합니다.
기존 저장은 `restoreWorld`로 복원한 뒤 `createSimulation(seed, { world, startDate })`로 시작합니다.

DEV-007에서 호출할 예시입니다. 기본 시작일은 2026-12-06이며 호출할 때만 진행합니다.

```ts
import { createSimulation, restoreSimulation, serializeSimulation } from './src/simulation/state';
import { advanceTick, advanceTicks } from './src/simulation/engine';
import { nextRandom } from './src/simulation/random';

const initial = createSimulation(42);
const { state, cycles } = advanceTick(initial);
const { state: week, counts } = advanceTicks(state, 6);
const { value, rng } = nextRandom(week.rng);
const resumed = restoreSimulation(serializeSimulation({ ...week, rng }));
// resumed.currentDate === '2026-12-13', resumed.tickCount === 7
```

0001~9999년 그레고리력에서 하루가 지난 뒤 매일, 완료 틱이 7의 배수일 때, 월이 바뀔 때
각각 `daily`, `weekly`, `monthly`를 판정합니다. `cycles`는 해당 일의 조건이며
`counts`는 요청 구간의 발생 횟수입니다. 읽기 전용 세계 객체는 틱 간에 공유합니다.
난수를 사용할 때만 반환된 `rng`를 다음 상태에 반영합니다. `npm run test`는 고정 난수 수열,
저장 호환성과 100년 일일 진행을 검증합니다. 화면 시간 제어와 실제 성장·AI 처리는 후속 범위입니다.

## 공식 개발 문서

- [AGENTS.md](AGENTS.md) — 개발 지침
- [GAME_DESIGN.md](GAME_DESIGN.md) — 공개 게임 기획 요약
- [ROADMAP.md](ROADMAP.md) — 공개 개발 로드맵 요약

로컬 환경 설정과 비밀 정보는 커밋하지 않습니다. 라이선스는 이 작업에서 선정하지 않았습니다.

## GitHub Pages 배포

예상 공개 주소는 <https://sdy-harunim.github.io/world-rewrite/>입니다. 최초 배포가 성공하면
GitHub Actions의 배포 결과 또는 저장소의 Pages 설정에서 실제 주소를 확인할 수 있습니다.
개발 서버와 빌드 미리보기에서도 `/world-rewrite/` 경로로 접속합니다.
새 정적 리소스에는 Vite의 `import`를 사용하고, `public/` 파일의 URL을 코드에서 만들 때는
`import.meta.env.BASE_URL`을 사용합니다.

`main` 대상 PR에서는 의존성 설치, 타입 검사, 테스트, 빌드가 실행됩니다.
`main`에 변경이 병합되거나 `main`에서 워크플로를 수동 실행하면 같은 검증을 거쳐
`dist/`를 GitHub Pages에 배포합니다.

### 첫 배포 설정과 확인

1. 저장소의 **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions**를 선택합니다.
   이미 선택되어 있다면 그대로 둡니다. 아이폰 Safari에서 Settings가 보이지 않으면 주소창의
   페이지 메뉴에서 **데스크탑 웹 사이트 요청**을 선택합니다.
2. PR을 검토하고 `main`에 병합합니다. 이 저장소에 포함된 **GitHub Pages** 워크플로가 실행됩니다.
3. 저장소의 **Actions → GitHub Pages**에서 병합 후 `main` 커밋에 해당하는 실행을 엽니다.
   **Validate and build**에서 설치·타입 검사·테스트·빌드와 Pages artifact 업로드가 성공했는지 확인합니다.
   **Deploy to GitHub Pages**가 성공하면 배포 결과에 표시된 공개 주소를 확인합니다.
4. 실행에 실패하면 Actions에서 실패한 단계의 로그를 확인합니다. Pages 설정 전에 실행이 실패했다면
   설정을 완료한 뒤 해당 `main` 실행의 **Re-run all jobs**를 선택합니다. 또는 **Run workflow**에서
   `main`을 선택해 다시 실행합니다.

### 아이폰 Safari 확인

배포 결과에 표시된 주소를 Safari의 개인정보 보호 브라우징에서 엽니다. ChatGPT나 GitHub에
로그인하지 않아도 접속되는지, `WORLD : REWRITE`와 `V0.1.0 DEV`가 스타일과 함께 보이는지
확인합니다. 흰 화면, 로딩 오류, 화면 잘림, 가로 스크롤이 발생하는지도 확인합니다.
