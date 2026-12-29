# CD — 천하제일 단타대회

국내 주식의 시가총액·PER·PBR·EPS·BPS·배당수익률·주당배당금 전체 순위와
기업·종목 이력을 조회하고 CSV로 내려받는 Next.js 서비스 앱이다.
모바일에서 숫자를 빠르게 읽는 경험과 SEO 유입을 중시한다.
제품 목적은 [PRODUCT.md](PRODUCT.md), 시각 기준은 [DESIGN.md](DESIGN.md)에 있다.
실시간 거래·회원·포트폴리오·대회 참가 기능은 현재 제품 범위로 가정하지 않는다.

에이전트는 [AGENTS.md](AGENTS.md)에서 시작해 작업에 맞는 Rules와 Learnings를 읽는다.
사람을 위한 문서 경로는 [문서 안내](docs/README.md), 개발 절차는
[개발 지침](docs/development-guidelines.md)에 있다.

## 구조와 책임

| 경로·프로젝트 | 책임 |
| --- | --- |
| `app/`, `components/`, `hooks/` | App Router 페이지·서버 렌더링·메타데이터·클라이언트 상호작용 |
| `db/`, `drizzle/` | PostgreSQL 연결, Drizzle 업무 스키마, 버전별 migration |
| `lib/data/`, `lib/select.ts` | 공개 결과·원천 이력 조회, 정확한 DTO, 기존 조회 경로 |
| `lib/business-analysis.ts` 등 | 선택한 화면 기간의 평균·최소·최대·변화 분석 |
| `lib/static-build/`, `scripts/*static*` | 고정 입력 추출, 정적 HTML·공유 JSON·CSV·사이트맵 생성·검증 |
| 별도 `tem` 프로젝트 | 원천 수집·정정·당시 종목 연결, 공식 최신값·회사 합계·순위 계산·검증·공개 |

운영 사이트는 빌드할 때 DB를 읽어 만든 HTML·JSON·CSV를 Cloudflare R2에서 제공한다.
Next.js 서버 모드는 로컬 실행과 서버 렌더링을 지원한다. tem과의 연결 경로는 [데이터 규칙](docs/rules/data-temporal.md)에 있다.

## 운영 배포

[현재 공개 사이트](https://cd4.craigchoi-ktnet.workers.dev/)는 Worker 주소를 사용한다. [검색 주소](docs/static-export.md#검색-주소와-사이트맵)는 정식 도메인을 결정할 때 변경한다.
Mac 또는 Windows에서 전체를 게시하면 평일에는 GitHub Ubuntu가 마지막 성공일 이후의 거래일을 한 번에 반영한다. 수동 정정과 게시 중단 시에는 [누락일과 날짜 정정](docs/static-export.md#누락일과-날짜-정정), 직접 실행 시에는 [다른 PC에서 데일리 실행](docs/static-export.md#다른-pc에서-데일리-실행)을 참고한다.

## 실행과 검사

DB 조회를 사용하는 개발·서버 빌드에는 PostgreSQL 연결이 필요하다. 저장소 루트의 비공개 `.env`에 [DB 연결 안내](docs/postgresql.md#연결-환경변수)에 따라 대상을 설정한다.
기업 개황·업종·공시 인원은 [회사·종목 조회 안내](docs/postgresql.md#회사와-종목-데이터를-찾는-법), 국민연금·공단 업종 검증 자료는 [KO 업종 적재 확인](docs/postgresql.md#2026년-10월-ko-업종-적재-확인)에서 찾는다.
처음 설치하거나 잠금파일이 달라졌을 때는 [지정된 Node와 pnpm](docs/rules/verification.md#실행-환경)으로 `pnpm install --frozen-lockfile`을 실행한다. 프로젝트 스크립트는 Bun으로 호출한다.

```sh
bun run dev
bun run test
bun run test:main
bun run lint
bun run typecheck
bun run build
bun run start
```

로컬에서 운영 형식의 파일을 확인할 때는 [R2 후보 빌드와 미리보기](docs/static-export.md#로컬-r2-후보)를 사용한다.
독립적인 Next.js `out/` 출력과 수동 Netlify 경로는 [일반 export 안내](docs/static-export.md#기존-전체-정적-출력과-확인)를 따른다.
기본 `bun run build`는 standalone 서버 출력을 생성한다.

## 데이터 계약

공식 값·회사 합계·순위의 공개 기준, 업무일·정확한 숫자·결측 처리는 [데이터 규칙](docs/rules/data-temporal.md)을 따른다. 종목 식별·상장기·기업 구성과 검색 대상은 [상장 기간 계약](docs/security-lifecycle-contract-2026-10-13.md#웹-조회)에 있다.

DB 접속 없이 migration 체인을 검사하려면 `bun run db:check`, 임시 PostgreSQL 18에서 저장 계약을 확인하려면 `bun run test:db`를 사용한다. 실제 DB 적용은 [설치 안내](docs/postgresql.md)를 따른다.

## UI와 기여

화면 작업은 [UI 규칙](docs/rules/ui.md)에서 시작한다. 변경 범위와 Git 위임은 [공통 작업 원칙](AGENTS.md#공통-작업-원칙), 재사용할 교훈은 [Learnings](docs/learnings.md)를 따른다.
