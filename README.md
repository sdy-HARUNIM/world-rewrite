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
