# cd4 PostgreSQL 18 설치와 업무 데이터 계약

> 현재 작업은 [데이터·Temporal Rules](rules/data-temporal.md)와 [검증·실행 Rules](rules/verification.md)를 먼저 읽는다. 스크립트는 `bun run <script>`로 호출하되 기존 Node 실행기를 유지한다. `packageManager`·lockfile·CI는 아직 pnpm 기준이며 Bun 설치 전환은 완료되지 않았다.

이 문서의 **0000 → 0002 설치·14개 테이블·DCD 상태는 2026-10-07의 기록**이다. 현재 설치 판단은 [schema](../db/schema-postgres.ts), [migration journal](../drizzle/meta/_journal.json), 실제 SQL과 대상 DB의 적용 이력을 함께 확인한다.

당시 변경은 **신규 빈 PostgreSQL 18 업무 DB**에 설치했다. 기존 데이터 이전·정리·baseline은 그 범위에 포함하지 않았다. 앱은 Drizzle ORM의 `postgres-js` adapter와 `postgres` driver를 사용한다.

입력 형식과 값·결측·정정·공개 규칙은 [CD → tem 업무 데이터 저장 계약 v2](cd-business-schema-contract-2026-10-07.md), 종목 식별과 기간은 후속 [lifecycle 계약](security-lifecycle-contract-2026-10-13.md)을 함께 읽는다. 최신 tem 운영 규칙과 과거 보관·근거 요구의 차이는 [데이터·Temporal Rules](rules/data-temporal.md)에서 확인한다. 당시 검증 범위는 [검증·실제 DCD 적용 기록](cd-business-schema-verification-2026-10-07.md), 결정 배경은 [최소 변경 계획](cd-business-schema-web-plan-2026-10-07.md)에 있다.

## 회사와 종목 데이터를 찾는 법

개발 DB 이름은 `dcd`다. 그 안에서 `public`과 `cd_company_research`는 테이블을 묶는 두 스키마다. 회사 한 곳에 보통주와 우선주 등 여러 종목이 연결될 수 있다. 회사 자료를 합칠 때는 `company_id`, 특정 종목의 분류나 상장 이력을 볼 때는 `security_id`를 사용한다.

```mermaid
flowchart LR
    company["회사 · company"] -->|company_id| security["종목 · security"]
    company --> profile["출처별 회사 개요"]
    company --> finance["DART 연간 재무"]
    company --> workforce["DART 공시 인원"]
    company -->|회사·사업장 업종| industry["업종 배정 · industry_observation"]
    security -->|종목 업종| industry
    security --> period["상장 기간"]
    codebook["분류표 · industry_classification_code"] -. 코드 해석 .-> industry
```

| 알고 싶은 내용 | 테이블 | 한 행이 뜻하는 것 |
| --- | --- | --- |
| CD 회사 이름·대표 개요 | `public.company` | CD 회사 한 곳. 업종·설립일·홈페이지 등 상세 화면에 쓰는 대표값 |
| 종목과 상장 기간 | `public.security`, `public.security_listing_period` | 각각 종목 하나와 그 종목의 한 차례 상장 기간. `security.ticker`는 거래 종목코드 |
| 회사의 원천별 개요 | `cd_company_research.company_profile_observation` | 한 출처가 특정 자료일에 제공한 회사 개황. 대표자·등록번호·주소·결산월 등이 개별 열 |
| 출처별 업종 배정 | `cd_company_research.industry_observation` | 한 주체에 어느 기관이 어떤 체계·단계의 업종을 부여했는지 기록한 한 건 |
| 분류 코드의 뜻 | `cd_company_research.industry_classification_code` | 공식 분류표의 한 판본·단계·코드. 명칭과 상위 코드로 계층을 조회 |
| 연간 재무 | `cd_company_research.dart_annual_account_fact` | 한 법인의 한 사업보고서에서 추출한 연결 또는 별도 재무제표의 계정 한 항목. 접수번호·기간·통화·금액을 보관 |
| DART 공시 인원 | `cd_company_research.dart_workforce_observation` | 한 공시 법인·접수번호·인원 기준일의 표 한 종류. 직원 현황, 임원 명부, 미등기임원 보수표의 인원을 각각 기록 |

