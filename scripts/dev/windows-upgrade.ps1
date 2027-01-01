# NSIS also changes the current user's registry and shortcuts. Run only on a fresh Windows CI worker.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or
    [string]::IsNullOrWhiteSpace($env:RUNNER_TEMP)) {
    throw 'The upgrade check requires a disposable Windows Actions runner.'
}

$baseline = '1.1.0'
$expectedHash = '28978bf8c211c219c3d9a8e0242b32217169dbd1131c9837e82dc5b3131345c2'
$version = (Get-Content -Raw -LiteralPath 'ui/package.json' | ConvertFrom-Json).version
if ($version -notmatch '^[1-9]\d*\.\d+\.\d+(-beta\.\d+)?$' -or
    ($env:GITHUB_REF_TYPE -eq 'tag' -and $env:GITHUB_REF_NAME -cne "v$version")) {
    throw 'Expected a Kandinsky 1.0.0 or later build matching the release tag.'
}
$artifacts = @(Get-ChildItem -LiteralPath (Join-Path $env:RUNNER_TEMP 'candidate') -Recurse -File -Filter '*.exe')
if ($artifacts.Count -ne 1 -or $artifacts[0].Name -cne "Kandinsky_${version}_x64-setup.exe" -or $artifacts[0].Length -le 0) {
    throw "Expected exactly one x64 setup program for $version"
}
$candidate = $artifacts[0].FullName
$candidateHash = (Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash
$root = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ("upgrade-" + [guid]::NewGuid().ToString('N')))).FullName
$programs = Join-Path $root 'Programs'
$cli = Join-Path $programs 'kandinsky.exe'
$desktop = Join-Path $programs 'kandinsky-app.exe'
$vault = Join-Path $root 'Sample vault'

function Install-KandinskyPackage([string] $Setup, [string] $ExpectedVersion) {
    # NSIS takes an unquoted destination last. The upgrade must discover it on its own.
    $options = if ($ExpectedVersion -ceq $baseline) { "/S /D=$programs" } else { "/S" }
    $process = Start-Process -FilePath $Setup -ArgumentList $options -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "Setup for $ExpectedVersion exited with $($process.ExitCode)" }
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

$name = "Kandinsky_${baseline}_x64-setup.exe"
$previous = Join-Path $root $name
$url = "https://github.com/antimajorana/Kandinsky/releases/download/v$baseline/$name"
curl.exe --fail --location --silent --show-error --proto '=https' --proto-redir '=https' `
    --connect-timeout 20 --max-time 120 --retry 3 --retry-all-errors --retry-max-time 240 --output $previous $url
if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $previous -Algorithm SHA256).Hash -ne $expectedHash) {
    throw 'Failed to download and verify the previous stable release. No installer was run.'
}
Install-KandinskyPackage $previous $baseline
$originalApp = (Get-FileHash -LiteralPath $desktop -Algorithm SHA256).Hash

# Give the old CLI real work to save. Keep the vault beside the program directory as on a normal installation.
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
$before = @(
    foreach ($path in '.kandinsky/config.toml','notes/Current plans.md','notes/Packing.md','media/map.svg','Plans.base') {
        Get-FileHash -LiteralPath (Join-Path $vault $path) -Algorithm SHA256
    }
    Get-FileHash -LiteralPath $logs[0].FullName -Algorithm SHA256
)
if ($before.Count -ne 6) { throw 'The sample vault is incomplete.' }

Install-KandinskyPackage $candidate $version
if ((Get-FileHash -LiteralPath $desktop -Algorithm SHA256).Hash -eq $originalApp) {
    throw 'The desktop executable was not upgraded.'
}
Test-KandinskyWorkspace
foreach ($saved in $before) {
    if ((Get-FileHash -LiteralPath $saved.Path -Algorithm SHA256).Hash -ne $saved.Hash) {
        throw 'An existing file changed during the upgrade.'
    }
}
if ((Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash -ne $candidateHash) {
    throw 'The installer changed during validation.'
}
Write-Host "Verified upgrade from $baseline to $version with $($before.Count) existing vault files preserved."
