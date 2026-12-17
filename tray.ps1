param(
    [switch]$OpenDashboard
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

try {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class TrayNativeHelper {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool DestroyIcon(IntPtr hIcon);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);
}
"@
} catch {}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir
$tokenFile = Join-Path $scriptDir ".session_token"

# Auto-detect OS UI language or regional locale (Hebrew vs English)
$isHebrew = ([System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -eq 'he') -or ([System.Globalization.CultureInfo]::CurrentCulture.TwoLetterISOLanguageName -eq 'he')
$ui = if ($isHebrew) {
    @{
        Starting     = "תמלול הרצאות: מופעל..."
        OpenDash     = "פתח לוח בקרה (סטטוס חי)"
        Settings     = "הגדרות (מפתח API, מודלים ותיקייה)"
        OpenFolder   = "פתח תיקיית מעקב"
        ExportPdf    = "ייצא תמלול ל-PDF..."
        CheckUpdates = "בדוק עדכונים"
        Restart      = "הפעל מחדש שירות"
        Exit         = "יציאה"
        Busy         = "תמלול ({0}%): {1}"
        Paused       = "תמלול מושהה ({0}%): {1}"
        Error        = "תמלול הרצאות: שגיאה (לחץ לפרטים)"
        Queued       = "תמלול הרצאות: {0} קבצים בתור"
        Idle         = "תמלול הרצאות: פעיל וממתין לקבצים"
        Connecting   = "תמלול הרצאות: מתחבר לשירות..."
        UpdateTitle  = "עדכונים"
        UpToDate     = "הגרסה שלך מעודכנת! (v{0} · {1})"
        UpdateAsk    = "נמצא עדכון חדש (v{0} · {1}):`n{2}`n`nלהתקין עכשיו? ה-.env וההיסטוריה שלך יישמרו."
        UpdateDone   = "העדכון הותקן בהצלחה ({0})! השירות יופעל מחדש כעת."
        UpdateFail   = "לא ניתן לבדוק עדכונים כרגע (ודא שהשירות פעיל ויש חיבור אינטרנט)."
    }
} else {
    @{
        Starting     = "Lecture Transcriber: Starting..."
        OpenDash     = "Open Dashboard (Live Status)"
        Settings     = "Settings (API Key, Models & Folder)"
        OpenFolder   = "Open Watch Folder"
        ExportPdf    = "Export Transcript to PDF..."
        CheckUpdates = "Check for Updates"
        Restart      = "Restart Service"
        Exit         = "Exit"
        Busy         = "Transcribing ({0}%): {1}"
        Paused       = "Paused ({0}%): {1}"
        Error        = "Lecture Transcriber: Error (click for details)"
        Queued       = "Lecture Transcriber: {0} file(s) queued"
        Idle         = "Lecture Transcriber: Active & waiting"
        Connecting   = "Lecture Transcriber: Connecting..."
        UpdateTitle  = "Updates"
        UpToDate     = "You are up to date! (v{0} · {1})"
        UpdateAsk    = "Update available (v{0} · {1}):`n{2}`n`nInstall now? Your .env and usage history will be preserved."
        UpdateDone   = "Updated to {0}! Restarting service now."
        UpdateFail   = "Could not check for updates right now (verify service is running and internet is available)."
    }
}

function Get-SessionHeaders {
    if (Test-Path $tokenFile) {
        $tok = (Get-Content -Raw -Encoding UTF8 $tokenFile).Trim()
        if ($tok) { return @{ "X-LT-Token" = $tok } }
    }
    return @{}
}

$port = 4789
$watchDir = Join-Path $scriptDir "inbox"
$envFile = Join-Path $scriptDir ".env"
if (Test-Path $envFile) {
    foreach ($line in (Get-Content -Encoding UTF8 $envFile)) {
        if ($line -match '^\s*DASHBOARD_PORT\s*=\s*(\d+)') {
            $parsedPort = [int]$Matches[1]
            if ($parsedPort -ge 1024 -and $parsedPort -le 65535) { $port = $parsedPort }
        } elseif ($line -match '^\s*WATCH_DIR\s*=\s*(.+)$') {
            $val = $Matches[1].Trim()
            if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
                if ($val.Length -ge 2) { $val = $val.Substring(1, $val.Length - 2) }
            }
            $watchDir = $val
        }
    }
}

