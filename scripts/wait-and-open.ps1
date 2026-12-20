param([int]$Port = 4200)
# Waits for a localhost port to answer, then opens the browser. Set NWT_NO_BROWSER=1 to suppress.
$deadline = (Get-Date).AddSeconds(180)
while ((Get-Date) -lt $deadline) {
    try {
        $r = Invoke-WebRequest -UseBasicParsing "http://localhost:$Port/" -TimeoutSec 3 -ErrorAction Stop
        if ($r.StatusCode -eq 200) {
            if (-not $env:NWT_NO_BROWSER) { Start-Process "http://localhost:$Port/" }
            exit 0
        }
    } catch { }
    Start-Sleep -Seconds 2
}
exit 1