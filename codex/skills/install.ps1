param(
    [string]$Destination,
    [string]$SourceCommit,
    [ValidateNotNullOrEmpty()]
    [ValidatePattern('^oojjrs-[a-z0-9-]+$')]
    [string[]]$FirstUse
)

$ErrorActionPreference = "Stop"

$RemoteRepository = "oojjrs/oojjrs.github.io"
$RemoteBranch = "master"
$automatic = $PSBoundParameters.ContainsKey("FirstUse")
if ($MyInvocation.MyCommand.Name -eq "Sync-OojjrsSkills.ps1" -and -not $automatic) {
    throw "The first-use helper requires -FirstUse and one or more managed skill names."
}
if ($automatic -and (-not $FirstUse.Count -or $SourceCommit)) {
    throw "First use requires skill names and resolves the current official branch itself."
}
$LegacyAliases = @{
    "project-start-work" = "oojjrs-project-start-work"
    "project-finish-work" = "oojjrs-project-finish-work"
    "project-design-document-router" = "oojjrs-project-design-document-router"
    "unity-package-src-migration" = "oojjrs-unity-package-src-migration"
    "image-first-art-workflow" = "oojjrs-image-first-art-workflow"
    "unity-prefab-guid-usage-lookup" = "oojjrs-unity-prefab-guid-usage-lookup"
    "run-dhlottery-buyer" = "oojjrs-run-dhlottery-buyer"
}
$ToolDependencies = @{
    "oojjrs-image-first-art-workflow" = @(
        @{
            Name = "ImageMagick 7"
            Command = "magick.exe"
            WingetId = "ImageMagick.ImageMagick"
        },
        @{
            Name = "oxipng"
            Command = "oxipng.exe"
            WingetId = "shssoichiro.oxipng"
        }
    )
}

function Test-CommandAvailable {
    param([string]$Command)

    return $null -ne (Get-Command $Command -ErrorAction SilentlyContinue)
}

function Get-BytesGitBlobSha1 {
    param(
        [Parameter(Mandatory = $true)]
        [AllowEmptyCollection()]
        [byte[]]$Bytes
    )

    $header = [System.Text.Encoding]::ASCII.GetBytes("blob $($Bytes.LongLength)" + [char]0)
    $payload = New-Object byte[] ($header.Length + $Bytes.Length)
    [System.Buffer]::BlockCopy($header, 0, $payload, 0, $header.Length)
    [System.Buffer]::BlockCopy($Bytes, 0, $payload, $header.Length, $Bytes.Length)

    $sha = [System.Security.Cryptography.SHA1]::Create()
    try {
        $hash = $sha.ComputeHash($payload)
        return (($hash | ForEach-Object { $_.ToString("x2") }) -join "")
    } finally {
        $sha.Dispose()
    }
}

function Get-FileGitBlobSha1 {
    param([string]$Path)

    $bytes = [System.IO.File]::ReadAllBytes($Path)
    return Get-BytesGitBlobSha1 -Bytes $bytes
}

function Invoke-GitHubJson {
    param([string]$Uri)

    if ($automatic -and (Get-Command gh.exe -CommandType Application -ErrorAction SilentlyContinue)) {
        $arguments = @("api", "--hostname", "github.com", $Uri.Substring("https://api.github.com/".Length))
        if ($Uri -match "/git/trees/[0-9a-f]{40}") { $arguments += @("--cache", "1h") }
        try {
            $json = & gh.exe @arguments 2>$null
            if ($LASTEXITCODE -eq 0 -and $json) { return ($json -join "`n" | ConvertFrom-Json) }
        } catch {
            Write-Verbose "Using the public GitHub API for skill metadata."
        }
    }

    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $webClient = New-Object System.Net.WebClient
        try {
            $webClient.Headers["User-Agent"] = "oojjrs-skill-installer"
            $webClient.Headers["Accept"] = "application/vnd.github+json"
            return ($webClient.DownloadString($Uri) | ConvertFrom-Json)
        } catch {
            $statusCode = 0
            if ($_.Exception -is [System.Net.WebException] -and $_.Exception.Response) {
                $statusCode = [int]$_.Exception.Response.StatusCode
            }
            if ($attempt -ge 3 -or $statusCode -notin @(429, 500, 502, 503, 504)) {
                throw
            }
            Start-Sleep -Seconds $attempt
        } finally {
            $webClient.Dispose()
        }
    }
}

