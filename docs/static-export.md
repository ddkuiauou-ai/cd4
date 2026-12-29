# 정적 빌드와 R2 배포

## R2 운영

CD의 공개 주소는 [cd4 Worker](https://cd4.craigchoi-ktnet.workers.dev/)다. GitHub Actions가 HTML·JSON·CSV를 R2의 `cd-static`에 게시한다. [Worker](../workers/r2-site.mjs)는 방문자의 문서 경로를 `index.html` 키로 해석하고 JSON·CSV는 해당 키로 읽는다. 두 버킷 모두 직접 공개를 끄고 Worker에는 사이트 파일 버킷만 연결한다. `cd-static-state`에는 다음 데일리에 필요한 최신 배포 명세와 동결 입력을 둔다. [버킷 바인딩](../wrangler.jsonc)

사이트 파일은 `main`의 [Publish CD to R2](../.github/workflows/deploy-r2.yml)에서 게시한다. 이 워크플로는 Worker 코드를 배포하지 않는다. 별도 Cloudflare Workers Builds가 Git 푸시에 반응할 수 있다. [배포 보류 시 푸시 전 확인](rules/verification.md#실행-환경)을 따른다. 새 공개 경로를 추가하면 [Worker와 사이트 파일의 반영 순서](#검색-주소와-사이트맵)를 확인한다. 아래 시간은 한국 시간이다. [운영 배포와 독립 검증 기록](r2-release-2026-12-29.md)

| 모드 | 실행 시점·러너 | 처리 |
| --- | --- | --- |
| `full` | 최초 공개, 새 앱 코드 반영, 기준 재생성 시 수동 · Mac 또는 Windows | `full_runner`에서 선택한다. 기본값은 `macos`다. DB를 새로 읽어 전체를 빌드하고 활성 공개 파일과 데일리 기준을 게시한다. |
| `daily` | 월~금 17:30 또는 수동 · GitHub Ubuntu | 마지막 성공일 다음 날부터 공식 최신일까지의 관측을 한 번에 반영한다. 같은 공개일·revision이면 자동 실행의 PUT은 0건이다. 과거 정정은 아래 날짜 입력을 쓴다. |
| `verify` | 매월 첫 토요일 09:00 또는 수동 · Mac | 마지막 성공 기준일·앱 커밋으로 독립 전체 빌드를 한다. 활성 파일의 경로·본문·응답 헤더가 같으면 공개 PUT 0건으로 끝난다. 차이가 있으면 검토할 후보 ID를 남긴다. |
| `promote` | 차이의 원인을 확인한 후 수동 · Mac | 검토한 후보의 `candidate_id`를 지정해 전체를 게시한다. 비교 기준이 된 릴리스가 여전히 활성인지 확인한다. |
| `status` / `smoke` | 상태 확인 / 배포 후 확인 · GitHub Ubuntu | `status`는 최근 성공·중단 후보, 버킷 접근과 DB TLS 상태를 보여준다. `smoke`는 완료된 릴리스의 삼성전자 PER과 해당일 시장 CSV를 검증한다. |
| `resume` | 게시 중단 후 수동 · 후보를 만든 러너 | 데일리 중단 시에는 Ubuntu에서 `daily`로 다시 실행한다. 승격 후보는 Mac에서 이어간다. 전체 후보는 `full_runner`에서 파일을 보관한 PC를 선택한다. |
| `provision` | 버킷 미존재 확인 후 수동 · Mac | 설정된 버킷 중 누락된 버킷을 만든다. |

### 누락일과 날짜 정정

Actions의 `mode=daily`와 직접 실행하는 `bun run deploy:r2 --mode daily`에서 같은 날짜를 사용한다. 직접 실행하면 아래 옵션을 명령 끝에 붙인다. [대상 기간과 교체 규칙](../scripts/static-daily-input.cjs)

| 목적 | Actions 입력 | 명령 옵션 |
| --- | --- | --- |
| 평소 실행 또는 며칠 중단 후 재개 | 세 칸 모두 공란 | 없음 |
| 과거 하루 정정 | `date=2026-04-16` | `--date 2026-04-16` |
| 양 끝 날짜를 포함한 기간 정정 | `from=2026-04-13`, `to=2026-04-17` | `--from 2026-04-13 --to 2026-04-17` |
| 지정일부터 최신까지 재처리 | `from=2026-04-13` | `--from 2026-04-13` |

- 업무 DB에서 정정·공개를 마친 뒤 실행한다. 선택한 기간의 가격·시가총액·지표 행을 교체하며 원천에서 사라진 행도 반영한다. 다른 미게시 거래일이 있으면 함께 처리한다. 서로 떨어진 두 기간 사이의 이력은 유지한다. 신규 상장·소급 조정이나 동일 종목의 시장·유형 변경으로 전체 이력이 필요한 종목은 별도로 읽는다.
- 월요일까지 게시한 뒤 목요일에 실행하면 화~목 관측을 합쳐 목요일 기준으로 한 번 게시한다. 순위와 전일 비교는 최신 공식 공개값을 쓴다. 건너뛴 날짜의 순위 화면이나 시장 CSV를 소급 생성하지 않는다. 이미 게시한 날짜별 시장 CSV는 유지한다.
- `date`와 `from`·`to`를 함께 쓰거나 최신 공개일을 넘길 수 없다. 거래 관측이 없는 기간만 지정하면 중단한다. 자동 실행 중 공식 공개 묶음이 덜 준비됐으면 기존 게시물을 유지한다. 재상장·기존 기업 연결 변경·계산 규칙 변경 등으로 `requiresFull`이 나오면 `full`을 실행한다.

**접속과 공개 확인.** GitHub Actions의 `status`는 [별도 DB 검사](../scripts/check-static-db-access.cjs)도 수행한다. `databaseAccess: verified-tls`와 `databaseRead: verified`가 인증서 검증과 실조회 성공을 뜻한다. 직접 실행한 `deploy:r2 --mode status`는 R2 상태만 확인하며, `--pointer-only`를 붙이면 상태 포인터만 읽는다. `smoke`에서 서명된 R2 읽기(`bucket.verified`)와 방문자 주소(`publicOrigin.verified`)의 본문·콘텐츠 유형 대조가 모두 `true`인지 확인한다. `R2_PUBLIC_ORIGIN`이 비어 있으면 방문자 검사는 생략된다.

**중단·재실행.** 먼저 이전 실행이 멈췄는지 확인하고 한 번에 하나만 게시한다. 공개 파일 업로드 중에는 새 파일과 이전 파일이 섞여 보일 수 있다. `cd-release/current.json`은 마지막 성공 기준과 진행 중인 후보만 가리킨다. 데일리 게시 도중 실패하면 날짜를 비워 `daily`를 다시 실행한다. 등록된 정정 기간과 마지막 성공 입력을 사용해 재생성한다. 게시 시작 전 빌드 단계에서 실패한 수동 정정은 같은 날짜를 다시 입력한다. [게시·재개 코드](../scripts/deploy-static-r2.cjs)

**새 기준 만들기.** 데일리든 전체든 중단된 경우 어느 PC에서나 새 `full`로 교체할 수 있다. 기존 전체 후보를 그대로 이어갈 때만 원래 PC의 빌드 홈과 `resume`을 쓴다. 등록 직후 게시 시작 전에 멈췄다면 `status`의 `fullCandidates` 또는 실행 로그의 `R2 candidate registered`에서 확인한 ID를 `candidate_id`에 넣는다. 전체·데일리는 성공 후 이전 명세와 사용하지 않는 입력·공개 파일을 정리한다. 현재 HTML이 참조하는 지연 로딩 파일도 남긴다. [보관 기준](../scripts/static-portable-r2.cjs)

**빌드 환경.** Actions는 배포 도구를 `main`에서 실행하고 `daily`와 `verify`의 앱은 마지막 성공 커밋(`releaseCommit`)에서 빌드한다. `main`이 앞서 있으면 해당 조상 커밋을 별도 폴더에 체크아웃한다. 앱 변경을 운영에 반영하려면 새 `full`을 게시한다. Mac의 빌드 홈은 `~/.local/state/cd4-r2`, Ubuntu는 `RUNNER_TEMP/cd4-r2`이며 Windows는 러너 시작 시 지정한다. [Windows 운영 러너 설정](windows-full-runner.md#운영-풀에서-windows-선택) · [검증 규칙](rules/verification.md#실행-환경)

### R2 저장과 압축

[게시 도구](../scripts/deploy-static-r2.cjs)는 전체·데일리·재개에서 같은 [R2 클라이언트](../scripts/static-r2-client.cjs)를 쓴다. 공개 HTML·JSON·CSV와 비공개 후보 명세(`cd-release/candidates/<id>.json`)를 PUT 직전에 gzip 레벨 6으로 압축한다. 더 작을 때만 기존 키에 `Content-Encoding: gzip`을 붙여 한 벌을 저장한다. 상태 포인터는 원문으로 유지하고 이미 압축된 입력 묶음은 그대로 둔다. 데일리의 공개 출력 사본은 따로 저장하지 않는다. 기존 원문 명세도 읽을 수 있다.

- 로컬 후보와 변경 판정, 파일 주소, 릴리스 ID, `smoke` 대조에는 원문을 사용한다. PUT 서명은 실제 전송 본문으로 계산한다. 공개 PUT 계획의 `putBytes`는 원문 합계다. 게시가 끝나면 `uploadedBytes`에 이번 실행에서 성공한 공개 PUT 본문 합계를 기록한다. 재개할 때는 남은 구간만 집계하며 재시도·비공개 객체는 제외한다.
- [Worker](../workers/r2-site.mjs)는 gzip을 받는 방문자에게 저장한 본문을 그대로 보내고 필요한 경우 압축을 풀어 보낸다. 기존 주소·콘텐츠 유형·CSV 다운로드 이름을 유지한다.
- 정상 게시와 정리가 끝나면 비공개 버킷에는 현재 상태·명세와 그 명세가 참조하는 입력 묶음을 남긴다. 오래된 입력도 재사용하므로 수정일로 삭제하지 않는다. 공개 파일은 사용 중인 의존성과 게시된 날짜별 시장 CSV를 유지한다. 비용을 계산할 때는 공개·비공개 전송량과 정리 후 순증, 일별 최고 저장량을 구분한다. [두 버킷 실측과 월간 추정](r2-release-2026-12-29.md#25거래일-운영-추정)

### 다른 PC에서 데일리 실행

전체와 데일리 모두 [Turbopack으로 빌드](../scripts/build-static-release.cjs)한다. 컴파일 폴더 안에 소스와 의존성을 함께 두고 이 폴더를 Turbopack의 루트로 지정한다. 같은 소스는 같은 빌드 ID를 쓴다. Windows 전체 러너는 최대 6개 작업자, Ubuntu 데일리는 기본 4개를 사용한다.

전체·데일리 양쪽에 같은 [도구 버전](rules/verification.md#실행-환경)을 사용한다. 앱이나 동결 입력 형식을 바꿨으면 새 코드에서 `full`로 다시 추출해 게시한다.

GitHub Actions에서 `full`을 완료하면 평일 `daily`가 다른 러너에서 자동으로 이어진다. 직접 실행할 때도 PC 사이에 파일을 복사할 필요가 없다.

- 각 PC의 `STATIC_RELEASE_HOME`을 체크아웃 밖의 전용 절대 경로로 지정하고 [R2 설정](../scripts/static-r2-client.cjs)에서 동일한 공개·비공개 버킷과 계정을 사용한다. 자격 증명은 실행 환경에만 설정한다.
- 업무 DB를 조회하는 Actions 단계는 TLS 인증서 검증을 설정한다. 직접 실행할 때는 [개별 접속 필드](../db/connection.ts)와 `STATIC_RELEASE_POSTGRES_TLS=verify-full`을 사용하고 사설 CA가 필요하면 `POSTGRES_TLS_CA`를 지정한다. 이 모드에서는 `DATABASE_URL`을 함께 설정할 수 없다. [Windows TLS 안내](windows-postgres-tls.md)

| 순서 | 직접 실행할 명령 | 확인할 결과 |
| --- | --- | --- |
| PC A에서 전체 게시 | `bun run deploy:r2 --mode full` | 비공개 버킷에 앱 커밋·동결 입력·공개 파일 목록이 남는다. |
| PC B에서 상태 확인 | `bun run deploy:r2 --mode status --pointer-only` | `activePortable: true`, `interruptedRelease: false`를 확인한다. 직접 실행할 때는 `releaseCommit`과 같은 깨끗한 체크아웃을 쓴다. Actions는 이 커밋을 자동으로 선택한다. |
| PC B에서 다음 거래일 게시 | `bun run deploy:r2 --mode daily` | 날짜를 지정하지 않았고 공개일과 revision이 같으면 공개 PUT 0건이다. |

같은 소스의 LF·CRLF 차이는 허용한다. 동일한 불변 주소에서 다른 내용이 발견되면 게시를 멈추고 원인을 확인한다. [누락일과 날짜 정정](#누락일과-날짜-정정)은 이전 PC의 파일 없이도 같은 방식으로 실행한다.

### 검색 주소와 사이트맵

정식 도메인을 연결하기 전에는 [Worker 홈](https://cd4.craigchoi-ktnet.workers.dev/)을 대표 주소로 쓴다. [config/site-origin.cjs](../config/site-origin.cjs)의 `siteOrigin`을 [메타데이터](../lib/business-metadata.ts), [구조화 데이터](../lib/structured-data.ts), 상세 공유 링크, [robots.txt](../app/robots.ts)와 [사이트맵](../app/sitemap.xml/route.ts)이 함께 쓴다. GitHub 변수 `R2_PUBLIC_ORIGIN`은 `smoke`에서 방문자 주소를 검사할 때만 쓴다.

홈의 [이미지 사이트맵](https://developers.google.com/search/docs/crawling-indexing/sitemaps/image-sitemaps?hl=ko)과 `WebPage.primaryImageOfPage`는 `/stock-ranking-podium.webp`를 쓴다. 작은 화면용 파일은 `/stock-ranking-podium-320.webp`다. 공유용 `og:image`와 `twitter:image`는 `/opengraph-image.png`다. [그림의 용도](../DESIGN.md#global-header)와 [이미지 경로](../config/site.ts)를 함께 확인한다.

1. [Search Console](https://search.google.com/search-console/)에서 홈페이지 전체 주소로 URL 접두어 속성을 만든다. [HTML 태그 방식](https://support.google.com/webmasters/answer/9008080?hl=ko)으로 확인할 때는 태그의 공개 `content` 값만 GitHub Actions 변수 `GOOGLE_SITE_VERIFICATION`에 넣는다. 로컬 빌드도 같은 이름의 환경변수를 읽는다. 비어 있으면 태그를 생략한다. 인증 후에도 값을 유지한다.
2. 공개 경로가 달라졌다면 [Worker의 허용 목록](../workers/r2-site.mjs)을 먼저 반영한다. 두 WebP가 모두 포함되어야 한다. [R2 워크플로](../.github/workflows/deploy-r2.yml)는 Worker를 배포하지 않는다. 업무일과 공개 상태를 대조하고 앱·주소·태그 변경을 `full`로 게시한다. 공개 주소에서 두 WebP와 공유 PNG의 GET 응답과 이미지 형식을 직접 확인한다. `smoke`의 종목·CSV 검사는 이 경로를 검사하지 않는다.
3. 공개 주소에서 `/robots.txt` → `/sitemap.xml` → 분할 사이트맵 → 대표 페이지를 따라가며 200 응답과 같은 호스트를 확인한다. 홈 소스의 확인 태그와 canonical을 대조한 뒤 소유권 확인을 마치고 루트의 `sitemap.xml`을 제출한다.
4. URL 검사와 [리치 결과 테스트](https://search.google.com/test/rich-results)에서 홈, `/per/`, `/security/KOSPI.005930/marketcap/`과 기업 두 탭을 점검한다. 페이지의 제목·설명·대표 주소·공유 태그, 이동 경로의 마지막 주소, 다운로드 범위와 실제 CSV를 대조한다. 색인 생성 후에는 Google이 선택한 대표 URL을 확인하고 ‘종목명 + 주가’, ‘지표 + 순위’, ‘주가 엑셀 다운로드’ 등 검색어별 노출수·클릭률을 살핀다.
5. 정식 도메인 전환 시 Worker 연결과 HTTPS 응답을 먼저 확인한다. `siteOrigin`에 경로와 끝 슬래시 없이 새 주소를 적고 `R2_PUBLIC_ORIGIN`과 새 속성의 확인값도 맞춘다. 전체 게시와 검색 확인을 반복한다. 기존 주소는 가능한 경우 페이지별 같은 경로로 영구 리디렉션하고 CSV와 공유 링크도 점검한다.

- [순위](../lib/ranking-structured-data.ts)는 같은 시장·지표의 각 페이지에서 하나의 `ItemList`를 가리킨다. 전체 건수와 현재 페이지의 공식 순위·동점·값을 CSV와 대조한다. 첫 페이지의 `Dataset`은 전체 순위 파일을, 홈의 추가 데이터셋은 시장 전체 파일을 설명한다.
- [상세](../lib/detail-structured-data.ts)는 `WebPage`에 해당 기업 또는 종목의 `Observation`, 탐색 경로와 실제 분석 구간을 연결한다. 기업 두 탭은 기업 식별자를, 종목별 지표는 종목 식별자를 공유한다. 서로 다른 기업은 [같은 순위와 개별 결과](google-search-2026-12-29.md#질문별-검색-답변)로 연결한다. 이력의 `Dataset`은 제공 날짜 범위와 열을 알린다. `DataDownload`는 직접 받는 파일에만 넣는다. 브라우저에서 만드는 CSV에는 파일 URL이 없다.

[Google 데이터셋 검색](https://developers.google.com/search/docs/appearance/structured-data/dataset?hl=ko)과 일반 검색의 [사이트링크](https://developers.google.com/search/docs/appearance/sitelinks?hl=ko)는 노출 방식이 다르며 특정 종목 카드가 보장되지는 않는다.

랭킹 첫 페이지의 별칭과 오류 페이지는 사이트맵에서 뺀다. R2 후보 조립 때 사이트맵과 동결 경로를 대조한다. `bun run sitemap`은 App Router 사이트맵 경로를 제외한 수동 Netlify 작업용이다. 별도 정적 export에서 `public/*.html` 소유권 파일은 컴파일 단계의 LF 변환 후 내용까지 일치해야 한다.

## 데이터와 화면

- 전체 빌드는 PostgreSQL 읽기 전용 스냅숏에서 공식 값·순위·이력을 동결한다. Next.js는 파일 입력으로 페이지와 메타데이터를 렌더링한다. 종목별 대표 주소는 시장과 종목코드를 포함한다. 예를 들어 [삼성전자 PER](https://cd4.craigchoi-ktnet.workers.dev/security/KOSPI.005930/per/)은 `security/KOSPI.005930/per/index.html` 한 개다. 내부 이름·코드 조회용 매핑은 비공개 입력이다. 회사는 대표 보통주의 시장·코드, 보통주가 없으면 해당 우선주의 시장·코드를 쓴다.
- 새 거래일에는 상장 종목 지표와 랭킹을 HTML로 갱신한다. 상폐 종목과 상장 종목이 없는 기업은 공개 내용·링크·이력 파일이 같으면 기존 HTML을 재사용한다. 상폐 종목도 같은 기업의 상장 종목을 통해 표시 정보가 바뀌면 다시 만든다. [재사용 대상](../lib/static-build/archived-detail.ts) · [렌더 경로 결정](../scripts/static-render-plan.cjs)
- 첫 HTML은 제목·현재값·기본 분석 등 검색과 첫 화면에 필요한 내용을 담는다. 차트·기간 분석·전체 이력 CSV는 같은 이력 JSON을 읽는다. 재무·배당 상세는 연도별 기록도 HTML에 표시하고 시총 상세의 연도별 표는 이력을 읽은 뒤 채운다. 금융 값·큰 정수·revision은 문자열로 유지한다.
- 이력 JSON은 과거 연도와 기준일이 속한 달력 연도로 나눈다. 다음 연도로 넘어가는 첫 갱신에 전년도 자료를 과거 묶음에 반영한다. 상장기가 끝난 이력은 마지막 상장 연도에 맞춘다. 내용이 같은 자료는 해시 주소를 공유한다. [이력 묶음 생성](../scripts/prepare-static-detail-history-packs.cjs)
- R2용 동결 입력은 상장 종목마다 기준 연도의 주가·시총·PER/EPS·PBR/BPS·배당수익률/DPS 중 관측이 있는 표를 JSON 한 파일에 담는다. [브라우저](../lib/static-data.ts)는 같은 URL 요청을 공유하고 `currentTable`로 표를 고른다. 기업 대표 가격과 구성 종목 배당도 같은 파일을 사용한다. 과거 연도·상장 종료 종목·기업 합산은 독립 표를 유지한다.
- 과거 수정주가의 소급 변경은 해당 종목의 과거 묶음에 반영한다. 상세의 차트와 CSV는 같은 가격 JSON을 사용한다.
- 순위 CSV는 지표와 공개 범위 전체, 종목 상세 CSV는 선택한 상장기의 제공 이력 전체를 담는다. [다운로드 열](../DESIGN.md#buttons-and-csv)은 순위 여섯 열과 지표 이력 세 열이다. 일반 `/ranking-data/*.csv`는 기본 범위를 제공하고 다른 `scope`·`revision`은 정적 명세와 해당 해시 파일을 쓴다. 시장 전체 CSV는 `/downloads/market/YYYY-MM-DD.csv`에서 해당일 상장 종목을 제공한다. 날짜·종목코드 앞자리 0·정확한 값·행 수·UTF-8 BOM을 보존한다.
- 내부 링크·canonical·사이트맵은 같은 대표 경로를 쓴다. 검색 목록은 공개일의 상장 종목, 상세와 사이트맵은 상폐 종목까지 포함한다. [상장기와 검색](security-lifecycle-contract-2026-10-13.md#웹-조회) · [크롤링 규칙](../app/robots.ts)
- [검색 목록](../app/search-data.json/route.ts)은 같은 주소 `/search-data.json`에 [24시간 캐시 정책](../config/cache-control.cjs)을 적용한다. 일반 페이지 이동에서는 브라우저가 저장한 응답을 재사용한다. 만료 후 첫 요청에서 R2 Worker는 ETag가 일치하면 `304`, 변경되면 새 목록을 보낸다. 새 상장과 상장 폐지는 기존 캐시가 만료된 뒤 반영될 수 있다. [검색 클라이언트](../components/search-data.ts)는 오류 후 재시도할 때 캐시를 건너뛴다.
- HTML·사이트맵·일반 CSV는 재검증하고, 해시가 붙은 JSON·CSV·JS·CSS는 장기 캐시한다. R2의 응답 헤더는 파일을 게시할 때 설정한다. 대회장 이력과 검색 로딩 동작은 [대회장 기준](../.impeccable/surfaces/app-dashboard-page-tsx.md)과 [검색 기준](../DESIGN.md#search-recent-and-theme)을 따른다.

### 기업 로고

개발용 로고 파일은 로컬에 보존하고 정적 빌드 폴더와 소스 지문에서 제외한다. 운영 이미지 호스트는 별도로 관리한다.

- **Git 자산.** `public/company-logos/<기업 ID>/<내용 해시>.webp`와 `.static-build/company-logos/catalog.sqlite`를 저장소에서 추적한다. 새 체크아웃에서도 회사 ID가 일치하면 개발 서버가 로고를 표시할 수 있다. SQLite의 `-wal`·`-shm`과 나머지 정적 빌드 작업 파일은 Git에서 제외한다.

- **로컬 개발.** `NEXT_PUBLIC_COMPANY_LOGO_ORIGIN`을 비워 둔다. `bun run logos:collect --input <동결 입력의 source 폴더>`로 해당 입력의 상장 종목에 연결된 기업 로고를 수집한다. WebP는 `public/company-logos/<기업 ID>/<내용 해시>.webp`에 저장한다. `.static-build/company-logos/catalog.sqlite`에는 회사별 키 `company-logos/<기업 ID>/<내용 해시>.webp`, 확인한 출처, 수집 상태를 저장한다. 개발 서버는 회사 ID로 카탈로그를 조회하고 로고 키를 화면과 검색 자료에 전달한다. 등록된 키의 파일이 있으면 재사용하며, 오류는 재실행으로 다시 확인한다. `--retry`를 주면 미수집 상태도 다시 조회한다.

- **정적 출력과 운영.** 수집 명령의 쓰기 범위는 로컬 WebP와 SQLite 카탈로그다. 운영 반영에는 이미지 전용 R2에 같은 객체 키로 파일을 게시하고 업무 DB의 `company.logo`에 키를 반영하는 절차가 따로 필요하다. 정적 순위·상세·대회장·검색은 동결 입력에 기록된 기업별 키를 사용한다. 빌드 시 `NEXT_PUBLIC_COMPANY_LOGO_ORIGIN`에 경로를 제외한 공개 HTTPS origin을 설정한다. 새 키는 이미지가 먼저 제공되게 한 뒤 동결 입력과 해당 HTML·순위 JSON·검색 JSON을 갱신한다. 공개일과 revision이 같은 `daily`는 게시를 건너뛰므로 로고만 바뀐 경우에도 새 출력에 키가 들어갔는지 확인한다.

## 로컬 R2 후보

최초에는 전체 빌드 결과를 로컬 저장소(`.static-build/local-release`)에 게시하고 미리보기로 연다. 이후 `bun run build:release:daily`로 같은 저장소를 갱신한다. DB에서 다시 읽을 때는 [정정 옵션](#누락일과-날짜-정정)을 쓸 수 있다.

```sh
bun run build:release
bun run preview:release --port 4173
```

준비한 동결 입력은 `--input`으로 지정한다. 후보만 만들려면 빌드에 `--candidate-only`를 붙인다. 빌드가 출력한 `out` 경로를 `bun run publish:local --candidate <후보 경로> --dry-run`에 넣으면 변경 계획을 볼 수 있다. `--dry-run`을 빼면 해당 로컬 저장소에 게시돼 미리보기에 반영된다. `--store`로 별도 저장소를 선택할 수 있고 `bun run publish:local --rollback`은 그 저장소의 직전 릴리스를 복구한다.

Windows에서 게시 없이 빌드할 때는 [로컬 후보 절차](windows-full-runner.md#게시-없이-로컬-후보-확인)를 사용한다. 운영 R2의 새 기준은 `full`로 만든다.

후보의 `putKeys`·`putBytes`는 기준과 비교한 변경 계획이다. 운영 `full`은 활성 파일 전부를 올리므로 실제 업로드 건수와 시간은 **운영 Actions 결과**에서 읽는다. 로컬에서는 `bun run clean:release --dry-run`의 `reclaimedPaths`를 확인한 뒤 같은 저장소에 적용한다. 정리 도구는 소유 표시와 참조를 검사해 활성·직전 릴리스, 미게시 후보와 최근 실패 자료를 보존한다.

## 기존 전체 정적 출력과 확인

독립적인 Next.js export나 보관 중인 [수동 Netlify 워크플로](../.github/workflows/deploy-netlify.yml)를 다룰 때 사용하는 경로다. 다음 명령은 로컬 `out/`을 생성·검사·미리보기한다. 이 출력에는 Next 탐색용 RSC, `_next/`와 `_headers`가 포함된다. R2에서는 [릴리스 생성 코드](../scripts/static-release-store.cjs)가 공개 객체를 선별하고 탐색용 RSC와 로컬 메타데이터를 제외한다.

```sh
bun run build:static
bun run verify:static
bun run preview:static
```

기본 미리보기 주소는 `http://127.0.0.1:4173`이다. 같은 동결 입력을 다시 사용할 때는 `bun run build:static --reuse`로 실행한다. manifest와 검색 대상 목록이 있어도 [가격 열·조정 기준·순위 CSV 호환성 검사](../scripts/verify-static-input.cjs)에 실패하면 재사용을 중지한다. 구형 입력은 보존하고 새 작업 폴더에서 전체 입력을 다시 추출한다. [2026-10-09 export 실측](static-export-verification-2026-10-09.md)

## 비교와 튜닝

`bun run benchmark:static`은 고정 표본에서 워커 수·동시 작업 수를 비교한다. 유효한 같은 소스의 측정 결과와 명시한 설정이 없으면 기본값은 워커 4개·동시 작업 2개다. 브라우저 전송량은 `bun run preview:static --traffic-report .static-build/reports/browser-traffic.json`으로 로컬 응답을 측정할 수 있다.

## 보고서와 검사

로컬 R2 후보의 단계별 결과는 전용 디렉터리의 `release-builds/<실행>/report.json`, 일반 export·벤치마크 결과는 `.static-build/reports/`에 남는다. `node scripts/verify-static-input.cjs`는 준비한 입력을 DB와 표본 대조하고 `--all`은 전체를 대조한다. 변경 범위별 테스트·타입 검사·lint 선택은 [검증 규칙](rules/verification.md#변경별-최소-확인)을 따른다.