$dashboardUrl = "http://127.0.0.1:$port"
$statusUrl = "$dashboardUrl/api/status"

function Resolve-AppBrowser {
    $candidates = @(
        "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        (Join-Path $env:LOCALAPPDATA "Microsoft\Edge\Application\msedge.exe"),
        "C:\Program Files\Google\Chrome\Application\chrome.exe",
        "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        (Join-Path $env:LOCALAPPDATA "Google\Chrome\Application\chrome.exe"),
        "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
        (Join-Path $env:LOCALAPPDATA "BraveSoftware\Brave-Browser\Application\brave.exe")
    )
    foreach ($p in $candidates) {
        if ($p -and (Test-Path -LiteralPath $p)) { return $p }
    }
    return $null
}

function Open-DashboardApp {
    # Focus existing standalone app window if already open
    try {
        $existing = Get-Process -Name msedge, chrome, brave -ErrorAction SilentlyContinue | Where-Object {
            $_.MainWindowHandle -ne [IntPtr]::Zero -and (
                $_.MainWindowTitle -like "*Lecture Transcriber*" -or
                $_.MainWindowTitle -like "*תמלול הרצאות*"
            )
        } | Select-Object -First 1
        if ($existing) {
            if ([TrayNativeHelper]::IsIconic($existing.MainWindowHandle)) {
                [TrayNativeHelper]::ShowWindow($existing.MainWindowHandle, 9) | Out-Null
            }
            [TrayNativeHelper]::SetForegroundWindow($existing.MainWindowHandle) | Out-Null
            return
        }
    } catch {}

    $browser = Resolve-AppBrowser
    if ($browser) {
        try {
            $profileDir = Join-Path $env:LOCALAPPDATA "LectureTranscriber\AppProfile"
            if (-not (Test-Path -LiteralPath $profileDir)) {
                New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
            }
            $firstRunSentinel = Join-Path $profileDir "First Run"
            if (-not (Test-Path -LiteralPath $firstRunSentinel)) {
                New-Item -ItemType File -Path $firstRunSentinel -Force | Out-Null
            }
            $argString = "--app=`"$dashboardUrl`" --window-size=1100,780 --no-first-run --no-default-browser-check --user-data-dir=`"$profileDir`""
            Start-Process -FilePath $browser -ArgumentList $argString
            return
        } catch {}
    }
    Start-Process $dashboardUrl
}

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\LectureTranscriberTrayMutex", [ref]$createdNew)
if (-not $createdNew) {
    if ($OpenDashboard) {
        Open-DashboardApp
    }
    exit 0
}

$script:trayHIcon = [IntPtr]::Zero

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
    $script:trayHIcon = $bmp.GetHicon()
    $icon = [System.Drawing.Icon]::FromHandle($script:trayHIcon)
    $bmp.Dispose()
    return $icon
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
        $null = Invoke-RestMethod -Uri "$dashboardUrl/api/shutdown" -Method Post -Headers (Get-SessionHeaders) -TimeoutSec 2 -ErrorAction SilentlyContinue
    } catch {}
    if ($script:nodeProc -and -not $script:nodeProc.HasExited) {
        try { $script:nodeProc.Kill() } catch {}
    }
    $script:nodeProc = $null
}

Start-WatcherProcess

if ($OpenDashboard) {
    for ($i = 0; $i -lt 20; $i++) {
        try {
            $null = Invoke-RestMethod -Uri $statusUrl -TimeoutSec 1 -ErrorAction Stop
            Open-DashboardApp
            break
        } catch {
            Start-Sleep -Milliseconds 300
        }
    }
}

$notifyIcon = New-Object System.Windows.Forms.NotifyIcon
$notifyIcon.Icon = New-TrayIcon
$notifyIcon.Text = $ui.Starting
$notifyIcon.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$itemOpen = New-Object System.Windows.Forms.ToolStripMenuItem($ui.OpenDash)
$itemOpen.Font = New-Object System.Drawing.Font($itemOpen.Font, [System.Drawing.FontStyle]::Bold)
$itemOpen.Add_Click({ Open-DashboardApp })

$itemSettings = New-Object System.Windows.Forms.ToolStripMenuItem($ui.Settings)
$itemSettings.Add_Click({
    $vbs = Join-Path $scriptDir 'settings.vbs'
    Start-Process -FilePath "wscript.exe" -ArgumentList "`"$vbs`""
})

$itemFolder = New-Object System.Windows.Forms.ToolStripMenuItem($ui.OpenFolder)
$itemFolder.Add_Click({
    if ($watchDir -and (Test-Path -LiteralPath $watchDir)) {
        Start-Process -FilePath "explorer.exe" -ArgumentList "`"$watchDir`""
    }
})

