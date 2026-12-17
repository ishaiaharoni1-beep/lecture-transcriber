Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Windows.Forms

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $scriptDir ".env"
$exampleFile = Join-Path $scriptDir ".env.example"

if (-not (Test-Path $envFile) -and (Test-Path $exampleFile)) {
    Copy-Item $exampleFile $envFile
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
$currentKey        = if ($envMap.ContainsKey("GEMINI_API_KEY"))       { $envMap["GEMINI_API_KEY"] }       else { "" }
$currentDir        = if ($envMap.ContainsKey("WATCH_DIR"))            { $envMap["WATCH_DIR"] }            else { Join-Path $scriptDir "inbox" }
$currentIdle       = if ($envMap.ContainsKey("IDLE_TIMEOUT_MINUTES")) { $envMap["IDLE_TIMEOUT_MINUTES"] } else { "60" }
$currentTranscribe = if ($envMap.ContainsKey("TRANSCRIBE_MODEL"))     { $envMap["TRANSCRIBE_MODEL"] }     else { "gemini-transcribe-1" }
$currentSummary    = if ($envMap.ContainsKey("SUMMARY_MODEL"))        { $envMap["SUMMARY_MODEL"] }        else { "gemini-3.5-flash-lite" }
$currentMode       = if ($envMap.ContainsKey("TRANSCRIBE_MODE"))      { $envMap["TRANSCRIBE_MODE"] }      else { "diarize_smart" }

$uiLang = [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName
$regLang = [System.Globalization.CultureInfo]::CurrentCulture.TwoLetterISOLanguageName
$script:isHebrew = ($uiLang -eq 'he') -or ($regLang -eq 'he')

$STRINGS = @{
    en = @{
        WindowTitle  = "Settings – Automatic Lecture Transcriber"
        HeaderTitle  = "Automatic Lecture Transcriber"
        HeaderSub    = "Configure API key, hot folder, models, and speaker diarization"
        LangBtn      = "עברית"
        ApiKeyLbl    = "Gemini API Key (free at aistudio.google.com/apikey)"
        ClearBtn     = "Clear Key"
        ShowBtn      = "Show"
        HideBtn      = "Hide"
        DirLbl       = "Watch Folder (hot folder for video & audio)"
        BrowseBtn    = "Browse..."
        BrowseDesc   = "Select watch folder for automatic transcription"
        TrLbl        = "Transcription Model (select or type any model ID)"
        SumLbl       = "Summary Model (select or type any model ID)"
        ModeLbl      = "Transcription & Speaker Diarization Mode"
        Mode0        = "Hybrid (Recommended): Speaker Diarization + Light Cleanup"
        Mode1        = "Speaker Diarization + Timestamps (Verbatim)"
        Mode2        = "Smart Clean Transcript (No Speaker Diarization)"
        IdleLbl      = "Auto-shutdown after idle minutes (0 = never stop)"
        SaveBtn      = "Save Settings"
        CloseBtn     = "Close"
        ClearedMsg   = "API key cleared. Click 'Save Settings' to remove it from .env before sharing."
        ClearedTitle = "Clear API Key"
        SavedMsg     = "Settings saved! If the service is already running, right-click the tray icon and choose 'Restart Service'."
        SavedTitle   = "Saved"
    }
    he = @{
        WindowTitle  = "הגדרות – תמלול הרצאות אוטומטי"
        HeaderTitle  = "תמלול הרצאות אוטומטי"
        HeaderSub    = "הגדרת מפתח API, תיקיית מעקב, מודלים וחלוקה לדוברים"
        LangBtn      = "EN"
        ApiKeyLbl    = "מפתח Gemini API (חינם ב-aistudio.google.com/apikey)"
        ClearBtn     = "נקה לשיתוף"
        ShowBtn      = "הצג"
        HideBtn      = "הסתר"
        DirLbl       = "תיקיית המעקב (תיקייה חמה לווידיאו ואודיו)"
        BrowseBtn    = "בחר תיקייה..."
        BrowseDesc   = "בחר תיקיית מעקב לתמלול אוטומטי"
        TrLbl        = "מודל תמלול (בחר מהרשימה או הקלד שם מודל)"
        SumLbl       = "מודל סיכום (בחר מהרשימה או הקלד שם מודל)"
        ModeLbl      = "מצב תמלול וחלוקה לדוברים"
        Mode0        = "משולב (מומלץ): חלוקה לדוברים + ניקוי קל"
        Mode1        = "חלוקה לדוברים + חותמות זמן (verbatim)"
        Mode2        = "תמלול חכם נקי (ללא חלוקה לדוברים)"
        IdleLbl      = "כיבוי אוטומטי לאחר דקות ללא קבצים (0 = ללא כיבוי)"
        SaveBtn      = "שמור הגדרות"
        CloseBtn     = "סגור"
        ClearedMsg   = "המפתח נוקה מהשדה. לחץ 'שמור הגדרות' כדי למחוק אותו מ-.env לפני שיתוף."
        ClearedTitle = "ניקוי מפתח"
        SavedMsg     = "ההגדרות נשמרו בהצלחה! אם השירות כבר רץ ברקע, לחץ קליק ימני על האייקון במגש ובחר 'הפעל מחדש שירות'."
        SavedTitle   = "נשמר"
    }
}

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Settings – Automatic Lecture Transcriber"
        Width="640" Height="620"
        WindowStartupLocation="CenterScreen"
        ResizeMode="NoResize"
        Background="#0F172A"
        FontFamily="Segoe UI">
    <Window.Resources>
        <Style TargetType="TextBlock" x:Key="FieldLabel">
            <Setter Property="Foreground" Value="#CBD5E1"/>
            <Setter Property="FontSize" Value="12.5"/>
            <Setter Property="FontWeight" Value="SemiBold"/>
            <Setter Property="Margin" Value="0,0,0,6"/>
        </Style>
        <Style TargetType="TextBox" x:Key="DarkInput">
            <Setter Property="Background" Value="#0F172A"/>
            <Setter Property="Foreground" Value="#F1F5F9"/>
            <Setter Property="BorderBrush" Value="#334155"/>
            <Setter Property="BorderThickness" Value="1"/>
            <Setter Property="Padding" Value="10,7"/>
            <Setter Property="FontSize" Value="13"/>
            <Setter Property="CaretBrush" Value="#38BDF8"/>
            <Setter Property="VerticalContentAlignment" Value="Center"/>
            <Setter Property="FlowDirection" Value="LeftToRight"/>
        </Style>
        <Style TargetType="PasswordBox" x:Key="DarkPassword">
            <Setter Property="Background" Value="#0F172A"/>
            <Setter Property="Foreground" Value="#F1F5F9"/>
            <Setter Property="BorderBrush" Value="#334155"/>
            <Setter Property="BorderThickness" Value="1"/>
            <Setter Property="Padding" Value="10,7"/>
            <Setter Property="FontSize" Value="13"/>
            <Setter Property="CaretBrush" Value="#38BDF8"/>
            <Setter Property="VerticalContentAlignment" Value="Center"/>
            <Setter Property="FlowDirection" Value="LeftToRight"/>
        </Style>
        <Style TargetType="Button" x:Key="PrimaryBtn">
            <Setter Property="Background" Value="#38BDF8"/>
            <Setter Property="Foreground" Value="#0F172A"/>
            <Setter Property="FontWeight" Value="Bold"/>
            <Setter Property="FontSize" Value="13"/>
            <Setter Property="Padding" Value="18,9"/>
            <Setter Property="Cursor" Value="Hand"/>
            <Setter Property="BorderThickness" Value="0"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="Button">
                        <Border x:Name="bd" Background="{TemplateBinding Background}" CornerRadius="8" Padding="{TemplateBinding Padding}">
                            <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
                        </Border>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsMouseOver" Value="True">
                                <Setter TargetName="bd" Property="Opacity" Value="0.88"/>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
        </Style>
        <Style TargetType="Button" x:Key="SecondaryBtn">
            <Setter Property="Background" Value="#334155"/>
            <Setter Property="Foreground" Value="#F1F5F9"/>
            <Setter Property="FontWeight" Value="SemiBold"/>
            <Setter Property="FontSize" Value="12.5"/>
            <Setter Property="Padding" Value="14,7"/>
            <Setter Property="Cursor" Value="Hand"/>
            <Setter Property="BorderThickness" Value="0"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="Button">
                        <Border x:Name="bd" Background="{TemplateBinding Background}" CornerRadius="8" Padding="{TemplateBinding Padding}">
                            <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
                        </Border>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsMouseOver" Value="True">
                                <Setter TargetName="bd" Property="Background" Value="#475569"/>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
        </Style>
        <Style TargetType="Button" x:Key="DangerBtn">
            <Setter Property="Background" Value="#3B1A22"/>
            <Setter Property="Foreground" Value="#FCA5A5"/>
            <Setter Property="FontWeight" Value="SemiBold"/>
            <Setter Property="FontSize" Value="12.5"/>
            <Setter Property="Padding" Value="12,7"/>
            <Setter Property="Cursor" Value="Hand"/>
            <Setter Property="BorderBrush" Value="#7F1D1D"/>
            <Setter Property="BorderThickness" Value="1"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="Button">
                        <Border x:Name="bd" Background="{TemplateBinding Background}" BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="1" CornerRadius="8" Padding="{TemplateBinding Padding}">
                            <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
                        </Border>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsMouseOver" Value="True">
                                <Setter TargetName="bd" Property="Background" Value="#4C1D24"/>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
        </Style>
    </Window.Resources>

    <Grid x:Name="RootGrid" Margin="22">
        <Grid.RowDefinitions>
            <RowDefinition Height="Auto"/>
            <RowDefinition Height="*"/>
            <RowDefinition Height="Auto"/>
        </Grid.RowDefinitions>

        <!-- Header -->
        <Grid Grid.Row="0" Margin="0,0,0,16">
            <Grid.ColumnDefinitions>
                <ColumnDefinition Width="*"/>
                <ColumnDefinition Width="Auto"/>
            </Grid.ColumnDefinitions>
            <StackPanel Grid.Column="0">
                <TextBlock x:Name="HeaderTitle" Text="Automatic Lecture Transcriber" Foreground="#F8FAFC" FontSize="20" FontWeight="Bold"/>
                <TextBlock x:Name="HeaderSub" Text="Configure API key, hot folder, models, and speaker diarization" Foreground="#94A3B8" FontSize="12.5" Margin="0,3,0,0"/>
            </StackPanel>
            <Button x:Name="LangBtn" Grid.Column="1" Content="עברית" Style="{StaticResource SecondaryBtn}" VerticalAlignment="Top" Padding="12,6"/>
        </Grid>

        <!-- Card Body -->
        <Border Grid.Row="1" Background="#1E293B" BorderBrush="#334155" BorderThickness="1" CornerRadius="14" Padding="18">
            <StackPanel>
                <!-- API Key -->
                <TextBlock x:Name="LblApiKey" Style="{StaticResource FieldLabel}"/>
                <Grid Margin="0,0,0,14">
                    <Grid.ColumnDefinitions>
                        <ColumnDefinition Width="*"/>
                        <ColumnDefinition Width="Auto"/>
                        <ColumnDefinition Width="Auto"/>
                    </Grid.ColumnDefinitions>
                    <PasswordBox x:Name="PwdApiKey" Grid.Column="0" Style="{StaticResource DarkPassword}"/>
                    <TextBox x:Name="TxtApiKey" Grid.Column="0" Style="{StaticResource DarkInput}" Visibility="Collapsed"/>
                    <Button x:Name="BtnToggleKey" Grid.Column="1" Style="{StaticResource SecondaryBtn}" Margin="8,0,0,0"/>
                    <Button x:Name="BtnClearKey" Grid.Column="2" Style="{StaticResource DangerBtn}" Margin="8,0,0,0"/>
                </Grid>

                <!-- Watch Folder -->
                <TextBlock x:Name="LblDir" Style="{StaticResource FieldLabel}"/>
                <Grid Margin="0,0,0,14">
                    <Grid.ColumnDefinitions>
                        <ColumnDefinition Width="*"/>
                        <ColumnDefinition Width="Auto"/>
                    </Grid.ColumnDefinitions>
                    <TextBox x:Name="TxtDir" Grid.Column="0" Style="{StaticResource DarkInput}"/>
                    <Button x:Name="BtnBrowse" Grid.Column="1" Style="{StaticResource SecondaryBtn}" Margin="8,0,0,0"/>
                </Grid>

                <!-- Models side by side -->
                <Grid Margin="0,0,0,14">
                    <Grid.ColumnDefinitions>
                        <ColumnDefinition Width="*"/>
                        <ColumnDefinition Width="12"/>
                        <ColumnDefinition Width="*"/>
                    </Grid.ColumnDefinitions>
                    <StackPanel Grid.Column="0">
                        <TextBlock x:Name="LblTr" Style="{StaticResource FieldLabel}"/>
                        <ComboBox x:Name="CmbTr" IsEditable="True" Height="34" FontSize="13" FlowDirection="LeftToRight"/>
                    </StackPanel>
                    <StackPanel Grid.Column="2">
                        <TextBlock x:Name="LblSum" Style="{StaticResource FieldLabel}"/>
                        <ComboBox x:Name="CmbSum" IsEditable="True" Height="34" FontSize="13" FlowDirection="LeftToRight"/>
                    </StackPanel>
                </Grid>

                <!-- Speaker Diarization Mode -->
                <TextBlock x:Name="LblMode" Style="{StaticResource FieldLabel}"/>
                <ComboBox x:Name="CmbMode" Height="34" FontSize="13" Margin="0,0,0,14"/>

                <!-- Idle timeout -->
                <Grid>
                    <Grid.ColumnDefinitions>
                        <ColumnDefinition Width="*"/>
                        <ColumnDefinition Width="110"/>
                    </Grid.ColumnDefinitions>
                    <TextBlock x:Name="LblIdle" Grid.Column="0" Style="{StaticResource FieldLabel}" VerticalAlignment="Center" Margin="0"/>
                    <TextBox x:Name="TxtIdle" Grid.Column="1" Style="{StaticResource DarkInput}" HorizontalContentAlignment="Center"/>
                </Grid>
            </StackPanel>
        </Border>

        <!-- Footer -->
        <StackPanel Grid.Row="2" Orientation="Horizontal" HorizontalAlignment="Right" Margin="0,16,0,0">
            <Button x:Name="BtnClose" Style="{StaticResource SecondaryBtn}" Margin="0,0,10,0" MinWidth="95"/>
            <Button x:Name="BtnSave" Style="{StaticResource PrimaryBtn}" MinWidth="145"/>
        </StackPanel>
    </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)

$RootGrid     = $window.FindName("RootGrid")
$HeaderTitle  = $window.FindName("HeaderTitle")
$HeaderSub    = $window.FindName("HeaderSub")
$LangBtn      = $window.FindName("LangBtn")
$LblApiKey    = $window.FindName("LblApiKey")
$PwdApiKey    = $window.FindName("PwdApiKey")
$TxtApiKey    = $window.FindName("TxtApiKey")
$BtnToggleKey = $window.FindName("BtnToggleKey")
$BtnClearKey  = $window.FindName("BtnClearKey")
$LblDir       = $window.FindName("LblDir")
$TxtDir       = $window.FindName("TxtDir")
$BtnBrowse    = $window.FindName("BtnBrowse")
$LblTr        = $window.FindName("LblTr")
$CmbTr        = $window.FindName("CmbTr")
$LblSum       = $window.FindName("LblSum")
$CmbSum       = $window.FindName("CmbSum")
$LblMode      = $window.FindName("LblMode")
$CmbMode      = $window.FindName("CmbMode")
$LblIdle      = $window.FindName("LblIdle")
$TxtIdle      = $window.FindName("TxtIdle")
$BtnSave      = $window.FindName("BtnSave")
$BtnClose     = $window.FindName("BtnClose")

$MODE_VALUES = @("diarize_smart", "diarize_verbatim", "smart")

# Initialize values
$PwdApiKey.Password = $currentKey
$TxtApiKey.Text = $currentKey
$TxtDir.Text = $currentDir
$TxtIdle.Text = $currentIdle
$script:showingKey = $false

foreach ($m in @("gemini-transcribe-1", "gemini-3.5-flash-lite", "gemini-3.8-flash")) { [void]$CmbTr.Items.Add($m) }
$CmbTr.Text = $currentTranscribe

foreach ($m in @("gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-4-hydrogen", "gemini-4-neon")) { [void]$CmbSum.Items.Add($m) }
$CmbSum.Text = $currentSummary

$selectedModeIdx = [Array]::IndexOf($MODE_VALUES, $currentMode)
if ($selectedModeIdx -lt 0) { $selectedModeIdx = 0 }

function Apply-Language {
    $langKey = if ($script:isHebrew) { "he" } else { "en" }
    $t = $STRINGS[$langKey]
    $window.Title = $t.WindowTitle
    $RootGrid.FlowDirection = if ($script:isHebrew) { [System.Windows.FlowDirection]::RightToLeft } else { [System.Windows.FlowDirection]::LeftToRight }
    $HeaderTitle.Text = $t.HeaderTitle
    $HeaderSub.Text = $t.HeaderSub
    $LangBtn.Content = $t.LangBtn
    $LblApiKey.Text = $t.ApiKeyLbl
    $BtnClearKey.Content = $t.ClearBtn
    $BtnToggleKey.Content = if ($script:showingKey) { $t.HideBtn } else { $t.ShowBtn }
    $LblDir.Text = $t.DirLbl
    $BtnBrowse.Content = $t.BrowseBtn
    $LblTr.Text = $t.TrLbl
    $LblSum.Text = $t.SumLbl
    $LblMode.Text = $t.ModeLbl
    $LblIdle.Text = $t.IdleLbl
    $BtnSave.Content = $t.SaveBtn
    $BtnClose.Content = $t.CloseBtn

    $prevIdx = if ($CmbMode.SelectedIndex -ge 0) { $CmbMode.SelectedIndex } else { $selectedModeIdx }
    $CmbMode.Items.Clear()
    [void]$CmbMode.Items.Add($t.Mode0)
    [void]$CmbMode.Items.Add($t.Mode1)
    [void]$CmbMode.Items.Add($t.Mode2)
    $CmbMode.SelectedIndex = $prevIdx
}

Apply-Language

$LangBtn.Add_Click({
    $script:isHebrew = -not $script:isHebrew
    Apply-Language
})

$BtnToggleKey.Add_Click({
    $t = $STRINGS[(if ($script:isHebrew) { "he" } else { "en" })]
    if (-not $script:showingKey) {
        $TxtApiKey.Text = $PwdApiKey.Password
        $PwdApiKey.Visibility = "Collapsed"
        $TxtApiKey.Visibility = "Visible"
        $script:showingKey = $true
        $BtnToggleKey.Content = $t.HideBtn
    } else {
        $PwdApiKey.Password = $TxtApiKey.Text
        $TxtApiKey.Visibility = "Collapsed"
        $PwdApiKey.Visibility = "Visible"
        $script:showingKey = $false
        $BtnToggleKey.Content = $t.ShowBtn
    }
})

$BtnClearKey.Add_Click({
    $t = $STRINGS[(if ($script:isHebrew) { "he" } else { "en" })]
    $PwdApiKey.Password = ""
    $TxtApiKey.Text = ""
    [System.Windows.MessageBox]::Show($t.ClearedMsg, $t.ClearedTitle, "OK", "Information") | Out-Null
})

$BtnBrowse.Add_Click({
    $t = $STRINGS[(if ($script:isHebrew) { "he" } else { "en" })]
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = $t.BrowseDesc
    if (Test-Path $TxtDir.Text) { $dlg.SelectedPath = $TxtDir.Text }
    if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $TxtDir.Text = $dlg.SelectedPath
    }
})

