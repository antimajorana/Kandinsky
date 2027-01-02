# NSIS also changes the current user's registry and shortcuts. Run only on a fresh Windows CI worker.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or
    [string]::IsNullOrWhiteSpace($env:RUNNER_TEMP)) {
    throw 'The upgrade check requires a disposable Windows Actions runner.'
}

# Pin each published x64 setup to its release's SHA256SUMS.txt. Never test an
# upgrade by reinstalling the candidate's own version.
$releases = [ordered]@{
    '1.0.0' = '64c53fc95371f60a7eefd231ed03ddc3ba646ce19bfd08b6ecc369343aea036a'
    '1.1.0' = '28978bf8c211c219c3d9a8e0242b32217169dbd1131c9837e82dc5b3131345c2'
    '1.2.0' = '2c56d50adb935b704ff0243b83fe96a6a17b5f0795f02d5a7edc5e47d12a0fac'
    '1.3.0' = '4aa8f45792ba6e85e9639958a13b651146e5adb6ef93571cc6a1f6141c79e2b9'
    '1.4.0' = 'c327ff401a30427bd7982f585505646a3861bfbb013bbf08623c83bb4ff41061'
    '1.5.0' = '94d6a3e77368509c49acd95df0dc46086c743e1b6a746d05779a6945b491b755'
}
$version = (Get-Content -Raw -LiteralPath 'ui/package.json' | ConvertFrom-Json).version
if ($version -notmatch '^[1-9]\d*\.\d+\.\d+(-beta\.\d+)?$' -or
    ($env:GITHUB_REF_TYPE -eq 'tag' -and $env:GITHUB_REF_NAME -cne "v$version")) {
    throw 'Expected a Kandinsky 1.0.0 or later build matching the release tag.'
}
$candidateVersion = [version]($version.Split('-')[0])
$baselines = @($releases.Keys | Where-Object { [version]$_ -lt $candidateVersion })
if (!$baselines.Count) { throw "No earlier stable release to test against $version." }
$artifacts = @(Get-ChildItem -LiteralPath (Join-Path $env:RUNNER_TEMP 'candidate') -Recurse -File -Filter '*.exe')
if ($artifacts.Count -ne 1 -or $artifacts[0].Name -cne "Kandinsky_${version}_x64-setup.exe" -or $artifacts[0].Length -le 0) {
    throw "Expected exactly one x64 setup program for $version"
}
$candidate = $artifacts[0].FullName
$candidateHash = (Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash
$root = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ("upgrade-" + [guid]::NewGuid().ToString('N')))).FullName

