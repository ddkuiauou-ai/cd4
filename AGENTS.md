# CD 에이전트 진입 지침

CD(천하제일 단타대회)는 국내 주식 순위·기업/종목 이력·CSV를 제공하는 Next.js 앱이다. 모바일에서 숫자를 읽고 다음 종목을 찾는 동선과 SEO를 지킨다. CD는 업무 DB를 조회하며 별도 `tem`이 수집·정정·공식 계산·검증·공개를 담당한다.

## 작업을 시작할 때

저장소 루트에서 `git status --short`와 관련 diff를 확인한다. 아래에서 작업에 해당하는 문서를 직접 열고 [Learnings](docs/learnings.md)에서 작업 키워드를 검색한다. 범위가 바뀌면 해당 규칙을 추가로 읽는다.

제품 범위는 [PRODUCT](PRODUCT.md), 승인된 화면은 [DESIGN](DESIGN.md)을 따른다. [날짜별 기록](docs/README.md#날짜별-구현검증-기록)·`docs/archive/`·시안은 당시 근거다. 빌드 폴더와 러너에 복사된 지침은 사용하지 않는다.

| 작업 대상 | 먼저 읽을 문서 |
| --- | --- |
| `app/**`, Next.js 설정, 서버 조회·캐시·Route Handler·정적 export | [앱·서버 규칙](docs/rules/app-server.md) |
| SEO·대표 주소·구조화 데이터·검색/공유 이미지 | [앱·서버 규칙](docs/rules/app-server.md) · [검색 주소와 사이트맵](docs/static-export.md#검색-주소와-사이트맵) |
| 화면·CSS·`components/**`·`hooks/**`의 설계·구현·검토 | [UI 규칙과 Impeccable](docs/rules/ui.md) · 해당 화면의 [랭킹](.impeccable/surfaces/app-market-page-tsx.md) · [기업·종목 상세](.impeccable/surfaces/components-detail-surface-tsx.md) · [대회장](.impeccable/surfaces/app-dashboard-page-tsx.md) 기준 |
| `db/**`, `drizzle/**`, `lib/data/**`, `lib/static-build/**`, 금융값·CSV·종목 식별·tem 연동 | [데이터 규칙](docs/rules/data-temporal.md) · Temporal 작업은 `temporal:temporal-developer` |
| `tests/**`, `scripts/**`, 빌드·CI·검사 선택·완료 보고 | [검증 규칙](docs/rules/verification.md) |
| R2 전체·데일리·복구 | [운영 모드](docs/static-export.md#r2-운영) · [누락·정정·재실행](docs/static-export.md#누락일과-날짜-정정) · [실행과 상태 조회](docs/static-export.md#다른-pc에서-데일리-실행) · [배포 워크플로](.github/workflows/deploy-r2.yml) |
| 지침·계약 문서 정리 | [문서 안내](docs/README.md) · 해당 분야 규칙 · [문서 검증](docs/rules/verification.md#변경별-최소-확인) |

## 공통 작업 원칙

- 성공 조건을 먼저 정한다. 해석에 따라 결과가 크게 달라질 때만 확인하고, 요청을 충족하는 가장 단순한 변경에 집중한다.
- [package.json](package.json)의 프로젝트 스크립트는 `bun run <스크립트>`로 호출한다. 설치·Node/pnpm·CI 조건은 검증 규칙을 따른다.
- 날짜·정확한 숫자·결측·공개 상태·종목 식별 계약을 보존한다. 비밀값은 로그·문서·클라이언트·정적 산출물에서 제외한다.
- 기존 수정과 미추적 파일을 보존한다. Git 작업은 현재 요청과 기존 위임 범위에서 변경 내용·branch·remote·검증을 확인하고 수행한다. 이력 재작성·작업 폐기에는 별도 위임이 필요하다.
- DB 접근·쓰기·배포는 요청한 대상과 범위에서 수행한다. R2의 운영 커밋과 업무일은 [`status`](docs/static-export.md#다른-pc에서-데일리-실행)로 확인한다. 다른 프로젝트나 전역 설정 변경은 별도 범위다. 위임한 조사·수정은 읽기 전용 또는 겹치지 않는 파일로 나눠 통합 검토한다.
- 변경에 맞는 검사를 수행하고 실제 결과·기존 실패·미확인 범위를 구분해 보고한다. 도구 접근이 막히면 가능한 로컬 확인을 진행하고 한계를 밝힌다.
- 작업 종료 전에 [작업 흔적 정리](docs/rules/verification.md#작업을-마칠-때)를 확인한다.
- 사용자 교정이나 반복 가능한 실패는 수정·검증한 뒤 [교훈 정리 방법](docs/learnings.md#교훈을-정리할-때)에 따라 해당 기준 문서와 근거를 연결한다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
