# 대회장 작업 정리 — 2026-11-30

현재 화면은 [DESIGN의 대회장 절](../../DESIGN.md#dashboard-arena), 장면별 자료 범위는 [대회장 brief](../../.impeccable/surfaces/app-dashboard-page-tsx.md)를 따른다. 이 기록은 이 날짜에 확인한 변경과 검증 범위를 남긴다.

## 소스와 지침 정리

- 대회장 본문은 전광판과 장면별 자료 안내로 끝난다. 이전 상단 제목·시장 CSV와 하단 기록실에서만 쓰던 컴포넌트, 스타일, 가격 관측일 helper와 전용 다운로드 회귀를 걷어냈다. CSV 회귀는 랭킹에서 계속 검사한다. [페이지](../../app/dashboard/page.tsx) · [랭킹 다운로드 회귀](../../tests/ranking-download-client.test.cjs)
- 전체 순환과 현재 장면 반복은 [재생기](../../components/dashboard-arena-player.tsx)가 관리한다. 장면별 순위 이동은 [오늘의 장](../../components/dashboard-arena-today.tsx)과 [가치·배당 종합](../../components/dashboard-arena-overall.tsx)에 있고, 표시 값과 순위 한도는 [공통 데이터 계산](../../lib/dashboard-arena.ts)에 있다.
- 서버 조회와 정적 입력의 1년 전 관측일 범위 및 재무 지표 목록을 한 곳으로 합쳤다. 오래된 시안 검토 문서는 당시의 자료로 표시했다. [서버 조회](../../lib/data/dashboard-arena.ts) · [동결 입력](../../lib/static-build/frozen-arena.ts) · [2026-10-05 리뷰 요청](../../.impeccable/conformance-review/review-packet.md)

## 확인 범위

- 대회장·메인 캐시·조회 계약·정적 파일·랭킹·CSV·메타데이터 관련 테스트 44개, TypeScript, 대상 파일 ESLint가 통과했다. 검색 회귀 15개는 단독 실행에서 통과했다.
- 이번 세션의 로컬 브라우저 검수에서는 기준일 2026-10-08의 전광판으로 데스크톱과 320px 모바일, 두 테마, 전체 순환과 현재 장면 반복을 확인했다. 초기 HTML을 로컬 개발 응답 기준으로 gzip 압축해 비교한 크기는 약 72KB에서 52KB로 줄었다. 정리 후에는 과거 장면일 2025-10-02, 장 마감 하단 집계, 대회장 본문 구성과 랭킹의 두 CSV 진입을 다시 확인했다.
- 관리형 Windows에서 전체 테스트는 하위 프로세스 생성 제한으로 시작하지 못했다. 프로세스 격리 없이 전체를 실행한 사전 점검에서는 검색과 정적 릴리스 관련 실패가 있었다. 전체 ESLint에는 범위 밖 파일의 기존 오류가 있었다. 전체 정적 출력과 운영 배포는 이 정리의 검증 범위 밖이다.
