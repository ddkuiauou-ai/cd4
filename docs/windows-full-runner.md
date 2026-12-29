# Windows에서 전 종목 빌드와 R2 게시

[Publish CD to R2](../.github/workflows/deploy-r2.yml)의 `main`에서 운영 전체를 게시한다. 게시 없이 확인하려면 [로컬 후보](#게시-없이-로컬-후보-확인)를 만든다. 평일 데일리는 [GitHub Ubuntu](static-export.md#다른-pc에서-데일리-실행)가 R2의 최신 성공 기준을 읽어 처리한다.

## 운영 풀에서 Windows 선택

1. 다른 게시가 끝났는지 확인하고 [아래 설치 경로](#이-pc의-설치-상태)를 점검한다. GitHub 저장소 **Settings → Actions → Runners**에서 Windows x64 등록 토큰을 받는다. 일반 PowerShell 7에서 전용 라벨로 1회용 러너를 연결한다. [러너 등록 안내](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners)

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

2. 러너가 대기 중이면 **Publish CD to R2 → Run workflow**에서 `main`, `mode=full`, `full_runner=windows`를 선택한다. 워크플로가 운영 소스를 체크아웃하고 GitHub의 DB·R2 설정과 TLS 인증서로 실행한다. 실행 후 [1회용 러너](https://docs.github.com/en/actions/reference/runners/self-hosted-runners#ephemeral-runners-for-autoscaling)는 등록이 해제된다.
3. Actions에서 최종 커밋·업무일·공개 PUT 건수·전송량을 확인한다. `status`로 현재 기준과 중단 여부를, `smoke`로 버킷과 방문자 주소를 확인한다. [검증 기준](static-export.md#누락일과-날짜-정정)
4. 전체 게시를 이어갈 때는 원래 빌드 홈과 PC에 러너를 다시 연결해 `mode=resume`, `full_runner=windows`를 선택한다. 등록 직후 게시 전에 중단됐다면 `status`의 `fullCandidates`에서 확인한 ID를 `candidate_id`로 지정한다. 새 `full`로 교체할 수도 있다. 데일리 중단은 [데일리 재실행 절차](static-export.md#누락일과-날짜-정정)를 따른다.

## 이 PC의 설치 상태

아래 경로는 `C:\soul\cd4\.static-build\win` 기준이다. 새 PC에서는 [실행 환경](rules/verification.md#실행-환경)과 워크플로의 경로 설정을 먼저 확인한다.

| 경로 | 용도 |
| --- | --- |
| `full-candidate-runner` | 운영 라벨 `cd4-r2-windows`로 등록할 GitHub Actions Runner 설치 폴더 |
| `tools-1224` | 로컬 Node·pnpm과 `cwrsync/bin`. Actions는 Node를 [버전 파일](../.nvmrc)로 설치하고 pnpm은 [packageManager](../package.json)를 따른다. |
| `pnpm-store` | 오프라인 컴파일 작업 폴더에 사용할 의존성 저장소. 기존 폴더를 재사용할 때는 `node_modules/.modules.yaml`의 `storeDir`과 맞춘다. |
| `stage-rehearsal` | 이 PC의 운영 빌드 홈. 실행별 후보와 보고서는 `release-builds/<실행>/`, 컴파일 사본은 `release-compiler-workspace/`에 있다. |

운영 중이거나 재개할 후보의 입력·출력·명세를 유지한다. 정상 게시가 끝나면 무거운 출력은 자동 정리될 수 있다. [정리 범위](rules/verification.md#작업을-마칠-때)와 [Windows 운영 검증 기록](r2-release-2026-12-29.md)을 참고한다.

기존 기록에는 빌드 홈 아래 `release-builds`가, 12월 28일 추가 승인에는 `release-compiler-workspace/.next/server/app`과 `release-compiler-workspace/out` 두 경로가 있다. 과거 기록만으로 현재 Defender 설정을 단정하거나 다른 PC에 적용하지 않는다. 빌드나 정리 과정에서 보안 설정을 변경하지 않는다.

## 게시 없이 로컬 후보 확인

현행 소스와 잠금파일을 사용한다. [DB 연결](postgresql.md#연결-환경변수)과 [TLS 설정](static-export.md#다른-pc에서-데일리-실행)을 준비하고, 저장소 루트에서 별도 PowerShell 세션으로 실행한다. 아래 명령은 현재 체크아웃의 기본 로컬 빌드 홈을 사용한다.

```powershell
$win = (Resolve-Path -LiteralPath '.static-build\win').Path
$env:PATH = "$win\tools-1224;$win\tools-1224\cwrsync\bin;$env:PATH"
$env:npm_config_store_dir = Join-Path $win 'pnpm-store'
$env:STATIC_RELEASE_HOME = (Resolve-Path -LiteralPath '.static-build').Path
bun run build:release --candidate-only
```

기존 동결 입력은 `--input <폴더>`로 지정한다. 입력 명세의 기준일·종목 수·기업 수와 [로컬 후보 보고서](static-export.md#로컬-r2-후보)의 공개 파일 수를 확인한다. 게시하지 않은 후보에서는 `objectWrites`, `pointerWrites`, `bytesWritten`이 모두 0이다. 시간 비교에는 같은 입력과 같은 빌드 홈을 쓴다. [후처리 시간 분석](static-bundler-review-2026-12-27.md#후보-조립-시간이-늘어난-원인)
