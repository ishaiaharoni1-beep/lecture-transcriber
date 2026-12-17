Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $scriptDir ".env"
$exampleFile = Join-Path $scriptDir ".env.example"

if (-not (Test-Path $envFile) -and (Test-Path $exampleFile)) {
    Copy-Item $exampleFile $envFile
}

# Auto-detect OS UI language (Hebrew RTL vs English LTR)
$isHebrew = [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -eq 'he'
$ui = if ($isHebrew) {
    @{
        Title        = "הגדרות – תמלול הרצאות אוטומטי"
        ApiKeyLbl    = "מפתח Gemini API (להוצאת מפתח חינם: aistudio.google.com/apikey):"
        ClearBtn     = "נקה מפתח לשיתוף"
        ClearedMsg   = "המפתח נוקה מהשדה. לחץ 'שמור הגדרות' כדי למחוק אותו מקובץ .env לפני שיתוף."
        ClearedTitle = "ניקוי מפתח"
        DirLbl       = "תיקיית המעקב (התיקייה החמה לווידיאו ואודיו):"
        BrowseBtn    = "בחר תיקייה..."
        BrowseDesc   = "בחר תיקיית מעקב לתמלול אוטומטי"
        TrLbl        = "מודל תמלול (בחר מהרשימה או הקלד שם מודל חדש):"
        SumLbl       = "מודל סיכום (בחר מהרשימה או הקלד שם מודל חדש):"
        ModeLbl      = "מצב תמלול וחלוקה לדוברים:"
        IdleLbl      = "כיבוי אוטומטי לאחר דקות ללא קבצים (0 = ללא כיבוי):"
        SaveBtn      = "שמור הגדרות"
        CloseBtn     = "סגור"
        SavedMsg     = "ההגדרות נשמרו בהצלחה!`nאם השירות כבר רץ ברקע, לחץ קליק ימני על האייקון במגש -> 'הפעל מחדש שירות'."
        SavedTitle   = "נשמר"
    }
} else {
    @{
        Title        = "Settings – Automatic Lecture Transcriber"
        ApiKeyLbl    = "Gemini API Key (free key at aistudio.google.com/apikey):"
        ClearBtn     = "Clear Key"
        ClearedMsg   = "Key cleared. Click 'Save Settings' to remove it from .env before sharing."
        ClearedTitle = "Clear API Key"
        DirLbl       = "Watch Folder (hot folder for video & audio recordings):"
        BrowseBtn    = "Browse..."
        BrowseDesc   = "Select watch folder for automatic transcription"
        TrLbl        = "Transcription Model (select or type any model ID):"
        SumLbl       = "Summary Model (select or type any model ID):"
        ModeLbl      = "Transcription & Speaker Diarization Mode:"
        IdleLbl      = "Auto-shutdown after idle minutes (0 = never stop):"
        SaveBtn      = "Save Settings"
        CloseBtn     = "Close"
        SavedMsg     = "Settings saved!`nIf the service is already running, right-click the tray icon -> 'Restart Service'."
        SavedTitle   = "Saved"
    }
}

function Read-EnvMap($path) {
    $map = @{}
    if (Test-Path $path) {
        foreach ($line in (Get-Content -Encoding UTF8 $path)) {
            if ($line -match '^\s*([A-Z0-9_]+)\s*=(.*)$') {
                $map[$Matches[1]] = $Matches[2].Trim()
            }
        }
    }
    return $map
}

function Save-EnvMap($path, $updates) {
    $lines = if (Test-Path $path) { Get-Content -Encoding UTF8 $path } else { @() }
    $remaining = @{}
    foreach ($k in $updates.Keys) { $remaining[$k] = $updates[$k] }

    $newLines = New-Object System.Collections.Generic.List[string]
    foreach ($line in $lines) {
        if ($line -match '^\s*([A-Z0-9_]+)\s*=') {
            $k = $Matches[1]
            if ($remaining.ContainsKey($k)) {
                $newLines.Add("$k=$($remaining[$k])")
                $remaining.Remove($k)
                continue
            }
        }
        $newLines.Add($line)
    }
    foreach ($k in $remaining.Keys) {
        $newLines.Add("$k=$($remaining[$k])")
    }
    [System.IO.File]::WriteAllLines($path, $newLines, (New-Object System.Text.UTF8Encoding($false)))
}

$envMap = Read-EnvMap $envFile
$currentKey = if ($envMap.ContainsKey("GEMINI_API_KEY")) { $envMap["GEMINI_API_KEY"] } else { "" }
$currentDir = if ($envMap.ContainsKey("WATCH_DIR")) { $envMap["WATCH_DIR"] } else { Join-Path $scriptDir "inbox" }
$currentIdle = if ($envMap.ContainsKey("IDLE_TIMEOUT_MINUTES")) { $envMap["IDLE_TIMEOUT_MINUTES"] } else { "60" }
$currentTranscribe = if ($envMap.ContainsKey("TRANSCRIBE_MODEL")) { $envMap["TRANSCRIBE_MODEL"] } else { "gemini-transcribe-1" }
$currentSummary = if ($envMap.ContainsKey("SUMMARY_MODEL")) { $envMap["SUMMARY_MODEL"] } else { "gemini-3.5-flash-lite" }
$currentMode = if ($envMap.ContainsKey("TRANSCRIBE_MODE")) { $envMap["TRANSCRIBE_MODE"] } else { "diarize_smart" }

$form = New-Object System.Windows.Forms.Form
$form.Text = $ui.Title
$form.Size = New-Object System.Drawing.Size(580, 490)
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false
if ($isHebrew) {
    $form.RightToLeft = [System.Windows.Forms.RightToLeft]::Yes
    $form.RightToLeftLayout = $true
}
$form.Font = New-Object System.Drawing.Font("Segoe UI", 9.5)

# API Key
$lblKey = New-Object System.Windows.Forms.Label
$lblKey.Text = $ui.ApiKeyLbl
$lblKey.Location = New-Object System.Drawing.Point(20, 16)
$lblKey.Size = New-Object System.Drawing.Size(520, 22)
$form.Controls.Add($lblKey)

$txtKey = New-Object System.Windows.Forms.TextBox
$txtKey.Text = $currentKey
$txtKey.Location = New-Object System.Drawing.Point(20, 42)
$txtKey.Size = New-Object System.Drawing.Size(380, 26)
$txtKey.RightToLeft = [System.Windows.Forms.RightToLeft]::No
$form.Controls.Add($txtKey)

$btnClearKey = New-Object System.Windows.Forms.Button
$btnClearKey.Text = $ui.ClearBtn
$btnClearKey.Location = New-Object System.Drawing.Point(410, 40)
$btnClearKey.Size = New-Object System.Drawing.Size(130, 28)
$btnClearKey.Add_Click({
    $txtKey.Text = ""
    [System.Windows.Forms.MessageBox]::Show($ui.ClearedMsg, $ui.ClearedTitle, "OK", "Information") | Out-Null
})
$form.Controls.Add($btnClearKey)

# Watch Folder
$lblDir = New-Object System.Windows.Forms.Label
$lblDir.Text = $ui.DirLbl
$lblDir.Location = New-Object System.Drawing.Point(20, 82)
$lblDir.Size = New-Object System.Drawing.Size(520, 22)
$form.Controls.Add($lblDir)

$txtDir = New-Object System.Windows.Forms.TextBox
$txtDir.Text = $currentDir
$txtDir.Location = New-Object System.Drawing.Point(20, 108)
$txtDir.Size = New-Object System.Drawing.Size(380, 26)
$txtDir.RightToLeft = [System.Windows.Forms.RightToLeft]::No
$form.Controls.Add($txtDir)

$btnBrowse = New-Object System.Windows.Forms.Button
$btnBrowse.Text = $ui.BrowseBtn
$btnBrowse.Location = New-Object System.Drawing.Point(410, 106)
$btnBrowse.Size = New-Object System.Drawing.Size(130, 28)
$btnBrowse.Add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = $ui.BrowseDesc
    if (Test-Path $txtDir.Text) { $dlg.SelectedPath = $txtDir.Text }
    if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $txtDir.Text = $dlg.SelectedPath
    }
})
$form.Controls.Add($btnBrowse)

