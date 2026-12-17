Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName System.Windows.Forms

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $scriptDir ".env"

$isHebrew = ([System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -eq 'he') -or ([System.Globalization.CultureInfo]::CurrentCulture.TwoLetterISOLanguageName -eq 'he')
$ui = if ($isHebrew) {
    @{
        Title         = "ייצוא תמלול ל-PDF"
        DialogTitle   = "בחר תמלול אחד או יותר להמרה ל-PDF"
        Filter        = "תמלולי Markdown (*.md)|*.md|כל הקבצים (*.*)|*.*"
        NoNode        = "Node.js לא נמצא במחשב. אנא התקן Node.js LTS ונסה שוב."
        DoneOne       = "הקובץ הומר ל-PDF בהצלחה!`n{0}`n`nלפתוח את קובץ ה-PDF עכשיו?"
        DoneMany      = "הומרו בהצלחה {0} קבצים ל-PDF:`n{1}`n`nלפתוח את התיקייה?"
        PartialFail   = "הומרו {0} קבצים בהצלחה, אך {1} נכשלו:`n{2}"
        AllFail       = "ההמרה ל-PDF נכשלה:`n{0}"
    }
} else {
    @{
        Title         = "Export Transcript to PDF"
        DialogTitle   = "Select one or more Markdown transcripts to convert to PDF"
        Filter        = "Markdown Transcripts (*.md)|*.md|All Files (*.*)|*.*"
        NoNode        = "Node.js was not found. Please install Node.js LTS and try again."
        DoneOne       = "Converted to PDF successfully!`n{0}`n`nOpen the PDF file now?"
        DoneMany      = "Converted {0} transcripts to PDF successfully:`n{1}`n`nOpen the folder now?"
        PartialFail   = "Converted {0} file(s), but {1} failed:`n{2}"
        AllFail       = "PDF conversion failed:`n{0}"
    }
}

$watchDir = Join-Path $scriptDir "inbox"
if (Test-Path -LiteralPath $envFile) {
    foreach ($line in (Get-Content -Encoding UTF8 $envFile)) {
        if ($line -match '^\s*WATCH_DIR\s*=\s*(.+)$') {
            $val = $Matches[1].Trim()
            if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
                if ($val.Length -ge 2) { $val = $val.Substring(1, $val.Length - 2) }
            }
            if ($val) { $watchDir = $val }
        }
    }
}

$dlg = New-Object Microsoft.Win32.OpenFileDialog
$dlg.Title = $ui.DialogTitle
$dlg.Filter = $ui.Filter
$dlg.Multiselect = $true
if ($watchDir -and (Test-Path -LiteralPath $watchDir)) {
    $dlg.InitialDirectory = $watchDir
}

$picked = $dlg.ShowDialog()
if ($picked -ne $true -or $dlg.FileNames.Count -eq 0) {
    exit 0
}

function Resolve-NodeExe {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) { return $cmd.Source }
    if (Test-Path 'C:\Program Files\nodejs\node.exe') { return 'C:\Program Files\nodejs\node.exe' }
    return $null
}

$nodeExe = Resolve-NodeExe
if (-not $nodeExe) {
    [System.Windows.MessageBox]::Show($ui.NoNode, $ui.Title, "OK", "Error") | Out-Null
    exit 1
}

$listFile = Join-Path ([System.IO.Path]::GetTempPath()) ("lt_pdf_list_" + [System.Guid]::NewGuid().ToString("N") + ".json")
try {
    $selectedArr = @($dlg.FileNames)
    $json = ConvertTo-Json -InputObject $selectedArr -Compress
    [System.IO.File]::WriteAllText($listFile, $json, (New-Object System.Text.UTF8Encoding($false)))

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $nodeExe
    $psi.Arguments = "`"$(Join-Path $scriptDir 'export_pdf.js')`" --list-file `"$listFile`""
    $psi.WorkingDirectory = $scriptDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8

    $proc = [System.Diagnostics.Process]::Start($psi)
    $stdout = $proc.StandardOutput.ReadToEnd()
    $stderr = $proc.StandardError.ReadToEnd()
    $proc.WaitForExit()

    $parsed = $null
    if ($stdout) {
        try { $parsed = $stdout | ConvertFrom-Json } catch {}
    }

    if ($parsed -and $parsed.results) {
        $okItems = @($parsed.results | Where-Object { $_.ok })
        $errItems = @($parsed.results | Where-Object { -not $_.ok })

        if ($errItems.Count -eq 0 -and $okItems.Count -eq 1) {
            $pdfPath = $okItems[0].pdfPath
            $msg = [string]::Format($ui.DoneOne, [System.IO.Path]::GetFileName($pdfPath))
            $ans = [System.Windows.MessageBox]::Show($msg, $ui.Title, "YesNo", "Information")
            if ($ans -eq [System.Windows.MessageBoxResult]::Yes) {
                Start-Process -FilePath $pdfPath
            }
        } elseif ($errItems.Count -eq 0 -and $okItems.Count -gt 1) {
            $names = ($okItems | ForEach-Object { "• " + [System.IO.Path]::GetFileName($_.pdfPath) }) -join "`n"
            $msg = [string]::Format($ui.DoneMany, $okItems.Count, $names)
            $ans = [System.Windows.MessageBox]::Show($msg, $ui.Title, "YesNo", "Information")
            if ($ans -eq [System.Windows.MessageBoxResult]::Yes) {
                $targetDir = [System.IO.Path]::GetDirectoryName($okItems[0].pdfPath)
                Start-Process -FilePath "explorer.exe" -ArgumentList "`"$targetDir`""
            }
        } elseif ($okItems.Count -gt 0) {
            $errs = ($errItems | ForEach-Object { "• " + [System.IO.Path]::GetFileName($_.mdPath) + ": " + $_.error }) -join "`n"
            $msg = [string]::Format($ui.PartialFail, $okItems.Count, $errItems.Count, $errs)
            [System.Windows.MessageBox]::Show($msg, $ui.Title, "OK", "Warning") | Out-Null
        } else {
            $errs = ($errItems | ForEach-Object { "• " + [System.IO.Path]::GetFileName($_.mdPath) + ": " + $_.error }) -join "`n"
            $msg = [string]::Format($ui.AllFail, $errs)
            [System.Windows.MessageBox]::Show($msg, $ui.Title, "OK", "Error") | Out-Null
        }
    } else {
        $detail = if ($stderr) { $stderr.Trim() } else { "Unknown error (exit code $($proc.ExitCode))" }
        [System.Windows.MessageBox]::Show([string]::Format($ui.AllFail, $detail), $ui.Title, "OK", "Error") | Out-Null
    }
} finally {
    if (Test-Path -LiteralPath $listFile) {
        Remove-Item -LiteralPath $listFile -Force -ErrorAction SilentlyContinue
    }
}
