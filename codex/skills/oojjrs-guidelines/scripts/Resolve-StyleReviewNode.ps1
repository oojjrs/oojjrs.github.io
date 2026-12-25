$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
if (-not $args.Count) { return $PSCommandPath }

$command = @($args)
if ($command[0] -eq '--no-warnings') { $command = $command[1..($command.Length - 1)] }
$task = [IO.Path]::GetFileNameWithoutExtension($command[0])
$directory = [IO.Path]::GetDirectoryName($command[0])
if ($task -eq 'archive') {
    $work = [IO.Path]::GetDirectoryName($directory)
} else {
    $work = [IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($directory))
}
if ([IO.Path]::GetFileName([IO.Path]::GetDirectoryName($work)) -cne '$Trash' -or
    [IO.Path]::GetFileName($work) -cnotmatch '^[a-f0-9]{32}$') { throw 'Invalid StyleReview bootstrap directory.' }
$source = Join-Path $work 'source'
$bundle = Join-Path $work 'bundle'
$runtime = Join-Path $bundle 'StyleReview'
$entry = Join-Path $runtime 'bin/StyleReview.dll'
if ($task -ne 'archive' -and $directory -ne $runtime) { throw 'Invalid StyleReview bootstrap target.' }

$saved = @{}
foreach ($name in @('STYLE_REVIEW_HOME','STYLE_REVIEW_DATA','STYLE_REVIEW_GUIDELINES','DOTNET_CLI_HOME','DOTNET_CLI_TELEMETRY_OPTOUT','DOTNET_NOLOGO','DOTNET_GENERATE_ASPNET_CERTIFICATE','DOTNET_ADD_GLOBAL_TOOLS_TO_PATH','DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE','NUGET_PACKAGES','NUGET_HTTP_CACHE_PATH')) {
    $saved[$name] = [Environment]::GetEnvironmentVariable($name)
}
try {
    $dotnet = (Get-Command dotnet -CommandType Application -ErrorAction Stop).Source
    $env:DOTNET_CLI_HOME = Join-Path $work 'cli'
    $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    $env:DOTNET_NOLOGO = '1'
    $env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
    $env:DOTNET_ADD_GLOBAL_TOOLS_TO_PATH = 'false'
    $env:DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE = 'true'
    if (-not $env:NUGET_PACKAGES) { $env:NUGET_PACKAGES = Join-Path $work 'packages' }
    if (-not $env:NUGET_HTTP_CACHE_PATH) { $env:NUGET_HTTP_CACHE_PATH = Join-Path $work 'http' }
    $env:STYLE_REVIEW_GUIDELINES = Join-Path $bundle 'oojjrs.github.io/codex'
    $env:STYLE_REVIEW_HOME = $runtime
    $env:STYLE_REVIEW_DATA = $runtime
    switch ($task) {
        'archive' {
            if ($directory -ne $source -or $command[1] -ne 'restore' -or $command[2] -ne (Join-Path $source 'db-parts') -or $command[3] -ne $runtime) {
                throw 'Invalid StyleReview restore request.'
            }
            $env:STYLE_REVIEW_HOME = $source
            $env:STYLE_REVIEW_DATA = $source
            & (Join-Path $source 'Expand-StyleReview.ps1') -Runtime $runtime
        }
        'scan' {
            if ($command[1] -ne 'compile') { throw 'Invalid StyleReview scanner request.' }
            & $dotnet $entry scan compile
        }
        'review' {
            if ($command[1] -ne 'guide' -or $command[2] -ne 'all') { throw 'Invalid StyleReview guideline check.' }
            & $dotnet $entry guide all
        }
        'similar' {
            $manifest = Join-Path $source 'db-parts/manifest.json'
            if ($command[1] -ne 'verify' -or $command[2] -ne $manifest) { throw 'Invalid StyleReview reference check.' }
            & $dotnet $entry similar verify $manifest
        }
        default { throw 'Invalid StyleReview bootstrap request.' }
    }
    $status = $LASTEXITCODE
} finally {
    foreach ($name in $saved.Keys) {
        if ($null -eq $saved[$name]) {
            [Environment]::SetEnvironmentVariable($name, [Management.Automation.Language.NullString]::Value)
        } else {
            [Environment]::SetEnvironmentVariable($name, $saved[$name])
        }
    }
}
exit $status
