param(
    [switch]$OpenDashboard
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

try {
    Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class TrayNativeHelper {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool DestroyIcon(IntPtr hIcon);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [ComImport]
    [Guid("EA1AFB91-9E28-4B86-90E9-9E9F8A5EEFAF")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ITaskbarList3 {
        [PreserveSig] void HrInit();
        [PreserveSig] void AddTab(IntPtr hwnd);
        [PreserveSig] void DeleteTab(IntPtr hwnd);
        [PreserveSig] void ActivateTab(IntPtr hwnd);
        [PreserveSig] void SetActiveAlt(IntPtr hwnd);
        [PreserveSig] void MarkFullscreenWindow(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool fFullscreen);
        [PreserveSig] void SetProgressValue(IntPtr hwnd, ulong ullCompleted, ulong ullTotal);
        [PreserveSig] void SetProgressState(IntPtr hwnd, int tbpFlags);
        [PreserveSig] void RegisterTab(IntPtr hwndTab, IntPtr hwndMDI);
        [PreserveSig] void UnregisterTab(IntPtr hwndTab);
        [PreserveSig] void SetTabOrder(IntPtr hwndTab, IntPtr hwndInsertBefore);
        [PreserveSig] void SetTabActive(IntPtr hwndTab, IntPtr hwndMDI, uint dwReserved);
        [PreserveSig] void ThumbBarAddButtons(IntPtr hwnd, uint cButtons, IntPtr pButtons);
        [PreserveSig] void ThumbBarUpdateButtons(IntPtr hwnd, uint cButtons, IntPtr pButtons);
        [PreserveSig] void ThumbBarSetImageList(IntPtr hwnd, IntPtr himl);
        [PreserveSig] void SetOverlayIcon(IntPtr hwnd, IntPtr hIcon, [MarshalAs(UnmanagedType.LPWStr)] string pszDescription);
    }

    [ComImport]
    [Guid("56FDF344-FD6D-11d0-958A-006097C9A090")]
    [ClassInterface(ClassInterfaceType.None)]
    private class TaskbarListClass { }

    private static ITaskbarList3 _taskbar;

    private static ITaskbarList3 GetTaskbar() {
        if (_taskbar == null) {
            _taskbar = (ITaskbarList3)new TaskbarListClass();
            _taskbar.HrInit();
        }
        return _taskbar;
    }

    public static void SetTaskbarOverlay(IntPtr hWnd, IntPtr hOverlayIcon, string description) {
        if (hWnd == IntPtr.Zero) return;
        try {
            ITaskbarList3 tb = GetTaskbar();
            tb.SetProgressState(hWnd, 0); // Always clear native bar (avoids awkward vertical bar)
            tb.SetOverlayIcon(hWnd, hOverlayIcon, description);
        } catch {}
    }

    public static IntPtr FindDashboardWindow() {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
            if (!IsWindowVisible(hWnd)) return true;
            StringBuilder cls = new StringBuilder(64);
            GetClassName(hWnd, cls, cls.Capacity);
            string className = cls.ToString();
            if (!className.StartsWith("Chrome_WidgetWin_", StringComparison.OrdinalIgnoreCase)) return true;

            StringBuilder sb = new StringBuilder(512);
            int len = GetWindowText(hWnd, sb, sb.Capacity);
            if (len <= 0) return true;
            string title = sb.ToString();
            if (title.IndexOf("Lecture Transcriber", StringComparison.OrdinalIgnoreCase) >= 0 ||
                title.IndexOf("\u05ea\u05de\u05dc\u05d5\u05dc \u05d4\u05e8\u05e6\u05d0\u05d5\u05ea", StringComparison.OrdinalIgnoreCase) >= 0) {
                found = hWnd;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static bool FocusDashboardWindow() {
        IntPtr hWnd = FindDashboardWindow();
        if (hWnd == IntPtr.Zero) return false;

        if (IsIconic(hWnd)) {
            ShowWindow(hWnd, 9); // SW_RESTORE
        } else {
            ShowWindow(hWnd, 5); // SW_SHOW
        }

        uint curThread = GetCurrentThreadId();
        IntPtr fg = GetForegroundWindow();
        uint dummy;
        uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
        uint targetThread = GetWindowThreadProcessId(hWnd, out dummy);

        bool attachedFg = false;
        bool attachedTarget = false;
        try {
            if (fgThread != 0 && fgThread != curThread) {
                attachedFg = AttachThreadInput(curThread, fgThread, true);
            }
            if (targetThread != 0 && targetThread != curThread && targetThread != fgThread) {
                attachedTarget = AttachThreadInput(curThread, targetThread, true);
            }
            BringWindowToTop(hWnd);
            SetForegroundWindow(hWnd);
        } finally {
            if (attachedTarget) AttachThreadInput(curThread, targetThread, false);
            if (attachedFg) AttachThreadInput(curThread, fgThread, false);
        }
        return true;
    }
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
    # Focus existing standalone app window if already open (reliable Win32 EnumWindows check)
    try {
        if ([TrayNativeHelper]::FocusDashboardWindow()) {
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
$script:lastTrayIconKey = ""
$script:winBigHIcon = [IntPtr]::Zero
$script:winSmallHIcon = [IntPtr]::Zero
$script:lastWinIconKey = ""

function New-ProgressIcon([int]$size = 32, [string]$state = "idle", [double]$percent = 0) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $sc = [float]($size / 32.0)
    $isActive = ($state -eq "processing") -or ($state -eq "paused")
    if ($isActive) {
        $clamped = [math]::Max(2.0, [math]::Min(100.0, $percent))
        $penW = [float](3.2 * $sc)
        $pad = [float](2.2 * $sc)
        $ringD = [float]($size - 2.0 * $pad)

        # Outer progress ring track
        $trackPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(120, 161, 161, 170), $penW)
        $g.DrawEllipse($trackPen, $pad, $pad, $ringD, $ringD)
        $trackPen.Dispose()

        # Active progress arc (green while transcribing, amber while paused)
        $arcColor = if ($state -eq "paused") {
            [System.Drawing.Color]::FromArgb(255, 245, 158, 11)
        } else {
            [System.Drawing.Color]::FromArgb(255, 34, 197, 94)
        }
        $arcPen = New-Object System.Drawing.Pen($arcColor, $penW)
        $arcPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
        $arcPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
        $sweep = [float](360.0 * ($clamped / 100.0))
        $g.DrawArc($arcPen, $pad, $pad, $ringD, $ringD, -90.0, $sweep)
        $arcPen.Dispose()

        # Inner blue circle + 4 white waveform bars
        $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 56, 139, 253))
        $g.FillEllipse($bgBrush, [float](5.5 * $sc), [float](5.5 * $sc), [float](21.0 * $sc), [float](21.0 * $sc))
        $barBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
        $g.FillRectangle($barBrush, [float](10.0 * $sc), [float](14.0 * $sc), [float](2.1 * $sc), [float](4.0 * $sc))
        $g.FillRectangle($barBrush, [float](13.0 * $sc), [float](10.0 * $sc), [float](2.1 * $sc), [float](12.0 * $sc))
        $g.FillRectangle($barBrush, [float](16.0 * $sc), [float](12.0 * $sc), [float](2.1 * $sc), [float](8.0 * $sc))
        $g.FillRectangle($barBrush, [float](19.0 * $sc), [float](14.0 * $sc), [float](2.1 * $sc), [float](4.0 * $sc))
        $bgBrush.Dispose()
        $barBrush.Dispose()
    } else {
        $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 56, 139, 253))
        $g.FillEllipse($bgBrush, [float](1.0 * $sc), [float](1.0 * $sc), [float](30.0 * $sc), [float](30.0 * $sc))

        $barBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
        $g.FillRectangle($barBrush, [float](8.0 * $sc), [float](13.0 * $sc), [float](3.0 * $sc), [float](6.0 * $sc))
        $g.FillRectangle($barBrush, [float](13.0 * $sc), [float](8.0 * $sc), [float](3.0 * $sc), [float](16.0 * $sc))
        $g.FillRectangle($barBrush, [float](18.0 * $sc), [float](11.0 * $sc), [float](3.0 * $sc), [float](10.0 * $sc))
        $g.FillRectangle($barBrush, [float](23.0 * $sc), [float](14.0 * $sc), [float](3.0 * $sc), [float](4.0 * $sc))
        $bgBrush.Dispose()
        $barBrush.Dispose()
    }

    $g.Dispose()
    $newHIcon = $bmp.GetHicon()
    $icon = [System.Drawing.Icon]::FromHandle($newHIcon)
    $bmp.Dispose()
    return @{ Icon = $icon; Handle = $newHIcon }
}

function Set-TrayIconState([string]$state, [double]$percent) {
    $isActive = ($state -eq "processing") -or ($state -eq "paused")
    $bucket = if ($isActive) { [int]([math]::Round($percent / 5.0) * 5) } else { -1 }
    $key = "$(if ($isActive) { $state } else { 'idle' }):$bucket"
    if ($key -eq $script:lastTrayIconKey) { return }
    $script:lastTrayIconKey = $key

    $res = New-ProgressIcon 32 $state $percent
    $oldIcon = $notifyIcon.Icon
    $oldHandle = $script:trayHIcon
    $notifyIcon.Icon = $res.Icon
    $script:trayHIcon = $res.Handle
    if ($oldIcon) {
        try { $oldIcon.Dispose() } catch {}
    }
    if ($oldHandle -ne [IntPtr]::Zero) {
        try { [TrayNativeHelper]::DestroyIcon($oldHandle) | Out-Null } catch {}
    }
}

function New-OverlayRingIcon([string]$state, [double]$percent) {
    $bmp = New-Object System.Drawing.Bitmap(16, 16)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    # Dark circular badge background for high contrast over the blue app icon
    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(240, 24, 24, 27))
    $g.FillEllipse($bgBrush, 0.5, 0.5, 15.0, 15.0)
    $bgBrush.Dispose()

    # Subtle track ring
    $trackPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(140, 161, 161, 170), 2.4)
    $g.DrawEllipse($trackPen, 2.5, 2.5, 11.0, 11.0)
    $trackPen.Dispose()

    # Vivid progress arc (green while transcribing, amber while paused)
    $clamped = [math]::Max(4.0, [math]::Min(100.0, $percent))
    $arcColor = if ($state -eq "paused") {
        [System.Drawing.Color]::FromArgb(255, 245, 158, 11)
    } else {
        [System.Drawing.Color]::FromArgb(255, 34, 197, 94)
    }
    $arcPen = New-Object System.Drawing.Pen($arcColor, 2.6)
    $arcPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $arcPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $sweep = [float](360.0 * ($clamped / 100.0))
    $g.DrawArc($arcPen, 2.5, 2.5, 11.0, 11.0, -90.0, $sweep)
    $arcPen.Dispose()

    $g.Dispose()
    $hIcon = $bmp.GetHicon()
    $bmp.Dispose()
    return $hIcon
}

