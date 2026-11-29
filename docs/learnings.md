# Learnings

작업 키워드나 L번호로 찾는다. 각 항목의 **기준**은 지금 따를 문서, **근거**는 교정 당시의 사례·검증이다.

## 교훈을 정리할 때

- 사용자 교정이나 반복 가능한 실패는 수정하고 검증한 뒤 기록한다. 같은 원인은 기존 L번호에 합친다.
- 행동과 적용 범위가 확인되면 작업을 마치기 전에 담당 문서 한 곳에 반영한다. 개발·검증 절차는 분야별 Rules, 화면 결정은 DESIGN, 저장·조회·출력 계약은 해당 계약 문서가 기준이다. 이미 기준이 있으면 그 절을 연결한다.
- 색인에는 발생 조건·현재 행동·기준·근거를 짧게 남긴다. 적용 범위가 미확정이면 ‘검토 중’, 후속 결정이 바뀌면 ‘대체’와 새 기준을 적는다. 수치·시행착오·검증 한계는 당시 기록에 보존한다.

## L1 — 조회 오류·원천 최신일을 공개 결과로 오인

랭킹이 비거나 기준일이 오래됐을 때 공개 헤더와 결과 행을 함께 확인한다. 조회 실패·미공개·공개 0건을 구분한다. **기준** [공개 결과 조회](rules/data-temporal.md#보존할-저장조회-계약) · **근거** [랭킹 날짜와 오류 사례](ranking-fix-verification-2026-10-05.md)

## L2 — 결측·실제 0·종목 선택·값/날짜 쌍

여러 우선주나 희소 이력에서는 ID·선택 기간으로 대상을 정한다. 같은 관측의 값과 날짜를 쓰고 통계에서도 유효한 0을 보존한다. **기준** [저장·조회 계약](rules/data-temporal.md#보존할-저장조회-계약) · [상세의 대상 선택과 지표 제공 상태](../DESIGN.md#detail-navigation) · **근거** [0·결측과 상세 선택 반례](ui-plan-conformance-review-2026-10-05.md)

PER·PBR 분수와 EPS·BPS의 활용 예시는 종가·주당 지표·공개 배수의 날짜와 표시 정밀도를 확인한다. EPS와 BPS는 종가를 각각 PER과 PBR로 나눠 구하고, 반올림으로 금액이 달라지면 계산값과 공개값을 각각 표시한다. EPS·BPS의 1년 전 값은 비교 기준일 당일 또는 그 이전의 마지막 실제 관측을 고른다. 해당 날짜에 종가나 공개 배수가 없어도 주당 지표 자체는 표시한다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [분수의 날짜·반올림 회귀](../tests/detail-valuation-summary.test.cjs)

배당수익률은 주당배당금을 양수 종가로 나눈 비율이고 주당배당금은 종가에 배당수익률을 곱한 금액으로 설명한다. 두 상세의 현재와 1년 전 비교는 시점별 공개값과 입력값의 날짜를 맞추고 원값과 표시 숫자를 대조한다. 제공된 0%와 0원은 유효하다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [두 시점의 배당 계산 회귀](../tests/detail-valuation-summary.test.cjs)

배당 상세의 종목 간 비교는 선택 종목을 문장의 주어로 둔다. 종목 선택을 바꾸면 높고 낮음의 방향을 바꾼다. 두 시점의 격차 크기로 계산한 변화는 같은 종목 쌍에서 어느 쪽을 선택해도 같다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [종목 전환과 격차 변화 회귀](../tests/detail-context-navigation.test.cjs)

보통주·우선주를 전환하면 상세 지표 메뉴의 항목과 행 높이는 유지하고 제공 범위에 따라 링크 상태를 바꾼다. 비활성 항목은 화면에 남기고 클릭과 탭 이동 대상에서 제외한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [지표 순서와 비활성화 회귀](../tests/financial-metric-navigation.test.cjs)

기업 상세의 지표 메뉴에서 회사명과 같은 보통주의 반복 표기를 덜어낼 때는 지표 링크의 접근성 이름과 목적 종목을 확인한다. 같은 이름의 종목이 여럿이면 코드를 표시한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [기업 지표 메뉴 대상 표시 회귀](../tests/financial-metric-navigation.test.cjs)

모바일 지표 메뉴 여백의 탭은 브라우저가 가까운 링크로 전달할 수 있다. 안내가 열려 있으면 실제 터치 위치를 확인해 여백 탭으로 안내만 닫는다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [미제공 안내 회귀](../tests/detail-record-info.test.cjs)

## L3 — 테스트·시안 승인과 UI 완료를 구분

UI 완료를 판단할 때 승인된 범위를 실제 화면·동작과 대조한다. 상세에서는 기록을 읽다가 우측에서 종목을 바꾼 뒤 뒤로 가서 스크롤 위치와 키보드 포커스를 확인한다. 각 목차 항목을 연 직후 현재 항목과 종목 전환의 목적 구간이 일치하는지 확인한다. 정적 화면은 차트와 이력이 로드된 뒤에도 같은 위치인지 확인한다. **기준** [UI 구현과 확인](rules/ui.md#구현과-확인) · **근거** [승인 시안과 구현 대조](ui-plan-conformance-review-2026-10-05.md) · [상세 목차와 종목 전환 회귀](../tests/detail-context-navigation.test.cjs)

BPS 상세의 분포와 히트맵은 스크롤해 두 차트가 실제로 그려지는지 확인한다. Turbopack 개발 모드에서 두 차트의 동적 모듈 활성화 오류를 재현해 `next/dynamic`으로 연결하고, 화면 근처에서 차트를 불러오는 동작을 유지했다. **기준** [UI 구현과 확인](rules/ui.md#구현과-확인) · **근거** [BPS 차트 연결](../components/restored-detail-charts.tsx) · [차트 회귀](../tests/chart-upgrade.test.cjs)

## L4 — 최근 본 종목의 로컬 중복·식별 기준

과거 SID나 시장이 다른 최근 기록이 남아 있으면 종목코드로 합친다. 가장 최근 방문 경로와 지표별 값을 보존한 다음 최신 50개로 제한하고, 읽는 동안에는 저장하지 않는다. **기준** [최근 본 목록](../DESIGN.md#search-recent-and-theme) · **근거** [중복·저장 한도 회귀](../tests/recent-securities-deduplication.test.cjs) · [당시 브라우저 확인](archive/learning-evidence-2026-11-20.md#l4)

## L5 — 차트 방향 속성과 실제 CSS 색 연결

랭킹의 전일 주가 등락과 이전 순위 대비 이동은 각각 계산한다. 방향 속성이 실제 선 색에 반영되는지 두 테마에서 확인한다. **기준** [랭킹 색상](../DESIGN.md#colors) · **근거** [현재 차트](../components/ranking-quote.tsx) · [당시 색 검증](archive/learning-evidence-2026-11-20.md#l5)

## L6 — 깜박임의 대상·테두리·끝점 중심 확인

랭킹 끝점의 바깥 원 맥동은 **대체**됐다. 최종 표현은 중심이 투명한 금색 점선 원 하나이며, 마지막 관측이 유효할 때 실제 SVG 끝점과 중심을 맞춘다. **기준** [끝점 표시와 동작 예외](../DESIGN.md#colors) · **근거** [수정과 측정 이력](archive/learning-evidence-2026-11-20.md#l6)

## L7 — 모바일 지표 메뉴의 줄 수와 선택 항목 노출

랭킹은 시총 두 보기를 각각 직접 열고, 다른 지표의 제목에는 종목별 순위임을 표시한다. 좁은 메뉴는 한 줄에서 가려진 선택 항목만 가로로 드러내고 페이지 세로 위치를 보존한다. **기준** [랭킹 지표 메뉴](../DESIGN.md#ranking-metric-first) · **근거** [순위 링크와 제목](../tests/ranking-view.test.cjs) · [선택 항목 노출](../tests/market-nav-scroll.test.cjs) · [기존 폭별 검증](archive/learning-evidence-2026-11-20.md#l7)

모바일 상세에서는 스크롤 중에도 지표를 바꿀 수 있도록 고정 제목의 현재 지표를 메뉴 버튼으로 쓴다. 좁은 폭과 긴 제목에서는 제목과 지표를 함께 두고 작업을 다음 줄로 보낸다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [상세 탐색 회귀](../tests/detail-context-navigation.test.cjs)

모바일에서는 본문 목차가 고정 제목 뒤로 지나간 뒤 고정 제목의 ‘목차’를 사용한다. 전환 기준인 본문 목차의 공간을 유지해 경계에서 레이아웃이 움직이지 않도록 한다. 왼쪽 레일만 표시되는 폭에서는 지표 아래에 목차를 둔다. 창 높이가 충분하면 행과 그룹 사이를 넓히고, 낮은 창에서는 레일을 스크롤해 마지막 목차까지 접근할 수 있게 한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [상세 탐색 회귀](../tests/detail-context-navigation.test.cjs) · [레일 간격과 스크롤 높이](../components/detail-investor-navigation.module.css)

## L8 — 반응형 시안은 중간 폭의 공간 배분부터 확인

좌우 레일이 나타나는 중간 폭에서는 실제 본문 너비로 정렬을 확인한다. 랭킹은 식별·지표 열과 차트의 폭을, 상세는 긴 제목과 작업 버튼, 대표값과 순위의 기준선을 대조한다. [랭킹 표 배치](../DESIGN.md#ranking-metric-first) · [시안 측정](archive/ranking-mock-review-2026-11-01.md) · [상세 화면 검수](../.impeccable/surfaces/components-detail-surface-tsx.md#다운로드와-검수)

재무·배당 여섯 지표의 기록은 표 자체의 너비가 600px 이상일 때 관측일을 오른쪽 열로 전환한다. 삼성전자 상세의 808px 화면에서는 표가 약 595px여서 날짜가 연도 아래에 놓였고, 867px 화면에서는 표가 약 652px여서 오른쪽 열에 놓였다. 제공되는 우선주·보통주 차이가 있을 때도 날짜는 마지막 열에 둔다. **기준** [연도별 기록](../DESIGN.md#연도별-기록) · **근거** [연도별 기록 회귀](../tests/detail-restoration.test.cjs)

로딩 검수는 첫 HTML 응답과 이력 로딩을 각각 확인한다. 상위 경로의 공통 스켈레톤이 지표 전용 스켈레톤보다 먼저 보일 수 있다. [상세 로딩 경계 회귀](../tests/detail-metric-loading.test.cjs)

PER의 로고·종목명·현재값은 조선궁서로 확정했다. 원본의 크기와 압축 전송량은 각각 확인한다. 일곱 구슬은 헤더와 같은 로고 파일 전체를 쓴다. 실제 프레임에서 등장 직전의 자리가 비어 있는지, 첫 순간부터 원래 색인지, 자리에 앉은 뒤에도 윤곽을 유지하며 시계 방향으로 도는지 확인한다. 용의 앞뒤 움직임은 채택한 그림을 턱·목·또아리의 먹선에서 나누어 만든다. 동작 줄이기에서는 온전한 정지 그림을 쓰고 실제 조회에서는 응답이 도착하면 대기를 끝낸다. **기준** [글꼴](../DESIGN.md#typography) · [로딩 상태](../DESIGN.md#lifecycle-and-states) · **근거** [일곱 로고 회귀](../tests/detail-metric-loading.test.cjs) · [PER 시안과 원화](../scripts/per-pilot/README.md#글꼴과-로딩-시안)

스크롤하면 줄어드는 상세 헤더는 고정 경계 앞뒤에서 한 번씩만 전환되는지 확인한다. PER 상세에서는 본문 스크롤 앵커 보정으로 고정 상태가 반복 전환되지 않게 하고, 좁은 폭의 작업 줄바꿈과 44px 조작 영역을 확인한다. CSV는 고정이 풀리는 프레임에도 금색 바탕이 바로 표시되는지 확인한다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [PER 고정 헤더 스타일](../components/detail-investor-summary.module.css)

시가총액 대상은 고정 제목 옆에서 합산과 종목코드·종류를 구분한다. 넓은 화면에서는 우측 핵심 지표 아래에 같은 너비의 전환 링크를 펼치고, 선택을 바꿔도 글자 위치를 유지한다. 좁은 화면에서는 고정 제목 옆에서 전환한다. 읽던 구간과 차트 기간을 복원하고, 선택 표시가 차트 강조색과 일치하는지 확인한다. **기준** [시가총액 상세](../DESIGN.md#시가총액-상세) · **근거** [시가총액 대상 전환 회귀](../tests/detail-context-navigation.test.cjs)

## L9 — 넘침 검사와 실제 글자 정렬 검사를 구분

넓은 표에서는 개별 열 제목의 기준선과 각 제목·데이터의 정렬축을 비교한다. 좁은 표에서 이름·코드·값을 쌓으면 실제 글자의 시작점과 읽기 순서를 비교한다. 상세 대표값은 빌드된 화면에서 숫자의 자간과 단위의 시작점도 비교한다. **기준** [랭킹 표 정렬](../DESIGN.md#ranking-metric-first) · [상세 대표값과 단위](../DESIGN.md#상세-대표값과-단위) · **근거** [공통 순위표 스타일](../components/ranking-view.module.css) · [320px 시안의 글자 좌표](archive/ranking-mock-review-2026-11-01.md) · [PER 대표값의 자간과 단위](../components/detail-investor-summary.module.css)

공통 헤더는 아이콘의 세로 중심과 함께 로고·주 메뉴 사이의 가로 간격, 헤더와 본문의 좌우 기준선을 확인한다. 화면 폭에 따라 검색 라벨과 주 메뉴가 바뀌는 경계 양쪽에서 전체 로고와 조작 영역을 확인한다. **기준** [공통 헤더](../DESIGN.md#global-header) · **근거** [헤더 배치와 폭별 여백](../app/globals.css)

2026-11-23 승인한 여덟 랭킹은 제목에서 공개 기준일을 한 번 표시하고, 행에서 표시값과 단위를 바로 읽게 한다. 긴 지표값과 종가의 읽기 폭을 먼저 확보하고 가용 폭을 주가 추이에 배분한다. 320px의 BPS와 760px의 긴 종가는 실제 브라우저에서 글자 위치와 줄바꿈을 확인한다. **기준** [랭킹 표 배치](../DESIGN.md#ranking-metric-first) · **근거** [순위 표·기준일 회귀](../tests/ranking-view.test.cjs)

PER 상세는 글꼴이 로드된 뒤 위쪽 두 라벨과 아래쪽 두 숫자의 기준선을 각각 대조한다. 일반 순위의 읽는 금색과 상위 3위 식별색을 두 테마에서 확인한다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [PER 요약의 배치와 색상](../components/detail-investor-summary.module.css)

주당배당금 상세의 우측 종목 목록에는 순위와 선택 체크를 금액 왼쪽에 놓는다. 종목 전환 전후에 두 금액의 오른쪽 끝과 행 안의 높이를 실제 화면에서 비교한다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [배당 비교와 종목 전환 회귀](../tests/detail-context-navigation.test.cjs)

## L10 — 작은 차트의 오버레이는 선분·끝점·최소 높이를 함께 확인

오버레이는 종가·전일 등락률을 추이선 밖에 두는 배치로 **대체**됐다. 폭이 변할 때 차트 크기만 측정하고 선과 끝점이 같은 좌표를 쓰는지 확인한다. **기준** [랭킹 차트 배치](../DESIGN.md#ranking-metric-first) · **근거** [차트 크기와 끝점 회귀](../tests/ranking-quote-layout.test.cjs) · [이전 오버레이 브라우저 확인](ranking-responsive-verification-2026-11-02.md#실제-브라우저)

## L11 — 절대 배치한 숫자의 폭은 이전 위치에 의존하지 않게 한다

숫자 위치를 다시 측정하는 로직은 일반 흐름의 표 배치로 **대체**됐다. 줄였다 넓힐 때 추이만 다시 측정하며 정적 HTML과 브라우저 첫 렌더에서 같은 값을 표시한다. **기준** [랭킹 차트 배치](../DESIGN.md#ranking-metric-first) · **근거** [차트 초기 렌더와 크기 변경 회귀](../tests/ranking-quote-client.test.cjs) · [이전 오버레이 연속 폭 변경 재현](ranking-responsive-verification-2026-11-02.md#구현과-검토)

## L12 — 모바일 하단 메뉴와 데스크탑 푸터의 역할 중복

메인·랭킹·상세가 같은 데스크탑 목차를 쓴다. 모바일에서는 푸터가 공간과 포커스 대상에서 함께 빠지고 고정 하단 메뉴로 마무리한다. 상세의 해당 지표 순위 링크는 모바일에서 인접 순위 본문에 남긴다. **기준** [공통 푸터](../DESIGN.md#global-footer) · **근거** [푸터 회귀](../tests/ranking-footer.test.cjs) · [기존 모바일 검증](ranking-footer-verification-2026-11-02.md#실제-브라우저)

## L13 — 외부 진입으로 열린 최근 패널의 클릭 순서와 포커스 소실

레일·푸터에서 연 패널이 같은 클릭으로 닫히지 않게 한다. 전체 삭제로 포커스가 본문으로 빠진 뒤에도 Escape로 닫고 호출 버튼으로 돌아갈 수 있어야 한다. **기준** [랭킹 최근 기록 진입](../DESIGN.md#ranking-footer-and-ending) · **근거** [패널 회귀](../tests/recent-panel.test.cjs) · [브라우저 확인](ranking-footer-verification-2026-11-02.md#실제-브라우저)

## L14 — 현행 설계 지침과 과거 작업 상태를 분리

설계가 바뀌면 DESIGN.md와 디자인 보조 파일의 예시 링크·선택 상태를 실제 화면과 대조한다. 화면별 brief에는 구현과 후속 시안의 경계를 기록하고, 회귀 테스트는 현재 페이지가 사용하는 컴포넌트에서 실행한다. **기준** [현행 문서와 이력 관리](README.md#현재-지침과-기준) · **근거** [상세 화면 인수인계](../.impeccable/surfaces/components-detail-surface-tsx.md) · [상세 탐색 회귀](../tests/detail-context-navigation.test.cjs) · [옛 렌더러 교체와 승인 자료 보존](ranking-cleanup-verification-2026-11-02.md#정리-범위)

## L15 — 프로덕션 빌드 전에 NODE_ENV 확인

개발 셸의 환경이 남은 채 프로덕션 빌드를 실행하면 사전 렌더링이 실패할 수 있다. 빌드할 때 적용되는 환경값을 확인한다. **기준** [빌드 실행 환경](rules/verification.md#실행-환경) · **근거** [실패 조건과 재검증](archive/learning-evidence-2026-11-20.md#l15)

## L16 — 기업 구성 종목과 상폐 이력의 조회 기준

기업 구성 카드·비교 표·시총 차트는 구성 기준일에 유효한 SID를 공유한다. 화면은 선정된 종목의 표시값만 보강하고 상장 중인 종목의 결측을 보존한다. **기준** [기업 구성과 기준일 대체 순서](security-lifecycle-contract-2026-10-13.md#웹-조회) · **근거** [상장 경계 회귀](../tests/security-lifecycle.test.cjs) · [서버·정적 표본 대조](archive/learning-evidence-2026-11-20.md#l16)

## L17 — 첫 검색 준비·목록 갱신과 최근 본 진입

첫 검색은 목록 준비 뒤 열고 갱신 중에는 직전 목록을 쓴다. 최근 본은 모든 폭의 헤더에서 전체 기록을 연다. 우측 레일은 최신 3개로 시작해 마우스나 키보드로 최대 5개까지 펼친다. 미리보기와 목차 사이의 간격은 꺾쇠의 44px 조작 영역을 포함해 대조한다. 펼친 뒤 ‘전체 기록 보기’를 누르면 헤더 패널을 열고 첫 기록에 초점을 둔다. Escape는 원래 버튼으로 초점을 돌려준다. 각 행에는 실제 지표값과 짧은 지표명을 표시하고 값이 없으면 화면 이름을 쓴다. 한 줄이 좁은 행은 필요한 폭만 X 열에서 빌리고, 포인터나 키보드 초점에 맞춰 X를 겹친다. 터치에서는 X를 계속 표시한다. 개별 삭제를 헤더 기록과 공유한다. 50개가 들어 있어도 헤더의 기존 위치에서 열고, 레일 버튼과 겹칠 때는 스크롤 높이를 조정한다. **기준** [공통 헤더](../DESIGN.md#global-header) · [상세 탐색](../DESIGN.md#detail-navigation) · [검색과 최근 본](../DESIGN.md#search-recent-and-theme) · **근거** [방문 화면별 값 회귀](../tests/recent-securities-context.test.cjs) · [미리보기와 개별 삭제 회귀](../tests/ranking-bottom.test.cjs) · [패널 열기·닫기와 초점 회귀](../tests/recent-panel.test.cjs) · [헤더·검색 검증 범위](archive/learning-evidence-2026-11-20.md#l17)

상세 오른쪽 레일은 최근 본 미리보기를 목차 위에 배치해 재방문 동선을 먼저 드러낸다. 창 높이에 따른 공간 조절은 핵심 지표 여백과 목차 행 간격에 적용한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [오른쪽 레일의 간격](../components/detail-investor-navigation.module.css)

## L18 — 공통 검색과 상세 URL의 상장 범위

공통 검색과 오타 추천에는 종목 공개 기준일의 상장 대상을 사용한다. 상세 대표 주소와 사이트맵에는 상폐 종목도 남긴다. **기준** [검색 대상과 헤더 부재 시 기준](security-lifecycle-contract-2026-10-13.md#웹-조회) · [정적 출력](static-export.md#데이터와-화면) · **근거** [검색 회귀](../tests/search-listing-snapshot.test.cjs) · [코드 검색과 과거 CSV 대조](archive/learning-evidence-2026-11-20.md#l18)

## L19 — 시가총액 요약과 구성 종목

합산과 구성 종목의 관계는 합산 요약 하단의 비중 띠와 이어지는 종목 행으로 읽는다. 도넛 옆에는 비중 숫자를 두고 가격 격차 변화는 두 시점의 종가 아래에 둔다. 합산과 우선주 양쪽에서 행 선택, 개별 순위·종가 링크와 실제 관측일을 확인한다. **기준** [시가총액 상세](../DESIGN.md#시가총액-상세) · **근거** [종목별 링크·선택](../tests/detail-context-navigation.test.cjs) · [도넛·비중 범례](../tests/chart-upgrade.test.cjs) · [가격 격차](../tests/detail-comparison.test.cjs)

## L20 — 전광판과 사이트 테마를 함께 확인

별도 프레임도 사이트 테마가 바뀔 때 배경, 숫자, 구분선과 상승·하락색을 함께 바꾼다. 자동 순환은 마지막 장면에서 첫 장면으로 복귀하는지, 읽는 중 일시 정지와 장면 직접 선택이 함께 동작하는지 확인한다. **기준** [대회장](../DESIGN.md#dashboard-arena) · **근거** [전광판 표현](../components/dashboard-arena.module.css) · [장면 메뉴 회귀](../tests/dashboard-state.test.cjs)

## L21 — 정적 릴리스의 컴파일 경로와 청크 해시

같은 코드와 동결 자료도 Next의 클라이언트 진입점에 담긴 절대 경로 때문에 JavaScript와 이를 참조하는 HTML이 달라졌다. 정적 릴리스에서 경로를 정규화해 모듈과 청크 ID를 계산한다. 검수할 때는 컴파일 디렉터리를 바꿔 활성 키의 해시와 헤더를 비교한다. **기준** [일별 갱신·복구 검증](rules/verification.md#변경별-최소-확인) · **근거** [릴리스의 Webpack 설정](../next.config.ts) · [공유 청크와 후보 인벤토리 회귀](../tests/static-hosted-build.test.cjs)

## L22 — Windows TLS 설정 전 OpenSSL 확인

PostgreSQL 18.6에서 DB 비밀번호를 여러 번 입력한 뒤 OpenSSL 실행 파일을 찾지 못했다. `Enable`은 DB 접속 전에 OpenSSL 3 이상을 확인한다. 자동 검색에서 지원하지 않는 실행 파일은 건너뛰고, 별도 설치는 `-OpenSsl`로 경로를 지정한다. **기준** [Windows TLS 설정 2단계](windows-postgres-tls.md#2-인증서-만들고-서버-설정-적용) · **근거** [OpenSSL 탐색과 검사 순서](../scripts/windows-postgres-tls.ps1)
