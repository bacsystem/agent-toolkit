# Instala tanto agentes como skills de este repositorio:
# - Claude Code: %USERPROFILE%\.claude\agents y %USERPROFILE%\.claude\skills\
# - Gemini / Antigravity: %USERPROFILE%\.gemini\config\agents y %USERPROFILE%\.gemini\skills\
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\instalar.ps1 [-Target all|claude|gemini]
param(
    [ValidateSet('all', 'claude', 'gemini')]
    [string]$Target = 'all',
    [switch]$Help
)
$ErrorActionPreference = 'Stop'

# Una opción desconocida no da error en PowerShell: queda en $args.
$uso = 'Uso: scripts\instalar.ps1 [-Target all|claude|gemini]'
if ($Help -or $args -contains '--help') { Write-Output $uso; exit 0 }
if ($args.Count -gt 0) { [Console]::Error.WriteLine($uso); exit 2 }

Write-Output '=== Instalando agentes ==='
& (Join-Path $PSScriptRoot 'instalar-agentes.ps1') -Target $Target

Write-Output ''
Write-Output '=== Instalando skills ==='
& (Join-Path $PSScriptRoot 'instalar-skills.ps1') -Target $Target

Write-Output ''
Write-Output '¡Instalación completada exitosamente!'
