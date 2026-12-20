# Net Worth Tracker — first-run secret setup
# Creates application-local.properties (gitignored, never committed) in the
# project root AND backend\ — the backend imports it from whichever
# working directory it was started in.
#
# Usage:  .\setup.ps1        (from the project root)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

$existing = Join-Path $root 'application-local.properties'
if (Test-Path $existing) {
    $answer = Read-Host 'application-local.properties already exists. Overwrite? (y/N)'
    if ($answer -notmatch '^[Yy]') {
        Write-Host 'Kept the existing file. Nothing changed.'
        exit 0
    }
}

Write-Host ''
Write-Host 'Enter your local secrets (press Enter to accept the [default]).'
Write-Host 'Everything is written to gitignored files only.'
Write-Host ''

$dbUser = Read-Host 'Database username [postgres]'
if (-not $dbUser) { $dbUser = 'postgres' }

$dbPass = Read-Host 'Database password'

$plaidId = Read-Host 'Plaid Client ID (from dashboard.plaid.com — Enter to skip)'
$plaidSecret = Read-Host 'Plaid Secret (sandbox or production — Enter to skip)'

$jwt = Read-Host 'JWT secret (Enter = auto-generate a strong random one)'
if (-not $jwt) {
    $jwtBytes = [byte[]]::new(48)
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($jwtBytes)
    $jwt = [BitConverter]::ToString($jwtBytes) -replace '-', ''
    Write-Host 'Generated a strong random JWT secret (96 hex chars).'
}

$lines = @(
    '# LOCAL SECRETS — gitignored, NEVER commit this file.'
    ('# Created by setup.ps1 on ' + (Get-Date -Format 'yyyy-MM-dd HH:mm') + '.')
    '# Loaded automatically via spring.config.import in application.properties.'
    'spring.datasource.username=' + $dbUser
    'spring.datasource.password=' + $dbPass
    'plaid.client-id=' + $plaidId
    'plaid.client-secret=' + $plaidSecret
    '# Session-signing secret (32+ chars; auto-generated above if left blank):'
    'app.jwt.secret=' + $jwt
)
$content = [string]::Join("`n", $lines) + "`n"

$targets = @($root, (Join-Path $root 'backend'))
foreach ($dir in $targets) {
    [System.IO.File]::WriteAllText((Join-Path $dir 'application-local.properties'), $content)
}

Write-Host ''
Write-Host 'Wrote application-local.properties to:'
foreach ($dir in $targets) { Write-Host ('  ' + $dir) }

if (-not $plaidId) {
    Write-Host ''
    Write-Host 'Note: Plaid keys were left blank — the app runs without them'
    Write-Host '(manual accounts and imports still work). Add them later by'
    Write-Host 're-running this script or editing the file.'
}

Write-Host ''
Write-Host 'Next steps:'
Write-Host '  1. PostgreSQL running, database exists:  CREATE DATABASE networth;'
Write-Host '  2. Start the backend  (backend\mvnw.cmd spring-boot:run)'
Write-Host '  3. Start the frontend (frontend\ng serve)  ->  http://localhost:4200'