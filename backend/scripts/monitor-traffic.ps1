Add-Type -AssemblyName System.Net.Http

$client = [System.Net.Http.HttpClient]::new()
$client.Timeout = [TimeSpan]::FromSeconds(4)

$url = "http://127.0.0.1:8082/"
$batchSize = 40

Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "      DEPLOYGUARD LIVE TRAFFIC MONITOR" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "Target: $url"
Write-Host "Batch size: $batchSize"
Write-Host "Press Ctrl+C to stop"
Write-Host ""

try {
    while ($true) {
        $counts = @{
            v1 = 0
            v2 = 0
            v3 = 0
            unknown = 0
        }

        $errors = 0
        $tasks = @()

        for ($i = 0; $i -lt $batchSize; $i++) {
            $tasks += $client.GetAsync($url)
        }

        foreach ($task in $tasks) {
            $response = $null

            try {
                $response = $task.GetAwaiter().GetResult()

                if (-not $response.IsSuccessStatusCode) {
                    $errors++
                }

                $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()

                try {
                    $data = $body | ConvertFrom-Json -ErrorAction Stop
                    $version = [string]$data.version

                    if ($version -in @("v1", "v2", "v3")) {
                        $counts[$version]++
                    }
                    else {
                        $counts.unknown++
                    }
                }
                catch {
                    $counts.unknown++
                }
            }
            catch {
                $errors++
                $counts.unknown++
            }
            finally {
                if ($null -ne $response) {
                    $response.Dispose()
                }
            }
        }

        $v1 = [math]::Round(($counts.v1 / $batchSize) * 100, 1)
        $v2 = [math]::Round(($counts.v2 / $batchSize) * 100, 1)
        $v3 = [math]::Round(($counts.v3 / $batchSize) * 100, 1)
        $errorRate = [math]::Round(($errors / $batchSize) * 100, 1)

        $time = Get-Date -Format "HH:mm:ss"

        Write-Host "[$time] " -NoNewline
        Write-Host "v1: $v1%  " -ForegroundColor Cyan -NoNewline
        Write-Host "v2: $v2%  " -ForegroundColor Green -NoNewline
        Write-Host "v3: $v3%  " -ForegroundColor Yellow -NoNewline

        if ($errors -gt 0) {
            Write-Host "Errors: $errorRate%" -ForegroundColor Red
        }
        else {
            Write-Host "Errors: 0%" -ForegroundColor Green
        }

        if ($counts.unknown -gt 0) {
            Write-Host "Unknown responses: $($counts.unknown)" `
                -ForegroundColor DarkYellow
        }

        Start-Sleep -Seconds 1
    }
}
finally {
    $client.Dispose()
}