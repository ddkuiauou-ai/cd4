# Vercel 배포 검토 기록

CD의 운영 배포와 복구 절차는 [R2 운영 안내](docs/static-export.md#r2-운영)에 있다.

2026년 10월 검토한 Vercel 서버 배포 설정은 [vercel.json](vercel.json)에 보존돼 있다. 다시 검토할 때는 이 파일과 실제 Vercel 프로젝트 설정을 함께 확인한다. 당시의 서버 실행·정적 export 선택 배경은 [Next.js 실행 모드 검토](docs/next16-upgrade-assessment-2026-10-05.md), 로컬 서버 빌드와 DB 연결 조건은 [검증 규칙](docs/rules/verification.md#실행-환경)과 [DB 안내](docs/postgresql.md#연결-환경변수)에 있다.
