# Run from this CD checkout on the Windows PC provisioned for full candidates.
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$homeDir = Join-Path $project '.static-build\win'
$runnerRoot = Join-Path $homeDir 'full-candidate-runner'
$stage = Join-Path $homeDir 'stage-rehearsal'
$reference = Join-Path $stage 'release-builds\release-unSbJh'
$appCommit = '079783335e857137e81b8306187419cae88caea8'
$repo = 'ddkuiauou-ai/cd4'
$archive = Join-Path $homeDir 'actions-runner-win-x64-2.338.2.zip'
$node = Join-Path $homeDir 'tools\node.exe'
$env:GCM_INTERACTIVE = 'never'
$env:GIT_TERMINAL_PROMPT = '0'

foreach ($file in $node, (Join-Path $homeDir 'tools\pnpm.exe'), (Join-Path $homeDir 'tools\cwrsync\bin\rsync.exe'),
    (Join-Path $homeDir 'run-data-full.cjs'), (Join-Path $homeDir 'profile-full-local.cjs'),
    (Join-Path $homeDir 'windows-local.cjs'), (Join-Path $homeDir 'postgres-root.crt'),
    (Join-Path $project '.env'), (Join-Path $reference 'build-state.json'), (Join-Path $reference 'report.json'),
    (Join-Path $reference 'source\manifest.json'), (Join-Path $PSScriptRoot 'verify-windows-full-candidate.cjs')) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing provisioned file: $file" }
}
$pnpm = Join-Path $homeDir 'tools\pnpm.exe'
$toolsDir = Split-Path -Parent $node
$env:PATH = "$toolsDir;$env:PATH"
if ((& $node --version) -ne 'v22.23.3' -or (& $pnpm --version) -ne '10.34.6') {
    throw 'Expected the release Node and pnpm versions'
}
if (!(Get-Command bun.exe -ErrorAction SilentlyContinue)) { throw 'Bun is required on this Windows account' }
if (Test-Path -LiteralPath (Join-Path $stage 'r2-local-release\current.json')) {
    throw 'The verification store must have an empty release baseline'
}
$referenceState = Get-Content -LiteralPath (Join-Path $reference 'build-state.json') -Raw | ConvertFrom-Json
$staticTools = Join-Path $homeDir 'code\scripts\static-tools.cjs'
$fingerprint = & $node -e 'console.log(require(process.argv[1]).sourceFingerprint())' $staticTools
if ($LASTEXITCODE -ne 0 -or $fingerprint -ne $referenceState.sourceCode) { throw 'Archived app differs from the validated Windows checkout' }
if (!(Test-Path -LiteralPath (Join-Path $runnerRoot 'config.cmd'))) {
    $sha = 'A1F17AA987FC8158BC7521D284912267A0D01B7C2C4684B33C86783B5E8221CC'
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $sha) { throw 'Runner archive hash mismatch' }
    Expand-Archive -LiteralPath $archive -DestinationPath $runnerRoot
}
if (Test-Path -LiteralPath (Join-Path $runnerRoot '.runner')) { throw 'This runner is already registered' }

$fields = ('protocol=https' + [char]10 + 'host=github.com' + [char]10 + "path=$repo.git" + [char]10 + [char]10) |
    git credential fill 2>$null
$secret = $fields | Where-Object { $_.StartsWith('password=') } | Select-Object -First 1
if (!$secret) { throw 'GitHub repository admin credential unavailable' }
$headers = @{ Authorization = 'Bearer ' + $secret.Substring(9)
    Accept = 'application/vnd.github+json'; 'X-GitHub-Api-Version' = '2022-11-28' }
$api = "https://api.github.com/repos/$repo"
$login = Invoke-RestMethod -Uri 'https://api.github.com/user' -Headers $headers
$repository = Invoke-RestMethod -Uri $api -Headers $headers
if ($repository.full_name -ne $repo -or !$repository.permissions.admin) { throw 'Expected repository admin access' }

$suffix = [Guid]::NewGuid().ToString('N').Substring(0, 16)
$branch = "codex/windows-full-candidate-$suffix"
$label = "cd4-win-full-$suffix"
$workflowPath = '.github/workflows/windows-full-candidate-once.yml'
$receiptPath = Join-Path $homeDir "windows-full-runner-$suffix.json"
$record = [ordered]@{ repository = $repo; appCommit = $appCommit; branch = $branch; label = $label; workflowPath = $workflowPath }
$workflow = @'
name: Windows full candidate verification
on:
  push:
    branches: [__BRANCH__]
    paths: ['.github/workflows/windows-full-candidate-once.yml']
