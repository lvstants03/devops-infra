# Khởi chạy Windows Host CI/CD Runner dưới nền (Port 4002)
$ScriptPath = "D:\Didicrew\devops-portal\runner\cicd_runner.py"
$OutLog = "D:\Didicrew\devops-portal\runner\runner-out.log"
$ErrLog = "D:\Didicrew\devops-portal\runner\runner-err.log"

$existing = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*cicd_runner.py*" }
if ($existing) {
    Write-Host "[INFO] CI/CD Runner is already running (PID: $($existing.ProcessId))" -ForegroundColor Yellow
} else {
    Start-Process -FilePath "python" -ArgumentList "`"$ScriptPath`"" -WindowStyle Hidden -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
    Start-Sleep -Seconds 2
    Write-Host "[OK] Started Didicrew Host CI/CD Runner on http://127.0.0.1:4002" -ForegroundColor Green
}