$itemExportPdf = New-Object System.Windows.Forms.ToolStripMenuItem($ui.ExportPdf)
$itemExportPdf.Add_Click({
    $vbs = Join-Path $scriptDir 'export_pdf.vbs'
    Start-Process -FilePath "wscript.exe" -ArgumentList "`"$vbs`""
})

$itemUpdates = New-Object System.Windows.Forms.ToolStripMenuItem($ui.CheckUpdates)
$itemUpdates.Add_Click({
    try {
        $res = Invoke-RestMethod -Uri "$dashboardUrl/api/update/check" -TimeoutSec 10 -ErrorAction Stop
        if (-not $res.configured) {
            [System.Windows.Forms.MessageBox]::Show($res.message, $ui.UpdateTitle, "OK", "Information") | Out-Null
        } elseif (-not $res.hasUpdate) {
            $msg = [string]::Format($ui.UpToDate, $res.remoteVersion, $res.remoteCommit)
            [System.Windows.Forms.MessageBox]::Show($msg, $ui.UpdateTitle, "OK", "Information") | Out-Null
        } else {
            $ask = [string]::Format($ui.UpdateAsk, $res.remoteVersion, $res.remoteCommit, $res.commitMessage)
            $choice = [System.Windows.Forms.MessageBox]::Show($ask, $ui.UpdateTitle, "YesNo", "Question")
            if ($choice -eq [System.Windows.Forms.DialogResult]::Yes) {
                $up = Invoke-RestMethod -Uri "$dashboardUrl/api/update/apply" -Method Post -Headers (Get-SessionHeaders) -TimeoutSec 60 -ErrorAction Stop
                $doneMsg = [string]::Format($ui.UpdateDone, $up.commit)
                [System.Windows.Forms.MessageBox]::Show($doneMsg, $ui.UpdateTitle, "OK", "Information") | Out-Null
                $script:restarting = $true
                Stop-WatcherProcess
                Start-Sleep -Milliseconds 500
                Start-WatcherProcess
                $script:restarting = $false
            }
        }
    } catch {
        [System.Windows.Forms.MessageBox]::Show($ui.UpdateFail, $ui.UpdateTitle, "OK", "Warning") | Out-Null
    }
})

$itemRestart = New-Object System.Windows.Forms.ToolStripMenuItem($ui.Restart)
$itemRestart.Add_Click({
    $script:restarting = $true
    Stop-WatcherProcess
    Start-Sleep -Milliseconds 500
    Start-WatcherProcess
    $script:restarting = $false
})

$itemExit = New-Object System.Windows.Forms.ToolStripMenuItem($ui.Exit)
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
$null = $menu.Items.Add($itemExportPdf)
$null = $menu.Items.Add($itemUpdates)
$null = $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$null = $menu.Items.Add($itemRestart)
$null = $menu.Items.Add($itemExit)

$notifyIcon.ContextMenuStrip = $menu

$notifyIcon.Add_MouseClick({
    param($sender, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
        Open-DashboardApp
    }
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 3000
$timer.Add_Tick({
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
            $tip = [string]::Format($ui.Busy, $pct, $s.currentFile)
        } elseif ($s.state -eq "paused") {
            $pct = [math]::Round([double]$s.percent)
            $tip = [string]::Format($ui.Paused, $pct, $s.currentFile)
        } elseif ($s.state -eq "error") {
            $tip = $ui.Error
        } else {
            $qLen = if ($s.queue) { $s.queue.Count } else { 0 }
            $tip = if ($qLen -gt 0) { [string]::Format($ui.Queued, $qLen) } else { $ui.Idle }
        }
        if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 60) + "..." }
        $notifyIcon.Text = $tip
    } catch {
        $notifyIcon.Text = $ui.Connecting
    }
})
$timer.Start()

[System.Windows.Forms.Application]::Run()
if ($script:trayHIcon -ne [IntPtr]::Zero) {
    try { [TrayNativeHelper]::DestroyIcon($script:trayHIcon) | Out-Null } catch {}
}
$mutex.ReleaseMutex()
$mutex.Dispose()