permissions: {}
jobs:
  candidate:
    if: github.repository == 'ddkuiauou-ai/cd4' && github.actor == '__ACTOR__' && github.ref == 'refs/heads/__BRANCH__'
    runs-on: __LABEL__
    timeout-minutes: 240
    steps:
      - name: Build and verify the Windows full candidate
        shell: powershell
        run: |
          $ErrorActionPreference = 'Stop'
          if ($env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_NAME -ne '__LABEL__') { throw 'Dedicated Windows runner required' }
          if (!$env:CD4_WINDOWS_RUNNER_HOME -or !$env:CD4_WINDOWS_VERIFY_FILE) { throw 'Windows runner is missing local provisioning' }
          $buildHome = $env:CD4_WINDOWS_RUNNER_HOME
          $runs = Join-Path $buildHome 'stage-rehearsal/release-builds'
          $reference = Join-Path $runs 'release-unSbJh'
          $before = @(Get-ChildItem -LiteralPath $runs -Directory -Name)
          $node = Join-Path $buildHome 'tools/node.exe'
          $pnpm = Join-Path $buildHome 'tools/pnpm.exe'
          "App commit: __COMMIT__"
          "Node: $(& $node --version)"
          "pnpm: $(& $pnpm --version)"
          $env:CD4_PROFILE_LOCAL_FULL = '1'
          $launcher = Join-Path $buildHome 'run-data-full.cjs'
          $log = Join-Path $buildHome "workflow-$env:GITHUB_RUN_ID"
          $build = Start-Process -FilePath $node -ArgumentList ('"{0}"' -f $launcher) -NoNewWindow -Wait -PassThru -RedirectStandardOutput "$log.out.log" -RedirectStandardError "$log.err.log"
          if ($build.ExitCode -ne 0) { throw "Local full failed ($($build.ExitCode)). See the runner's local logs." }
          $created = @(Get-ChildItem -LiteralPath $runs -Directory | Where-Object {
            $_.Name -match '^release-[A-Za-z0-9]+$' -and $_.Name -notin $before
          })
          if ($created.Count -ne 1) { throw 'Expected exactly one new candidate run' }
          & $node $env:CD4_WINDOWS_VERIFY_FILE $created[0].FullName $reference
          exit $LASTEXITCODE
'@
$workflow = $workflow.Replace('__ACTOR__',$login.login).Replace('__BRANCH__',$branch).Replace('__LABEL__',$label).Replace('__COMMIT__',$appCommit)

function Invoke-RepoPost([string]$Endpoint, $Body) {
    $json = $Body | ConvertTo-Json -Depth 8 -Compress
    Invoke-RestMethod -Method Post -Uri "$api/$Endpoint" -Headers $headers -ContentType 'application/json' -Body $json
}

$record | ConvertTo-Json | Set-Content -LiteralPath $receiptPath -Encoding utf8
"Runner receipt: $receiptPath"
$env:CD4_WINDOWS_RUNNER_HOME = $homeDir
$env:CD4_WINDOWS_VERIFY_FILE = Join-Path $homeDir "verify-$suffix.cjs"
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'verify-windows-full-candidate.cjs') -Destination $env:CD4_WINDOWS_VERIFY_FILE
Get-ChildItem Env: | Where-Object { $_.Name -match '^(R2_|AWS_|CLOUDFLARE_|CF_API_)' } | ForEach-Object {
    [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process')
}
$registration = Invoke-RestMethod -Method Post -Uri "$api/actions/runners/registration-token" -Headers $headers
if (!$registration.token) { throw 'GitHub runner registration token unavailable' }
Push-Location $runnerRoot
try {
    $registrationOutput = & '.\config.cmd' --unattended --ephemeral --no-default-labels --labels $label --name $label --url "https://github.com/$repo" --token $registration.token 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'GitHub rejected runner registration. See the runner diagnostic log.' }
} finally {
    Pop-Location
}

$out = Join-Path $runnerRoot "listener-$suffix.out.log"
$err = Join-Path $runnerRoot "listener-$suffix.err.log"
$listener = Start-Process -FilePath $env:ComSpec -ArgumentList '/d','/c','run.cmd' -WorkingDirectory $runnerRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
$record['listenerPid'] = $listener.Id
$record['listenerLog'] = $out

$null = Invoke-RepoPost 'git/refs' @{ ref = "refs/heads/$branch"; sha = $appCommit }
$body = @{
    message = 'Run local Windows full candidate verification'
    branch = $branch
    content = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($workflow))
} | ConvertTo-Json -Compress
$commit = Invoke-RestMethod -Method Put -Uri "$api/contents/$workflowPath" -Headers $headers -ContentType 'application/json' -Body $body
$record['workflowCommit'] = $commit.commit.sha
$record | ConvertTo-Json | Set-Content -LiteralPath $receiptPath -Encoding utf8
"Candidate workflow queued on $branch"