function Get-RemoteSkillManifest {
    if ($SourceCommit) {
        $commitSha = $SourceCommit
    } else {
        $ref = Invoke-GitHubJson -Uri "https://api.github.com/repos/$RemoteRepository/git/ref/heads/$RemoteBranch"
        $commitSha = [string]$ref.object.sha
    }

    if ($commitSha -notmatch "^[0-9a-fA-F]{40}$") {
        throw "Could not resolve an immutable Git commit for '$RemoteRepository/$RemoteBranch'."
    }

    $commitSha = $commitSha.ToLowerInvariant()
    $rootTree = Invoke-GitHubJson -Uri "https://api.github.com/repos/$RemoteRepository/git/trees/$commitSha"
    if ($rootTree.truncated) {
        throw "The GitHub root tree response was truncated; no skill files were changed."
    }
    $codexEntry = @($rootTree.tree | Where-Object { $_.type -eq "tree" -and $_.path -ceq "codex" })
    if ($codexEntry.Count -ne 1 -or ([string]$codexEntry[0].sha) -notmatch "^[0-9a-fA-F]{40}$") {
        throw "Could not resolve the codex tree at commit '$commitSha'."
    }

    $codexTree = Invoke-GitHubJson -Uri "https://api.github.com/repos/$RemoteRepository/git/trees/$($codexEntry[0].sha)"
    if ($codexTree.truncated) {
        throw "The GitHub codex tree response was truncated; no skill files were changed."
    }
    $skillsEntry = @($codexTree.tree | Where-Object { $_.type -eq "tree" -and $_.path -ceq "skills" })
    if ($skillsEntry.Count -ne 1 -or ([string]$skillsEntry[0].sha) -notmatch "^[0-9a-fA-F]{40}$") {
        throw "Could not resolve the codex/skills tree at commit '$commitSha'."
    }

    $tree = Invoke-GitHubJson -Uri "https://api.github.com/repos/$RemoteRepository/git/trees/$($skillsEntry[0].sha)`?recursive=1"
    if ($tree.truncated) {
        throw "The GitHub codex/skills tree response was truncated; no skill files were changed."
    }

    $skillNames = @()
    foreach ($entry in @($tree.tree)) {
        if ($entry.type -ne "tree") {
            continue
        }

        $match = [System.Text.RegularExpressions.Regex]::Match([string]$entry.path, "^([^/]+)$")
        if (-not $match.Success) {
            continue
        }

        $name = $match.Groups[1].Value
        if ($name.StartsWith("oojjrs-", [System.StringComparison]::OrdinalIgnoreCase)) {
            if (-not [System.Text.RegularExpressions.Regex]::IsMatch($name, "^oojjrs-[a-z0-9-]+$")) {
                throw "Invalid managed skill directory name '$name'."
            }
            $skillNames += $name
        }
    }
    $skillNames = @($skillNames | Sort-Object -Unique)
    if ($skillNames.Count -eq 0) {
        throw "No managed oojjrs-* skills were found at commit '$commitSha'."
    }

    $files = @()
    $seenPaths = @{}
    foreach ($entry in @($tree.tree)) {
        if ($entry.type -ne "blob") {
            continue
        }

        $installedPath = [string]$entry.path
        if ($installedPath -ceq "install.ps1") {
            $installedPath = "oojjrs-guidelines/scripts/Sync-OojjrsSkills.ps1"
        }
        $match = [System.Text.RegularExpressions.Regex]::Match($installedPath, "^(oojjrs-[a-z0-9-]+)/(.+)$")
        if (-not $match.Success) {
            continue
        }

        $skillName = $match.Groups[1].Value
        $relativePath = $match.Groups[2].Value
        if ($skillNames -notcontains $skillName) {
            throw "Managed file 'codex/skills/$($entry.path)' has no matching skill directory."
        }

        foreach ($segment in $relativePath.Split('/')) {
            if (-not $segment -or $segment -eq "." -or $segment -eq ".." -or
                $segment.EndsWith(".") -or $segment.EndsWith(" ") -or
                $segment.IndexOfAny([System.IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
                $segment -match "^(con|prn|aux|nul|com[1-9]|lpt[1-9])($|\.)") {
                throw "Managed file path 'codex/skills/$($entry.path)' is not safe on Windows."
            }
        }

        $pathKey = "$skillName/$relativePath"
        if ($seenPaths.ContainsKey($pathKey)) {
            throw "Case-insensitive managed path collision at '$pathKey'."
        }
        $seenPaths[$pathKey] = $true

        $blobSha = ([string]$entry.sha).ToLowerInvariant()
        if ($blobSha -notmatch "^[0-9a-f]{40}$") {
            throw "Invalid Git blob hash for 'codex/skills/$($entry.path)'."
        }

        $files += [pscustomobject]@{
            SkillName = $skillName
            RelativePath = $relativePath
            RemotePath = "codex/skills/$($entry.path)"
            Sha = $blobSha
            Size = [long]$entry.size
        }
    }
    foreach ($required in @('Sync-OojjrsSkills.ps1','StyleReview.json','StyleReviewHooks.ps1','Review-Code.ps1')) {
        if (-not $seenPaths.ContainsKey("oojjrs-guidelines/scripts/$required")) {
            throw "Missing official skill file: $required"
        }
    }
    $files = @($files | Sort-Object RemotePath)

    foreach ($skillName in $skillNames) {
        if (-not ($files | Where-Object { $_.SkillName -eq $skillName -and $_.RelativePath -eq "SKILL.md" })) {
            throw "Managed skill '$skillName' has no SKILL.md at commit '$commitSha'."
        }
    }

    return [pscustomobject]@{
        Commit = $commitSha
        Guides = @($codexTree.tree | Where-Object { $_.path -like '*.md' -and $_.path -cne 'index.md' })
        Skills = $skillNames
        Files = $files
        RawBaseUrl = "https://raw.githubusercontent.com/$RemoteRepository/$commitSha"
    }
}

function Get-ContainedPath {
    param(
        [string]$RootPrefix,
        [string]$Candidate,
        [string]$Operation
    )

    $fullPath = [System.IO.Path]::GetFullPath($Candidate)
    if (-not $fullPath.StartsWith($RootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to $Operation outside the skill destination: '$fullPath'."
    }
    return $fullPath
}

function Assert-NoReparsePointInPath {
    param([string]$Path)

    $fullPath = [System.IO.Path]::GetFullPath($Path)
    $currentPath = [System.IO.Path]::GetPathRoot($fullPath)
    $relativePath = $fullPath.Substring($currentPath.Length)
    foreach ($segment in @($relativePath -split "[\\/]" | Where-Object { $_ })) {
        $currentPath = Join-Path $currentPath $segment
        $item = Get-Item -LiteralPath $currentPath -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
            throw "The skill destination cannot pass through a symbolic link or junction: '$currentPath'."
        }
    }
}

function Assert-NoReparsePointsInTree {
    param([string]$Directory)

    $pendingDirectories = New-Object "System.Collections.Generic.Stack[string]"
    $pendingDirectories.Push($Directory)
    while ($pendingDirectories.Count -gt 0) {
        $currentDirectory = $pendingDirectories.Pop()
        foreach ($item in @(Get-ChildItem -LiteralPath $currentDirectory -Force)) {
            if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
                throw "The skill destination contains a symbolic link or junction: '$($item.FullName)'."
            }
            if ($item.PSIsContainer) {
                $pendingDirectories.Push($item.FullName)
            }
        }
    }
}

function Install-ToolDependency {
    param([hashtable]$Tool)

    if (Test-CommandAvailable $Tool.Command) {
        return
    }

    if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) {
        Write-Warning "Cannot install $($Tool.Name): winget.exe is not available. Install '$($Tool.WingetId)' manually."
        return
    }

    Write-Host "Installing $($Tool.Name) with winget..."
    & winget.exe install --id $Tool.WingetId --exact --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "winget failed to install $($Tool.Name) ($($Tool.WingetId))."
        return
    }

    if (-not (Test-CommandAvailable $Tool.Command)) {
        Write-Warning "$($Tool.Name) installed, but $($Tool.Command) is not available on PATH yet. Restart the terminal or refresh PATH."
    }
}