# Transcribe Model
$lblTr = New-Object System.Windows.Forms.Label
$lblTr.Text = $ui.TrLbl
$lblTr.Location = New-Object System.Drawing.Point(20, 148)
$lblTr.Size = New-Object System.Drawing.Size(520, 22)
$form.Controls.Add($lblTr)

$cmbTr = New-Object System.Windows.Forms.ComboBox
$cmbTr.DropDownStyle = [System.Windows.Forms.ComboBoxStyle]::DropDown
$cmbTr.RightToLeft = [System.Windows.Forms.RightToLeft]::No
$cmbTr.Location = New-Object System.Drawing.Point(20, 174)
$cmbTr.Size = New-Object System.Drawing.Size(520, 26)
[void]$cmbTr.Items.AddRange(@("gemini-transcribe-1", "gemini-3.5-flash-lite", "gemini-3.8-flash"))
$cmbTr.Text = $currentTranscribe
$form.Controls.Add($cmbTr)

# Summary Model
$lblSum = New-Object System.Windows.Forms.Label
$lblSum.Text = $ui.SumLbl
$lblSum.Location = New-Object System.Drawing.Point(20, 214)
$lblSum.Size = New-Object System.Drawing.Size(520, 22)
$form.Controls.Add($lblSum)

$cmbSum = New-Object System.Windows.Forms.ComboBox
$cmbSum.DropDownStyle = [System.Windows.Forms.ComboBoxStyle]::DropDown
$cmbSum.RightToLeft = [System.Windows.Forms.RightToLeft]::No
$cmbSum.Location = New-Object System.Drawing.Point(20, 240)
$cmbSum.Size = New-Object System.Drawing.Size(520, 26)
[void]$cmbSum.Items.AddRange(@("gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-4-hydrogen", "gemini-4-neon"))
$cmbSum.Text = $currentSummary
$form.Controls.Add($cmbSum)

