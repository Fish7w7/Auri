[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9-]{0,39}$')]
    [string]$BuildId
)

$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
if ($env:VSCMD_ARG_TGT_ARCH -ne 'x86') {
    throw 'Use um Developer PowerShell já configurado para MSVC x86 e Windows SDK.'
}
$compiler = (Get-Command cl.exe -CommandType Application -ErrorAction Stop).Source
$resourceCompiler = (Get-Command rc.exe -CommandType Application -ErrorAction Stop).Source
$inspect = (Get-Command dumpbin.exe -CommandType Application -ErrorAction Stop).Source
foreach ($file in 'icon.ico', 'auri-icon.png') {
    if (!(Test-Path -LiteralPath (Join-Path $project "build/assets/$file") -PathType Leaf)) {
        throw "Recurso oficial ausente: build/assets/$file."
    }
}

$artifacts = Get-Item -LiteralPath (Join-Path $project 'artifacts')
if (($artifacts.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw 'artifacts precisa ser um diretório real do projeto.'
}
$output = Join-Path $artifacts.FullName "installer-native-$BuildId"
if (Test-Path -LiteralPath $output) { throw "Diretório anterior preservado: $output" }
New-Item -ItemType Directory -Path $output | Out-Null
$temporary = (New-Item -ItemType Directory -Path (Join-Path $output 'temp')).FullName
$plugin = (New-Item -ItemType Directory -Path (Join-Path $output 'x86-unicode')).FullName
$assets = Join-Path $project 'build/assets'

function Invoke-Tool($Executable, $Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Executable retornou $LASTEXITCODE." }
}

$previousTemp = $env:TEMP
$previousTmp = $env:TMP
Push-Location -LiteralPath $output
try {
    $env:TEMP = $temporary
    $env:TMP = $temporary
    Invoke-Tool $resourceCompiler @('/nologo', '/I', $PSScriptRoot, '/I', $assets, '/fo', 'installer.res',
        (Join-Path $PSScriptRoot 'installer.rc'))
    $flags = @('/nologo', '/std:c++17', '/utf-8', '/MT', '/O2', '/W4', '/EHsc', '/DUNICODE', '/D_UNICODE',
        '/DNOMINMAX', '/DWINVER=0x0A00', '/D_WIN32_WINNT=0x0A00', (Join-Path $PSScriptRoot 'wizard.cpp'))
    $libraries = @('installer.res', 'user32.lib', 'gdi32.lib', 'ole32.lib', 'uuid.lib', 'comctl32.lib',
        'dwmapi.lib', 'windowscodecs.lib', 'msimg32.lib', '/link', '/MACHINE:X86', '/DYNAMICBASE', '/NXCOMPAT', '/MANIFEST:NO')
    $dll = Join-Path $plugin 'AuriInstallerUI.dll'
    Invoke-Tool $compiler ($flags + @('/LD', (Join-Path $PSScriptRoot 'plugin.cpp'), "/Fe:$dll") +
        $libraries + @("/DEF:$(Join-Path $PSScriptRoot 'plugin.def')"))
    Invoke-Tool $compiler ($flags + @((Join-Path $PSScriptRoot 'preview.cpp'), '/Fe:AuriInstallerPreview.exe') +
        $libraries + @('/SUBSYSTEM:WINDOWS'))
    Invoke-Tool $compiler @('/nologo', '/std:c++17', '/EHsc', '/MT', (Join-Path $PSScriptRoot 'flow.test.cpp'),
        '/Fe:flow-test.exe', '/link', '/MACHINE:X86')
    $inspection = & $inspect /headers /exports /dependents $dll
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao inspecionar o plugin.' }
    $inspection | Set-Content -LiteralPath (Join-Path $output 'plugin-inspection.txt') -Encoding UTF8
    Get-FileHash -Algorithm SHA256 -LiteralPath $dll,(Join-Path $output 'AuriInstallerPreview.exe')
} finally {
    Pop-Location
    $env:TEMP = $previousTemp
    $env:TMP = $previousTmp
}