if (-not $Destination) {
    if ($env:CODEX_HOME) {
        $Destination = Join-Path $env:CODEX_HOME "skills"
    } else {
        $userProfile = [System.Environment]::GetFolderPath([System.Environment+SpecialFolder]::UserProfile)
        $Destination = Join-Path (Join-Path $userProfile ".codex") "skills"
    }
}

$separators = [char[]]@([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
$Destination = [System.IO.Path]::GetFullPath($Destination).TrimEnd($separators)
$destinationDriveRoot = [System.IO.Path]::GetPathRoot($Destination).TrimEnd($separators)
if (-not $Destination -or $Destination -eq $destinationDriveRoot) {
    throw "The skill destination cannot be a drive root."
}

Assert-NoReparsePointInPath -Path $Destination
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
$destinationRoot = $Destination + [System.IO.Path]::DirectorySeparatorChar

function Assert-StyleReviewSources {
    param([string]$Revision, $Manifest)
    $root = Join-Path $Destination ".oojjrs-style-review/$Revision/oojjrs.github.io/codex"
    $names = @(Get-ChildItem -LiteralPath $root -File -Filter '*.md' | Where-Object { $_.Name -cne 'index.md' })
    if (-not $names.Count -or $names.Count -ne $Manifest.Guides.Count) { throw 'StyleReview document set mismatch.' }
    foreach ($entry in $Manifest.Guides) {
        if ($entry.mode -ne '100644' -or $entry.path -cnotin $names.Name) { throw "Unindexed guidance $($entry.path)" }
        $file = Join-Path $root $entry.path
        $text = [IO.File]::ReadAllText($file).Replace("`r`n", "`n")
        $hash = Get-BytesGitBlobSha1 ([Text.Encoding]::UTF8.GetBytes($text))
        if ($hash -cne $entry.sha) { throw "StyleReview guidance mismatch at $($Manifest.Commit) for $($entry.path)" }
    }
}

function Install-StyleReview {
    param([string]$revision)
    if ($revision -cnotmatch '^[a-f0-9]{40}$') { throw 'Invalid StyleReview revision.' }

    $store = Join-Path $Destination '.oojjrs-style-review'
    $release = Join-Path $store $revision
    $trash = Join-Path $store '$Trash'
    Assert-NoReparsePointInPath $release
    Assert-NoReparsePointInPath $trash
    $missing = @()
    if (Test-Path -LiteralPath $release) {
        Assert-NoReparsePointsInTree $release
        $required = @(
            'CodexWorkMemory.md','syntax/examples.gz','syntax/bodies.gz','decisions.sqlite','catalog.sqlite','evidence.sqlite',
            'bin/StyleReview.dll','bin/StyleReview.runtimeconfig.json','bin/StyleReview.deps.json',
            'bin/Microsoft.Data.Sqlite.dll','bin/SQLitePCLRaw.core.dll','bin/SQLitePCLRaw.batteries_v2.dll','bin/SQLitePCLRaw.provider.e_sqlite3.dll',
            'bin/Data/Prompts.json','bin/Data/Baseline.json','bin/Data/CaseTargets.sql','bin/Data/Commands.json','bin/Data/Decisions.sql',
            'bin/Data/Guides.json','bin/Data/Guides.sql','bin/Data/Hierarchy.json','bin/Data/Hierarchy.sql','bin/Data/Knowledge.sql'
        )
        if ([Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows) -and
            [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq 'X64') {
            $required += @('bin/StyleReview.exe','bin/e_sqlite3.dll')
            foreach ($name in @('Scan','CallTrace')) {
                $required += @("bin/$name/$name.dll","bin/$name/$name.runtimeconfig.json","bin/$name/$name.deps.json",
                    "bin/$name/Microsoft.CodeAnalysis.dll","bin/$name/Microsoft.CodeAnalysis.CSharp.dll")
            }
        } else {
            $required += @('$Trash/build/bin/Scan/release/Scan.dll','bin/runtimes/win-x64/native/e_sqlite3.dll',
                'bin/runtimes/win-arm64/native/e_sqlite3.dll','bin/runtimes/win-x86/native/e_sqlite3.dll')
        }
        $missing = @($required | Where-Object { -not [IO.File]::Exists((Join-Path $release "StyleReview/$_")) })
        if (-not $missing.Count) {
            Write-Verbose "StyleReview $revision already installed."
            return
        }
    }

    [void][IO.Directory]::CreateDirectory($trash)
    $work = Get-ContainedPath -RootPrefix ($trash + [IO.Path]::DirectorySeparatorChar) -Candidate (Join-Path $trash ([guid]::NewGuid().ToString('N'))) -Operation 'prepare StyleReview'
    $source = Join-Path $work 'source'
    $bundle = Join-Path $work 'bundle'
    $runtime = Join-Path $bundle 'StyleReview'
    $prompt = $env:GIT_TERMINAL_PROMPT
    $interactive = $env:GCM_INTERACTIVE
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

        $env:GIT_TERMINAL_PROMPT = '0'
        $env:GCM_INTERACTIVE = 'never'
        git init -q $source
        if ($LASTEXITCODE -ne 0) { throw 'Cannot prepare StyleReview checkout.' }
        $auth = @()
        if (Test-CommandAvailable 'gh') { $auth = @('-c','credential.helper=!gh auth git-credential') }
        git -C $source @auth fetch --quiet --no-tags --depth=1 https://github.com/oojjrs/StyleReview.git $revision
        if ($LASTEXITCODE -ne 0) { throw 'StyleReview requires GitHub access to the private oojjrs/StyleReview repository.' }
        if ((git -C $source rev-parse FETCH_HEAD) -cne $revision) { throw 'StyleReview revision mismatch.' }
        git -C $source checkout --quiet --detach $revision
        if ($LASTEXITCODE -ne 0) { throw 'Cannot check out StyleReview.' }

        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $source 'guidelines.zip'), (Join-Path $bundle 'oojjrs.github.io'))
        $env:STYLE_REVIEW_HOME = $source
        $env:STYLE_REVIEW_DATA = $source
        & (Join-Path $source 'Expand-StyleReview.ps1') -Runtime $runtime
        if (-not [IO.File]::Exists((Join-Path $runtime 'CodexWorkMemory.md'))) {
            Copy-Item -LiteralPath (Join-Path $source 'CodexWorkMemory.md') -Destination $runtime
        }
        Copy-Item -LiteralPath (Join-Path $source 'syntax') -Destination $runtime -Recurse
        $env:STYLE_REVIEW_HOME = $runtime
        $env:STYLE_REVIEW_DATA = $runtime
        $entry = Join-Path $runtime 'bin/StyleReview.dll'
        & $dotnet $entry scan compile
        if ($LASTEXITCODE -ne 0) { throw 'StyleReview requires the .NET 10 SDK.' }
        & $dotnet $entry guide all | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'StyleReview guideline verification failed.' }
        & $dotnet $entry similar verify (Join-Path $source 'db-parts/manifest.json') | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'StyleReview reference verification failed.' }
        if ($missing.Count) {
            foreach ($file in (Get-ChildItem -LiteralPath $bundle -File -Recurse -Force)) {
                $target = Join-Path $release $file.FullName.Substring($bundle.Length + 1)
                if ([IO.File]::Exists($target)) { continue }
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
                [IO.File]::Copy($file.FullName, $target)
            }
        } else {
            [IO.Directory]::Move($bundle, $release)
        }
        Write-Host "StyleReview $revision installed."
    } finally {
        foreach ($name in $saved.Keys) {
            if ($null -eq $saved[$name]) {
                [Environment]::SetEnvironmentVariable($name, [Management.Automation.Language.NullString]::Value)
            } else {
                [Environment]::SetEnvironmentVariable($name, $saved[$name])
            }
        }
        $env:GIT_TERMINAL_PROMPT = $prompt
        $env:GCM_INTERACTIVE = $interactive
        if ([IO.Directory]::Exists($work)) {
            Assert-NoReparsePointInPath $work
            Assert-NoReparsePointsInTree $work
            Remove-Item -LiteralPath $work -Recurse -Force
        }
    }
}