$BtnSave.Add_Click({
    $t = $STRINGS[(if ($script:isHebrew) { "he" } else { "en" })]
    $finalKey = if ($script:showingKey) { $TxtApiKey.Text.Trim() } else { $PwdApiKey.Password.Trim() }
    $newDir = $TxtDir.Text.Trim()
    $modeIdx = if ($CmbMode.SelectedIndex -ge 0) { $CmbMode.SelectedIndex } else { 0 }
    $modeVal = $MODE_VALUES[$modeIdx]
    $idleVal = 60
    [void][int]::TryParse($TxtIdle.Text.Trim(), [ref]$idleVal)
    if ($idleVal -lt 0) { $idleVal = 0 }

    Save-EnvMap $envFile @{
        "GEMINI_API_KEY"       = $finalKey
        "WATCH_DIR"            = $newDir
        "TRANSCRIBE_MODEL"     = $CmbTr.Text.Trim()
        "SUMMARY_MODEL"        = $CmbSum.Text.Trim()
        "TRANSCRIBE_MODE"      = $modeVal
        "IDLE_TIMEOUT_MINUTES" = [string]$idleVal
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

    [System.Windows.MessageBox]::Show($t.SavedMsg, $t.SavedTitle, "OK", "Information") | Out-Null
    $window.Close()
})

$BtnClose.Add_Click({ $window.Close() })

[void]$window.ShowDialog()
