param(
    [ValidateSet('Install','Prepare','Push')][string]$Action,
    [ValidateSet('site','engine')][string]$Role,
    [string]$SiteRoot,
    [string]$EngineRoot,
    [string]$Revision
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

function Test-GuideCheckout([string]$Root, [string]$Repository) {
    if (-not $Root -or -not (Test-Path -LiteralPath (Join-Path $Root '.git'))) { return $false }
    $url = git -C $Root remote get-url origin
    if ($LASTEXITCODE -or $url -notmatch ('^(https://github\.com/|git@github\.com:|ssh://git@github\.com/)oojjrs/' + [Regex]::Escape($Repository) + '(\.git)?$')) {
        throw "Unexpected origin for $Root"
    }
    return $true
}

function ConvertTo-HookArgument([string]$Value) {
    if ($Value -match "[\r\n]") { throw 'Invalid hook path.' }
    return "'" + $Value.Replace('\','/').Replace("'", "'\''") + "'"
}

function Install-GuideHook([string]$Root, [string]$Kind, [string]$Name) {
    $custom = git -C $Root config --get core.hooksPath
    if ($LASTEXITCODE -ne 1) { throw "Existing core.hooksPath in $Root ($custom). No hook replaced." }
    $dir = git -C $Root rev-parse --path-format=absolute --git-path hooks
    if ($LASTEXITCODE) { throw "Cannot resolve hooks for $Root" }
    [void][IO.Directory]::CreateDirectory($dir)
    $file = Join-Path $dir $Name
    $marker = "#!/bin/sh`nOOJJRS_HOOK=StyleReview-v1`n"
    if (([IO.File]::GetAttributes($dir) -band [IO.FileAttributes]::ReparsePoint) -or
        ([IO.File]::Exists($file) -and (([IO.File]::GetAttributes($file) -band [IO.FileAttributes]::ReparsePoint) -or
            -not [IO.File]::ReadAllText($file).StartsWith($marker)))) { throw "Existing or redirected hook retained at $file" }
    $call = 'pwsh -NoProfile -NonInteractive -File ' + (ConvertTo-HookArgument $PSCommandPath) +
        ' -Role ' + $Kind + ' -SiteRoot ' + (ConvertTo-HookArgument $SiteRoot) + ' -EngineRoot ' + (ConvertTo-HookArgument $EngineRoot)
    if ($Name -eq 'pre-commit') {
        $body = @'
git diff --cached --quiet -- ':(top,glob,icase)codex/*.md' ':(top,exclude)codex/index.md'
case $? in 0) exit 0 ;; 1) ;; *) exit 1 ;; esac
exec @CALL@ -Action Prepare
'@
    } else {
        $body = @'
while read -r local_ref local_sha remote_ref remote_sha
do
    case "$local_sha" in 0000000000000000000000000000000000000000) continue ;; esac
    commit=$(git rev-parse --verify "$local_sha^{commit}") || exit 1
    @CALL@ -Action Push -Revision "$commit" </dev/null || exit 1
done
'@
    }
    $content = $marker + $body.Replace("@CALL@", $call).Replace("`r`n", "`n") + "`n"
    if (-not [IO.File]::Exists($file) -or [IO.File]::ReadAllText($file) -cne $content) {
        [IO.File]::WriteAllText($file, $content, [Text.UTF8Encoding]::new($false))
        if ([Environment]::OSVersion.Platform -eq 'Unix') {
            & chmod +x $file
            if ($LASTEXITCODE) { throw "Cannot enable $file" }
        }
    }
    Write-Host "StyleReview $Name enabled in $Root"
}