function Get-StyleReviewHandoff {
    param([string]$Path)

    $summary = [System.Collections.Generic.List[string]]::new()
    foreach ($line in [IO.File]::ReadLines($Path, [Text.Encoding]::UTF8)) {
        if (-not $summary.Count) {
            if ($line -cnotmatch '^- sr-continuity-[\w-]+ \| ') { continue }
        } elseif ($line -notmatch '^\s+-\s+') {
            break
        }
        if ($line -match 'codex://threads/') { continue }
        $summary.Add($line)
    }
    if (-not $summary.Count) {
        throw "STYLEREVIEW> HANDOFF NOT FOUND {$Path}"
    }
    return $summary -join [Environment]::NewLine
}

function Invoke-SkillRefresh {
    if (-not $automatic) { Assert-NoReparsePointsInTree $Destination }
    $manifest = Get-RemoteSkillManifest
    if ($automatic) {
        foreach ($name in $requested) {
            if ($name -cnotin $manifest.Skills) { throw "Skill '$name' is not active at $($manifest.Commit)." }
        }
    }
    $managedSkills = @{}
    $filesBySkill = @{}
    foreach ($skillName in $manifest.Skills) {
        if ($automatic) {
            $directory = Join-Path $Destination $skillName
            Assert-NoReparsePointInPath $directory
            if ([System.IO.Directory]::Exists($directory)) { Assert-NoReparsePointsInTree $directory }
        }
        $managedSkills[$skillName] = $true
        $filesBySkill[$skillName] = @()
    }
    foreach ($remoteFile in $manifest.Files) {
        $filesBySkill[$remoteFile.SkillName] += $remoteFile
    }

    $unchangedCount = 0
    $pendingUpdates = @()
    $downloadClient = New-Object System.Net.WebClient
    try {
        $downloadClient.Headers["User-Agent"] = "oojjrs-skill-installer"
        foreach ($remoteFile in $manifest.Files) {
            $skillDir = Get-ContainedPath -RootPrefix $destinationRoot -Candidate (Join-Path $Destination $remoteFile.SkillName) -Operation "manage a skill"
            $relativeLocalPath = $remoteFile.RelativePath -replace "/", [System.IO.Path]::DirectorySeparatorChar
            $localPath = Get-ContainedPath -RootPrefix $destinationRoot -Candidate (Join-Path $skillDir $relativeLocalPath) -Operation "manage a skill file"
            $localItem = Get-Item -LiteralPath $localPath -Force -ErrorAction SilentlyContinue

            if ($localItem -and -not $localItem.PSIsContainer -and
                $localItem.Length -eq $remoteFile.Size -and
                (Get-FileGitBlobSha1 -Path $localPath) -eq $remoteFile.Sha) {
                $unchangedCount++
                continue
            }

            if ($automatic -and $remoteFile.SkillName -notin $requested) { continue }
            if ($automatic -and $localItem -and $localItem.PSIsContainer) {
                throw "A directory occupies the managed file path '$localPath'."
            }

            $encodedPath = (($remoteFile.RemotePath.Split('/') | ForEach-Object { [System.Uri]::EscapeDataString($_) }) -join "/")
            $bytes = $downloadClient.DownloadData("$($manifest.RawBaseUrl)/$encodedPath")
            if ($bytes.LongLength -ne $remoteFile.Size -or (Get-BytesGitBlobSha1 -Bytes $bytes) -ne $remoteFile.Sha) {
                throw "Git blob verification failed for '$($remoteFile.RemotePath)'; no skill files were changed."
            }

            $pendingUpdates += [pscustomobject]@{
                LocalPath = $localPath
                Bytes = $bytes
                Sha = $remoteFile.Sha
            }
        }
    } finally {
        $downloadClient.Dispose()
    }

    $pinPath = Join-Path $Destination 'oojjrs-guidelines/scripts/StyleReview.json'
    if (-not $automatic -or 'oojjrs-guidelines' -cin $requested) {
        $pin = $pendingUpdates | Where-Object { $_.LocalPath -eq $pinPath }
        if ($pin) {
            $json = [Text.Encoding]::UTF8.GetString($pin.Bytes)
            $pendingUpdates = @($pendingUpdates | Where-Object { $_.LocalPath -ne $pinPath }) + $pin
        } else {
            $json = [IO.File]::ReadAllText($pinPath)
        }
        $revision = ($json | ConvertFrom-Json).revision
        Install-StyleReview -Revision $revision
        Assert-StyleReviewSources $revision $manifest
        if ($automatic) {
            $memoryPath = Join-Path $Destination ".oojjrs-style-review/$revision/StyleReview/CodexWorkMemory.md"
            $handoff = Get-StyleReviewHandoff $memoryPath
        }
    }

    foreach ($update in $pendingUpdates) {
        $existingItem = Get-Item -LiteralPath $update.LocalPath -Force -ErrorAction SilentlyContinue
        if ($existingItem -and $existingItem.PSIsContainer) {
            if ($automatic) { throw "Cannot replace a directory during automatic refresh." }
            Remove-Item -LiteralPath $update.LocalPath -Recurse -Force
        }

        $localDir = Split-Path -Parent $update.LocalPath
        New-Item -ItemType Directory -Force -Path $localDir | Out-Null
        if ($automatic -or $update.LocalPath -eq $pinPath) {
            $temporaryPath = Join-Path $localDir ([System.IO.Path]::GetRandomFileName())
            try {
                [System.IO.File]::WriteAllBytes($temporaryPath, $update.Bytes)
                if ($existingItem) {
                    [System.IO.File]::Replace($temporaryPath, $update.LocalPath, [System.Management.Automation.Language.NullString]::Value)
                } else {
                    [System.IO.File]::Move($temporaryPath, $update.LocalPath)
                }
            } finally {
                if ([System.IO.File]::Exists($temporaryPath)) { [System.IO.File]::Delete($temporaryPath) }
            }
        } else {
            [System.IO.File]::WriteAllBytes($update.LocalPath, $update.Bytes)
        }
        if ((Get-FileGitBlobSha1 -Path $update.LocalPath) -ne $update.Sha) {
            throw "Git blob verification failed after writing '$($update.LocalPath)'."
        }
    }

    if ($automatic) {
        $checked = @($previous + $requested | Sort-Object -Unique)
        if ($receipt) { [System.IO.File]::WriteAllLines($receipt, [string[]]$checked) }
        Write-Output "skills: $($requested -join ',') checked; $($pendingUpdates.Count) files updated"
        if ('oojjrs-guidelines' -cin $requested) {
            Write-Output "StyleReview project memory: $memoryPath"
            Write-Output "STYLEREVIEW> PROJECT CONTEXT ONLY"
            Write-Output $handoff
        }
        return
    }

    $staleFileCount = 0
    foreach ($skillName in $manifest.Skills) {
        $skillDir = Get-ContainedPath -RootPrefix $destinationRoot -Candidate (Join-Path $Destination $skillName) -Operation "clean a skill"
        $skillRoot = $skillDir.TrimEnd($separators) + [System.IO.Path]::DirectorySeparatorChar
        $expectedPaths = @{}
        foreach ($remoteFile in $filesBySkill[$skillName]) {
            $expectedPaths[$remoteFile.RelativePath -replace "/", [System.IO.Path]::DirectorySeparatorChar] = $true
        }

        foreach ($installedFile in @(Get-ChildItem -LiteralPath $skillDir -File -Recurse -Force)) {
            $relativeInstalledPath = $installedFile.FullName.Substring($skillRoot.Length)
            if ($expectedPaths.ContainsKey($relativeInstalledPath)) {
                continue
            }

            $unexpectedPath = Get-ContainedPath -RootPrefix $skillRoot -Candidate $installedFile.FullName -Operation "remove a stale skill file"
            Remove-Item -LiteralPath $unexpectedPath -Force
            $staleFileCount++
        }

        foreach ($installedDirectory in @(Get-ChildItem -LiteralPath $skillDir -Directory -Recurse -Force | Sort-Object FullName -Descending)) {
            if (@(Get-ChildItem -LiteralPath $installedDirectory.FullName -Force).Count -eq 0) {
                Remove-Item -LiteralPath $installedDirectory.FullName -Force
            }
        }
    }

    $staleSkillCount = 0
    foreach ($legacyName in (@($LegacyAliases.Keys) + @("2d-sprite-animation", "github-project-board"))) {
        $legacyDir = Get-ContainedPath -RootPrefix $destinationRoot -Candidate (Join-Path $Destination $legacyName) -Operation "remove a retired skill alias"
        if (Test-Path -LiteralPath $legacyDir) {
            Remove-Item -LiteralPath $legacyDir -Recurse -Force
            $staleSkillCount++
        }
    }

    foreach ($staleSkillDirectory in @(
        Get-ChildItem -LiteralPath $Destination -Directory -Force |
            Where-Object { $_.Name -like "oojjrs-*" -and -not $managedSkills.ContainsKey($_.Name) }
    )) {
        $stalePath = Get-ContainedPath -RootPrefix $destinationRoot -Candidate $staleSkillDirectory.FullName -Operation "remove a retired skill"
        Remove-Item -LiteralPath $stalePath -Recurse -Force
        $staleSkillCount++
    }

    foreach ($skillName in $ToolDependencies.Keys) {
        if (-not $managedSkills.ContainsKey($skillName)) {
            continue
        }
        foreach ($tool in $ToolDependencies[$skillName]) {
            Install-ToolDependency $tool
        }
    }

    $checkout = $env:OOJJRS_GUIDELINES_REPO
    if (-not $checkout -and $PSScriptRoot) {
        $candidate = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
        if (Test-Path -LiteralPath (Join-Path $candidate 'codex/skills/install.ps1') -PathType Leaf) { $checkout = $candidate }
    }
    & (Join-Path $Destination 'oojjrs-guidelines/scripts/StyleReviewHooks.ps1') -Action Install -SiteRoot $checkout
    Write-Host "Skill sync at $($manifest.Commit): $($manifest.Skills.Count) skills and $($manifest.Files.Count) files checked; $($pendingUpdates.Count) downloaded, $unchangedCount unchanged; $staleFileCount stale files and $staleSkillCount stale skill folders removed."
}

