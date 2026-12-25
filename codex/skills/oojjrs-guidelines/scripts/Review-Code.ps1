$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$runtime = $env:STYLE_REVIEW_HOME
if (-not $runtime) {
    $revision = ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'StyleReview.json')) | ConvertFrom-Json).revision
    if ($revision -cnotmatch '^[a-f0-9]{40}$') { throw 'Invalid StyleReview revision.' }
    $managed = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../../.oojjrs-style-review/$revision/StyleReview"))
    $runtime = if ([IO.Directory]::Exists($managed)) { $managed } else { 'H:\Tool\StyleReview' }
}
$runtime = [IO.Path]::GetFullPath($runtime)
$entry = Join-Path $runtime 'bin/StyleReview.dll'
if (-not [IO.File]::Exists($entry)) {
    $entry = Join-Path $runtime '$Trash/build/bin/StyleReview/release/StyleReview.dll'
}
if (-not [IO.File]::Exists($entry)) {
    throw 'The .NET 10 StyleReview bundle is missing. Refresh the skills after the .NET revision is pinned, or build the local StyleReview project.'
}
if ($args[0] -eq 'start' -and $args[2] -is [array]) {
    $args[2] = $args[2] -join ','
}
$program = Join-Path $runtime 'bin/StyleReview.exe'
$arguments = @('agent') + $args
if (-not [IO.File]::Exists($program)) {
    $program = (Get-Command dotnet -CommandType Application -ErrorAction Stop).Source
    $arguments = @($entry) + $arguments
}
$originalHome = $env:STYLE_REVIEW_HOME
$originalScripts = $env:STYLE_REVIEW_SCRIPTS
$originalGuidelines = $env:STYLE_REVIEW_GUIDELINES
try {
    $env:STYLE_REVIEW_HOME = $runtime
    $env:STYLE_REVIEW_SCRIPTS = if ([IO.File]::Exists((Join-Path $runtime 'bin/CallTrace/CallTrace.dll'))) { $null } else { $PSScriptRoot }
    if (-not $originalGuidelines) {
        $env:STYLE_REVIEW_GUIDELINES = [IO.Path]::GetFullPath((Join-Path $runtime '../oojjrs.github.io/codex'))
    }
    if ($args[0] -in @('feedback','basis')) {
        $OutputEncoding = [Text.UTF8Encoding]::new($false)
        $input | & $program @arguments
    } else {
        & $program @arguments
    }
    $status = $LASTEXITCODE
} finally {
    $env:STYLE_REVIEW_HOME = $originalHome
    $env:STYLE_REVIEW_SCRIPTS = $originalScripts
    $env:STYLE_REVIEW_GUIDELINES = $originalGuidelines
}
exit $status
