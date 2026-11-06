# Run on Windows x64 with CPython 3.12 x64, pip and Node available on PATH.
[CmdletBinding()]
param([string]$Python = 'python')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$Root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$Destination = Join-Path $Root 'desktop/vendor/literature-runtime'
$Service = Join-Path $Root 'services/literature-agent'
$Requirements = Join-Path $Service 'requirements.txt'
$Constraints = Join-Path $PSScriptRoot 'desktop-runtime-constraints.txt'
$Spec = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'windows-runtime-spec.json') | ConvertFrom-Json
if ($env:OS -ne 'Windows_NT') { throw 'This packaging script requires Windows x64.' }
& $Python -c "import sys,struct; assert sys.implementation.name == 'cpython' and sys.version_info[:2] == (3,12) and struct.calcsize('P') == 8, 'Use CPython 3.12 x64'"
if ($LASTEXITCODE -ne 0) { throw 'Invalid build Python.' }
# Build beside the destination. A failed download, install or test must leave
# the last verified runtime intact. The old runtime is removed only after swap.
New-Item -ItemType Directory -Force (Split-Path $Destination) | Out-Null
$Stage = $Destination + '.staging-' + [guid]::NewGuid().ToString()
$Backup = $Destination + '.backup-' + [guid]::NewGuid().ToString()
$Archive = Join-Path ([IO.Path]::GetTempPath()) ('knowhow-python-' + [guid]::NewGuid().ToString() + '.zip')
$Utf8 = New-Object System.Text.UTF8Encoding($false)
try {
    New-Item -ItemType Directory $Stage | Out-Null
    Invoke-WebRequest -Uri $Spec.source -OutFile $Archive
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $Archive).Hash.ToLowerInvariant() -ne $Spec.sha256) { throw 'Python archive SHA256 mismatch; aborting.' }
    Expand-Archive -LiteralPath $Archive -DestinationPath $Stage
    $Site = Join-Path $Stage 'Lib/site-packages'
    New-Item -ItemType Directory -Force $Site | Out-Null
    # Build Python installs wheels into staging; embedded Python never installs.
    & $Python -m pip install --disable-pip-version-check --only-binary=:all: --no-compile --target $Site -r $Requirements -c $Constraints
    if ($LASTEXITCODE -ne 0) { throw 'Windows wheel resolution failed. No complete native-engine installer was produced.' }
    @"
python312.zip
.
Lib/site-packages
import site
"@ | Set-Content -Encoding ascii -LiteralPath (Join-Path $Stage 'python312._pth')
    Copy-Item -LiteralPath $Constraints -Destination (Join-Path $Stage 'desktop-runtime-constraints.txt')
    # Same scrubbed environment and -I/-B/-u flags as the shipped application.
    # Checks the VC++ prerequisite, native modules and real stdio bridge.
    & node (Join-Path $PSScriptRoot 'verify-windows-runtime.mjs') $Stage $Service
    if ($LASTEXITCODE -ne 0) { throw 'Embedded runtime verification failed; do not distribute this runtime.' }
    # Preserve every wheel's license/dist-info files and record resolved versions.
    $Packages = & $Python -m pip list --path $Site --format=json
    if ($LASTEXITCODE -ne 0) { throw 'Could not record runtime dependencies.' }
    [IO.File]::WriteAllText((Join-Path $Stage 'installed-packages.json'), ($Packages -join "`n"), $Utf8)
    $Manifest = @{
        pythonVersion=$Spec.pythonVersion; source=$Spec.source; sha256=$Spec.sha256
        architecture=$Spec.architecture; systemPrerequisites=@($Spec.systemPrerequisites)
        requirementsSha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $Requirements).Hash.ToLowerInvariant()
        constraintsSha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $Constraints).Hash.ToLowerInvariant()
    } | ConvertTo-Json
    [IO.File]::WriteAllText((Join-Path $Stage 'runtime-manifest.json'), $Manifest, $Utf8)
    & node (Join-Path $PSScriptRoot 'validate-windows-runtime.cjs') $Stage $Requirements
    if ($LASTEXITCODE -ne 0) { throw 'Runtime manifest or packaged files failed validation.' }
    if (Test-Path -LiteralPath $Destination) { [IO.Directory]::Move($Destination, $Backup) }
    try { [IO.Directory]::Move($Stage, $Destination) }
    catch {
        if ((Test-Path -LiteralPath $Backup) -and !(Test-Path -LiteralPath $Destination)) {
            [IO.Directory]::Move($Backup, $Destination)
        }
        throw
    }
    if (Test-Path -LiteralPath $Backup) { Remove-Item -LiteralPath $Backup -Recurse -Force }
} finally {
    if (Test-Path -LiteralPath $Archive) { Remove-Item -LiteralPath $Archive -Force }
    if (Test-Path -LiteralPath $Stage) { Remove-Item -LiteralPath $Stage -Recurse -Force }
    # Do not remove a backup left behind by an interrupted or failed rollback.
}
Write-Host "Verified runtime prepared at $Destination. VC++ is a system prerequisite, not bundled. Run the desktop tests before packaging."
