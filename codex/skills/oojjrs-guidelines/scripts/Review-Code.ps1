$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$node = & (Join-Path $PSScriptRoot 'Resolve-StyleReviewNode.ps1')
$entry = Join-Path $PSScriptRoot 'Review-Code.cjs'
if ($args[0] -eq 'feedback') {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $input | & $node --no-warnings $entry @args
} else {
    & $node --no-warnings $entry @args
}
exit $LASTEXITCODE