$lockName = "oojjrs-sync-" + (Get-BytesGitBlobSha1 ([Text.Encoding]::UTF8.GetBytes($Destination.ToUpperInvariant())))
$mutex = [System.Threading.Mutex]::new($false, $lockName)
$locked = $false
try {
    try { $locked = $mutex.WaitOne(30000) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { throw "Another skill refresh is still in progress." }

    if ($automatic) {
        $previous = @()
        $receipt = $null
        $thread = $env:CODEX_THREAD_ID
        if (-not $thread) { $thread = $env:CODEX_SESSION_ID }
        if ($thread) {
            $key = Get-BytesGitBlobSha1 ([Text.Encoding]::UTF8.GetBytes($thread))
            $stateDir = Join-Path $Destination ".oojjrs-first-use"
            $receipt = Join-Path $stateDir $key
            Assert-NoReparsePointInPath $receipt
            [void][System.IO.Directory]::CreateDirectory($stateDir)
            if ([System.IO.File]::Exists($receipt)) {
                $previous = @([System.IO.File]::ReadAllLines($receipt) | Where-Object { $_ -cmatch '^oojjrs-[a-z0-9-]+$' })
            }
        }
        $requested = @($FirstUse | Sort-Object -Unique | Where-Object {
            $_ -cnotin $previous -or -not [System.IO.File]::Exists((Join-Path $Destination "$_/SKILL.md"))
        })
        if (-not $requested.Count) { return }
    }
    Invoke-SkillRefresh
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
