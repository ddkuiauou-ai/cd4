# 데이터·Temporal Rules

## 책임과 실제 연결

CD는 업무 스키마·migration·조회·DTO·표시와 선택 기간 분석을 담당한다. 별도 tem은 수집·정정·날짜별 종목 연결·공식 최신값과 마지막 제공값·회사 합계·순위 계산·검증·공개를 담당한다.
연결점은 공용 업무 DB다. CD에서 직접 호출하는 Workflow·webhook은 확인되지 않았다. `result_publication`은 업무 결과의 공개 헤더이며 Worker 실행 상태는 tem에서 확인한다.

## 보존할 저장·조회 계약

- [저장 계약](../cd-business-schema-contract-2026-10-07.md)과 [상장기 계약](../security-lifecycle-contract-2026-10-13.md)을 [현재 스키마](../../db/schema-postgres.ts)·[migration journal](../../drizzle/meta/_journal.json)과 대조한다. SQL은 snake_case, Drizzle/TypeScript는 camelCase다.
- 업무일은 Asia/Seoul 자정과 DTO `YYYY-MM-DD`, 공개·갱신 시각은 실제 시점으로 처리한다. UTC 문자열 앞 10자리 추출이나 일괄 9시간 보정을 피한다.
- bigint·numeric·revision은 정확한 십진 문자열을 유지한다. 금융 원값의 JS Number 변환 손실과 NaN·Infinity를 막는다. 유효한 0·음수, NULL과 미제공 상태, 최신값과 마지막 제공값을 구분한다.
- [공개 조회](../../lib/data/publication.ts)는 읽기 전용 REPEATABLE READ에서 헤더와 행의 key·revision·calculationId·scope·metric·asOf를 맞춘다. 미공개·공개 0건·조회 오류를 구분한다. [순위 CSV](../../lib/data/ranking-export.ts)는 미공개 404, revision 변경 409, 포함 건수를 검사한다.
- 공식 회사 합계와 순위는 공개 결과를 사용한다. 선택 기간 분석은 실제 관측 표본·범위·같은 관측의 값과 날짜를 표시한다. CSV는 제공 대상 전체·정확한 값·코드 선행 0·UTF-8 BOM을 유지한다.
- 코드당 SID 하나에 여러 상장 기간과 이름 사건을 연결한다. 상장일은 포함하고 상폐일은 제외한다. `?period=`는 같은 종목의 지표 이동에만 이어 주고 다른 종목으로 이동할 때는 뺀다. 과거 상장기에는 현재 공식값·순위·회사 합계를 섞지 않는다.
- 기업 구성 종목과 공통 검색은 [각각의 공개 기준일과 헤더 부재 시 대체 기준](../security-lifecycle-contract-2026-10-13.md#웹-조회)을 서버·정적 추출에 동일하게 적용한다. 상세 대표 URL과 사이트맵은 [전체 식별자 목록](../static-export.md#데이터와-화면)을 사용한다.

## 상세 가격과 주당 단위

- [수정주가 처리](../../lib/adjusted-price.ts)를 서버와 정적 추출에 함께 적용한다. 거래가 없거나 수정종가가 없으면 비워 둔다. 2026-09-14~10-16의 네이버 보완분은 구간 말과 주식 수가 같은 연속 구간에서 당일 주식 수가 확인되고 시가도 일치할 때만 정규장 가격을 쓴다. 날짜를 연장하거나 다른 결측을 이 경로로 채우지 않는다. [가격 회귀](../../tests/adjusted-price-history.test.cjs)
- [KIND 발행내역과 KRX 주식 수로 확인한 분할·병합 후보](../../config/share-units.ts)는 종목과 상장기별로 관리한다. [비교값](../../lib/detail-reading.ts)은 EPS·BPS·주당배당금별로 반영 시점을 확인한다. 가격 변화율이나 OpenDART 공시일로 일괄 환산하지 않는다. [반영 시차 사례](../share-unit-review-2026-12-12.md)
- [상세 이력 CSV](../../lib/csv/detail.ts)는 비교용 환산 전 공개값과 같은 날 수정종가를 쓴다. 순위 CSV와의 차이는 [열 정의](../../DESIGN.md#buttons-and-csv), 첫 전환 시 필요한 전체 추출은 [정적 출력](../static-export.md#데이터와-화면)에서 확인한다.

## 회사 개황·업종 조사 데이터

`dcd`의 공통 `cd_company_research` 스키마는 개황, 업종 관측, 공식 분류표를 [명시형 열로 저장한다](../../db/schema-postgres.ts). 대표자, 법인·사업자등록번호, 홈페이지·IR 주소, 설립일, 업종 등 확인한 업무값을 SQL에서 필터링하고 대조할 수 있어야 한다.

- `company_profile_observation`은 원천·원천 행 ID·자료일로 식별한다. `industry_observation`의 업무키는 여기에 주체 종류(`issuer`, `security`, `filing_member`), 분류체계·판본·계층을 더한다. KO의 신고 관측 행마다 자체 ID를 보존하고 코드·명칭 중 원천이 제공한 값만 보관한다. 회사·종목은 검증한 연결만 FK로 기록하며 미연결 행도 질의할 수 있다.
- `filing_member`에서 `nps`·`comwel`은 KO 고객 발행 관측이다. `nps_source`·`comwel_source`는 국민연금 월간 신고와 공단 연간 사업장 자료의 내부 연구 관측이다. 내부 행은 `evidence->>'publication_status' = 'source_observation_only'`로 표시하고 원천의 시점·사업장 범위를 유지한다. 회사 대표 업종으로 선택하거나 서로 다른 관측을 합산하지 않는다. 공단 연간 자료일에 아직 상장되지 않은 회사는 당시 법인 귀속을 확인한 경우 `company_id`만 연결한다.
- 같은 기관 원천 행이 내부 관측과 KO 고객 발행본에 함께 나타나면 조회 목적에 맞는 출처의 행을 선택한다. 두 출처의 같은 신고를 회사 합계에 중복 포함하지 않는다.
- 외국 발행사의 국내 연락사무소는 `evidence->>'source_unit' = 'domestic_liaison_office'`로 조회한다. 발행사 소속을 검증하면 회사만 연결한다. 사무소 관측의 업종과 등록은 사무소 범위에 적용된다.
- 국민연금의 `999999`/`BIZ_NO미존재사업장`과 `000000`/`해당없음` 조합은 원천 상태다. 원문 재현에 쓰되 실제 업종 조회에서 제외한다. `name`이 NULL인 실제 코드도 있으므로 코드와 명칭이 상태 조합에 모두 해당하는지 비교한다.
- `as_of`는 원천 자료일, `observed_at`은 관측 시각, `recorded_at`은 최초 DB 적재 시각이다. 별도 유효기간을 확인하면 `[valid_from, valid_to)`에 담는다. 상폐 회사의 현재 개황을 연결할 때 당시 종목코드·시장·폐지일·상장기간과 법인 증거를 대조하고 현행 자료일을 유지한다. 해당 관측을 과거 값이나 공개 회사 개요의 값으로 소급하지 않는다.
- 종목종류가 공식 명부와 충돌하면 KIND 시장·상장일·종목명, 공식 표준코드, DART 법인·사업자등록번호 및 CD의 단일 상장기를 확인한 건의 내부 연결만 보강한다. 당시 종목종류·순위와 공개 회사 개요는 이 대조로 갱신하지 않는다.
- 거래소 표기명과 공개 기준일의 종목명이 다르면 동일 시장·코드의 상장기와 DART 공시 원문의 이전·새 법인명을 확인한 건의 내부 연결만 보강한다. KRX 일반 업종 화면 [12025]의 원문은 종목과 업종명을 주므로 이 관측의 업종코드는 NULL로 둔다.
- 금융감독원 개황 XLSX와 국문·영문 API는 원천이 서로 다르다. 응답 필드의 원언어를 유지하고 법인 식별이 일치하더라도 영문 API 값을 국문 관측에 덮어쓰지 않는다.
- `industry_classification_code`는 공식 분류체계·판본·계층·코드별 명칭과 상위 코드를 제공한다. 원천에 판본이나 코드가 없으면 확인한 공식 명칭의 근거와 원천 제공값을 구분하고, 같은 이름을 근거로 다른 분류체계의 코드를 채우지 않는다. 선행 0을 포함한 원천 코드는 text다.
- GICS는 공식 KRX 종목 단위 배정의 섹터와 산업군 코드를 공통 `industry_observation`의 `source = 'KRX_GICS'`, `scheme = 'GICS'` 행으로 저장한다. 원본 증거는 `gics_source_response`와 `gics_source_security`에서 확인한다. 앱 DTO, 정적 입력, CSV, 다른 분류 검증이나 재배포에 사용하지 않는다. 법인·사업자등록번호도 연구 스키마에 둔다. [적재 도구](../../scripts/import-company-research.mjs)는 확인된 현역 DART 개황의 공개 가능 필드인 업종·설립일·홈페이지만 기존 회사에 보강한다.
- GICS 섹터와 산업군의 공식 원문 관계는 공통 코드북에서 `scheme = 'GICS'`와 `edition = 'KRX:' || as_of::text`로 찾는다. 이 판본 키는 분류표와 종목을 함께 확인한 조회일이다. `industry_group` 행의 `parent_code`와 `parent_level`로 해당 섹터를 조회한다.
- KO 자료의 최종 관측 수와 증거 파일은 [2026년 10월 업종 적재 확인](../postgresql.md#2026년-10월-ko-업종-적재-확인)에 있다.

```sql
SELECT source, as_of, chief_executive, established_on, ir_homepage, industry_code, industry_name
FROM cd_company_research.company_profile_observation
WHERE stock_code = '005930'
ORDER BY as_of DESC, source;
```

## DB 변경과 tem 연동

- DB 변경 전 [연결 설정](../postgresql.md#연결-환경변수)의 URL 우선순위와 CLI·Next 환경 차이를 확인한다. 비밀값 없이 host·port·DB·계정과 쓰기 범위를 확인한다. 적용된 migration을 보존하고 검토한 후속 SQL을 사용한다. 저장소의 SQL 존재와 실제 DB 적용 여부는 따로 확인한다.
- Temporal 개발·디버깅·검증 전 `temporal:temporal-developer` 스킬과 해당 SDK 가이드를 읽는다. 재시도·결정성·재실행은 변경 범위에 맞춰 검증한다.
- 별도 checkout의 [AGENTS](../../../tem/AGENTS.md), [CD 업무 규칙](../../../tem/docs/cd-rules.md), [CD 운영 안내](../../../tem/docs/cd-operations.md)를 따른다. 링크는 이 로컬 디렉터리 배치 기준이다. Python Worker의 실행법과 큐는 tem 운영 안내에서 확인한다.
- `source_ref/input_ref/rule_ref`는 현행 tem 업무 규칙과 스키마를 대조한다. 과거 원문 artifact·전체 mapping snapshot·실행별 승인/hash 원장을 새 실행 조건으로 삼지 않는다. 양쪽 계약이 충돌하면 근거와 필요한 결정을 인계한다.
- 연동 변경은 tem 입력 → 저장된 결과·공개 헤더 → CD 응답의 날짜·값·revision을 대조한다. CD의 격리 PG18 검사는 dcd와 분리하고 임시 schema 검사를 업무 DB에 연결하지 않는다. tem이나 CLI에 접근할 수 없으면 CD의 SQL·DTO·fixture 결과와 미확인 통합 범위를 보고한다. CD 작업을 NPS·IS·pcd로 확대할 때는 위임 범위를 확인한다.
