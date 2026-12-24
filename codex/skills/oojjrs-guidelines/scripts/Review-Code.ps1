$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$node = & (Join-Path $PSScriptRoot 'Resolve-StyleReviewNode.ps1')
$entry = Join-Path $PSScriptRoot 'Review-Code.cjs'
if ($args[0] -eq 'start' -and $args[2] -is [array]) {
    $args[2] = $args[2] -join ','
}
if ($args[0] -in @('feedback','basis')) {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $input | & $node --no-warnings $entry @args
} else {
    & $node --no-warnings $entry @args
}
exit $LASTEXITCODE