업종을 조회할 때는 먼저 대상(`subject_kind`)을 고른다. `issuer`는 DART·KIND의 회사 업종, `security`는 KRICS·KRX 일반·KIS·GICS의 종목 업종, `filing_member`는 KO 고객 발행이나 기관 원천에서 확인한 개별 신고 사업장의 업종이다. 사업장이 여러 곳이면 한 회사에 같은 자료월의 신고 행이 여러 개 있을 수 있다. `source`는 제공 기관이나 자료, `scheme`은 분류체계, `classification_level`은 섹터·산업군 등의 단계다. `as_of`는 자료 기준일이다. 내부 GICS 원본과 종목별 원본 확인용 뷰는 각각 `gics_source_response`, `gics_source_security`에 있고, 실제 배정값은 같은 공통 업종 테이블에 있다.

종목코드 `005930`으로 삼성전자의 KRICS 배정을 찾는 예다. 2026-12-04 자료에서 섹터 `50 정보기술`과 산업군 `5030 반도체 및 디스플레이`가 각각 한 행이다.

```sql
SELECT s.ticker, o.as_of, o.classification_level, o.code, o.name
FROM public.security AS s
JOIN cd_company_research.industry_observation AS o USING (security_id)
WHERE s.ticker = '005930' AND o.scheme = 'KRICS'
ORDER BY o.as_of DESC, length(o.code);
```

KO의 개발 DB는 `dnps`다. 이곳에서 TEM은 국민연금 월별 신고와 근로복지공단 연간 자료로 사업장을 식별하고 어느 법인에 귀속되는지 확인한 뒤 기업·월별 발행본을 만든다. KO 고객이 쓰는 법인 참조값은 `nps_entity_id`다. CD는 고객 API에서 받은 업종을 `dcd`에 저장한다. 국민연금 신고에 업종이 있고 공단 자료에 업종이 없으면 그 신고 건에는 국민연금 업종 한 행만 생긴다. 공단 자료로 10자리 사업자번호를 확인하는 것과 공단 업종을 확인하는 것은 별개다.

DART 공시 고유번호(8자리), 법인등록번호(13자리), 사업자등록번호(10자리), 거래 종목코드(6자리)는 서로 용도가 다르다. CD와의 연결을 확정하기 어려운 원천 행은 보존하고 `company_id`나 `security_id`를 비워 둔다. 특정 회사에 연결된 행만 집계할 때는 이 차이를 고려한다.

신고 사업장 업종을 조회할 때 `nps`·`comwel`은 KO 고객 발행 관측, `nps_source`·`comwel_source`는 내부 원천 관측이다. 국민연금의 `999999`/`BIZ_NO미존재사업장`과 `000000`/`해당없음` 조합은 실제 업종에서 제외한다. 다른 업종코드의 명칭이 공란인 경우 코드로 조회할 수 있다.

```sql
SELECT company_id, source, as_of, code, name, source_ref
FROM cd_company_research.industry_observation
WHERE subject_kind = 'filing_member'
  AND source IN ('nps', 'comwel', 'nps_source', 'comwel_source')
  AND company_id IS NOT NULL
  AND NOT (source IN ('nps', 'nps_source') AND (
    (code IS NOT DISTINCT FROM '999999' AND name IS NOT DISTINCT FROM 'BIZ_NO미존재사업장')
    OR (code IS NOT DISTINCT FROM '000000' AND name IS NOT DISTINCT FROM '해당없음')
  ));
```