# A terminated process can leave its executable mapped briefly. The silent
# installer must be able to replace every program before we start it.
function Wait-ProgramRelease {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    foreach ($name in 'kandinsky-app.exe','kandinsky.exe','kandinsky-capture.exe') {
        $file = Join-Path $programs $name
        while ($true) {
            try {
                $handle = [IO.File]::Open($file, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
                $handle.Dispose()
                break
            } catch [IO.IOException], [UnauthorizedAccessException] {
                if ($timer.Elapsed.TotalSeconds -ge 30) { throw "Still waiting for $name to close. $($_.Exception.Message)" }
                Start-Sleep -Milliseconds 200
            }
        }
    }
}

function Install-KandinskyPackage([string] $Setup, [string] $ExpectedVersion, [string] $ExpectedHash, [switch] $Initial) {
    if ((Get-FileHash -LiteralPath $Setup -Algorithm SHA256).Hash -ne $ExpectedHash) {
        throw "The installer for $ExpectedVersion failed SHA256 verification."
    }
    # NSIS takes an unquoted destination last. Both the upgrade and the rollback
    # must rediscover the directory registered by this baseline's first install.
    $options = if ($Initial) { "/S /D=$programs" } else { "/S" }
    if (!$Initial) { Wait-ProgramRelease }
    Write-Host "Installing $ExpectedVersion in the $baseline upgrade check."
    $process = Start-Process -FilePath $Setup -ArgumentList $options -PassThru
    try {
        if (!$process.WaitForExit(120000)) {
            $process.Kill($true)
            throw "Setup for $ExpectedVersion did not finish in two minutes."
        }
        if ($process.ExitCode -ne 0) { throw "Setup for $ExpectedVersion exited with $($process.ExitCode)" }
    } finally { $process.Dispose() }
    Wait-ProgramRelease
    foreach ($name in 'kandinsky.exe','kandinsky-app.exe','kandinsky-capture.exe') {
        $file = Get-Item -LiteralPath (Join-Path $programs $name)
        if ($file.Length -le 0) { throw "Empty program after setup for $ExpectedVersion" }
    }
    $actual = @(& $cli --version)
    if ($LASTEXITCODE -ne 0 -or $actual.Count -ne 1 -or $actual[0] -cne "kandinsky $ExpectedVersion") {
        throw "The installed CLI did not report version $ExpectedVersion"
    }
}

function Test-KandinskyWorkspace {
    $today = & $cli --workspace $vault today
    if ($LASTEXITCODE -ne 0 -or ($today -join "`n") -cnotmatch 'Review the travel plan') {
        throw 'The installed CLI could not read the configured focus note.'
    }
}

function Assert-UnchangedFiles([object[]] $Files, [string] $Phase) {
    foreach ($saved in $Files) {
        if ((Get-FileHash -LiteralPath $saved.Path -Algorithm SHA256).Hash -ne $saved.Hash) {
            throw "File changed during $Phase ($([IO.Path]::GetFileName($saved.Path)))."
        }
    }
}

function New-SampleVault {
    # Give the old CLI real work to save. Keep the vault beside the program directory.
    foreach ($dir in '.kandinsky','notes','media') {
        New-Item -ItemType Directory -Path (Join-Path $vault $dir) -Force | Out-Null
    }
    $settings = @'
focus = "notes/Current plans.md"
log_dir = "journal/daily"
vim = true

[ui]
theme = "dark"
restore_layout = false
'@
    [IO.File]::WriteAllText((Join-Path $vault '.kandinsky/config.toml'), $settings)
    [IO.File]::WriteAllText((Join-Path $vault 'notes/Current plans.md'), "# Current plans`nReview the travel plan [[Packing]]`n")
    [IO.File]::WriteAllText((Join-Path $vault 'notes/Packing.md'), "# Packing`n- [ ] Pack the map`n![[map.svg]]`n")
    [IO.File]::WriteAllText((Join-Path $vault 'media/map.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1L4 5"/></svg>')
    [IO.File]::WriteAllText((Join-Path $vault 'Plans.base'), "views:`n  - type: table`n    name: Trips`n")
    Test-KandinskyWorkspace
    & $cli --workspace $vault capture 'Check the train times' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'The published CLI could not create a capture.' }
    $logs = @(Get-ChildItem -LiteralPath (Join-Path $vault 'journal/daily') -File -Filter '*.md' -Recurse)
    if ($logs.Count -ne 1 -or (Get-Content -LiteralPath $logs[0].FullName -Raw) -cnotmatch 'Check the train times') {
        throw 'The custom log folder did not receive the previous capture.'
    }
    foreach ($path in '.kandinsky/config.toml','notes/Current plans.md','notes/Packing.md','media/map.svg','Plans.base') {
        Get-FileHash -LiteralPath (Join-Path $vault $path) -Algorithm SHA256
    }
    Get-FileHash -LiteralPath $logs[0].FullName -Algorithm SHA256
}

# Exercise the installed desktop service in temporary folders. Supply only
# the destination normally saved by its interactive folder picker.
function Test-DesktopBackup([object[]] $Files) {
    $copies = (New-Item -ItemType Directory -Path (Join-Path $root 'Copies')).FullName
    $plans = (New-Item -ItemType Directory -Path (Join-Path $root 'backups')).FullName
    $restored = Join-Path $root 'Recovered'
    foreach ($folder in @($vault, $restored)) {
        $key = [guid]::NewGuid().ToString('N')
        $start = [Diagnostics.ProcessStartInfo]::new($desktop)
        $start.UseShellExecute = $false
        $start.ArgumentList.Add('--background')
        $start.ArgumentList.Add($folder)
        $start.Environment['KANDINSKY_VAULTS'] = Join-Path $root "vaults-$key.toml"
        $start.Environment['KANDINSKY_LOCAL_LOCK'] = '1'
        $start.Environment['KANDINSKY_LOCAL_KEY'] = $key
        $start.Environment['KANDINSKY_NO_NOTIFY'] = '1'
        $app = [Diagnostics.Process]::Start($start)
        try {
            $info = Join-Path $folder '.kandinsky/cache/server.json'
            $address = $null
            for ($n = 0; $n -lt 200; $n++) {
                if ($app.HasExited) { throw 'The installed desktop exited before opening the test vault.' }
                if (Test-Path -LiteralPath $info) {
                    $candidateInfo = Get-Content -Raw -LiteralPath $info | ConvertFrom-Json
                    if ($candidateInfo.pid -eq $app.Id) { $address = $candidateInfo; break }
                }
                Start-Sleep -Milliseconds 150
            }
            if (!$address -or $address.path -notmatch '^/v/[^/]+$') { throw 'Desktop vault did not start.' }
            $base = "http://127.0.0.1:$($address.port)$($address.path)/api"
            $headers = @{ Authorization = "Bearer $key"; 'x-kandinsky' = '1' }
            if ($folder -eq $vault) {
                $bytes = [Text.Encoding]::UTF8.GetBytes($address.root)
                $id = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
                $canonical = [IO.Path]::Combine([IO.Path]::GetDirectoryName($address.root), 'Copies')
                $plan = @{ folder = $canonical; daily = $false; automatic = @(); last = $null; failure = $null }
                [IO.File]::WriteAllText((Join-Path $plans "$id.json"), ($plan | ConvertTo-Json))
                $post = @{ Uri = "$base/backups"; Headers = $headers; Method = 'Post'; ContentType = 'application/json'; TimeoutSec = 30 }
                $saved = Invoke-RestMethod @post -Body '"run"'
                $check = Invoke-RestMethod @post -Body '"verify"'
                $zip = Join-Path $copies $saved.last.name
                if (!$check.last.digest -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $check.last.digest) {
                    throw 'The installed desktop could not verify its own backup.'
                }
                [IO.Compression.ZipFile]::ExtractToDirectory($zip, $restored)
                if (Test-Path -LiteralPath (Join-Path $restored '.kandinsky')) { throw 'Private vault state in archive.' }
                foreach ($file in $Files) {
                    $rel = [IO.Path]::GetRelativePath($vault, $file.Path)
                    if ($rel.StartsWith('.kandinsky')) { continue }
                    if ((Get-FileHash -LiteralPath (Join-Path $restored $rel) -Algorithm SHA256).Hash -ne $file.Hash) {
                        throw "Different bytes restored for $rel."
                    }
                }
            } else {
                $note = Invoke-RestMethod -Uri "$base/file?path=notes%2FCurrent%20plans.md" -Headers $headers -TimeoutSec 15
                if (!$note.text.Contains('[[Packing]]')) { throw 'The reopened copy lost a link.' }
                Write-Host 'Verified installed desktop backup, independent extraction and reopening with notes, attachment and base intact.'
            }
        } finally {
            # Only the background process started by this test, before rolling back its installer.
            if (!$app.HasExited) {
                $app.Kill($true)
                if (!$app.WaitForExit(15000)) { throw 'The test desktop did not exit.' }
            }
            $app.Dispose()
            Wait-ProgramRelease
        }
    }
}

foreach ($baseline in $baselines) {
    $programs = Join-Path $root "Programs-$baseline"
    $cli = Join-Path $programs 'kandinsky.exe'
    $desktop = Join-Path $programs 'kandinsky-app.exe'
    $vault = Join-Path $root "Sample vault $baseline"
    $name = "Kandinsky_${baseline}_x64-setup.exe"
    $previous = Join-Path $root $name
    $url = "https://github.com/antimajorana/Kandinsky/releases/download/v$baseline/$name"
    curl.exe --fail --location --silent --show-error --proto '=https' --proto-redir '=https' `
        --connect-timeout 15 --max-time 60 --retry 3 --retry-all-errors --retry-max-time 120 --output $previous $url
    if ($LASTEXITCODE -ne 0) { throw "Failed to download the $baseline installer." }
    $expectedHash = $releases[$baseline]
    Install-KandinskyPackage $previous $baseline $expectedHash -Initial
    $original = @(
        Get-FileHash -LiteralPath $desktop -Algorithm SHA256
        Get-FileHash -LiteralPath $cli -Algorithm SHA256
        Get-FileHash -LiteralPath (Join-Path $programs 'kandinsky-capture.exe') -Algorithm SHA256
    )
    $before = @(New-SampleVault)
    if ($before.Count -ne 6) { throw 'The sample vault is incomplete.' }

    Install-KandinskyPackage $candidate $version $candidateHash
    if ((Get-FileHash -LiteralPath $desktop -Algorithm SHA256).Hash -eq $original[0].Hash) {
        throw "The desktop executable was not upgraded from $baseline."
    }
    Test-KandinskyWorkspace
    Assert-UnchangedFiles $before "upgrade from $baseline"
    if ($baseline -eq $baselines[-1]) { Test-DesktopBackup $before }

    Install-KandinskyPackage $previous $baseline $expectedHash
    Assert-UnchangedFiles $original "rollback to $baseline"
    Test-KandinskyWorkspace
    Assert-UnchangedFiles $before "rollback to $baseline"
    Write-Host "Verified $baseline to $version and back with $($before.Count) existing vault files preserved."
}
# Exercise the exact candidate's removal on the final fixture. NSIS launches a
# temporary copy of its uninstaller, so wait for the programs themselves to go.
$backup = @(Get-ChildItem -LiteralPath (Join-Path $root 'Copies') -Filter '*.zip' -File | Get-FileHash -Algorithm SHA256)
if (!$backup.Count) { throw 'No verified vault archive to check after uninstall.' }
Install-KandinskyPackage $candidate $version $candidateHash
Wait-ProgramRelease
$uninstaller = Join-Path $programs 'uninstall.exe'
$remove = Start-Process -FilePath $uninstaller -ArgumentList '/S' -PassThru
try {
    if (!$remove.WaitForExit(60000) -or $remove.ExitCode -ne 0) { throw 'Silent uninstall failed.' }
} finally { $remove.Dispose() }
$timer = [Diagnostics.Stopwatch]::StartNew()
while (@($original.Path + @($uninstaller) | Where-Object { Test-Path -LiteralPath $_ }).Count) {
    if ($timer.Elapsed.TotalSeconds -ge 60) { throw 'Uninstall left programs behind.' }
    Start-Sleep -Milliseconds 250
}
Assert-UnchangedFiles ($before + $backup) 'uninstall'
Install-KandinskyPackage $candidate $version $candidateHash -Initial
Test-KandinskyWorkspace
Assert-UnchangedFiles ($before + $backup) 'clean reinstall'
Write-Host "Verified removal and clean reinstall of $version with the vault and backup preserved."
if ((Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash -ne $candidateHash) {
    throw 'The installer changed during validation.'
}
