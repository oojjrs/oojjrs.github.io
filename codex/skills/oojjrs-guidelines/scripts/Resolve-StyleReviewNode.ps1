$packages = @()
try {
    $packages = Get-AppxPackage -Name 'OpenAI.Codex*' -ErrorAction Stop |
        Where-Object { $_.InstallLocation } | Sort-Object { [version]$_.Version } -Descending
} catch {
    Write-Verbose "Codex package lookup unavailable: $_"
}

$runtimeNode = 'dependencies\node\bin\node.exe'
$candidates = @(
    foreach ($package in $packages) {
        if ($package.Name -like 'OpenAI.CodexPrimaryRuntime*') {
            Join-Path $package.InstallLocation $runtimeNode
        }
    }
    Join-Path ([Environment]::GetFolderPath('UserProfile')) ".cache\codex-runtimes\codex-primary-runtime\$runtimeNode"
    $env:CODEX_MCP_NODE_PATH
    foreach ($package in $packages) {
        if ($package.Name -eq 'OpenAI.Codex') {
            Join-Path $package.InstallLocation 'app\resources\cua_node\bin\node.exe'
        }
    }
    Get-Command node -CommandType Application -All -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
)

foreach ($candidate in $candidates) {
    if (-not $candidate -or -not [IO.File]::Exists($candidate)) { continue }
    try {
        & $candidate --no-warnings -e "new (require('node:sqlite').DatabaseSync)(':memory:').close()" 2>$null
        if ($LASTEXITCODE -eq 0) { return $candidate }
    } catch {
        Write-Verbose "Cannot use '$candidate': $_"
    }
}
throw 'StyleReview requires Node.js with node:sqlite. No compatible Codex runtime or Node.js on PATH was found.'
