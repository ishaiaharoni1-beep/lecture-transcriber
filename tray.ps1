param(
    [switch]$OpenDashboard
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

$port = 4789
$watchDir = Join-Path $scriptDir "inbox"
$envFile = Join-Path $scriptDir ".env"
if (Test-Path $envFile) {
    foreach ($line in (Get-Content -Encoding UTF8 $envFile)) {
        if ($line -match '^\s*DASHBOARD_PORT\s*=\s*(\d+)') {
            $port = [int]$Matches[1]
        } elseif ($line -match '^\s*WATCH_DIR\s*=\s*(.+)$') {
            $watchDir = $Matches[1].Trim()
        }
    }
}

$dashboardUrl = "http://127.0.0.1:$port"
$statusUrl = "$dashboardUrl/api/status"

# Prevent duplicate tray instances; if already running, just open the dashboard
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\LectureTranscriberTrayMutex", [ref]$createdNew)
if (-not $createdNew) {
    if ($OpenDashboard) {
        Start-Process $dashboardUrl
    }
    exit 0
}

function New-TrayIcon {
    $bmp = New-Object System.Drawing.Bitmap(32, 32)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)

    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 56, 139, 253))
    $g.FillEllipse($bgBrush, 1, 1, 30, 30)

    $barBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
    $g.FillRectangle($barBrush, 8, 13, 3, 6)
    $g.FillRectangle($barBrush, 13, 8, 3, 16)
    $g.FillRectangle($barBrush, 18, 11, 3, 10)
    $g.FillRectangle($barBrush, 23, 14, 3, 4)

    $g.Dispose()
    $bgBrush.Dispose()
    $barBrush.Dispose()
    return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}

function Resolve-NodeExe {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) { return $cmd.Source }
    if (Test-Path 'C:\Program Files\nodejs\node.exe') { return 'C:\Program Files\nodejs\node.exe' }
    return 'node'
}

$script:nodeProc = $null
$script:restarting = $false

function Start-WatcherProcess {
    try {
        $null = Invoke-RestMethod -Uri $statusUrl -TimeoutSec 1 -ErrorAction Stop
        return
    } catch {}

    try {
        $nodeExe = Resolve-NodeExe
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $nodeExe
        $psi.Arguments = "`"$(Join-Path $scriptDir 'main.js')`""
        $psi.WorkingDirectory = $scriptDir
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true
        $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden

        $script:nodeProc = [System.Diagnostics.Process]::Start($psi)
    } catch {
        "[$(Get-Date -Format o)] Failed to start node main.js: $_" | Out-File -FilePath (Join-Path $scriptDir 'tray.log') -Append -Encoding UTF8
    }
}

function Stop-WatcherProcess {
    try {
        $null = Invoke-RestMethod -Uri "$dashboardUrl/api/shutdown" -Method Post -TimeoutSec 2 -ErrorAction SilentlyContinue
    } catch {}
    if ($script:nodeProc -and -not $script:nodeProc.HasExited) {
        try { $script:nodeProc.Kill() } catch {}
    }
    $script:nodeProc = $null
}

Start-WatcherProcess

# Wait briefly for dashboard server before opening browser (only if -OpenDashboard was passed)
if ($OpenDashboard) {
    for ($i = 0; $i -lt 20; $i++) {
        try {
            $null = Invoke-RestMethod -Uri $statusUrl -TimeoutSec 1 -ErrorAction Stop
            Start-Process $dashboardUrl
            break
        } catch {
            Start-Sleep -Milliseconds 300
        }
    }
}

$notifyIcon = New-Object System.Windows.Forms.NotifyIcon
$notifyIcon.Icon = New-TrayIcon
$notifyIcon.Text = "תמלול הרצאות: מופעל..."
$notifyIcon.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$itemOpen = New-Object System.Windows.Forms.ToolStripMenuItem("פתח לוח בקרה (סטטוס חי)")
$itemOpen.Font = New-Object System.Drawing.Font($itemOpen.Font, [System.Drawing.FontStyle]::Bold)
$itemOpen.Add_Click({ Start-Process $dashboardUrl })

$itemSettings = New-Object System.Windows.Forms.ToolStripMenuItem("הגדרות (מפתח API ותיקייה)")
$itemSettings.Add_Click({
    Start-Process wscript.exe "`"$(Join-Path $scriptDir 'הגדרות.vbs')`""
})

$itemFolder = New-Object System.Windows.Forms.ToolStripMenuItem("פתח תיקיית תמלול")
$itemFolder.Add_Click({
    if (Test-Path $watchDir) {
        Start-Process explorer.exe "`"$watchDir`""
    }
})

$itemRestart = New-Object System.Windows.Forms.ToolStripMenuItem("הפעל מחדש שירות")
$itemRestart.Add_Click({
    $script:restarting = $true
    Stop-WatcherProcess
    Start-Sleep -Milliseconds 500
    Start-WatcherProcess
    $script:restarting = $false
})

$itemExit = New-Object System.Windows.Forms.ToolStripMenuItem("יציאה")
$itemExit.Add_Click({
    $timer.Stop()
    Stop-WatcherProcess
    $notifyIcon.Visible = $false
    $notifyIcon.Dispose()
    [System.Windows.Forms.Application]::Exit()
})

$null = $menu.Items.Add($itemOpen)
$null = $menu.Items.Add($itemSettings)
$null = $menu.Items.Add($itemFolder)
$null = $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$null = $menu.Items.Add($itemRestart)
$null = $menu.Items.Add($itemExit)

$notifyIcon.ContextMenuStrip = $menu

$notifyIcon.Add_MouseClick({
    param($sender, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
        Start-Process $dashboardUrl
    }
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 3000
$timer.Add_Tick({
    # If node main.js exited cleanly on idle auto-shutdown, exit tray too (0 CPU / 0 RAM)
    if (-not $script:restarting -and $script:nodeProc -and $script:nodeProc.HasExited) {
        $timer.Stop()
        $notifyIcon.Visible = $false
        $notifyIcon.Dispose()
        [System.Windows.Forms.Application]::Exit()
        return
    }

    try {
        $s = Invoke-RestMethod -Uri $statusUrl -TimeoutSec 2 -ErrorAction Stop
        if ($s.watchDir) { $watchDir = $s.watchDir }
        if ($s.state -eq "processing") {
            $pct = [math]::Round([double]$s.percent)
            $tip = "תמלול ($pct%): $($s.currentFile)"
        } elseif ($s.state -eq "error") {
            $tip = "תמלול הרצאות: שגיאה (לחץ לפרטים)"
        } else {
            $qLen = if ($s.queue) { $s.queue.Count } else { 0 }
            $tip = if ($qLen -gt 0) { "תמלול הרצאות: $qLen קבצים בתור" } else { "תמלול הרצאות: פעיל וממתין לקבצים" }
        }
        if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 60) + "..." }
        $notifyIcon.Text = $tip
    } catch {
        $notifyIcon.Text = "תמלול הרצאות: מתחבר לשירות..."
    }
})
$timer.Start()

[System.Windows.Forms.Application]::Run()
$mutex.ReleaseMutex()
$mutex.Dispose()
