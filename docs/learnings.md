# Learnings

작업 키워드나 L번호로 찾는다. 각 항목의 **기준**은 지금 따를 문서, **근거**는 교정 당시의 사례·검증이다.

## 교훈을 정리할 때

- 사용자 교정이나 반복 가능한 실패는 수정하고 검증한 뒤 기록한다. 같은 원인은 기존 L번호에 합친다.
- 행동과 적용 범위가 확인되면 작업을 마치기 전에 담당 문서 한 곳에 반영한다. 개발·검증 절차는 분야별 Rules, 화면 결정은 DESIGN, 저장·조회·출력 계약은 해당 계약 문서가 기준이다. 이미 기준이 있으면 그 절을 연결한다.
- 색인에는 발생 조건·현재 행동·기준·근거를 짧게 남긴다. 적용 범위가 미확정이면 ‘검토 중’, 후속 결정이 바뀌면 ‘대체’와 새 기준을 적는다. 수치·시행착오·검증 한계는 당시 기록에 보존한다.

## L1 — 조회 오류·원천 최신일을 공개 결과로 오인

랭킹이 비거나 기준일이 오래됐을 때 공개 헤더와 결과 행을 함께 확인한다. 조회 실패·미공개·공개 0건을 구분한다. **기준** [공개 결과 조회](rules/data-temporal.md#보존할-저장조회-계약) · **근거** [랭킹 날짜와 오류 사례](ranking-fix-verification-2026-10-05.md)

## L2 — 결측·실제 0·종목 선택·값/날짜 쌍

상장 직후에는 같은 기간을 중복 표시하지 않는다. 연평균을 선택하면 그해 마지막 실제 제공일로 연결하고 연말 표와 미제공 월의 공백을 유지한다. **기준** [기간과 관측](../.impeccable/surfaces/components-detail-surface-tsx.md#기간과-관측) · **근거** [희소 이력 정적 검수](detail-full-static-2026-12-16.md#희소-이력과-복수-우선주-검수)

여러 우선주나 희소 이력에서는 ID·선택 기간으로 대상을 정한다. 같은 관측의 값과 날짜를 쓰고 통계에서도 유효한 0을 보존한다. **기준** [저장·조회 계약](rules/data-temporal.md#보존할-저장조회-계약) · [상세의 대상 선택과 지표 제공 상태](../DESIGN.md#detail-navigation) · **근거** [0·결측과 상세 선택 반례](ui-plan-conformance-review-2026-10-05.md)

PER·PBR 분수와 EPS·BPS의 활용 예시는 종가·주당 지표·공개 배수의 날짜와 표시 정밀도를 확인한다. EPS와 BPS는 종가를 각각 PER과 PBR로 나눠 구하고, 반올림으로 금액이 달라지면 계산값과 공개값을 각각 표시한다. EPS·BPS의 1년 전 값은 비교 기준일 당일 또는 그 이전의 마지막 실제 관측을 고른다. 해당 날짜에 종가나 공개 배수가 없어도 주당 지표 자체는 표시한다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [분수의 날짜·반올림 회귀](../tests/detail-valuation-summary.test.cjs)

배당수익률은 주당배당금을 양수 종가로 나눈 비율이고 주당배당금은 종가에 배당수익률을 곱한 금액으로 설명한다. 두 상세의 현재와 1년 전 비교는 시점별 공개값과 입력값의 날짜를 맞추고 원값과 표시 숫자를 대조한다. 제공된 0%와 0원은 유효하다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [두 시점의 배당 계산 회귀](../tests/detail-valuation-summary.test.cjs)

거래 정지 중에도 주당 금액은 바뀔 수 있다. 삼성전자우 주당배당금은 2018-05-02에 42,550원으로 바뀌고 5월 4일 851원으로 분할을 반영했다. 주식 단위는 마지막 매매일 대신 직전 지표 관측과 대조한다. **기준** [기간과 관측](../.impeccable/surfaces/components-detail-surface-tsx.md#기간과-관측) · **근거** [거래 정지 중 배당금 회귀](../tests/detail-reading.test.cjs)

배당 상세의 종목 간 비교는 선택 종목을 문장의 주어로 둔다. 종목 선택을 바꾸면 높고 낮음의 방향을 바꾼다. 두 시점의 격차 크기로 계산한 변화는 같은 종목 쌍에서 어느 쪽을 선택해도 같다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [종목 전환과 격차 변화 회귀](../tests/detail-context-navigation.test.cjs)

보통주·우선주를 전환하면 상세 지표 메뉴의 항목과 행 높이는 유지하고 제공 범위에 따라 링크 상태를 바꾼다. 비활성 항목은 화면에 남기고 클릭과 탭 이동 대상에서 제외한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [지표 순서와 비활성화 회귀](../tests/financial-metric-navigation.test.cjs)

기업 상세의 지표 메뉴에서 회사명과 같은 보통주의 반복 표기를 덜어낼 때는 지표 링크의 접근성 이름과 목적 종목을 확인한다. 같은 이름의 종목이 여럿이면 코드를 표시한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [기업 지표 메뉴 대상 표시 회귀](../tests/financial-metric-navigation.test.cjs)

모바일 지표 메뉴 여백의 탭은 브라우저가 가까운 링크로 전달할 수 있다. 안내가 열려 있으면 실제 터치 위치를 확인해 여백 탭으로 안내만 닫는다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [미제공 안내 회귀](../tests/detail-record-info.test.cjs)

## L3 — 테스트·시안 승인과 UI 완료를 구분

UI 완료를 판단할 때 승인된 범위를 실제 화면·동작과 대조한다. 상세에서는 기록을 읽다가 우측에서 종목을 바꾼 뒤 뒤로 가서 스크롤 위치와 키보드 포커스를 확인한다. 각 목차 항목을 연 직후 현재 항목과 종목 전환의 목적 구간이 일치하는지 확인한다. 정적 화면은 차트와 이력이 로드된 뒤에도 같은 위치인지 확인한다. **기준** [UI 구현과 확인](rules/ui.md#구현과-확인) · **근거** [승인 시안과 구현 대조](ui-plan-conformance-review-2026-10-05.md) · [상세 목차와 종목 전환 회귀](../tests/detail-context-navigation.test.cjs)

옛 상세 카드만 렌더하는 테스트는 실제 화면의 등락률 오류를 잡지 못한다. 현재 상세에서 공개 가격의 날짜와 금액이 모두 맞는지 검사한다. **기준** [컴포넌트 검증](rules/verification.md#변경별-최소-확인) · **근거** [여섯 지표의 전일 등락률 회귀](../tests/detail-valuation-summary.test.cjs)

Turbopack 개발 모드에서 BPS 상세의 분포와 히트맵에 동적 모듈 활성화 오류가 발생했다. 상세의 추이·분포·월별 기록·배당 비교 차트는 클라이언트에서 `next/dynamic`으로 연결하고, 해당 구간이 화면에 가까워지면 차트를 표시한다. 여섯 지표 상세의 하단까지 스크롤해 실제 선·막대·히트맵과 주가 캔들이 그려지는지 확인한다. **기준** [UI 구현과 확인](rules/ui.md#구현과-확인) · **근거** [분포·월별·비교 차트](../components/restored-detail-charts.tsx) · [차트 회귀](../tests/chart-upgrade.test.cjs)

시가총액 상세도 상장기를 지정한 주소를 직접 연 뒤 추이와 다종목 구성 도넛이 그려지는지 확인한다. SK하이닉스에서 같은 활성화 오류가 발생해 시가총액 차트도 `next/dynamic`으로 연결했다. 차트 범위를 바꿀 때 URL의 상장기 선택이 유지되는지 확인한다. **기준** [시가총액 상세](../DESIGN.md#시가총액-상세) · **근거** [시가총액 차트 연결](../components/interactive-chart-section.tsx) · [이력 차트 회귀](../tests/detail-history-presentation.test.cjs)

## L4 — 최근 본 종목의 로컬 중복·식별 기준

과거 SID나 시장이 다른 최근 기록이 남아 있으면 종목코드로 합친다. 가장 최근 방문 경로와 지표별 값을 보존한 다음 최신 50개로 제한하고, 읽는 동안에는 저장하지 않는다. **기준** [최근 본 목록](../DESIGN.md#search-recent-and-theme) · **근거** [중복·저장 한도 회귀](../tests/recent-securities-deduplication.test.cjs) · [당시 브라우저 확인](archive/learning-evidence-2026-11-20.md#l4)

## L5 — 차트 방향 속성과 실제 CSS 색 연결

랭킹의 전일 주가 등락과 이전 순위 대비 이동은 각각 계산한다. 방향 속성이 실제 선 색에 반영되는지 두 테마에서 확인한다. **기준** [랭킹 색상](../DESIGN.md#colors) · **근거** [현재 차트](../components/ranking-quote.tsx) · [당시 색 검증](archive/learning-evidence-2026-11-20.md#l5)

## L6 — 깜박임의 대상·테두리·끝점 중심 확인

랭킹 끝점의 바깥 원 맥동은 **대체**됐다. 최종 표현은 중심이 투명한 금색 점선 원 하나이며, 마지막 관측이 유효할 때 실제 SVG 끝점과 중심을 맞춘다. **기준** [끝점 표시와 동작 예외](../DESIGN.md#colors) · **근거** [수정과 측정 이력](archive/learning-evidence-2026-11-20.md#l6)

화면 안의 원이 정지하면 컴포넌트의 동작 줄이기 규칙과 전역 애니메이션 시간 재정의를 함께 확인한다. 동작 줄이기가 켜진 브라우저에서 불투명도가 바뀌는 동안 중심이 고정되는지 확인하고, 화면 밖이나 숨겨진 탭의 정지를 검사한다. **기준** [랭킹 끝점의 동작 예외](../DESIGN.md#colors) · **근거** [끝점 스타일](../components/ranking-view.module.css) · [화면 노출 회귀](../tests/ranking-endpoint-motion.test.cjs)

## L7 — 모바일 지표 메뉴의 줄 수와 선택 항목 노출

랭킹은 시총 두 보기를 각각 직접 열고, 다른 지표의 제목에는 종목별 순위임을 표시한다. 좁은 메뉴는 한 줄에서 가려진 선택 항목만 가로로 드러내고 페이지 세로 위치를 보존한다. 스크롤바를 숨긴 뒤에도 좌우 스크롤과 탭으로 마지막 지표까지 이동할 수 있는지 확인한다. 좌우 안내는 첫 항목과 마지막 항목의 가림을 각각 판단하며, 끝에 여백만 남을 때는 사라져야 한다. **기준** [랭킹 지표 메뉴](../DESIGN.md#ranking-metric-first) · **근거** [순위 링크와 제목](../tests/ranking-view.test.cjs) · [선택 항목 노출과 스크롤 안내](../tests/market-nav-scroll.test.cjs) · [기존 폭별 검증](archive/learning-evidence-2026-11-20.md#l7)

모바일 상세에서는 스크롤 중에도 지표를 바꿀 수 있도록 고정 제목의 현재 지표를 메뉴 버튼으로 쓴다. 좁은 폭과 긴 제목에서는 제목과 지표를 함께 두고 작업을 다음 줄로 보낸다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [상세 탐색 회귀](../tests/detail-context-navigation.test.cjs)

모바일에서는 본문 목차가 고정 제목 뒤로 지나간 뒤 고정 제목의 ‘목차’를 사용한다. 전환 기준인 본문 목차의 공간을 유지해 경계에서 레이아웃이 움직이지 않도록 한다. 같은 창 높이에서 폭을 1279px와 1280px로 바꿔 본다. 두 폭 모두 ‘이 페이지에서’가 왼쪽 지표 메뉴 바로 아래에 오는지, 양쪽 목록의 한 줄 항목 높이와 글자 시작점이 일치하는지 확인한다. 본문 이동 뒤 현재 지표의 빨간 선과 읽는 구간의 앞쪽 아이콘·배경을 함께 확인한다. 낮은 창에서는 왼쪽 레일의 마지막 목차까지 키보드로 접근할 수 있어야 한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [상세 탐색 회귀](../tests/detail-context-navigation.test.cjs) · [왼쪽 지표 메뉴와 목차 스타일](../components/detail-investor-navigation.module.css)

정적 상세의 연도별 표에 바로 들어오면 상단 차트가 화면에 나타나지 않아 이력 요청 자체가 빠질 수 있다. 표가 보일 때도 이력을 요청하고 위쪽 차트의 높이가 바뀌어도 사용자가 직접 조작하기 전까지 요청한 구간을 유지한다. 표 끝에서 펼치고 접을 때는 직전 기간과 관측일, 스크롤 위치까지 확인한다. **기준** [기간과 관측](../.impeccable/surfaces/components-detail-surface-tsx.md#기간과-관측) · **근거** [정적 진입](../tests/static-detail-assets.test.cjs) · [공통 기간](../tests/detail-reading.test.cjs)

단일 파일로 이력을 읽는 화면에서도 위쪽 차트가 커지면 도착한 구간이 밀린다. 다른 문서에서 바로 들어오는 경우와 같은 문서의 절대 주소로 이동하는 경우를 나눠 확인한다. 후자는 새 문서의 `pageshow`가 발생하지 않아 로딩 표시가 남을 수 있다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [상세 이동 검증](ranking-scroll-2026-12-29.md#상세-이동) · [페이지 이동 회귀](../tests/page-navigation.test.cjs)

정적 지표 메뉴에서 뒤로 돌아올 때는 주소에 남은 목차와 실제 읽던 구간이 다를 수 있다. 모바일 메뉴를 열기 전 구간과 위치를 기준으로 문서를 다시 만들 때와 캐시에서 복원할 때를 함께 확인한다. 고정 버튼에 포커스를 돌려줄 때는 본문을 스크롤하지 않는다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [방문 기록 회귀](../tests/page-navigation.test.cjs) · [뒤로 가기 검증](ranking-scroll-2026-12-29.md#상세-이동)

## L8 — 반응형 시안은 중간 폭의 공간 배분부터 확인

좌우 레일이 나타나는 중간 폭에서는 실제 본문 너비로 정렬을 확인한다. 랭킹은 식별·지표 열과 차트의 폭을, 상세는 긴 제목과 작업 버튼, 대표값과 순위의 기준선을 대조한다. [랭킹 표 배치](../DESIGN.md#ranking-metric-first) · [시안 측정](archive/ranking-mock-review-2026-11-01.md) · [상세 화면 검수](../.impeccable/surfaces/components-detail-surface-tsx.md#다운로드와-검수)

상세의 인접 순위는 양쪽으로 이동하는 버튼이다. 높은 순위에서는 화살표 왼쪽 여백과 내용의 왼쪽 정렬을, 낮은 순위에서는 화살표 오른쪽 여백과 내용의 오른쪽 정렬을 확인한다. 한쪽 이웃만 있거나 두 버튼이 위아래로 쌓이는 폭에서도 같은 방향을 유지한다. [가까운 순위 표시 기준](../DESIGN.md#재무배당-지표-상세) · [인접 순위 스타일](../components/detail-investor-summary.module.css)

랭킹은 실제 본문 폭에서 종목 정보와 숫자의 가독성을 먼저 확보한다. 종목 아래에 지표와 종가를 나란히 두는 폭에서는 모든 행의 등락률을 추이선 위에 맞춘다. 더 좁으면 종가와 등락률을 오른쪽 추이선 위아래에 둔다. 전환 경계는 공통 열의 최소 폭을 기준으로 정하고, 짧은 종가와 긴 종가가 같은 줄 배치를 쓰는지 확인한다. **기준** [랭킹 표 배치](../DESIGN.md#ranking-metric-first) · **근거** [공통 순위표 스타일](../components/ranking-view.module.css)

재무·배당 여섯 지표의 기록은 표 자체의 너비가 600px 이상일 때 관측일을 오른쪽 열로 전환한다. 삼성전자 상세의 808px 화면에서는 표가 약 595px여서 날짜가 연도 아래에 놓였고, 867px 화면에서는 표가 약 652px여서 오른쪽 열에 놓였다. 제공되는 우선주·보통주 차이가 있을 때도 날짜는 마지막 열에 둔다. **기준** [연도별 기록](../DESIGN.md#연도별-기록) · **근거** [연도별 기록 회귀](../tests/detail-restoration.test.cjs)

로딩 검수는 첫 HTML 응답과 이력 로딩을 각각 확인한다. 상위 경로의 공통 스켈레톤이 지표 전용 스켈레톤보다 먼저 보일 수 있다. [상세 로딩 경계 회귀](../tests/detail-metric-loading.test.cjs) · 기업 개요를 직접 열 때는 [개요 구조](../DESIGN.md#detail-navigation)에 맞춰 합산 시총·비중·구성 표·투자 지표 자리를 먼저 잡는다. [기업 개요 로딩 회귀](../tests/company-tab-transition.test.cjs)

창이 넓어도 검색 결과나 작은 그래프에 용이 넘칠 수 있다. 이력 응답을 늦추고 실제 그래프 칸의 가로·세로가 기준을 넘는지, 작은 칸·검색·문서 이동에 회전 표시만 나오는지 확인한다. 헤더의 별 회전과 차트의 동작 줄이기 조건은 다르다. **기준** [헤더](../DESIGN.md#global-header) · [로딩 상태](../DESIGN.md#lifecycle-and-states) · **근거** [로딩 회귀](../tests/detail-metric-loading.test.cjs) · [표본 검증](google-search-2026-12-29.md#정적-출력과-브라우저)

스크롤하면 줄어드는 상세 헤더는 고정 경계 앞뒤에서 한 번씩만 전환되는지 확인한다. PER 상세에서는 본문 스크롤 앵커 보정으로 고정 상태가 반복 전환되지 않게 하고, 좁은 폭의 작업 줄바꿈과 44px 조작 영역을 확인한다. CSV는 고정이 풀리는 프레임에도 금색 바탕이 바로 표시되는지 확인한다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [PER 고정 헤더 스타일](../components/detail-investor-summary.module.css)

시가총액 대상은 고정 제목 옆에서 합산과 종목코드·종류를 구분한다. 넓은 화면에서는 우측 핵심 지표 아래에 같은 너비의 전환 링크를 펼치고, 선택을 바꿔도 글자 위치를 유지한다. 좁은 화면에서는 고정 제목 옆에서 전환한다. 읽던 구간과 차트 기간을 복원하고, 선택 표시가 차트 강조색과 일치하는지 확인한다. **기준** [시가총액 상세](../DESIGN.md#시가총액-상세) · **근거** [시가총액 대상 전환 회귀](../tests/detail-context-navigation.test.cjs)

삼성전자 합산에서 우선주를 거쳐 뒤로 오면 화면 밖 시총 차트가 높이 230px의 스켈레톤으로 바뀌어, 높이 280px의 실제 차트를 볼 때보다 연도별 시가총액 제목이 50px 위로 갔다. 차트와 대기 상태가 같은 높이를 쓰게 하고, 뒤로 가기 검수에서는 스크롤 값과 함께 읽던 구간의 화면 내 좌표를 비교한다. 목적지 화면이 모두 표시되기 전에 바로 뒤로 가는 경우도 확인한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [시총 차트 대기 상태](../tests/detail-history-presentation.test.cjs) · [읽던 구간 복원](../tests/financial-metric-navigation.test.cjs)

삼성전자 배당수익률의 뒤로 가기에서는 상세 헤더가 복원 좌표를 계산한 다음 60px에서 49px로 줄어 연도별 기록 제목이 11px 위로 갔다. 고정 상태를 화면을 그리기 전에 반영하고, 복원 순간과 화면이 안정된 뒤의 헤더 높이와 제목 위치를 함께 확인한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [상세 고정 헤더](../components/sticky-company-header.tsx) · [읽던 구간 복원](../tests/financial-metric-navigation.test.cjs)

## L9 — 넘침 검사와 실제 글자 정렬 검사를 구분

넓은 표에서는 개별 열 제목의 기준선과 각 제목·데이터의 정렬축을 비교한다. 좁은 표에서 이름·코드·값을 쌓으면 실제 글자의 시작점과 읽기 순서를 비교한다. 상세 대표값은 빌드된 화면에서 숫자의 자간과 단위의 시작점도 비교한다. **기준** [랭킹 표 정렬](../DESIGN.md#ranking-metric-first) · [상세 대표값과 단위](../DESIGN.md#상세-대표값과-단위) · **근거** [공통 순위표 스타일](../components/ranking-view.module.css) · [320px 시안의 글자 좌표](archive/ranking-mock-review-2026-11-01.md) · [PER 대표값의 자간과 단위](../components/detail-investor-summary.module.css)

중간 폭의 랭킹에서도 머리글을 데이터와 같은 열에 둔다. 순위 중앙, 기업·종목 왼쪽, 종가·등락률의 숫자 끝과 추이선의 중앙을 실제 글자와 차트 위치에서 비교한다. **기준** [랭킹 표 머리글](../DESIGN.md#ranking-metric-first) · **근거** [공통 순위표 스타일](../components/ranking-view.module.css)

공통 헤더는 아이콘의 중심과 간격, 로고·주 메뉴 사이의 간격, 헤더와 본문의 좌우 기준선을 함께 확인한다. 주 메뉴가 나타나는 폭의 양쪽에서 전체 로고와 조작 영역을 확인하고, 검색 로딩·재시도에도 버튼 위치가 유지되는지 대조한다. **기준** [공통 헤더](../DESIGN.md#global-header) · **근거** [헤더 배치와 폭별 여백](../app/globals.css)

2026-11-23 승인한 여덟 랭킹은 제목에서 공개 기준일을 한 번 표시하고, 행에서 표시값과 단위를 바로 읽게 한다. 긴 지표값과 종가의 읽기 폭을 먼저 확보하고 가용 폭을 주가 추이에 배분한다. 320px의 BPS와 760px의 긴 종가는 실제 브라우저에서 글자 위치와 줄바꿈을 확인한다. 로고가 있는 기업 순위에서는 표 배치가 바뀌는 폭의 양쪽에서 긴 회사명의 줄바꿈, 시총 단위와 머리글의 위치를 함께 확인한다. 회사명 옆에 코드·시장을 표시할지는 페이지 전체에서 판단하고, 같은 폭에서 이름 길이가 다른 페이지로 이동해도 다시 확인한다. **기준** [랭킹 표 배치](../DESIGN.md#ranking-metric-first) · **근거** [순위 표·기준일 회귀](../tests/ranking-view.test.cjs) · [기업명과 코드 배치 회귀](../tests/company-ranking-layout.test.cjs)

PER 상세는 글꼴이 로드된 뒤 위쪽 두 라벨과 아래쪽 두 숫자의 기준선을 각각 대조한다. 일반 순위의 읽는 금색과 상위 3위 식별색을 두 테마에서 확인한다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [PER 요약의 배치와 색상](../components/detail-investor-summary.module.css)

주당배당금 상세의 우측 종목 목록에는 순위와 선택 체크를 금액 왼쪽에 놓는다. 종목 전환 전후에 두 금액의 오른쪽 끝과 행 안의 높이를 실제 화면에서 비교한다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [배당 비교와 종목 전환 회귀](../tests/detail-context-navigation.test.cjs)

## L10 — 작은 차트의 오버레이는 선분·끝점·최소 높이를 함께 확인

오버레이는 종가·전일 등락률을 추이선 밖에 두는 배치로 **대체**됐다. 차트마다 크기를 읽지 않아도 선·고립점·끝점이 같은 여백과 좌표를 쓰는지, 결측 뒤에 선을 잇지 않는지 확인한다. **기준** [랭킹 차트 배치](../DESIGN.md#ranking-metric-first) · **근거** [차트 크기와 끝점 회귀](../tests/ranking-quote-layout.test.cjs) · [순위표 폭과 스크롤 검증](ranking-scroll-2026-12-29.md)

막대 구간 수와 밀도 추정 점 수가 다르면 범주 축에 점 순서를 그대로 넣었을 때 곡선 앞부분만 보인다. 숫자 축 전체에 곡선과 현재·평균·중앙값 표시를 함께 투영한다. **기준** [재무·배당 지표 상세](../DESIGN.md#재무배당-지표-상세) · **근거** [분포 양 끝과 툴팁 경계 검사](../tests/detail-chart-distribution.test.cjs)

히트맵을 처음 선택할 때 위쪽에 값 행이 추가되면 포인터 아래의 월이 달라진다. 선택 전후에 같은 자리를 확보한다. 봉 차트는 단일 선택과 확대 동작이 겹칠 수 있으므로 핀치 종료, 두 번 탭, 구간 확대 취소 뒤에도 관측일을 대조한다. **기준** [기간과 관측](../.impeccable/surfaces/components-detail-surface-tsx.md#기간과-관측) · **근거** [봉 차트 회귀](../tests/detail-candlestick.test.cjs) · [모바일과 PC 재검수](detail-full-static-2026-12-16.md#모바일과-pc-재검수)

## L11 — 절대 배치한 숫자의 폭은 이전 위치에 의존하지 않게 한다

숫자 위치를 다시 측정하는 로직은 일반 흐름의 표 배치로 **대체**됐다. 폭을 줄였다 넓힐 때 이름과 코드가 들어갈 자리는 현재 배치에서 확인한다. 정적 HTML의 표와 추이를 브라우저에서도 그대로 사용한다. **기준** [랭킹 차트 배치](../DESIGN.md#ranking-metric-first) · **근거** [차트 초기 렌더와 크기 변경 회귀](../tests/ranking-quote-client.test.cjs) · [이전 오버레이 연속 폭 변경 재현](ranking-responsive-verification-2026-11-02.md#구현과-검토)

## L12 — 모바일 하단 메뉴와 데스크탑 푸터의 역할 중복

메인·랭킹·상세가 같은 데스크탑 목차를 쓴다. 모바일에서는 푸터가 공간과 포커스 대상에서 함께 빠지고 하단 메뉴를 사용한다. 상세의 해당 지표 순위 링크는 모바일에서 인접 순위 본문에 남긴다. 더 보기를 연 채 넓은 화면으로 전환했다가 돌아와도 메뉴가 닫혀 있는지 확인한다. **기준** [공통 푸터](../DESIGN.md#global-footer) · [하단 메뉴](../DESIGN.md#mobile-dock) · **근거** [푸터 회귀](../tests/ranking-footer.test.cjs) · [기존 모바일 검증](ranking-footer-verification-2026-11-02.md#실제-브라우저)

## L13 — 외부 진입으로 열린 최근 패널의 클릭 순서와 포커스 소실

레일·푸터에서 연 패널이 같은 클릭으로 닫히지 않게 한다. 전체 삭제로 포커스가 본문으로 빠진 뒤에도 Escape로 닫고 호출 버튼으로 돌아갈 수 있어야 한다. **기준** [랭킹 최근 기록 진입](../DESIGN.md#ranking-footer-and-ending) · **근거** [패널 회귀](../tests/recent-panel.test.cjs) · [브라우저 확인](ranking-footer-verification-2026-11-02.md#실제-브라우저)

## L14 — 현행 설계 지침과 과거 작업 상태를 분리

화면을 교체한 뒤에도 디자인 도구가 옛 로고나 팝업을 예시로 보여줄 수 있다. [DESIGN](../DESIGN.md)과 [도구의 내장 예시](../.impeccable/design.json)를 실제 컴포넌트와 대조한다. 사라진 파일의 검사 예외와 대체된 지침을 함께 정리한다. **기준** [문서 관리](README.md#현재-지침과-기준) · **근거** [순위표](../components/ranking-row-parts.tsx) · [순위표 회귀](../tests/ranking-view.test.cjs) · [옛 렌더러 교체](ranking-cleanup-verification-2026-11-02.md#정리-범위)

## L15 — 프로덕션 빌드 전에 NODE_ENV 확인

개발 셸의 환경이 남은 채 프로덕션 빌드를 실행하면 사전 렌더링이 실패할 수 있다. 빌드할 때 적용되는 환경값을 확인한다. **기준** [빌드 실행 환경](rules/verification.md#실행-환경) · **근거** [실패 조건과 재검증](archive/learning-evidence-2026-11-20.md#l15)

## L16 — 기업 구성 종목과 상폐 이력의 조회 기준

기업 구성 카드·비교 표·시총 차트는 구성 기준일에 유효한 SID를 공유한다. 화면은 선정된 종목의 표시값만 보강하고 상장 중인 종목의 결측을 보존한다. **기준** [기업 구성과 기준일 대체 순서](security-lifecycle-contract-2026-10-13.md#웹-조회) · **근거** [상장 경계 회귀](../tests/security-lifecycle.test.cjs) · [서버·정적 표본 대조](archive/learning-evidence-2026-11-20.md#l16)

## L17 — 첫 검색 준비·목록 갱신과 최근 본 진입

새 문서에서는 검색 목록을 다시 읽어도 브라우저 캐시로 처리할 수 있다. 요청의 `no-cache` 또는 응답의 `max-age=0`이 남으면 매번 서버를 거친다. 서버 요청 수와 브라우저 전송량을 함께 확인한다. **기준** [검색 목록 캐시](static-export.md#데이터와-화면) · **근거** [페이지 이동과 만료 검증](search-cache-2026-12-29.md) · [클라이언트 회귀](../tests/search-data.test.cjs)

첫 검색은 목록 준비 뒤 열고 갱신 중에는 직전 목록을 쓴다. 모바일 키보드 가림을 모의 검증할 때는 레이아웃 높이를 유지한 채 `VisualViewport`만 줄여 팔레트의 위아래 경계를 확인한다. 키보드를 내렸을 때 원래 높이와 입력 초점이 돌아오는지도 확인한다. **기준** [검색 팔레트](../DESIGN.md#search-recent-and-theme) · **근거** [검색 회귀](../tests/search-navigation.test.cjs) · [당시 검색 검증](archive/learning-evidence-2026-11-20.md#l17)

최근 본은 랭킹 10→15개, 상세 5→10개로 펼쳐진다. 각 한도와 정확히 같은 개수, 한 건을 넘는 개수, 삭제 후 한도에 도달하는 경우로 꺾쇠와 ‘전체 기록 보기’의 표시를 확인한다. 낮은 창에서 레일을 스크롤해 마지막 행과 전체 기록 버튼에 닿는지, 접힌 행이 탭 이동에서 빠지는지, 헤더 패널을 닫으면 초점이 돌아오는지, 전체 저장 개수가 유지되는지 확인한다. 최근 본 행은 사용자가 보고 있는 탭에서도 링크의 실제 폭을 측정한다. SB성보 상세의 1411px 화면에서는 226px 행에 44px 빈 열이 남아 삼성전자 합산 시총이 두 줄이 됐다. 삼성전자와 LG에너지솔루션의 이름·시총이 한 줄에 들어오는지 확인한다. 구분선 끝은 핵심 지표 박스의 바깥선과 비교하고, 삭제 X는 그 너머에 표시되는지 본다. **기준** [랭킹 레일](../DESIGN.md#ranking-footer-and-ending) · [상세 탐색](../DESIGN.md#detail-navigation) · [최근 본](../DESIGN.md#search-recent-and-theme) · **근거** [레일·삭제 회귀](../tests/ranking-bottom.test.cjs) · [방문 지표 회귀](../tests/recent-securities-context.test.cjs) · [헤더 패널 초점 회귀](../tests/recent-panel.test.cjs)

## L18 — 공통 검색과 상세 URL의 상장 범위

공통 검색과 오타 추천에는 종목 공개 기준일의 상장 대상을 사용한다. 상세 대표 주소와 사이트맵에는 상폐 종목도 남긴다. **기준** [검색 대상과 헤더 부재 시 기준](security-lifecycle-contract-2026-10-13.md#웹-조회) · [정적 출력](static-export.md#데이터와-화면) · **근거** [검색 회귀](../tests/search-listing-snapshot.test.cjs) · [코드 검색과 과거 CSV 대조](archive/learning-evidence-2026-11-20.md#l18)

상장 이력의 배치를 바꿀 때는 기업 개요의 전체 연혁, 종목 시가총액의 기간 선택, 과거 상장기에서 돌아오는 링크를 각각 확인한다. 상장기가 하나뿐인 기업 개요에서는 날짜를 텍스트로 표시한다. 이름 변경 연혁이 있는 단일 상장 종목에서도 종목 상세의 선택 영역과 목차 항목이 생략되는지 확인한다. **기준** [상세 탐색](../DESIGN.md#detail-navigation) · **근거** [기간 선택과 목차 회귀](../tests/detail-context-navigation.test.cjs)

같은 명단에서 회사명과 종목명의 동일한 변경을 각각 기록할 수 있다. HD현대중공업의 2023-04-14 변경을 한 항목으로 표시하고, 확정일·식별자·이름 중 하나라도 다른 사례와 서로 다른 조회 출처를 함께 검사한다. **기준** [상장기 웹 조회](security-lifecycle-contract-2026-10-13.md#웹-조회) · **근거** [이름 변경 병합 회귀](../tests/security-lifecycle.test.cjs)

## L19 — 시가총액 요약과 구성 종목

합산과 구성 종목의 관계는 합산 요약 하단의 비중 띠와 이어지는 종목 행으로 읽는다. 도넛 옆에는 비중 숫자를 두고 가격 격차 변화는 두 시점의 종가 아래에 둔다. 합산과 우선주 양쪽에서 행 선택, 개별 순위·종가 링크와 실제 관측일을 확인한다. **기준** [시가총액 상세](../DESIGN.md#시가총액-상세) · **근거** [종목별 링크·선택](../tests/detail-context-navigation.test.cjs) · [도넛·비중 범례](../tests/chart-upgrade.test.cjs) · [가격 격차](../tests/detail-comparison.test.cjs)

## L20 — 전광판의 카드 정렬과 장면 재생

대회장 본문은 전광판 또는 자료 상태로 끝난다. 하단 기록실을 제거한 뒤에는 페이지·전용 스타일·검증·현행 문서에서 복원 전제를 함께 걷어낸다. 회귀에서 전광판 뒤 본문이 추가되는지와 랭킹에서 CSV가 계속 제공되는지 확인한다. **기준** [대회장 brief](../.impeccable/surfaces/app-dashboard-page-tsx.md) · **근거** [대회장 구성 회귀](../tests/dashboard-state.test.cjs)

오늘의 장에서 글자가 흔들리거나 플립이 붙어 보이면 순위 칸의 가운데 축, 줄별 시작 간격, 지표별 시차를 함께 본다. 이전 면이 접힌 뒤 새 행 높이를 적용하고, 끝부분은 3D 변환을 풀어 글자가 자리 잡게 한다. 좁은 화면에서 제목·기준일·두 버튼과 긴 종목명을 확인하고, 움직임 줄이기 상태에서도 칸이 제자리에서 돌아가는지 본다. **기준** [대회장](../DESIGN.md#dashboard-arena) · **근거** [오늘의 장 순환](../components/dashboard-arena-today.tsx)

붉은 막이 걷힌 직후에는 과거 1위를 한꺼번에 볼 수 있어야 한다. 앞 장면 높이를 넘겨 하단 경계가 튀는지 확인하고, 이후 각 패널은 내려앉아 평면이 된 순간 다음 종목으로 교체한다. 일시 정지 후에는 남은 교체부터 재개한다. **기준** [대회장](../DESIGN.md#dashboard-arena) · **근거** [장면 전환 회귀](../tests/dashboard-state.test.cjs)

780px에서 지표명·날짜의 고정 열 때문에 BPS의 태광산업도 두 줄로 갈라졌다. 카드 열 수와 지표 정보 위치는 전광판 본문 폭에 맞추고, 카드의 실제 종목명과 당시 값이 좁은 폭과 열 전환 전후에서 서로 밀거나 넘치지 않는지 확인한다. **기준** [대회장](../DESIGN.md#dashboard-arena) · **근거** [과거 순위 카드 배치](../components/dashboard-arena.module.css)

종합 표는 저속에서 픽셀 단위로 떨리지 않도록 본문을 연속 이동한다. 정지하거나 직접 스크롤하면 보던 위치를 유지한다. 요약은 바뀐 값만 선명해지며 색과 숫자 폭을 두 테마로 확인한다. 장 마감에서는 세 종목씩 드러날 때 경계 장식 없이 글자만 보이는지와 공동 순위가 묶음 경계에서 빠지지 않는지 확인한다. **기준** [대회장](../DESIGN.md#dashboard-arena) · **근거** [종합 스크롤](../components/dashboard-arena-overall.tsx) · [장 마감 회귀](../tests/dashboard-state.test.cjs)

전체 순환과 현재 장면 반복은 장면 전환 타이머를 공유하지 않는다. 전체 순환은 기존 읽는 시간을 지킨다. 현재 장면 반복은 준비된 마지막 순위 뒤 처음으로 돌아오고 정지·재개를 지원한다. 순위 한도를 바꿀 때는 구분별 제공 행과 초기 HTML·전달 데이터의 크기를 확인한다. **기준** [대회장 brief](../.impeccable/surfaces/app-dashboard-page-tsx.md) · **근거** [순환과 일시 정지 회귀](../tests/dashboard-state.test.cjs) · [정리 기록](archive/dashboard-session-2026-11-30.md)

## L21 — 정적 릴리스의 컴파일 경로와 청크 해시

Windows의 소유권 확인용 HTML은 컴파일 작업 폴더의 LF 변환을 반영해 비교한다. 확인값이나 다른 내용이 바뀌면 검사를 실패시킨다. **기준** [검색 주소와 사이트맵](static-export.md#검색-주소와-사이트맵) · **근거** [공개 HTML 회귀](../tests/static-build-tools.test.cjs)

다른 PC에서 데일리를 이어갈 때 같은 커밋의 CRLF와 LF는 같은 소스로 본다. 재사용한 HTML이 차트를 늦게 불러올 수 있도록 이전 런타임이 쓰는 파일도 보존한다. 여러 번 갱신한 뒤 기존 화면의 차트가 열리고 쓰지 않는 파일은 정리되는지 확인한다. **기준** [다른 PC에서 데일리 실행](static-export.md#다른-pc에서-데일리-실행) · **근거** [소스 지문](../tests/static-hosted-build.test.cjs) · [러너 전환과 지연 로딩](../tests/static-portable-r2.test.cjs)

컴파일 경로 또는 가져오는 SVG의 줄바꿈이 달라지면 JS와 이를 참조하는 HTML이 바뀔 수 있다. Turbopack의 루트를 의존성이 들어 있는 컴파일 폴더로 지정하고 이 폴더의 텍스트 자산만 LF로 맞춘다. 런타임 이름이 같아도 페이지 스크립트가 달라질 수 있으므로 재사용 HTML이 참조한 이전 스크립트의 지연 로딩 파일을 함께 보존한다. **기준** [다른 PC에서 데일리 실행](static-export.md#다른-pc에서-데일리-실행) · **근거** [빌드 설정 검사](../tests/static-build-tools.test.cjs) · [이전 차트 보존 회귀](../tests/static-portable-r2.test.cjs)

## L22 — Windows TLS 설정 전 OpenSSL 확인

PostgreSQL 18.6에서 DB 비밀번호를 여러 번 입력한 뒤 OpenSSL 실행 파일을 찾지 못했다. `Enable`은 DB 접속 전에 OpenSSL 3 이상을 확인한다. 자동 검색에서 지원하지 않는 실행 파일은 건너뛰고, 별도 설치는 `-OpenSsl`로 경로를 지정한다. **기준** [Windows TLS 설정 2단계](windows-postgres-tls.md#2-인증서-만들고-서버-설정-적용) · **근거** [OpenSSL 탐색과 검사 순서](../scripts/windows-postgres-tls.ps1)

## L23 — 사업장 업종과 KO 발행 상태

KO 자료월의 발행 여부와 원천 사업장의 업종 유무를 따로 확인한다. 국민연금 `999999`/`BIZ_NO미존재사업장`과 `000000`/`해당없음`은 정확한 코드·명칭 쌍으로 식별하고, 명칭이 비어 있는 실제 코드는 유지한다. **기준** [회사 개황·업종 조사 데이터](rules/data-temporal.md#회사-개황업종-조사-데이터) · **근거** [원천별 저장과 조회 SQL](postgresql.md#회사와-종목-데이터를-찾는-법)

## L24 — 전체 migration의 trigger 검증

전체 체인을 설치하면 `0003`의 상장기 중첩 방지 trigger가 남는다. `0002`의 공개 검증 trigger 제거와 후속 상장기 보호를 함께 확인한다. **기준** [격리 PostgreSQL 18 검증](postgresql.md#격리-postgresql-18-검증) · **근거** [설치 카탈로그 검사](../scripts/test-postgres-migrations.cjs)

## L25 — 수집한 기업 로고가 Git에서 누락됨

로고가 로컬에 있고 새 체크아웃에서 보이지 않으면 `git check-ignore -v`로 WebP와 SQLite 카탈로그에 적용된 규칙을 확인한다. 기업 ID별 WebP와 카탈로그 본체를 함께 추적하고 커밋 전 파일명 해시와 카탈로그 키를 대조한다. **기준** [기업 로고 자산](static-export.md#기업-로고) · **근거** [로고 경로의 Git 제외 규칙](../.gitignore)

## L26 — Node 전환 뒤 Turbopack의 PostCSS 패닉

Node 변경 직후 PostCSS가 `worker_thread/globals.ts`에서 실패하면 [저장소의 Node 버전](../.nvmrc)으로 개발 서버를 재시작해 홈과 CSS를 확인한다. 캐시의 영향은 같은 런타임의 초기화 전후 응답으로 확인한다. **기준** [개발 실행 환경](rules/verification.md#실행-환경) · **근거** [개발용 Turbopack 설정](../next.config.ts) · [Next.js의 Node 호환성 안내](https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopackPluginRuntimeStrategy#nodejs-compatibility)

## L27 — 주가·거래량 구간에서 상세가 오류 화면으로 바뀜

삼성전자 합산 시총을 아래로 내리자 설치된 lightweight-charts 5.2.1에 `volumePane.setVisible`이 없어 차트가 중단됐다. 잠금파일의 5.4.0으로 맞추고, 이 함수가 없는 경우도 주가는 그리도록 했다. **기준** [실행 환경](rules/verification.md#실행-환경) · **근거** [거래량 결측·0과 구버전 회귀](../tests/detail-candlestick.test.cjs)

## L28 — 서버 렌더링 뒤 브라우저 동작을 검사할 때의 DOM 환경

Recharts의 키보드 이벤트와 Radix UI의 검색창·툴팁이 실패하면 jsdom 창의 `Element`·`EventTarget` 등 필요한 생성자를 테스트에 연결한다. 같은 파일에서 서버 렌더링을 먼저 했다면 브라우저 환경 설치 후 Radix 모듈을 다시 불러오고 검사 뒤 캐시를 복원한다. **기준** [회귀 검사](rules/verification.md#변경별-최소-확인) · **근거** [차트](../tests/chart-upgrade.test.cjs) · [대회장](../tests/dashboard-state.test.cjs) · [업데이트 검증](next-upgrade-2026-12-27.md#검증)

## L29 — PostgreSQL 통합 검사와 정적 입력 대조

검사 자료에서 재사용된 코드는 하나의 종목 ID에 날짜별 이름을 연결한다. 정적 입력의 공개 헤더는 추출과 대조에서 같은 `publicationHeads`를 사용하고 인접 순위의 로고 값도 서버 조회와 맞춘다. **기준** [종목 식별과 공개 결과](rules/data-temporal.md#보존할-저장조회-계약) · **근거** [임시 PostgreSQL 18.7 검증](next-upgrade-2026-12-27.md#postgresjs-440과-postgresql-187-검증)

## L30 — Windows 전체 빌드에서 Next.js 종료 후 후보 조립 지연

같은 HTML도 첫 읽기와 즉시 재조회에 걸리는 시간이 크게 달랐다. 조립과 게시 계획에서 최대 4개씩 읽는다. 같은 빌드 홈과 동결 입력으로 비교하고 추가 전수 검사의 실행 구간을 분리한다. **기준** [Windows 러너](windows-full-runner.md#이-pc의-설치-상태) · **근거** [후보 조립 시간 분석](static-bundler-review-2026-12-27.md#후보-조립-시간이-늘어난-원인) · [전 종목 재빌드](static-bundler-review-2026-12-27.md#기존-windows-러너에서-전-종목-재빌드)

## L31 — Windows 빌드 홈의 pnpm 저장소

기존 컴파일 작업 폴더에서 오프라인 의존성 복사가 실패하면 그 폴더의 `node_modules/.modules.yaml`에 기록된 `storeDir`과 러너의 `npm_config_store_dir`이 같은 저장소를 가리키는지 확인한다. **기준** [Windows 러너](windows-full-runner.md#이-pc의-설치-상태) · **근거** [전체 빌드 재실행](r2-capacity-2026-12-28.md#gzip-적용-후-전-종목-검증)

## L32 — 중단된 거래일과 과거 정정의 기준일

과거 관측을 다시 읽어도 화면과 순위의 기준일은 공식 최신일로 유지한다. 미게시 구간과 요청한 날짜만 교체하고 최신 결과를 한 번 게시한다. **기준** [누락일과 날짜 정정](static-export.md#누락일과-날짜-정정) · **근거** [기간 병합·삭제 회귀](../tests/static-daily-input.test.cjs) · [러너 전환과 재시도](../tests/static-portable-r2.test.cjs)

## L33 — 긴 이력과 검색용 첫 HTML

서버가 화면보다 먼저 이력을 전송하면 검색 로봇의 읽기 한도 뒤로 본문과 JSON-LD가 밀릴 수 있다. 긴 이력을 가진 종목과 복수 우선주 기업의 응답을 압축 해제한 뒤 태그의 바이트 위치와 이력 복원을 함께 확인한다. **기준** [서버 조회와 라우트](rules/app-server.md#서버-조회와-라우트) · **근거** [복원 회귀](../tests/seo-detail.test.cjs) · [실측](google-search-2026-12-29.md#서버-응답)

## L34 — 검색 설명과 공개 자료의 일치

종목 제공 여부를 따로 조회하던 이전 구현은 하위 쿼리의 바깥 종목 조건이 사라지면 다른 종목 이력으로 CSV를 안내할 수 있었다. 지금은 본문과 검색 설명에 같은 자료를 사용한다. 미제공 우선주, 기업 합산과 보통주, 기준일이 다른 순위, 다음 페이지 동점을 첫 HTML과 CSV에서 대조한다. **기준** [서버 조회와 라우트](rules/app-server.md#서버-조회와-라우트) · **근거** [메타데이터 회귀](../tests/page-metadata.test.cjs) · [질문별 검증](google-search-2026-12-29.md#질문별-검색-답변)

## L35 — Git 푸시와 Worker 자동 빌드

Vercel·Netlify 제외 표시를 넣은 두 커밋에서 R2 게시와 별도로 `Workers Builds: cd4`가 성공하고 버전이 생성됐다. 커밋 상태만 보면 이 확인 항목이 빠진다. 푸시 전 check runs와 배포 설정을 함께 확인한다. 두 버전의 운영 트래픽 비율은 미확인이다. **기준** [배포 보류](rules/verification.md#실행-환경) · **근거** [이전 커밋 검사](https://github.com/ddkuiauou-ai/cd4/runs/162239606441) · [검색 개선 커밋 검사](https://github.com/ddkuiauou-ai/cd4/runs/162364603122)

## L36 — 정적 입력 경로와 서버 배포 파일

동결 입력의 루트를 동적으로 계산하면 Turbopack이 프로젝트 전체를 서버 의존성으로 추적할 수 있다. export 전용 루트만 추적에서 제외하고 두 출력 모드를 확인한다. **기준** [출력 모드](rules/app-server.md#출력-모드) · **근거** [서버 파일 비교](build-warnings-2026-12-29.md#서버-배포-파일)

## L37 — 연속 복사와 성공 표시

링크를 연속으로 복사하면 앞선 타이머가 나중에 받은 성공 표시를 지울 수 있다. 마지막 성공을 기준으로 시간을 다시 세고 화면을 떠날 때 타이머를 정리한다. **기준** [상세 작업 버튼](../DESIGN.md#재무배당-지표-상세) · **근거** [공유 회귀](../tests/share-feedback.test.cjs) · [브라우저 확인](build-warnings-2026-12-29.md#공유-버튼)
