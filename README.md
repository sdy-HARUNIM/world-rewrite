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
