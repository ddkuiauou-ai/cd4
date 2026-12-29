# PER 화면 시범

동결 입력으로 PER 랭킹과 삼성전자·삼성전자우·SK하이닉스의 상세를 살펴보는 로컬 시범이다. [프로젝트의 Node·pnpm 버전](../../docs/rules/verification.md#실행-환경)을 선택하고 아래 명령을 실행한다. 전 종목 빌드와 R2 게시는 [운영 안내](../../docs/static-export.md#r2-운영)를 따른다.

```sh
bun run build:per-pilot
bun run preview:per-pilot
```

기본 입력은 `.static-build/`, 출력은 `.static-build/per-pilot/workspace/out/`이다. [PER 랭킹](http://127.0.0.1:4186/per/)에서 시작한다. 별도 입력은 `PER_PILOT_SOURCE`, 별도 시범 폴더는 `PER_PILOT_DIR`로 지정한다. 순위·대회장까지 살펴볼 때는 같은 공개 자료의 `PER_PILOT_MARKET_DIR`와 `PER_PILOT_ARENA_FILE`을 함께 지정한다.

### 글꼴과 로딩 시안

[삼성전자 PER 미리보기](http://127.0.0.1:4186/security/KOSPI.005930/per/?review=1#loading-preview)는 [실제 로딩 컴포넌트](../../components/record-loading.tsx)를 반복해서 확인하는 로컬 시범이다. 제품의 [글꼴](../../DESIGN.md#typography)과 [크기별 대기 표시·종료 조건](../../DESIGN.md#lifecycle-and-states)은 DESIGN을 따른다.

제품에서 쓰는 파일은 [셀 채색 로고](../../public/icon.svg)와 [화면용 WebP](../../components/record-dragon.webp)다. [용 원화](art/record-dragon.png)와 [조선궁서 배포 조건](../../app/fonts/ChosunGs-LICENSE.md)을 함께 보존한다.
