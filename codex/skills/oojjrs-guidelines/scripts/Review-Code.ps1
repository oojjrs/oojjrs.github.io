$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$node = & (Join-Path $PSScriptRoot 'Resolve-StyleReviewNode.ps1')
& $node --no-warnings (Join-Path $PSScriptRoot 'Review-Code.cjs') @args
exit $LASTEXITCODE
