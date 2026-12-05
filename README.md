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

앱 조립과 표시용 UI를 분리했습니다. 지도 렌더링, 시뮬레이션 엔진, 게임 데이터는
구현하지 않았으며, 향후 각 기능을 독립된 모듈로 추가할 수 있습니다.
현재 사용하지 않는 빈 모듈이나 가짜 게임 데이터는 만들지 않습니다.

## 공식 개발 문서

- [AGENTS.md](AGENTS.md) — 개발 지침
- [GAME_DESIGN.md](GAME_DESIGN.md) — 공개 게임 기획 요약
- [ROADMAP.md](ROADMAP.md) — 공개 개발 로드맵 요약

로컬 환경 설정과 비밀 정보는 커밋하지 않습니다. 라이선스는 이 작업에서 선정하지 않았습니다.
