# 도구·검증 Rules

## 실행 환경

- [package.json](../../package.json)의 스크립트를 `bun run <스크립트>`로 호출한다. Next.js와 `node --test`는 기존 Node 런타임으로 실행한다. 설치·lockfile·CI 전환은 별도 변경이다.
- 실행 전 `bun --version`·`node --version`·`pnpm --version`을 확인한다. [정적 빌드와 벤치마크](../../scripts/static-tools.cjs)는 [.nvmrc](../../.nvmrc)의 Node 22.24.0과 [packageManager](../../package.json)의 pnpm 10.34.10을 요구한다. [pnpm 설정](../../pnpm-workspace.yaml)의 Node 버전도 일치시킨다. 의존성은 [잠금파일](../../pnpm-lock.yaml)을 따른다.
- 체크아웃 변경 뒤 차트 등 지연 로딩 구간만 실패하면 브라우저 예외·실패 요청과 설치 버전을 대조한다. 버전이 다르면 개발 서버를 멈추고 `pnpm install --frozen-lockfile` 후 다시 실행한다. [주가 차트 회귀](../../tests/detail-candlestick.test.cjs)는 설치된 라이브러리를 사용한다.
- 개발 서버에서 Node 경고와 PostCSS 패닉이 함께 나오면 실행 중인 Node를 확인하고 서버를 재시작한다. 캐시 영향을 확인할 때는 서버를 중지한 뒤 `.next/dev/cache/turbopack`만 비우고 같은 Node로 재시작해 홈 HTTP 응답과 브라우저의 랭킹·CSS 로딩을 비교한다. 평소에는 `.nvmrc`의 Node로 `bun run dev`를 실행한다. nvm을 쓰는 셸에서는 `nvm use`로 전환하고, 해당 버전이 설치되어 있지 않으면 먼저 `nvm install`을 실행한다.
- **프로덕션 빌드 전** `NODE_ENV`를 확인한다. 개발 셸에서 `development`가 상속됐다면 해당 실행에서 해제하거나 `production`으로 지정한다. `bun run build`와 `bun run build:static` 모두에 적용한다.
- 운영 배포와 복구는 [R2 운영 안내](../static-export.md#r2-운영)를 따른다. [Netlify 워크플로](../../.github/workflows/deploy-netlify.yml)는 수동이지만 GitHub 연동 앱도 푸시·PR·머지에 반응할 수 있다.
- **배포를 보류할 때** 푸시 전에 대상 브랜치의 직전 커밋에서 GitHub Actions 실행, commit statuses, check runs를 모두 확인한다. 이 저장소의 `Workers Builds: cd4`는 [R2 워크플로](../../.github/workflows/deploy-r2.yml)와 별개로 푸시에 반응한다. Cloudflare의 [운영 브랜치와 배포 명령](https://developers.cloudflare.com/workers/ci-cd/builds/)을 확인하고, 배포를 막을 수 있는지 불확실하면 로컬에 커밋하고 푸시는 보류한다. `Version ID`는 버전 생성의 증거다. 운영 적용은 `Active Deployment`와 실제 트래픽 비율로 확인한다.
- 배포를 제외하고 푸시할 수 있는 경우 [Workers Builds의 건너뛰기 표시](https://github.com/cloudflare/workers-sdk/discussions/13216) `[skip ci]`는 다른 CI 검사도 건너뛸 수 있다. 적용 전에 필요한 검사를 로컬에서 실행한다. 이 표시와 [Vercel 빌드 제외 조건](../../vercel.json) `[skip vercel]`, [Netlify 제외 표시](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/#skip-a-deploy) `[skip netlify]`의 적용 범위는 다르다. PR은 처음 열 때 제목에 `[skip netlify]`를 넣는다. 브랜치 끝 커밋과 머지 커밋마다 연동별 적용 여부와 최종 결과를 따로 확인한다.
- 관리형 Windows에서 Node 테스트 프로세스 실행이 `spawn EPERM`으로 차단되면 `node --experimental-test-isolation=none --test tests/<파일>.test.cjs`로 필요한 회귀를 확인할 수 있다. 프로세스·포트·심볼릭 링크가 필요한 검사와 파일 격리가 필요한 검사는 별도로 확인하고 결과를 구분한다.

## 명령 선택

| 목적 | 명령과 조건 |
| --- | --- |
| 개발·서버 빌드·시작 | `bun run dev`는 기본 `-H 0.0.0.0`이므로 연결 대상·포트를 확인한다. `bun run build`는 기본 standalone이고 DB 환경이 필요할 수 있다. `bun run start`는 `next start`다. |
| 전체 정적 출력 | `bun run build:static`은 동결 입력·디스크 공간이 필요하다. 생성한 out은 `bun run preview:static`과 `bun run verify:static`으로 확인한다. |
| 로컬 R2 후보 | `bun run build:release`로 전체 후보를 만들고 `bun run build:release:daily`로 후속 릴리스를 만든다. `bun run preview:release`와 [객체 건수·헤더·변경 계획](../static-export.md#로컬-r2-후보)을 확인한다. |
| 정적 성능·SEO | 성능 비교는 `bun run benchmark:static`을 쓴다. 순위·기업·종목의 첫 HTML에서 제목·설명·canonical·공유 태그를 [검색 주소와 사이트맵](../static-export.md#검색-주소와-사이트맵)과 대조한다. [메타데이터](../../tests/page-metadata.test.cjs)와 [두 출력 모드](../../tests/sitemap-output-modes.test.cjs) 회귀를 확인한다. |
| 단위·회귀 | `bun run test`는 Node로 `tests/*.test.cjs`를 실행한다. `bun run test:main`은 메인 캐시·대시보드 두 파일이다. 개별 회귀는 `node --test tests/<파일>.test.cjs`로 선택한다. |
| 정적 분석 | `bun run lint`는 ESLint, `bun run typecheck`는 TypeScript 검사다. |
| 스키마 검증 | `bun run db:check`는 DB 접속 없이 migration 체인을, `bun run test:db`는 독립된 임시 PostgreSQL 18에서 계약을 검사한다. |
| 스키마 변경 | `bun run db:generate`는 SQL·메타데이터를 생성하므로 diff를 검토한다. `bun run db:migrate`와 `bun run db:studio`는 실제 DB를 변경할 수 있어 대상과 요청 범위를 먼저 확인한다. |

## 변경별 최소 확인

| 변경 | 확인할 결과 |
| --- | --- |
| 문서·지침 | 분량과 diff, 상대 링크·절·명령, 중복·충돌과 `git diff --check`를 확인한다. 이동한 문서의 참조와 삭제한 경로·옛 지침을 검색하고 대표 작업을 진입점에서 기준과 근거까지 따라가 본다. 새 세션의 자동 주입 여부는 별도 확인 사항이다. |
| 로직·컴포넌트 | 관련 회귀부터 실행하고 필요에 따라 lint·typecheck를 더한다. 영향이 넓으면 전체 테스트·lint·typecheck와 해당 출력 모드 빌드를 실행한다. 테스트에서만 로드하는 옛 컴포넌트는 실제 화면과 동적 경로를 대조한다. 교체된 경우 유효한 동작 검사를 현재 경로로 옮기고 사용처가 없는 코드와 모의 구현을 함께 정리한다. |
| 공개 결과·DTO | 관련 business-results, data-snapshot-contract, ranking-csv, security-lifecycle 회귀를 선택한다. 값·기준일·0/NULL·큰 수·미공개/0건·revision 변경과 화면/CSV 일치를 확인한다. |
| 스키마·migration | 체인 검사와 필요한 격리 PG18 검사를 수행한다. 지원 환경 부재나 권한 실패를 명시한다. 실제 업무 DB 적용 여부는 [DB 안내](../postgresql.md)에 따라 확인한다. |
| UI | [UI 규칙](ui.md#구현과-확인)에 따라 변경한 흐름을 실제 브라우저에서 확인한다. |
| 정적 출력 | [출력 계약](../static-export.md)에 따라 동결 입력과 출력의 revision·표본 값·JSON/CSV·사이트맵·이동을 대조한다. 빌드는 격리 작업 폴더에서 수행하고 표본·전체 범위를 명시한다. |
| R2 일별 갱신·복구 | [공개 경로](../../tests/r2-site-worker.test.cjs), [전체·데일리·월간 대조](../../tests/static-r2-release.test.cjs), [새 러너에서의 재개·연도 전환](../../tests/static-portable-r2.test.cjs) 회귀를 실행한다. 전 종목 변경은 별도 작업 폴더에서 만든 같은 날짜의 독립 전체 결과와 활성 파일의 경로·본문·헤더를 대조한다. 호스팅 러너의 DB 조회는 [R2 운영 안내](../static-export.md#r2-운영)의 `status`로 확인한다. |
| 운영 배포 확인 | Actions의 완료 커밋·업무일·공개 PUT 건수/바이트와 `smoke`의 버킷·방문자 검증 결과를 확인한다. 데일리 기록에는 새 거래일·정정·무변경 여부를 적는다. 실제 전송량, 보관량, 모의 게시와 예상치를 구분한다. [검증 사례](../r2-release-2026-12-29.md) |
| Temporal 연동 | [데이터 규칙](data-temporal.md#db-변경과-tem-연동)에 따라 tem 입력부터 CD 응답까지 같은 공개 결과를 대조한다. |

통과한 검사는 후속 변경·실패·미해결 문제가 있을 때 다시 실행한다. 실제 확인 결과와 기존 실패, 환경 때문에 확인하지 못한 범위를 기록한다. lint ignore나 테스트 skip으로 실패를 숨기지 않는다.

## 작업을 마칠 때

- `git status --short`와 관련 diff로 제품 변경, 필요한 회귀 검사, 임시 파일을 확인한다. 해당 작업에서 만든 미사용 스크립트·중간 캡처·검증용 데이터만 정리하고, 유지할 테스트는 검증하는 동작과 fixture의 범위가 드러나게 한다. 브라우저 검증용 기록을 주입했다면 검사 전 상태로 복원한다.
- `.static-build/` 전체를 지우지 않는다. [추적 중인 로고 카탈로그](../static-export.md#기업-로고), [Windows 러너 도구](../windows-full-runner.md#이-pc의-설치-상태), 사용 중인 입력과 재개할 후보가 함께 있다. [로컬 정리 계획](../static-export.md#로컬-r2-후보)과 실행별 참조를 확인하고 디렉터리 연결은 따라가지 않는다.
- 현행 지침은 [문서 안내](../README.md#현재-지침과-기준)가 가리키는 한 곳에 두고 다른 문서에서 연결한다. 대체된 지침에 보존할 근거가 있으면 `docs/archive/`로 옮긴다. `.impeccable/`의 시안·캡처, `.next/`·`out/`의 결과와 날짜별 검증은 해당 입력과 환경의 기록이다. 표본 검증·전체 빌드·운영 배포·실제 검색 노출을 구분한다.