# Speaker Diarization Mode
$lblMode = New-Object System.Windows.Forms.Label
$lblMode.Text = $ui.ModeLbl
$lblMode.Location = New-Object System.Drawing.Point(20, 280)
$lblMode.Size = New-Object System.Drawing.Size(520, 22)
$form.Controls.Add($lblMode)

$cmbMode = New-Object System.Windows.Forms.ComboBox
$cmbMode.DropDownStyle = [System.Windows.Forms.ComboBoxStyle]::DropDownList
$cmbMode.RightToLeft = [System.Windows.Forms.RightToLeft]::No
$cmbMode.Location = New-Object System.Drawing.Point(20, 306)
$cmbMode.Size = New-Object System.Drawing.Size(520, 26)
[void]$cmbMode.Items.AddRange(@("diarize_smart", "diarize_verbatim", "smart"))
$cmbMode.SelectedItem = if ($cmbMode.Items.Contains($currentMode)) { $currentMode } else { "diarize_smart" }
$form.Controls.Add($cmbMode)

# Idle timeout
$lblIdle = New-Object System.Windows.Forms.Label
$lblIdle.Text = $ui.IdleLbl
$lblIdle.Location = New-Object System.Drawing.Point(20, 352)
$lblIdle.Size = New-Object System.Drawing.Size(420, 22)
$form.Controls.Add($lblIdle)

$numIdle = New-Object System.Windows.Forms.NumericUpDown
$numIdle.Minimum = 0
$numIdle.Maximum = 1440
$numIdle.Value = [math]::Max(0, [int]$currentIdle)
$numIdle.Location = New-Object System.Drawing.Point(460, 350)
$numIdle.Size = New-Object System.Drawing.Size(80, 26)
$form.Controls.Add($numIdle)

# Save & Close buttons
$btnSave = New-Object System.Windows.Forms.Button
$btnSave.Text = $ui.SaveBtn
$btnSave.Location = New-Object System.Drawing.Point(20, 398)
$btnSave.Size = New-Object System.Drawing.Size(150, 34)
$btnSave.BackColor = [System.Drawing.Color]::FromArgb(255, 56, 139, 253)
$btnSave.ForeColor = [System.Drawing.Color]::White
$btnSave.FlatStyle = "Flat"
$btnSave.Add_Click({
    $newDir = $txtDir.Text.Trim()
    Save-EnvMap $envFile @{
        "GEMINI_API_KEY"       = $txtKey.Text.Trim()
        "WATCH_DIR"            = $newDir
        "TRANSCRIBE_MODEL"     = $cmbTr.Text.Trim()
        "SUMMARY_MODEL"        = $cmbSum.Text.Trim()
        "TRANSCRIBE_MODE"      = [string]$cmbMode.SelectedItem
        "IDLE_TIMEOUT_MINUTES" = [string]$numIdle.Value
    }

    if ($newDir -and (Test-Path $newDir)) {
        try {
            $ws = New-Object -ComObject WScript.Shell
            $s = $ws.CreateShortcut((Join-Path $newDir "Start Transcriber.lnk"))
            $s.TargetPath = "wscript.exe"
            $s.Arguments = "`"$(Join-Path $scriptDir 'start_tray.vbs')`""
            $s.WorkingDirectory = $scriptDir
            $s.IconLocation = "shell32.dll,168"
            $s.Description = "Launch Automatic Lecture Transcriber"
            $s.Save()
        } catch {}
    }

    [System.Windows.Forms.MessageBox]::Show($ui.SavedMsg, $ui.SavedTitle, "OK", "Information") | Out-Null
    $form.Close()
})
$form.Controls.Add($btnSave)

$btnCancel = New-Object System.Windows.Forms.Button
$btnCancel.Text = $ui.CloseBtn
$btnCancel.Location = New-Object System.Drawing.Point(185, 398)
$btnCancel.Size = New-Object System.Drawing.Size(100, 34)
$btnCancel.Add_Click({ $form.Close() })
$form.Controls.Add($btnCancel)

[void]$form.ShowDialog()
