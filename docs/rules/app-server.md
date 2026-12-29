# 앱·서버 Rules

## 서버 조회와 라우트

- Next.js 구현 전 설치된 `node_modules/next/dist/docs/`에서 해당 버전의 Server and Client Components, Route Handlers 또는 Static Exports 가이드를 읽는다.
- page/layout의 데이터 조회·metadata·SEO는 서버에 두고, 브라우저 상태와 이벤트를 쓰는 부분에 Client Component를 적용한다. 조회는 [lib/data](../../lib/data), DB 연결은 [db/index.ts](../../db/index.ts)를 따른다.
- [검색 주소](../static-export.md#검색-주소와-사이트맵)는 서버·정적 모드에서 같은 설정을 쓴다. 순위의 시장·페이지와 상세의 대상·지표를 제목과 설명에서 구별하고, 기업 탭을 전환할 때도 대표 주소와 공유 태그를 맞춘다.
- [상세 검색 설명](../../lib/detail-search.ts)과 [순위 목록](../../lib/ranking-structured-data.ts)은 본문과 같은 요청의 공개 자료를 쓴다. 기업 합산과 종목 시총을 구별하고 관측일·범위·공개값이 맞는 순위만 붙인다. 한 화면에 없는 기업 간 비교나 다운로드를 검색용으로 만들지 않는다. [구조화 데이터와 검수](../static-export.md#검색-주소와-사이트맵)
- 긴 이력과 복수 우선주가 있는 상세의 첫 HTML에서 제목·본문·JSON-LD 위치를 확인한다. [Googlebot의 2MB 한도](https://developers.google.com/search/docs/crawling-indexing/googlebot?hl=ko)는 HTTP 압축을 푼 뒤 적용된다. 서버 스트리밍에서는 공개 화면에 필요한 이력만 한 번 전달하고, 정적 출력에서는 기존 분리 파일과 최초 분석 결과를 쓴다.
- 페이지·Route Handler의 실제 URL·쿼리·응답을 기준으로 공개 링크와 종목코드의 선행 0을 보존한다. 공통 검색·상세 대표 주소·사이트맵의 대상 범위는 [정적 출력 계약](../static-export.md#데이터와-화면)을 따른다.
- 서버 캐시는 [캐시 정책](../../lib/data/cache-policy.ts)과 [공개 헤더 조회 계약](data-temporal.md#보존할-저장조회-계약)을 따른다. 화면에서 로딩·미공개·정상 0건·오류를 구분하고 조회 실패가 빈 결과로 캐시되지 않게 한다.

## 출력 모드

- [Next 설정](../../next.config.ts)의 기본 출력은 standalone이며 `NEXT_OUTPUT_MODE=export`는 정적 출력이다. 전체 export는 [준비 스크립트](../../scripts/prepare-static.cjs)로 입력을 동결하고 페이지 생성 중에는 파일만 읽는다. 새 데이터 공개에는 재빌드와 배포가 필요하다.
- [정적 입력 경로](../../lib/static-build/server.ts)는 export 전용이다. 이 경로를 바꾸면 서버 빌드의 `.next/server/app/**/*.nft.json`과 `.next/standalone`에 동결 입력·프로젝트 소스·테스트가 포함되지 않는지 확인한다. 정적 표본에서도 입력을 읽고 페이지를 생성할 수 있어야 한다.
- 서버 전용 기능이나 출력 모드 변경은 요청 범위를 확인한다. 변경한 모드에서 실제 응답·화면·내부 이동을 확인하고 [검증 규칙](verification.md#변경별-최소-확인)에 따라 확인 범위를 보고한다.
