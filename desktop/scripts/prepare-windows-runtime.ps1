# Run on Windows x64 with CPython 3.12 x64 and pip available on PATH.
[CmdletBinding()]
param([string]$Python = 'python')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$Root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$Destination = Join-Path $Root 'desktop/vendor/literature-runtime'
$Version = '3.12.10'
$Url = "https://www.python.org/ftp/python/$Version/python-$Version-embed-amd64.zip"
# SHA256 of the official python.org archive, retrieved 2026-11-05.
$Sha256 = '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'
if ($env:OS -ne 'Windows_NT') { throw 'This packaging script requires Windows x64.' }
& $Python -c "import sys,struct; assert sys.version_info[:2] == (3,12) and struct.calcsize('P') == 8, 'Use CPython 3.12 x64'"
if ($LASTEXITCODE -ne 0) { throw 'Invalid build Python.' }
if (Test-Path $Destination) { Remove-Item -Recurse -Force $Destination }
New-Item -ItemType Directory -Force $Destination | Out-Null
$Archive = Join-Path ([IO.Path]::GetTempPath()) ("knowhow-python-" + [guid]::NewGuid().ToString() + '.zip')
try {
    Invoke-WebRequest -Uri $Url -OutFile $Archive
    if ((Get-FileHash -Algorithm SHA256 $Archive).Hash.ToLowerInvariant() -ne $Sha256) { throw 'Python archive SHA256 mismatch; aborting.' }
    Expand-Archive -Path $Archive -DestinationPath $Destination
} finally {
    if (Test-Path $Archive) { Remove-Item -Force $Archive }
}
$Site = Join-Path $Destination 'Lib/site-packages'
New-Item -ItemType Directory -Force $Site | Out-Null
# Install using build Python, never bootstrap pip or execute downloads in the embedded runtime.
# Wheel-only is intentional: unavailable Windows dependencies must fail the build.
& $Python -m pip install --disable-pip-version-check --only-binary=:all: --no-compile --target $Site -r (Join-Path $Root 'services/literature-agent/requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Windows wheel resolution failed. No complete native-engine installer was produced.' }
@"
python312.zip
.
Lib/site-packages
import site
"@ | Set-Content -Encoding ascii (Join-Path $Destination 'python312._pth')
$env:LITELLM_LOCAL_MODEL_COST_MAP = 'True'
& (Join-Path $Destination 'python.exe') -I -c "import sys; sys.path.insert(0, sys.argv[1]); import httpx, paperqa, lmi, aviary, pymupdf; from langgraph.graph import StateGraph; from biomni.model.retriever import ToolRetriever; from app import main; print('Native literature imports OK')" (Join-Path $Root 'services/literature-agent')
if ($LASTEXITCODE -ne 0) { throw 'Embedded Python import verification failed; do not distribute this runtime.' }
# Retain dependency versions and all wheel license/dist-info files for auditability.
& $Python -m pip list --path $Site --format=json | Set-Content -Encoding utf8 (Join-Path $Destination 'installed-packages.json')
if ($LASTEXITCODE -ne 0) { throw 'Could not record runtime dependencies.' }
@{ pythonVersion=$Version; source=$Url; sha256=$Sha256; architecture='amd64'; requirementsSha256=(Get-FileHash -Algorithm SHA256 (Join-Path $Root 'services/literature-agent/requirements.txt')).Hash.ToLowerInvariant() } | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $Destination 'runtime-manifest.json')
Write-Host "Verified runtime prepared at $Destination. Run the desktop tests before packaging."