직원 수를 읽을 때는 인원 기준일(`observed_on`)과 공시 접수일(`filed_on`)을 함께 본다. 분기보고서에 인원이 비어 있으면 해당 공시는 `NULL`로 남는다. 아래 예시는 삼성전자가 실제 숫자를 공시한 가장 최근 기준일을 찾는다. 임원 명부의 인원(`executive_count`)과 보수표에 기재된 미등기임원 인원(`unregistered_executive_compensation_count`)은 별도 관측이다. 공시가 밝힌 직원 집계 범위는 `employee_unregistered_executive_coverage`에 기록한다. 미등기임원이 직원에 이미 포함될 수 있으므로 세 숫자를 합하지 않는다. 국민연금의 가입자 수는 월별 보험 지표로 이 공시 수치와 구별한다.

```sql
SELECT observed_on, filed_on, employee_count, count_method, source_ref
FROM cd_company_research.dart_workforce_observation
WHERE corporation_code = '00126380'
  AND source_kind = 'employee_status'
  AND employee_count IS NOT NULL
ORDER BY observed_on DESC, filed_on DESC, receipt_number DESC
LIMIT 1;
```

2026-12-07 적재분에서 이 조회의 결과는 2026-06-30 기준 직원 129,200명, 접수일 2026-08-14다. 같은 회사의 3분기 직원 표에는 인원이 비어 있다. 회사 상세의 기존 `public.company.employees`는 기준일을 제공하지 않으므로 이번 공시 인원은 위 관측 테이블에서 읽는다. [삼성전자 반기보고서](https://www.samsung.com/sec/ir/reports-disclosures/public-disclosure/4045/)

2026-12-07에 개발 DCD에서 읽기 전용으로 확인한 적재 수다.

| 관측 자료 | 당시 적재 수 |
| --- | ---: |
| 회사 개황 (DART 국문·영문·엑셀, KIND) | 9,921행 |
| DART 연간 주요계정 | 290,276행, 2,662법인 |
| DART 직원 현황·임원 명부·미등기임원 보수표 | 47,052행 |
| KRX GICS 내부 업종 배정 | 5,088행, 2,544종목의 섹터·산업군 |

## 2026년 10월 KO 업종 적재 확인

2026-12-07 개발판 기준 KO 고객 API는 2,530개사의 발행본을 반환했고, DCD는 출처별 관측 5,027행을 저장했다. 국민연금 2,721행 중 상태 132행을 빼면 실제 업종은 2,589행이다. 명칭이 비어 있는 실제 코드 3행을 포함한다. 공단은 2,306행이다. 이전 5,026행은 한화M&S(`0220W0`)의 국민연금 발행 관측 1행을 추가하기 전의 수치다.

원천 재심은 **시작 시 미발행이던 139개사**를 대상으로 했다. 이 중 128개사의 내부 원천 482행을 적재했다. 국민연금 2026년 10월 144행(86개사), 공단 2025-12-31 고용보험 338행(126개사)이다. 양쪽 84개사, 국민연금만 2개사, 공단만 42개사, 양쪽 미확인 11개사다. 공단의 국내 연락사무소 두 행은 확인한 회사와만 연결했다. 한화M&S가 이후 발행되어 현재 고객 발행 보류는 138개사다. 같은 신고가 내부와 발행 관측에 있으면 조회 목적에 맞는 출처를 고르고 합계에는 한 번만 반영한다.

형제 `tem` 체크아웃의 [139사 판정 TSV](../../tem/data/nps/reviews/issuers/2026-10/cd-hold-source-industries/139사-기관별-업종-판정.tsv), [최종 원천 482행 JSON](../../tem/data/nps/reviews/issuers/2026-10/cd-hold-source-industries/source-industries.json), [재심 방법·증거](../../tem/data/nps/reviews/issuers/2026-10/cd-hold-source-industries/업종-재심-방법.md)에서 판정과 원천을 확인한다. [151사 재심 기록](../../tem/data/nps/reviews/issuers/2026-10/cd-hold-reassessment/재심-방법과-검증.md)의 국민연금 기존 검증 번호로 역조회한 40개사는 당시 대조 범위다. 이 기록은 139사 원천 재심과 한화M&S 후속 발행 이전 시점을 다룬다. 최초 2,517사, 추가 12사, 한화M&S 1사의 응답은 [고객 API 증거 폴더](../../tem/data/nps/reviews/issuers/2026-10/cd-customer-api-evidence/)에 보존한다.

CD의 로컬 `.static-build/company-research/`에 고객 API 응답 합본(`ko-customer-api-final.json`), DCD 발행 적재본(`ko-customer-dcd-final.json`), DCD 원천 적재본(`ko-source-observations-final.json`)을 보존한다. 기관 원천 JSON의 원래 조회 시각과 DCD 단계별 실제 관측 시각은 일부 다르다. CD 읽기 대사에는 DCD 적재본을 사용한다.

### 로컬 재현 도구와 보존 자료

- `prepare.mjs`는 최초 2,517사 고객 응답(`ko-customer-api-initial-2517.json`)과 당시 DART·KIND 입력을 읽어 `company-research-input.json`을 만든 준비 도구다. 최종 KO 적재본은 위의 세 합본에서 확인한다. DB 쓰기 도구는 [회사 조사 적재 스크립트](../scripts/import-company-research.mjs)다.
- `workforce/`에는 공식 XLS와 시점별 정제 입력을 보관한다. `html`, `officers`, `fallback`, `historical`, `refined-v2`의 32개 입력은 `dart_workforce_observation.source_dataset_sha256`이 실제 가리키는 자료다. [수집기](../scripts/collect-dart-workforce.mjs)와 [적재기](../scripts/import-dart-workforce.mjs)를 사용하며, `workforce/evidence-readback.ts`로 적재된 체크섬을 읽기 대조할 수 있다.

## 파일과 2026-10-07 설치 순서

| 파일 | 역할 |
|---|---|
| [db/schema-postgres.ts](../db/schema-postgres.ts) | 현재 PostgreSQL 테이블·타입·enum·키·CHECK·관계 선언 |
| [db/connection.ts](../db/connection.ts) | 앱과 Drizzle CLI의 연결 설정 해석 |
| [db/index.ts](../db/index.ts) | 앱의 PostgreSQL 연결 |
| [drizzle.config.ts](../drizzle.config.ts) | DB 연결 없이 SQL·snapshot을 생성/검사하는 설정 |
| [drizzle.connection.config.ts](../drizzle.connection.config.ts) | `.env`와 환경변수를 사용하는 migration·Studio 설정 |
| [0000_postgresql_init.sql](../drizzle/0000_postgresql_init.sql) | 최초 13개 테이블 설치 |
| [0001_business_result_contract.sql](../drizzle/0001_business_result_contract.sql) | 업무 계약 보완과 `result_publication` 신규 테이블 설치 |
| [0002_simplify_publication.sql](../drizzle/0002_simplify_publication.sql) | 사용자 정의 함수 4개·trigger 8개 제거, 단순 CHECK 3개 추가 |
| [drizzle/meta](../drizzle/meta) | 현재 migration snapshot과 journal; 당시 검증은 0000~0002 범위 |

당시 빈 DB에 **0000 → 0001 → 0002** 순서로 적용했다. 당시 최종 테이블은 14개였다: `company`, `pension`, `display_name`, `search_name`, `security`, `price`, `marketcap`, `bppedd`, `stockcodename`, `tmp_bppedds`, `tmp_marketcaps`, `tmp_prices`, `security_rank`, `result_publication`.

0002는 0001에 설치했던 사용자 정의 공개 검증 함수·trigger를 모두 제거한다. 최종 DB는 PK/UNIQUE/FK와 행 자체 날짜·숫자·값/상태 CHECK를 유지하고, 결과 종류 및 순위 key를 확인하는 단순 CHECK 세 개를 추가한다. 세 publication FK의 initially deferred 설정과 migration 기록은 유지하므로 **설치 SQL을 schema push로 대체하지 않는다.** 공개 묶음의 건수·revision·계산 ID·기준일 일치, revision 증가와 재시도 규칙은 tem writer가 검증하며 DB trigger가 대신 강제하지 않는다.

설치 SQL은 시장 데이터를 채우지 않는다. tem이 원천과 검증된 공식 결과를 같은 DB에 기록한다. 헤더가 없으면 CD는 미공개를 표시하며, 공개 헤더와 포함 건수 0은 완료된 0건으로 표시한다.

## 역할과 데이터 의미

- **CD**: 업무 schema·설치 SQL·제약·DTO·웹 조회/표시. 선택 기간 평균·최소·최대·변화율 같은 화면 분석도 CD가 수행한다.
- **tem**: 원천 수집·정제·당시 종목 연결·제공 대상/누락 판단·재적재/정정. 공식 최신값·마지막 제공값·회사 합계·순위와 제외의 계산·검증·공개도 tem이 수행한다.
- **tem 운영 저장소**: Workflow·실패·시도 이력과 수집·연결·계산 상태. 현재 tem의 보관 방식은 해당 프로젝트 규칙을 따른다. 과거 계약의 `source_ref` 표현만으로 정상 원문 파일·전체 mapping snapshot·hash 원장을 새로 요구하지 않는다.

원천 업무키는 `price/marketcap/bppedd`의 `(date, exchange, ticker)`다. `security_id`는 nullable 연결 속성이며 업무키에 넣지 않는다. 미연결 과거 자료도 중복 없이 보존한다.

KRX 일별 업무 날짜는 **Asia/Seoul 자정의 timestamptz**다. 예: `2000-01-04T00:00:00+09:00`. DTO는 한국의 `YYYY-MM-DD`를 사용한다. 실제 공개·수정 시각은 UTC ISO로 전달한다. 역사적 토요일 거래를 막지 않는다. 분봉·크립토는 현재 계약에 포함하지 않으며, 종목 상장기 `period`는 후속 lifecycle 계약을 따른다.

여섯 지표는 nullable 값과 필수 상태로 원천 실제 0·음수, 미제공과 미지원을 구분한다. 원천 행 부재를 가짜 0/NULL 행으로 만들지 않는다. 최신 결측과 마지막 실제 제공값은 별도로 저장·표시한다.

거래량·시총·주식수·revision 등 `bigint`는 Drizzle `bigint`로 읽는다. 회사 합계와 순위 값의 `numeric`은 문자열로 읽는다. API/JSON/CSV에는 **정확한 십진 문자열**을 사용하며 큰 정수를 JS `Number`로 변환하지 않는다. 원천 OHLC·여섯 지표의 double precision은 유한 number 또는 NULL이다.

공식 공개는 tem이 같은 publication key의 writer를 직렬화하고 expected revision과 입력 유효성을 확인한 뒤 대상 `security/company/security_rank` 결과와 `result_publication`을 한 트랜잭션에서 교체한다. COMMIT 전에 실제 건수·포함수·전 결과행 식별자·업무일을 key별 한 번 검증하고 실패하면 rollback한다. CD는 현재 헤더와 식별자가 맞는 결과를 단일 SQL 또는 REPEATABLE READ로 조회한다. 이전 revision 요청에는 갱신을 안내한다. 과거 공식 revision 전체 보관 구조는 없다. 원천 이력의 현재 정정본과 마지막 공식 공개본의 입력 시점은 다를 수 있다.

## 연결 환경변수

저장소 루트의 비공개 `.env`에 연결을 설정한다. 자격 증명은 Git에 커밋하지 않는다.

공시 개황·재무·인원 수집 도구는 `OPENDART_API_KEY`를 사용한다. KO 고객 조회는 `NPS_API_BASE_URL`로 대상을 지정하고 `NPS_API_KEY`로 인증한다. 수동 Vercel 업로드에서 루트 `.env`와 로컬 원천·검증 폴더 `.static-build`는 제외한다.

1. 비어 있지 않은 `DATABASE_URL`이 있으면 우선한다. `postgres://` 또는 `postgresql://` URL만 허용하며 `sslmode`도 반영한다.
2. URL이 없으면 `POSTGRES_HOST`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`를 설정한다. `POSTGRES_PORT` 기본값은 `5432`다.

```dotenv
DATABASE_URL="postgresql://cd4_user:password@localhost:5432/cd4"
```

URL의 사용자명·비밀번호에 예약 문자가 있으면 인코딩한다. 개별 `POSTGRES_*` 변수에는 원래 값을 사용한다. PostgreSQL 자격 증명에 `NEXT_PUBLIC_` 접두사를 붙이지 않는다.

Drizzle CLI는 `dotenv`로 `.env`를 읽고 이미 주입된 환경변수를 우선한다. `.env.local`을 자동으로 읽는다고 가정하지 않는다. 앱은 Next.js의 `.env*` 로딩 순서를 따른다. 앱과 설치 명령의 **host·port·DB·계정**이 같은 대상을 가리키는지 확인한다. DCD를 지정해도 기존 `DATABASE_URL`이 다른 DB를 가리키면 URL이 우선하므로 먼저 제거하거나 고친다.

기업 로고를 원격에서 제공하는 빌드에서는 `NEXT_PUBLIC_COMPANY_LOGO_ORIGIN`에 로고 버킷 또는 Worker의 공개 HTTPS origin을 설정한다. 로컬 로고를 사용하는 개발 환경에서는 비워 둔다. [로고 수집·게시 설정](static-export.md#기업-로고)

## 연간 주요계정 연구 데이터

DCD의 `cd_company_research.dart_annual_account_fact`는 확인된 법인의 OpenDART 사업보고서(`11011`) 당기 주요계정을 보관한다. 2015년 이후 제공되는 [금융감독원 영문 다중회사 주요계정 API](https://engopendart.fss.or.kr/guide/detail.do?apiGrpCd=DE003&apiId=AE00034)의 연결(`CFS`)·별도(`OFS`) 범위를 그대로 유지한다. 사업연도와 당기 결산말의 연도가 일치하는 행만 저장하며 실제 결산 시작일·종료일과 기간 문구를 보존한다. 재무상태표의 시점 관측에는 시작일이 없다.

같은 법인·사업연도라도 접수번호가 다르면 별개로 남긴다. 계정명·원천 순서·재무제표·연결 범위가 다른 행은 중복 합산에 사용하지 않는다. 원천 `Sales`와 금융사의 이자수익·순이자손익·순수수료수익은 각각의 보고 항목으로 보관한다. 금액은 원문과 정확한 PostgreSQL `numeric`을 함께 저장하고, 원천 통화나 `0`을 보존한다. 빈값과 `-`는 숫자 `NULL`이다.

`bun run scripts/import-dart-annual-research.mjs <원본-응답-폴더> <검토된-법인-명부.json>`으로 원본 해시와 자료 범위 및 제외 건수를 확인한다. 원본 옆의 `YYYY-NN.meta.json`에는 요청 사업연도, 회사 고유번호 범위, 원천 endpoint, 관측 시각, SHA-256을 둔다. 같은 파일명에서 `.meta`를 뺀 JSON이 공식 원본이다. 검토된 명부는 회사 고유번호(`corp_code`), 종목코드(`stock_code`), DCD 회사 식별자(`company_id`)를 담는다. 끝에 `--write`를 지정하면 DCD 전용 트랜잭션으로 적재한다. 같은 접수·계정으로 동일 값을 재적재하면 기존 행을 재사용하며, 저장된 값과 충돌하면 롤백한다.

이 테이블은 내부 연구 데이터다. CD 공개 순위·정적 출력·CSV에 공급하는 재무지표의 출처는 기존 업무 계약을 따른다.

## 저장소 명령

| 명령 | 범위 |
|---|---|
| `bun run db:generate` | DB 연결 없이 schema와 snapshot으로 후속 SQL/meta 생성 |
| `bun run db:check` | DB 연결 없이 migration chain 검사 |
| `bun run db:migrate` | 지정한 DB에 미적용 설치 SQL과 migration 기록 반영 |
| `bun run db:studio` | 지정한 DB를 Studio에서 조회·편집 가능하게 열기 |
| `bun run test:db` | 독립 임시 PostgreSQL 18 클러스터에서 설치와 업무 계약 검증 |

`db:check` 통과는 실제 업무 DB 설치의 증거가 아니다. `test:db` 통과도 업무 DB 적용이나 실제 tem 데이터의 계산 정확성을 입증하지 않는다.

## 격리 PostgreSQL 18 검증

Node는 [프로젝트 실행 환경](rules/verification.md#실행-환경)을 따른다. 테스트는 같은 디렉터리에 있는 PostgreSQL **18** `initdb`·`pg_ctl`만 선택한다. `CD_TEST_PG_BIN`, Homebrew `postgresql@18/bin`, `PATH` 등을 찾으며 실행한 서버의 실제 major version도 검사한다.

```sh
CD_TEST_PG_BIN=/opt/homebrew/opt/postgresql@18/bin bun run test:db
```

PostgreSQL 18이 없거나 지원하지 않는 Node/OS·root 계정이면 실패한다. **설치되지 않은 환경을 숨은 skip으로 성공 처리하지 않는다.** 다른 PostgreSQL 버전으로 대신 검증하지 않는다.

테스트는 고유 Unix socket만 사용하는 새 임시 클러스터를 만들고 TCP 수신을 끈다. 앱 `.env`를 읽지 않고 PostgreSQL 연결 환경변수도 제거한다. 기본 실행은 끝나면 서버와 임시 디렉터리를 정리한다. 명시적인 `CD_TEST_KEEP_CLUSTER=1`은 성공한 합성 fixture를 화면 검증용으로 잠시 보존하며, 사용 후 출력된 data 경로에 `pg_ctl stop`을 실행하고 임시 폴더를 삭제한다.

전체 migration의 카탈로그를 비교할 때 `0002`에서 제거한 공개 검증 trigger와 `0003`에서 추가한 상장기 중첩 방지 trigger를 구분한다. 상장기의 중첩 방지 계약은 [상장 기간](security-lifecycle-contract-2026-10-13.md)을 따른다.

이 검사는 cd4의 저장 계약 검증이다. 별도 tem 프로젝트의 실제 날짜별 DCD 검증 절차를 대신하지 않으며, 이 fixture를 실제 DCD에 연결하지 않는다. 문서만 바꾸는 작업에는 DB 검사를 일괄 실행하지 않는다.

**2026-10-07 실측:** PostgreSQL 18.6 / Node 22.23.3에서 **1 pass / 0 fail / 0 skip**으로 설치·재실행과 14개 테이블·286개 컬럼·71개 보조 index·12개 FK·168개 CHECK를 검증했다. CD 검증 함수·사용자 trigger는 0개다. 업무키·NULL 종목 연결·한국 날짜·0/음수/결측·정정·공개 0건·정확한 ORM→DTO 숫자·원자 교체와 읽기 경쟁도 통과했다. key 잠금·expected revision·최종 검증·rollback은 **테스트 전용 writer**로 확인했으며 실제 tem writer 검증이 아니다. 자세한 범위와 제한은 [검증 기록](cd-business-schema-verification-2026-10-07.md)을 따른다.

## 신규 빈 업무 DB 설치

1. PostgreSQL **18**의 전용 빈 DB와 설치 권한을 가진 계정을 준비한다.
2. 설치된 의존성과 `.nvmrc`의 Node 런타임을 확인하고 대상 연결을 설정한다. 새 의존성 설치는 pnpm lock과 Bun 호출 규약의 불일치를 먼저 해결하는 별도 작업이다.
3. 실제 서버 버전·연결 대상·빈 업무 schema와 migration 기록을 확인한다.
4. 현재 schema·journal·전체 SQL 체인과 미커밋 작업을 검토하고 `bun run db:check`, 필요한 `bun run test:db`를 실행한다. 진행 중인 SQL을 검토 없이 적용하지 않는다.
5. 대상 DB와 작업 범위가 확인되면 `bun run db:migrate`로 검토한 미적용 migration을 적용한다. 과거 0002에서 끝난다고 가정하지 않는다.
6. 실제 catalog·migration 기록을 해당 시점의 schema·snapshot 및 수동 SQL 제약과 대조한다. 과거 14개 테이블 기준을 현재 정답으로 사용하지 않는다.
7. 현행 저장·lifecycle 계약에 맞춰 tem이 원천과 공식 결과를 기록한 뒤 CD의 값·상태·날짜·revision을 대조한다.

설치 때 SQL을 다시 생성할 필요는 없다. 자동 baseline이나 기존 데이터 이전을 수행하지 않는다. 대상에 이미 업무 테이블이나 데이터가 있으면 이 빈 설치 절차를 적용하지 않는다.

## 2026-10-07 실제 적용 기록

아래는 당시 실행과 관측이다. 이미 0001까지 설치한 DCD에는 당시 명령 `pnpm db:migrate`로 미적용 0002만 반영했으며 DB를 다시 만들지 않았다.

**당시 적용 상태: 실제 DCD에 0002까지 반영 완료.** 대상은 `192.168.50.27:25433/dcd`, 계정은 `silla`, 서버는 PostgreSQL 18.6이었다. 사전 확인에서 업무 테이블·migration 기록이 없는 빈 DB와 설치 권한을 확인하고 0000 → 0001을 설치한 뒤, CLI로 0002를 후속 적용했다(exit 0). 재실행도 exit 0이며 추가 적용 없이 종료했다. 0000/0001 SQL과 hash는 변경하지 않았다.

**2026-10-07 05:16:56 KST**에 실제 catalog에서 14개 테이블·286개 컬럼·71개 보조 index·12개 FK·168개 CHECK·6개 enum, CD guard 함수 0개·public 사용자 trigger 0개를 확인했다. 모든 제약 validated, 모든 index valid/ready, 세 publication FK initially deferred와 세 migration hash 일치를 확인했으며 업무 테이블 14개는 모두 0건이다. PCD에는 접속·적용하지 않았다.

실제 DCD 연결 Next.js production 빌드를 통과했고 개발 3001과 standalone 3107에서 각각 순위 HTML 10개(200, 미공개), CSV 2개(404, 미공개), 검색 JSON(200, `[]`)을 확인했다(총 26개 통과). 당시 개발 3001은 재시작 후 정상 구동했다. 격리 PG18 검증과 130개 단위/회귀 테스트·typecheck·db:check도 통과했다. **그 검증에서는 실제 tem writer·원천 적재·공식 계산·CD 데이터 대조를 확인하지 않았다.** 현재 상태나 이후 통합 성공 여부는 이 기록으로 확정하지 않는다.

## 후속 변경

schema를 바꾸면 후속 SQL과 snapshot·journal을 함께 남기고 `db:check` 및 PG18 계약 검증을 수행한다. 수집 writer와 웹이 따르는 입력 의미를 [CD → tem 계약](cd-business-schema-contract-2026-10-07.md)에 함께 반영한다. 이미 적용한 SQL을 수정하거나 적용 이력을 임의로 채우지 않는다.

[이전 DAG 연동 문서](archive/dag-integration-2026-10-04.md)는 기존 생산자·구조의 조사 기록이다. 현재 tem writer의 구현·실행법은 [데이터·Temporal Rules](rules/data-temporal.md)에 연결한 별도 프로젝트 지침을 따른다.