function Set-DashboardWindowIconState([string]$state, [double]$percent) {
    try {
        $hWnd = [TrayNativeHelper]::FindDashboardWindow()
        if ($hWnd -eq [IntPtr]::Zero) {
            $script:lastWinIconKey = ""
            return
        }
        $isActive = ($state -eq "processing") -or ($state -eq "paused")
        $bucket = if ($isActive) { [int]([math]::Round($percent / 5.0) * 5) } else { -1 }
        $key = "$($hWnd.ToInt64()):$(if ($isActive) { $state } else { 'idle' }):$bucket"
        if ($key -eq $script:lastWinIconKey) { return }
        $script:lastWinIconKey = $key

        if ($isActive) {
            $hOverlay = New-OverlayRingIcon $state $percent
            $desc = if ($state -eq "paused") { "Paused ($bucket%)" } else { "Transcribing ($bucket%)" }
            [TrayNativeHelper]::SetTaskbarOverlay($hWnd, $hOverlay, $desc)
            # Explorer copies the overlay icon internally, so destroy immediately to prevent GDI leaks
            try { [TrayNativeHelper]::DestroyIcon($hOverlay) | Out-Null } catch {}
        } else {
            [TrayNativeHelper]::SetTaskbarOverlay($hWnd, [IntPtr]::Zero, "")
        }
    } catch {}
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
Set-TrayIconState "idle" 0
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
        $pctVal = if ($null -ne $s.percent) { [double]$s.percent } else { 0.0 }
        Set-TrayIconState ([string]$s.state) $pctVal
        Set-DashboardWindowIconState ([string]$s.state) $pctVal

        if ($s.state -eq "processing") {
            $pct = [math]::Round($pctVal)
            $tip = [string]::Format($ui.Busy, $pct, $s.currentFile)
        } elseif ($s.state -eq "paused") {
            $pct = [math]::Round($pctVal)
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
        Set-TrayIconState "idle" 0
        Set-DashboardWindowIconState "idle" 0
        $notifyIcon.Text = $ui.Connecting
    }
})
$timer.Start()

[System.Windows.Forms.Application]::Run()
if ($script:trayHIcon -ne [IntPtr]::Zero) {
    try { [TrayNativeHelper]::DestroyIcon($script:trayHIcon) | Out-Null } catch {}
}
if ($script:winBigHIcon -ne [IntPtr]::Zero) {
    try { [TrayNativeHelper]::DestroyIcon($script:winBigHIcon) | Out-Null } catch {}
}
if ($script:winSmallHIcon -ne [IntPtr]::Zero) {
    try { [TrayNativeHelper]::DestroyIcon($script:winSmallHIcon) | Out-Null } catch {}
}
$mutex.ReleaseMutex()
$mutex.Dispose()
