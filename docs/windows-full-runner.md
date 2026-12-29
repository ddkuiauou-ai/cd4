# Windows GitHub 러너에서 전 종목 후보 빌드

이 절차는 Windows PC에서 업무 DB를 읽어 전 종목 정적 릴리스 후보를 만든다. 빌드는 `bun run build:release --candidate-only`로 실행한다. 후보와 자세한 빌드 로그는 PC에 보관하고, GitHub Actions에는 실행 결과와 검증 요약을 남긴다.

## 운영 풀에서 Windows 선택

운영 워크플로 **Publish CD to R2**의 `main` 수동 실행에서 `mode=full`과 `full_runner=windows`를 선택한다. 이 경로는 후보 조립 이후 운영 게시까지 이어진다. 무게시 확인은 아래 후보 전용 절차를 사용한다. [운영 워크플로](../.github/workflows/deploy-r2.yml)

1. GitHub 저장소의 **Settings → Actions → Runners**에서 Windows x64의 등록 토큰을 받는다. 이 PC의 일반 PowerShell 7에서 아래 경로를 설정하고, 검증한 러너 패키지를 푼 디렉터리에서 운영용 라벨로 연결한다. [GitHub 러너 등록](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners)

   ```powershell
   Set-Location -LiteralPath 'C:\soul\cd4'
   $win = (Resolve-Path -LiteralPath '.static-build\win').Path
   $env:CD4_WINDOWS_RELEASE_HOME = Join-Path $win 'stage-rehearsal'
   $env:CD4_WINDOWS_TOOLS = Join-Path $win 'tools-1224'
   Set-Location -LiteralPath (Join-Path $win 'full-candidate-runner')
   $registrationToken = Read-Host 'GitHub runner registration token' -MaskInput
   .\config.cmd --url 'https://github.com/ddkuiauou-ai/cd4' --token $registrationToken --name cd4-r2-windows --labels cd4-r2-windows --ephemeral --no-default-labels
   $registered = $LASTEXITCODE -eq 0
   Remove-Variable registrationToken
   if (!$registered) { throw 'Windows runner registration failed' }
   .\run.cmd
   ```

