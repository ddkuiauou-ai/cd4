# Next.js 16.5.3과 패키지 업데이트

2026-12-27에 npm 안정 버전을 확인하고 [직접 의존성](../package.json) 33개와 [잠금 파일](../pnpm-lock.yaml)을 갱신했다. Node 22.23.3과 pnpm 10.34.6에서 잠금 파일대로 설치했고, 직접 의존성 54개 모두 선언한 버전과 일치했다.

## Next.js 16.4.6 → 16.5.3

- **Turbopack 빌드**는 여러 CPU 코어를 더 잘 활용하고, 경로가 많은 앱에서 컴파일 중 메모리와 디스크 사용량을 줄인다. Vercel 대시보드의 캐시 없는 컴파일은 183초에서 44초로 줄었다. CD의 기본 빌드에서 이 개선을 사용할 수 있다. [공식 측정 조건과 결과](https://nextjs.org/blog/next-16-5#faster-turbopack-builds)
- **번들 분석**은 `bun run build --analyze`로 빌드와 함께 실행할 수 있다. 합성 입력으로 `.next/diagnostics/analyze`가 생성되는 것을 확인했다. 순위와 상세 페이지에 포함된 차트 라이브러리의 크기와 가져오기 경로를 이 보고서에서 확인할 수 있다. [번들 분석 안내](https://nextjs.org/blog/next-16-5#bundle-reports-can-now-be-generated-during-builds)
- **개발 도구**에는 요청별 컴파일·데이터 조회·렌더링 시간을 보여주는 Request Insights가 추가됐다. `experimental.requestInsights`로 켤 수 있다. Turbopack 캐시 자동 정리는 기본값이 켜짐으로 바뀌었지만 CD는 개발 중 반복 새로고침을 피하려고 `turbopackGc: false`를 지정한다. [Next.js 16.5](https://nextjs.org/blog/next-16-5#request-insights) · [CD 설정](../next.config.ts)
- **보안 수정**은 16.5.2에 포함됐다. 외부 링크 미리 가져오기, 스트리밍 Route Handler의 HEAD 요청, 이미지 최적화 등을 다룬다. 16.5.3에는 MCP 패키지 공개와 Webpack 이전 안내 변경도 포함됐다. [12월 보안 공지](https://nextjs.org/blog/december-2026-security-release) · [16.5.3 릴리스](https://github.com/vercel/next.js/releases/tag/v16.5.3)

운영 R2 후보는 [Webpack으로 빌드](../scripts/build-static-release.cjs)한다. CD에서 두 번들러의 출력과 동작을 확인했다. 아래에 같은 입력으로 빌드한 시간과 파일 차이를 기록했다.

## 함께 갱신한 패키지

| 패키지 | 이전 | 적용 |
| --- | --- | --- |
| `@next/third-parties`, `eslint-config-next` | 16.4.2 | 16.5.3 |
| TypeScript | 5.9.3 | 6.0.3 |
| `@types/react`, `@types/node` | 19.3.0, 22.20.5 | 19.3.4, 22.20.8 |
| Recharts, D3 | 3.10.1, 7.9.0 | 3.11.3, 7.9.2 |
| Motion, Lucide React, Jotai | 14.0.0, 1.54.0, 3.0.1 | 15.0.3, 1.96.0, 3.1.1 |
| Tailwind CSS와 PostCSS 플러그인 | 4.3.3 | 4.3.5 |
| `tailwind-merge`, `tw-animate-css`, `shadcn` | 3.7.0, 1.4.0, 4.21.4 | 3.7.3, 1.5.0, 4.24.1 |
| `jsdom`, `dotenv`, `postgres` | 30.1.2, 18.0.6, 3.4.9 | 31.3.0, 18.0.10, 4.4.0 |

Radix UI 패키지 14개는 각각 최신 안정 버전으로 올렸다. React와 React DOM은 최신 안정 버전 19.3.1이었다. 로컬에 설치된 `lightweight-charts` 5.2.1은 기존 잠금 파일의 5.4.0으로 맞췄다.

ESLint 10.17.0은 `eslint-plugin-import`, `eslint-plugin-jsx-a11y`, `eslint-plugin-react`의 지원 범위를 벗어나 9.39.5를 사용했다. `eslint-config-next`의 TypeScript 요구 범위는 `>=4.8.4 <6.1.0`이다. Node 타입은 실행 환경에 맞춰 22 계열을 사용했다.

## 검증

- Recharts의 키보드 이벤트와 Radix UI의 검색창·툴팁이 브라우저의 DOM 생성자를 사용하도록 테스트 환경을 맞췄다. 대회장은 서버 렌더링 뒤 브라우저에서 Radix 모듈을 다시 불러온다. 로고 검사는 jsdom 31이 계산한 배경색과 그라데이션을 확인한다.
- Windows의 격리 사본에서 `bun run test` 621건이 모두 통과했다. 처음 실패한 로컬 HTTP와 파일 복사 검사는 루프백 접근을 허용하고 cwRsync를 임시 경로에서 실행해 통과했다. `bun run typecheck`, `bun run db:check`, `bun run lint`가 통과했다. ESLint 경고는 변경 전후 모두 9건이었다.
- 합성 종목·기업 각 1개와 2일 이력으로 Webpack과 Turbopack이 각각 46개 항목을 생성했다. `bun run verify:static`에서 공개 페이지 27개, 공유 자산 25개, 사이트맵 3개를 확인했다. 첫 HTML의 제목·설명·대표 주소·공유 태그와 PER 순위의 revision, 종목코드 `000001`, 값 10, CSV의 UTF-8 BOM을 대조했다.
- Chrome에서 두 빌드의 390px·1440px 화면을 확인했다. PER 순위에서 상세로 이동하고 다크 모드 전환, 이력 CSV 다운로드, 기업 개요 이동, 종목 검색과 대회장 진입을 확인했다. 브라우저 오류는 0건이었다.
- 첫 검사에서 standalone은 `bun run build --experimental-build-mode compile`로 서버 파일 생성까지 확인했다. 실제 업무 DB를 이용한 서버 렌더링, 전 종목 빌드와 운영 배포는 이번 검증 범위 밖이다.

## Postgres.js 4.4.0과 PostgreSQL 18.7 검증

개발 서버 종료 후 이전 SWC의 임시 파일을 정리했다. 새 Node 22.23.3 프로세스에서 Next.js와 Windows x64용 SWC가 모두 16.5.3으로 로드됐다.

Postgres.js는 처음에 3.4.9에서 3.4.12로 올렸고 추가 검증 후 4.4.0을 적용했다. 3.4.12는 인증 중 CPU 부담과 잘못된 응답 처리 문제를 개선했다. 4.x는 연결 풀의 대기 시간을 줄이도록 짧은 쿼리를 배분하고, 서버가 롤백한 트랜잭션을 실패로 반환한다. 4.4.0은 트랜잭션 안에서 진행 중인 쿼리를 한꺼번에 취소할 수 있다. CD의 연결 풀은 최대 4개이며 새 스케줄러가 기본으로 켜져 있다. 쿼리 제한 시간과 취소는 호출부에서 별도로 설정하는 기능이다. [3.4.12](https://github.com/porsager/postgres/releases/tag/v3.4.12) · [4.0.0](https://github.com/porsager/postgres/releases/tag/v4.0.0) · [4.1.0](https://github.com/porsager/postgres/releases/tag/v4.1.0) · [4.4.0](https://github.com/porsager/postgres/releases/tag/v4.4.0)

4.x는 SQL 매개변수 타입을 서버가 결정한다. CommonJS 호출부는 `require('postgres').default`를 쓰고, 배열은 `sql.array()` 대신 값 자체에 `::text[]`를 붙여 전달했다. [연결 검사](../scripts/check-static-db-access.cjs) · [저장 계약 검사](../scripts/test-postgres-migrations.cjs)

- 기존 통합 검사 도구는 Unix 소켓을 요구한다. Windows의 임시 사본에서 연결 부분만 임의 포트의 로컬 주소와 임시 인증으로 바꿔 PostgreSQL 18.7을 실행했다. 새 클러스터에서 migration 두 번, 스키마 18개 테이블, 한국 업무일, 큰 정수, 결측·0, 정정, 롤백과 동시 읽기 검사를 통과했다.
- 3.4.12에서도 기존 fixture가 동일 코드로 두 종목을 넣다가 실패했다. 코드당 한 ID를 유지하고 날짜별 이름을 보존하는 현행 계약에 맞춰 중복을 거부하는지 검사했다. [상장 기간 계약](security-lifecycle-contract-2026-10-13.md)
- 합성 종목·기업 각 40개로 서버 조회와 동결 입력의 상세 지표 280개, 기업 40개, 순위 16개, CSV 8개를 대조했다. 공개 헤더 비교에 같은 `publicationHeads`를 사용하고 인접 종목의 기업 로고 값을 포함하자 전 항목이 일치했다. [입력 생성](../scripts/prepare-static.cjs) · [대조 스크립트](../scripts/verify-static-input.cjs)
- 4.4.0 설치 후 프로젝트 루트에서 회귀 621건, 타입 검사, 스키마 검사, 린트가 통과했다. 기존 경고 9건이 남았다. 임시 서버는 종료했다.

## R2 정적 출력 비교

Windows에서 Next.js 16.5.3, Node 22.23.3, 작업자 4개, 동시성 2로 동일한 빌드 ID와 동결 입력을 사용했다. 합성 종목·기업 각 40개 중 상장 종목 38개, 과거 종목 2개였다. 전체 386개 경로 중 다음 거래일에 368개를 다시 생성하고 18개를 재사용했다. 아래는 로컬 후보의 압축 전 크기와 `next build` 시간이다. 네트워크 전송은 수행하지 않았다.

| 항목 | Webpack | Turbopack |
| --- | ---: | ---: |
| 전체 JS 파일 수·바이트 | 100개 · 2,735,550 | 41개 · 2,331,367 |
| 홈 HTML이 참조한 JS | 25개 · 931,402 | 17개 · 923,270 |
| 전체 후보 바이트 | 43,286,374 | 42,106,139 |
| 일별 빌드 시간 | 36.71초 | 19.85초 |
| 일별 페이지 생성 시간 | 12.1초 | 12.1초 |
| 일별 변경 계획 | 629개 · 29,498,453바이트 | 629개 · 28,605,832바이트 |
| 같은 입력을 다른 폴더에서 빌드했을 때 내용이 달라진 HTML | 0/390 | 389/390 |
| 같은 비교에서 교체된 JS·CSS 파일 | 0개 | 35개 |

전체 빌드는 다른 검사와 겹쳐 경과 시간의 편차가 컸다. 일별 빌드는 각 번들러에서 기존 캐시를 사용한 1회 측정이다. 두 후보 모두 이전 거래일의 JS 파일을 재사용했다. Chrome에서 신규·보존 문서의 PER 차트를 실제로 열었다.

현재 R2는 Webpack의 모듈·청크 ID 정규화와 이전 런타임별 지연 로딩 파일 목록을 사용한다. Turbopack은 Webpack 플러그인을 지원하지 않는다. 다른 컴파일 경로에서 Turbopack으로 재빌드하자 이전 과거 종목 페이지의 JS 참조 중 13개가 새 출력에서 사라졌다. 이 경우 기존 런타임에 필요한 파일을 여러 차례 갱신한 뒤에도 보존해야 한다. 운영 후보 빌드는 Webpack을 유지했다. [정규화 설정](../next.config.ts) · [이전 런타임 보존](../scripts/static-release-store.cjs) · [Turbopack 이전 안내](https://nextjs.org/docs/app/guides/migrating/turbopack)
