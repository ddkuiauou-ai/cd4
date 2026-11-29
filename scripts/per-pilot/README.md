# PER 화면 시범

동결 입력으로 PER 랭킹과 삼성전자·삼성전자우·SK하이닉스의 상세를 살펴보는 로컬 시범이다. [프로젝트의 Node·pnpm 버전](../../docs/rules/verification.md#실행-환경)을 선택하고 아래 명령을 실행한다. 전 종목 빌드와 R2 게시는 [운영 안내](../../docs/static-export.md#r2-운영)를 따른다.

```sh
bun run build:per-pilot
bun run preview:per-pilot
```

기본 입력은 `.static-build/`, 출력은 `.static-build/per-pilot/workspace/out/`이다. [PER 랭킹](http://127.0.0.1:4186/per/)에서 시작한다. 별도 입력은 `PER_PILOT_SOURCE`, 별도 시범 폴더는 `PER_PILOT_DIR`로 지정한다. 순위·대회장까지 살펴볼 때는 같은 공개 자료의 `PER_PILOT_MARKET_DIR`와 `PER_PILOT_ARENA_FILE`을 함께 지정한다.

### 글꼴과 로딩 시안

로고·종목명·대표값은 조선궁서 400을 사용한다. 대기 중에는 헤더의 로고 일곱 개가 아래부터 차고 용이 나타난다. 데이터가 도착하면 즉시 본문을 표시한다. 동작 줄이기에서는 정지 그림을 사용한다. [삼성전자 PER 로딩 미리보기](http://127.0.0.1:4186/security/KOSPI.005930/per/?review=1#loading-preview) · [승인된 동작](../../DESIGN.md#lifecycle-and-states) · [화면 컴포넌트](../../components/record-loading.tsx)

시안을 다시 다듬을 때 사용할 원본은 [로고](../../public/icon.svg), [용 원화](art/record-dragon.png), [화면용 SVG](../../components/record-dragon.svg), [조선궁서 배포 조건](../../app/fonts/ChosunGs-LICENSE.md)에 있다.