2. 러너가 작업을 기다리는 상태가 되면 운영 Actions에서 Windows 풀을 선택한다. 워크플로는 GitHub Secrets의 DB·R2 설정과 CA 변수를 쓰며, Windows의 전용 빌드 홈에 후보를 보관한다. Node는 `.nvmrc`를 따르고 pnpm과 cwRsync는 `CD4_WINDOWS_TOOLS`에서 읽는다.
3. 중단된 작업은 새 `full`로 교체할 수 있다. 기존 전체 후보를 이어갈 때만 같은 PC에 같은 빌드 홈으로 러너를 연결하고 `mode=resume`, `full_runner=windows`를 선택한다. 등록 직후 게시 시작 전에 멈췄다면 `status`의 `fullCandidates` 또는 실행 로그의 `R2 candidate registered`에서 확인한 ID를 `candidate_id`에 입력한다. 데일리는 [날짜 정정과 재실행 절차](static-export.md#누락일과-날짜-정정)를 따른다.

Windows에서는 Next 출력 폴더로 향하는 파일 핸들이 잠시 남아 있을 수 있다. 후보 위치로 옮기는 중 `EPERM`, `EACCES`, `EBUSY`가 발생하면 최대 60초 동안 재시도한다.

운영 러너 선택을 추가한 작업본은 모의 분기와 R2 회귀로 확인했다. Windows에서는 2026-10-08 동결 입력으로 Next 전체 47,162페이지를 생성했다. 출력 이동 실패 후 해당 출력을 옮겨 공개 파일 95,171개의 후보 조립과 해시 검사를 마쳤다. 검증은 로컬 후보 전용이며 운영 R2 쓰기는 0건이었다.

## 이 PC의 설치 상태

| 항목 | 위치와 설정 |
| --- | --- |
| 저장소 | `C:\soul\cd4` |
| Windows 작업 디렉터리 | `.static-build/win` |
| 앱 소스 | `.static-build/win/code`에 격리한 `079783335e857137e81b8306187419cae88caea8` |
| 운영 빌드 도구 | `tools-1224`의 Node 22.24.0, pnpm 10.34.10, cwRsync 3.5.1 |
| 기존 후보 재현 도구 | `tools`의 Node 22.23.3, pnpm 10.34.6, cwRsync 3.5.1과 Bun 1.4.2 |
| 빌드 홈 | `.static-build/win/stage-rehearsal` |
| 컴파일 작업 폴더의 pnpm 저장소 | 이 PC에서 같은 빌드 홈을 재사용할 때는 저장소 루트에서 `$env:npm_config_store_dir=(Resolve-Path '.static-build/win/pnpm-store').Path`로 맞춘다. 운영 워크플로는 자동으로 지정한다. |
| Defender 폴더 예외 | 기존 기록의 `release-builds`와 2026-12-28에 추가 확인한 `release-compiler-workspace/.next/server/app`, `release-compiler-workspace/out` (모두 빌드 홈 기준) |
| GitHub Actions Runner | Windows x64 2.338.2. 압축은 `.static-build/win`, 설치는 그 아래 `full-candidate-runner` |
| 비교 기준 | `stage-rehearsal/release-builds/release-unSbJh`에 보관한 Windows 로컬 전 종목 후보 |

이 설정은 로컬 성공본과 같은 앱 소스 지문을 실행 직전에 확인한다. 공개 저장소에서는 전용 임시 브랜치와 실행마다 새 라벨을 쓴다. 일반 Windows 계정으로 러너를 연결하고 `--ephemeral --no-default-labels`로 한 작업을 배정받으며, 완료 후 GitHub가 등록을 해제한다. [자체 호스팅 러너 등록](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners) · [1회용 러너 동작](https://docs.github.com/en/actions/reference/runners/self-hosted-runners#ephemeral-runners-for-autoscaling)

## 실행

1. 이 PC의 일반 PowerShell에서 저장소를 연다. Git Credential Manager의 계정에 CD 저장소 관리자 권한과 워크플로 쓰기 권한이 필요하다. 실행 중에는 전원과 네트워크를 유지하고 빌드 홈은 러너 작업에 전용으로 사용한다.
2. 아래 명령을 실행한다. 러너 압축을 처음 풀 때 공식 SHA-256을 확인한다. 스크립트가 단기 등록 토큰을 요청해 전용 러너를 연결하고, 임시 브랜치에 후보 검증 워크플로를 추가한다. [Windows x64 러너 패키지와 체크섬](https://github.com/actions/runner/releases/tag/v2.338.2)

   ```powershell
   Set-Location -LiteralPath 'C:\soul\cd4'
   .\scripts\run-windows-full-candidate-runner.ps1
   ```

3. GitHub 저장소의 **Actions → Windows full candidate verification**에서 스크립트가 출력한 브랜치의 실행을 확인한다. 작업 이름은 `candidate`이고, 연결한 러너 이름은 `cd4-win-full-<실행 식별자>`다.
4. 완료 요약에서 전 종목 수, 기업 수, 공개 파일 수, 거래일과 revision을 확인한다. `objectWrites`, `pointerWrites`, `bytesWritten`은 모두 `0`이어야 한다. 동결 자료의 공개일과 revision이 기준과 같으면 릴리스 ID도 일치해야 한다. 날짜나 revision이 바뀌면 새 공개본의 후보로 확인한다.

후보, 단계별 시간, 검증 요약은 새로 생긴 `stage-rehearsal/release-builds/release-*/`의 `out/`, `report.json`, `candidate-io-profile.jsonl`, `windows-runner-summary.json`에서 확인한다. 입력 준비 중에는 해당 실행 폴더의 `prepare.log`, Next 빌드 중에는 `next-build.log`를 본다. Actions 실행 ID와 같은 번호의 `workflow-<ID>.out.log`와 `workflow-<ID>.err.log`에는 PC에 남긴 전체 로그가 있다.

러너 연결이나 배정에 실패하면 `windows-full-runner-<실행 식별자>.json`에서 브랜치와 라벨을 확인하고, `full-candidate-runner`의 `listener-*.out.log`, `listener-*.err.log`, `_diag`를 본다. 미완료 작업은 Actions에서 취소한다. 그 실행의 Windows 등록이 남아 있으면 **Settings → Actions → Runners**에서 실행 기록의 라벨과 일치하는 항목을 정리한다. 성공 후에는 Actions 실행 링크를 기록하고 해당 임시 브랜치를 정리한다.

## 작업 디렉터리 복구

- 검증에 사용한 로컬 도구와 설정은 `.static-build/win` 안에 있다. PC를 다시 준비할 때는 `tools/`, `run-data-full.cjs`, `windows-local.cjs`, `profile-full-local.cjs`, 러너 압축 및 위 표의 비교 기준 자료를 신뢰할 수 있는 로컬 백업에서 복원한다. 비교에는 기준 후보의 `build-state.json`, `report.json`, `source/manifest.json`이 필요하다.
- 앱 소스는 위 커밋을 `git -c core.autocrlf=false archive`로 내보내 `code`에 풀고, 해당 디렉터리에서 고정 버전의 pnpm으로 `pnpm install --prod=false --frozen-lockfile --store-dir <절대 경로>\pnpm-store`를 실행한다. 저장소는 `.static-build/win/pnpm-store`를 사용한다. `code`와 빌드 홈은 같은 NTFS 볼륨에 둔다.
- Windows 어댑터는 cwRsync가 읽을 수 있는 경로로 변환하고, 컴파일 작업 폴더의 의존성은 고정된 pnpm 저장소에서 오프라인으로 설치한다. 로컬 빌드 홈에서는 디렉터리 연결에 junction, 파일 연결에 하드링크를 쓴다. 빌드 소스의 줄바꿈은 LF 아카이브로 맞춘다.
- DB 값은 저장소 루트의 로컬 `.env`에서 `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`로 읽는다. 이 절차의 DB는 `dcd`다. 서버 인증서를 검증할 CA는 `.static-build/win/postgres-root.crt`에 두고 `verify-full` TLS를 사용한다. 접속 값은 이 PC의 로컬 설정에 입력한다. [PostgreSQL TLS 설정](windows-postgres-tls.md)
- 이 PC에서는 실시간 보호를 유지한다. 위 표의 컴파일 출력 두 폴더는 사용자 승인으로 다음 빌드에도 예외가 유지된다. 빌드 스크립트에서 Windows 보안 설정을 변경하지 않는다.
- 빌드 시간을 비교할 때는 같은 동결 입력과 같은 빌드 홈을 사용한다. `next-build.json`부터 `report.json`까지의 후처리 시간을 별도로 기록하고 추가 HTML 전수 검사는 후보가 완성된 뒤 실행한다. [2026-12-28 후보 조립 시간 분석](static-bundler-review-2026-12-27.md#후보-조립-시간이-늘어난-원인)
- [전 종목 재빌드](static-bundler-review-2026-12-27.md#기존-windows-러너에서-전-종목-재빌드)에서 확인한 HTML 동시 읽기 상한은 4개다. 전체·데일리의 렌더링 작업자 수와 독립적으로 조립과 게시 계획에 적용한다.

## 2026년 11월 30일 검증

11월 29일 23:30에 시작한 Actions 작업이 11월 30일 01:05에 성공했다. 전체 1시간 35분 2초 중 업무 DB 입력 준비는 52분 3초, Next 빌드는 33분 25초, 후보 조립·검사는 9분 12초였다. [GitHub Actions 실행 기록](https://github.com/ddkuiauou-ai/cd4/actions/runs/46273221769)

2026년 10월 8일 공개본(revision 52)으로 종목 5,496개, 기업 4,227개, 공개 파일 95,171개를 생성했다. 공개 파일 전체의 경로·SHA-256·응답 헤더가 Windows 로컬 기준 후보와 일치했고, 운영 R2 쓰기는 0건이었다. 이 PC의 결과 폴더는 `.static-build/win/stage-rehearsal/release-builds/release-JjrL2k`다. 성공 확인 후 러너가 자동 등록 해제됐고 임시 브랜치를 정리했다.
