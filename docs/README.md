# CD 문서 안내

작업별 읽기 경로는 [AGENTS.md](../AGENTS.md#작업을-시작할-때), 실행 안내는 [README](../README.md)에 있다.

## 현재 지침과 기준

- 개발 절차는 [작업 안내](development-guidelines.md), 실행 환경과 명령은 [검증 규칙](rules/verification.md)을 따른다.
- 제품 범위는 [PRODUCT](../PRODUCT.md), 승인된 화면은 [DESIGN](../DESIGN.md), 화면별 적용 범위는 [brief 색인](../.impeccable/implementation-brief.md)에서 확인한다.
- 대회장은 [장면별 데이터와 검수 기준](../.impeccable/surfaces/app-dashboard-page-tsx.md)에서 현행 전광판과 랭킹으로 이어지는 범위를 확인한다.
- 기업·종목 상세는 [화면별 순서·다운로드 범위](../.impeccable/surfaces/components-detail-surface-tsx.md#화면별-기본-펼침)를 먼저 보고, 작업할 영역의 [시가총액](../DESIGN.md#시가총액-상세)·[재무와 배당](../DESIGN.md#재무배당-지표-상세)·[연도별 기록](../DESIGN.md#연도별-기록) 표현을 확인한다. 공개값과 비교값의 차이는 [상세 가격과 주당 단위](rules/data-temporal.md#상세-가격과-주당-단위)를 따른다.
- 실패 사례와 최종 기준은 [Learnings](learnings.md)에서 찾는다. 결정이 바뀌면 해당 기준 문서와 이를 가리키는 링크를 맞추고, 이전 결정·검증 결과는 날짜별 기록에 보존한다.
- `.impeccable/design.json`은 DESIGN의 토큰을 보완하는 도구용 예시다. 화면 동작은 DESIGN·화면별 brief와 실제 구현에서 확인한다. `.impeccable/preview/`의 시안, `.impeccable/mocks/`와 검토 폴더의 이전 결과, `.next/`의 로컬 캡처는 검토 당시의 자료다. `out/`과 `.static-build/`는 생성 당시의 소스와 동결 자료를 보여준다.

## 데이터·출력 계약

| 문서 | 역할 |
| --- | --- |
| [CD → tem 저장 계약 v2](cd-business-schema-contract-2026-10-07.md) | 업무키·날짜·정확한 숫자·결측·UPSERT·원자적 공개 계약 |
| [상장기·이벤트 계약](security-lifecycle-contract-2026-10-13.md) | 코드별 식별자·상장기·이벤트·기간 선택; 이전 식별자 전제를 대체 |
| [PostgreSQL 안내](postgresql.md#회사와-종목-데이터를-찾는-법) | 회사·종목·업종·공시 테이블과 실제 조회 예시, DB 연결·격리 검사·설치 이력 |
| [2026년 10월 KO 업종 적재 확인](postgresql.md#2026년-10월-ko-업종-적재-확인) | 개발판 고객 발행 관측과 내부 원천 관측, 최종 판정표·적재본·방법 |
| [정적 빌드와 R2 배포](static-export.md#r2-운영) | 운영 모드·러너 선택, 복구·공개 검사, HTML·공유 JSON/CSV, [기업 로고의 로컬 수집과 운영 반영](static-export.md#기업-로고) |
| [Windows 전체 빌드와 R2 게시](windows-full-runner.md) | 운영 1회용 러너 설정, 전체 게시와 재개, 게시 없는 로컬 후보 검사 |
| [업무 스키마 변경 계획](cd-business-schema-web-plan-2026-10-07.md) | 기존 테이블과 공개 헤더를 선택한 당시 설계 근거 |

CD는 업무 스키마·DTO·조회·표시와 선택 기간 분석을 담당한다.
tem은 별도 프로젝트에서 수집·정정·공식 계산·검증·공개를 담당한다.
계약 문서의 날짜별 설치 결과를 현재 운영 상태로 해석하지 않는다.
최신 계약 변경과 진행 중인 migration은 실제 소스·작업 트리·tem 인수인계와 대조한다.

## 날짜별 구현·검증 기록

아래의 성공·실패·미확인 결과는 명시된 날짜·입력·코드·환경의 증거다.
현재 서비스·DB·Worker·배포 상태를 증명하거나 다음 작업을 자동 승인하지 않는다.

| 기록 | 확인 범위 |
| --- | --- |
| [2026-12-29 R2 운영 배포와 용량](r2-release-2026-12-29.md) | Windows 전 종목 게시, Ubuntu 데일리·날짜 정정, 독립 대조, 두 버킷 실측과 25거래일 추정 |
| [2026-12-28 gzip 도입 검증](r2-capacity-2026-12-28.md) | 압축 전후 크기와 파일 수. 복구 사본·과거 명세를 보관하던 시점의 월간 추정 |
| [2026-12-27~28 Turbopack 전환과 R2 데일리 비용](static-bundler-review-2026-12-27.md#적용-후-검증) | 전 종목 로컬 빌드 실측, 연도 전환과 데일리 2회 재현, 종목별 당해 JSON 통합 뒤 쓰기와 전송량 추정 |
| [2026-12-27 Next.js 16.5.3과 패키지 업데이트](next-upgrade-2026-12-27.md) | Postgres.js 4.4.0 통합 검증, Webpack·Turbopack 정적 출력과 일별 변경량 비교 |
| [2026-12-16 수정주가 전 종목 정적 검증](detail-full-static-2026-12-16.md) | 전체 빌드 실측, 하루 변경량 재현, 일곱 지표 차트·다운로드와 기업 개요 확인 |
| [2026-12-12 일별 지표 대조](metric-data-audit-2026-12-12.md) · [주식 단위](share-unit-review-2026-12-12.md) · [공시 대조](opendart-action-audit-2026-12-12.md) | 0·미제공·반복 관측, 분할·권리락 반영 시차, 당시 조사에만 사용한 OpenDART 대조 결과 |
| [2026-12-10 상세 변경 전 대조 자료](detail-block-impact-2026-12-10.md) | 연말 BPS·배당 관측 표본과 구현 전 정적 빌드·변경량 실측 |
| [2026-11-30 대회장 작업 정리](archive/dashboard-session-2026-11-30.md) | 기록실 제거, 전광판 재생·데이터 기준, 검증 범위 |
| [2026-11-28 R2 전체 배포와 독립 검증](archive/r2-release-2026-11-28.md) | Mac 운영 배포·공개 삼성전자 PER와 전체 CSV, GitHub Ubuntu의 7일 전체 + 8일 데일리 대조 |
| [2026-11-24 대회장·랭킹·상세 작업 정리](archive/ui-session-2026-11-24.md) | 적용 화면의 소스와 기준, 대체된 시안과 로컬 보관 위치 |
| [2026-11-20까지의 Learnings 검증 발췌](archive/learning-evidence-2026-11-20.md) | 최근 기록·랭킹·빌드 환경·상장기·검색의 당시 측정과 표본 범위 |
| [2026-11-02 랭킹·푸터 정리](ranking-cleanup-verification-2026-11-02.md) | 현행 문서·과거 이력 분리, 미사용 코드·중간 시안 제거와 정리 전후 비교 |
| [2026-11-02 랭킹 하단·푸터](ranking-footer-verification-2026-11-02.md) | 자료 안내·최근 미리보기·반응형 목차와 기존 헤더 패널 진입 |
| [2026-11-02 반응형 랭킹](ranking-responsive-verification-2026-11-02.md) | 단일 표·본문 폭별 배치·정확한 차트·숫자 오버레이 |
| [2026-11-01 지침 개편 검증](agent-guidance-verification-2026-11-01.md) | 최초 Rules 도입과 당시 지침 로딩·문서 이관 검증 |
| [2026-10-23 패키지 업데이트](next-upgrade-2026-10-23.md) | 당시 패키지·설치·fixture export·기존 lint/DB 제한 |
| [2026-10-23 반응형 헤더](responsive-header-2026-10-23.md) | 이전 헤더의 적용·검사 범위. 현재 기준은 [공통 헤더 규칙](../DESIGN.md#global-header) |
| [2026-10-22 재무 지표 화면](records-room-financial-metrics-2026-10-22.md) | 지표별 표현·검증 |
| [2026-10-22 모바일 화면](records-room-mobile-2026-10-22.md) | 모바일 변경·검증 |
| [2026-10-21 기록실 구현](records-room-implementation-2026-10-21.md) | 실제 프런트엔드 적용·검사와 제한 |
| [2026-10-09 정적 빌드 검증](static-export-verification-2026-10-09.md) | 당시 전체 출력·측정·브라우저 결과; 운영 CDN 확인과 구분 |
| [2026-10-09 패키지 업데이트](next164-upgrade-2026-10-09.md) | 당시 설치 버전·단위 검사·서버 빌드 결과 |
| [2026-10-09 기존 화면 복원](frontend-restoration-2026-10-09.md) | 당시 28개 페이지 복원·조회·기간·CSV 검증 |
| [2026-10-07 스키마·DCD 검증](cd-business-schema-verification-2026-10-07.md) | 당시 신규 DB 설치·격리 writer·빈 상태·HTTP 검사; 실제 tem 통합과 구분 |
| [2026-10-07 DB 연결 진단](db-connection-diagnostic-2026-10-07.md) | 포트·연결·권한 단계의 구분; 후속 설치 전 기록 |
| [2026-10-05 사용자 교정 후 계획 대조](ui-plan-conformance-review-2026-10-05.md) | 메인 구조·0/결측·ID 선택·날짜·CSV·출력 모드 오류와 수정 |
| [2026-10-05 메인 복구](main-recovery-verification-2026-10-05.md) | 웹 조회 오류/빈 값·날짜와 격리 Temporal 회귀의 구분 |
| [2026-10-05 랭킹 수정](ranking-fix-verification-2026-10-05.md) | 순위 기준일·업데이트 시각·재처리 범위 검증 |
| [2026-10-05 Next.js 업그레이드](next16-upgrade-verification-2026-10-05.md) | 당시 서버 빌드·제한 정적 export 검증 |

성능 수치·테스트 개수·DB 행 수·실행 중 포트는 재확인 없이 현재 값으로 보고하지 않는다.
미실행·실패·skip은 통과와 구분한다. 합성 fixture나 격리 writer 검증을 실제 tem 데이터 처리·운영
공개 완료로 확대하지 않는다. 일회성 작업 상태는 날짜별 보고서, 재사용할 근거 있는 교훈은 Learnings에 둔다.

## 초기 조사·보존 자료

- [제품 결정 이력](archive/product-decisions-2026-11-02.md)은 PRODUCT에서 분리한 날짜별 결정·시안·당시 작업 상태다.
  [초기 Impeccable brief](archive/impeccable-briefs-2026-11-02.md)는 현행 surface로 대체된 계약의 보존본이다.
- [2026-11-01 랭킹 시안 측정](archive/ranking-mock-review-2026-11-01.md)은 Learnings L8–L10의 당시 측정 근거다.
  시안의 폭·경계·수치와 제품 구현의 폭·경계·검증을 구분한다.
- [프로젝트 현황](project-current-state.md), [DAG 연동 조사](dag-integration.md),
  [업그레이드 인수인계](upgrade-handoff.md)는 초기 구조와 판단 근거다.
- [Next.js 16 초기 평가](next16-upgrade-assessment-2026-10-05.md),
  [의존성 조사](next16-dependency-audit-2026-10-05.json),
  [검사 기준선](next16-baseline-2026-10-05.json)은 업데이트 전 자료다.
- [기존 개발 지침 보존본](archive/development-guidelines-2026-10-05.md)은 과거 예시·개선 이력이다.
  과거 팔레트·CRUD 파일 제한·pnpm-only 규칙·미실행 통합 계획을 현재 지침으로 적용하지 않는다.
- [기술 명세](spec.md), [서비스 문서](service.md), [UI 문서](ui.md),
  [시장 분석](market-analysis.md), [Vercel 안내](../VERCEL_SETUP.md)는 과거 구조·예시가 남아 있다.
  현행 Rules·PRODUCT·DESIGN과 실제 소스로 확인한 부분만 사용한다.
- 과거 `../../dag/...` 링크는 형제 DAG checkout을 전제한다. 현재 별도 tem의 위치와
  담당 범위는 [데이터·Temporal 규칙](rules/data-temporal.md)에서 확인한다.

현재 구현·버전·배포 설정은 실제 소스, `package.json`, 잠금파일, workflow로 확인한다.
제품 의도는 사용자 결정이 기준이며 제안·시안 승인·구현·검증·배포·사용자 수락을 구분한다.
문서의 라인 번호는 조사 시점의 위치이므로 후속 작업에서는 함수명·설정 키도 함께 찾는다.