if (-not $Action -or $Action -eq 'Install') {
    if (-not $SiteRoot) { $SiteRoot = $env:OOJJRS_GUIDELINES_REPO }
    if (-not $SiteRoot) {
        $candidates = @((Get-Location).Path)
        if (Test-Path -LiteralPath 'H:/oojjrs.github.io') { $candidates += 'H:/oojjrs.github.io' }
        foreach ($path in $candidates) {
            if (Test-Path -LiteralPath (Join-Path $path 'codex/skills/install.ps1') -PathType Leaf) { $SiteRoot = $path; break }
        }
    }
    if (-not (Test-GuideCheckout $SiteRoot 'oojjrs.github.io')) {
        Write-Warning 'No local guideline checkout. Run StyleReviewHooks.ps1 -SiteRoot PATH after cloning.'
        return
    }
    $SiteRoot = [IO.Path]::GetFullPath($SiteRoot)
    if (-not $EngineRoot) { $EngineRoot = $env:OOJJRS_STYLE_REVIEW_REPO }
    if (-not $EngineRoot) { $EngineRoot = Join-Path (Split-Path $SiteRoot -Parent) 'Tool/StyleReview' }
    $EngineRoot = [IO.Path]::GetFullPath($EngineRoot)
    $hasEngine = Test-GuideCheckout $EngineRoot 'StyleReview'
    if (-not (Get-Command pwsh -CommandType Application -ErrorAction SilentlyContinue)) { throw 'PowerShell 7 is required for the StyleReview hooks.' }
    Install-GuideHook $SiteRoot site pre-push
    if ($hasEngine) {
        Install-GuideHook $EngineRoot engine pre-push
        Install-GuideHook $SiteRoot site pre-commit
    } else {
        Write-Warning 'StyleReview checkout missing. Only installed revisions can be verified.'
    }
    return
}

$root = git rev-parse --show-toplevel
if ($LASTEXITCODE) { throw 'Cannot resolve Git working tree.' }
if ($Role -eq 'site') { $SiteRoot = $root } else { $EngineRoot = $root }
if ($Action -eq 'Prepare') {
    git diff --quiet -- ':(top,glob,icase)codex/*.md' ':(top,exclude)codex/index.md'
    if ($LASTEXITCODE) { throw 'Partially staged guidance. Synchronize the exact staged documents first.' }
    $new = git ls-files --others --exclude-standard -- ':(top,glob,icase)codex/*.md' ':(top,exclude)codex/index.md'
    if ($LASTEXITCODE -or $new) { throw 'Untracked guidance. Review the document set first.' }
}
$gitVariables = git rev-parse --local-env-vars
if ($LASTEXITCODE) { throw 'Cannot isolate Git environment.' }
foreach ($key in $gitVariables) { [Environment]::SetEnvironmentVariable($key, [Management.Automation.Language.NullString]::Value) }
foreach ($key in @('STYLE_REVIEW_HOME','STYLE_REVIEW_GUIDELINES','STYLE_REVIEW_DATA','STYLE_REVIEW_SCRIPTS')) {
    [Environment]::SetEnvironmentVariable($key, [Management.Automation.Language.NullString]::Value)
}
$pin = ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'StyleReview.json')) | ConvertFrom-Json).revision
if ($pin -cnotmatch '^[0-9a-f]{40}$') { throw 'Invalid installed StyleReview revision.' }
$skills = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$dll = Join-Path $skills ".oojjrs-style-review/$pin/StyleReview/bin/StyleReview.dll"
if (-not [IO.File]::Exists($dll)) { throw "Missing installed StyleReview $pin" }
if ($Action -eq 'Push') {
    & dotnet $dll guide-verify $Role $SiteRoot $EngineRoot $Revision
    if ($LASTEXITCODE) { throw "StyleReview rejected $Revision. Check the originals, index, release and pin." }
    return
}

if (-not (Test-GuideCheckout $EngineRoot 'StyleReview')) { throw 'Cannot prepare StyleReview.' }
$head = git -C $EngineRoot rev-parse --verify HEAD
if ($LASTEXITCODE) { throw 'Cannot resolve StyleReview HEAD.' }
& dotnet $dll guide-verify engine $SiteRoot $EngineRoot $head 2>$null | Out-Null
if (-not $LASTEXITCODE) { return }
$changes = git -C $EngineRoot status --porcelain -- src db-parts dist guidelines.zip Build-StyleReview.ps1
if ($LASTEXITCODE -or $changes) { throw 'Pending StyleReview changes. Finish the reviewed release before retrying.' }
$env:STYLE_REVIEW_GUIDELINES = Join-Path $SiteRoot 'codex'
$env:STYLE_REVIEW_SCRIPTS = Join-Path $SiteRoot 'codex/skills/oojjrs-guidelines/scripts'
& (Join-Path $EngineRoot 'Build-StyleReview.ps1') -SyncGuides
if ($LASTEXITCODE) { throw 'StyleReview synchronization failed.' }
Write-Warning 'Review and publish StyleReview first, then update StyleReview.json before pushing the guidelines.'
