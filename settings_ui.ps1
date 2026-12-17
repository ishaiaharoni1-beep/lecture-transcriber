Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

try {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class TaskbarIconHelper {
    [DllImport("shell32.dll", SetLastError = true)]
    public static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string AppID);

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    public static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool DestroyIcon(IntPtr hIcon);
}
"@
    [TaskbarIconHelper]::SetCurrentProcessExplicitAppUserModelID("LectureTranscriber.Settings.App") | Out-Null
} catch {}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $scriptDir ".env"
$exampleFile = Join-Path $scriptDir ".env.example"
$pkgFile = Join-Path $scriptDir "package.json"
$tokenFile = Join-Path $scriptDir ".session_token"

if (-not (Test-Path $envFile) -and (Test-Path $exampleFile)) {
    Copy-Item $exampleFile $envFile
}

$appVersion = "1.5.2"
if (Test-Path $pkgFile) {
    try {
        $pkgObj = Get-Content -Raw -Encoding UTF8 $pkgFile | ConvertFrom-Json
        if ($pkgObj.version) { $appVersion = $pkgObj.version }
    } catch {}
}

function Get-SessionHeaders {
    if (Test-Path $tokenFile) {
        $tok = (Get-Content -Raw -Encoding UTF8 $tokenFile).Trim()
        if ($tok) { return @{ "X-LT-Token" = $tok } }
    }
    return @{}
}

function Read-EnvMap($path) {
    $map = @{}
    if (Test-Path $path) {
        foreach ($line in (Get-Content -Encoding UTF8 $path)) {
            if ($line -match '^\s*([A-Z0-9_]+)\s*=(.*)$') {
                $val = $Matches[2].Trim()
                if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
                    if ($val.Length -ge 2) { $val = $val.Substring(1, $val.Length - 2) }
                }
                $map[$Matches[1]] = $val
            }
        }
    }
    return $map
}

function Save-EnvMap($path, $updates) {
    $lines = if (Test-Path $path) { Get-Content -Encoding UTF8 $path } else { @() }
    $remaining = @{}
    foreach ($k in $updates.Keys) {
        if ($k -match '^[A-Z0-9_]+$') {
            $cleanVal = ([string]$updates[$k]) -replace '[\r\n\0]', ''
            $remaining[$k] = $cleanVal.Trim()
        }
    }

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
    $tmpPath = "$path.tmp"
    [System.IO.File]::WriteAllLines($tmpPath, $newLines, (New-Object System.Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $tmpPath -Destination $path -Force
}

function New-AppIconAssets {
    $bmp = New-Object System.Drawing.Bitmap(64, 64)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)

    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 56, 139, 253))
    $g.FillEllipse($bgBrush, 2, 2, 60, 60)

    $barBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
    $g.FillRectangle($barBrush, 16, 26, 6, 12)
    $g.FillRectangle($barBrush, 26, 16, 6, 32)
    $g.FillRectangle($barBrush, 36, 22, 6, 20)
    $g.FillRectangle($barBrush, 46, 28, 6, 8)

    $g.Dispose()
    $bgBrush.Dispose()
    $barBrush.Dispose()

    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $ms.Position = 0

    $img = New-Object System.Windows.Media.Imaging.BitmapImage
    $img.BeginInit()
    $img.CacheOption = [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad
    $img.StreamSource = $ms
    $img.EndInit()
    $img.Freeze()
    $ms.Dispose()
    return @{ Bitmap = $bmp; ImageSource = $img }
}

$envMap = Read-EnvMap $envFile
$currentKey        = if ($envMap.ContainsKey("GEMINI_API_KEY"))       { $envMap["GEMINI_API_KEY"] }       else { "" }
$currentDir        = if ($envMap.ContainsKey("WATCH_DIR"))            { $envMap["WATCH_DIR"] }            else { Join-Path $scriptDir "inbox" }
$currentIdle       = if ($envMap.ContainsKey("IDLE_TIMEOUT_MINUTES")) { $envMap["IDLE_TIMEOUT_MINUTES"] } else { "60" }
$currentTranscribe = if ($envMap.ContainsKey("TRANSCRIBE_MODEL"))     { $envMap["TRANSCRIBE_MODEL"] }     else { "gemini-transcribe-1" }
$currentSummary    = if ($envMap.ContainsKey("SUMMARY_MODEL"))        { $envMap["SUMMARY_MODEL"] }        else { "gemini-3.5-flash-lite" }
$currentMode       = if ($envMap.ContainsKey("TRANSCRIBE_MODE"))      { $envMap["TRANSCRIBE_MODE"] }      else { "diarize_smart" }
$dashboardPort     = if ($envMap.ContainsKey("DASHBOARD_PORT"))       { $envMap["DASHBOARD_PORT"] }       else { "4789" }

$uiLang = [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName
$regLang = [System.Globalization.CultureInfo]::CurrentCulture.TwoLetterISOLanguageName
$script:isHebrew = ($uiLang -eq 'he') -or ($regLang -eq 'he')

$STRINGS = @{
    en = @{
        WindowTitle      = "Settings – Automatic Lecture Transcriber (v$appVersion)"
        HeaderTitle      = "Automatic Lecture Transcriber"
        HeaderSub        = "v$appVersion · Configure API key, hot folder, models, and speaker diarization"
        LangBtn          = "עברית"
        UpdateBtn        = "Check for Updates"
        CheckingBtn      = "Checking..."
        ApiKeyLbl        = "Gemini API Key (free at aistudio.google.com/apikey)"
        ClearBtn         = "Clear Key"
        ShowBtn          = "Show"
        HideBtn          = "Hide"
        DirLbl           = "Watch Folder (hot folder for video & audio)"
        BrowseBtn        = "Browse..."
        BrowseDesc       = "Select watch folder for automatic transcription"
        TrLbl            = "Transcription Model"
        SumLbl           = "Summary Model"
        RefreshModelsBtn = "Refresh Models"
        LoadingModels    = "Fetching latest models from Gemini API..."
        ModelsLive       = "Live from Gemini API ({0} models available)"
        ModelsDefault    = "Using default model list (add API key or connect to refresh)"
        ModeLbl          = "Transcription & Speaker Diarization Mode"
        Mode0            = "Hybrid (Recommended): Speaker Diarization + Light Cleanup"
        Mode1            = "Speaker Diarization + Timestamps (Verbatim)"
        Mode2            = "Smart Clean Transcript (No Speaker Diarization)"
        IdleLbl          = "Auto-shutdown after idle minutes (0 = never stop)"
        SaveBtn          = "Save Settings"
        CloseBtn         = "Close"
        ClearedMsg       = "API key cleared. Click 'Save Settings' to remove it from .env before sharing."
        ClearedTitle     = "Clear API Key"
        SavedMsg         = "Settings saved! If the service is already running, right-click the tray icon and choose 'Restart Service'."
        SavedTitle       = "Saved"
        UpToDate         = "You are up to date! (v{0} · {1})"
        UpdateAsk        = "Update available (v{0} · {1}):`n{2}`n`nInstall now? Your .env and usage history will be preserved."
        UpdateDone       = "Updated to {0}! Right-click the tray icon -> 'Restart Service' to apply."
        UpdateTitle      = "Updates"
        SrvStopped       = "The background service is not running. Start the transcriber first to use 1-click updates."
        DangerousDirMsg  = "Please choose a dedicated subfolder for lectures (not a drive root, Windows system folder, or top-level user profile)."
        InvalidDirTitle  = "Invalid Watch Folder"
    }
    he = @{
        WindowTitle      = "הגדרות – תמלול הרצאות אוטומטי (v$appVersion)"
        HeaderTitle      = "תמלול הרצאות אוטומטי"
        HeaderSub        = "גרסה v$appVersion · הגדרת מפתח API, תיקיית מעקב, מודלים וחלוקה לדוברים"
        LangBtn          = "EN"
        UpdateBtn        = "בדוק עדכונים"
        CheckingBtn      = "בודק..."
        ApiKeyLbl        = "מפתח Gemini API (חינם ב-aistudio.google.com/apikey)"
        ClearBtn         = "נקה לשיתוף"
        ShowBtn          = "הצג"
        HideBtn          = "הסתר"
        DirLbl           = "תיקיית המעקב (תיקייה חמה לווידיאו ואודיו)"
        BrowseBtn        = "בחר תיקייה..."
        BrowseDesc       = "בחר תיקיית מעקב לתמלול אוטומטי"
        TrLbl            = "מודל תמלול"
        SumLbl           = "מודל סיכום"
        RefreshModelsBtn = "רענן מודלים"
        LoadingModels    = "טוען מודלים עדכניים מ-Gemini API..."
        ModelsLive       = "עודכן בזמן אמת מ-Gemini API ({0} מודלים זמינים)"
        ModelsDefault    = "רשימת ברירת מחדל (הזן מפתח API או בדוק חיבור לרענון)"
        ModeLbl          = "מצב תמלול וחלוקה לדוברים"
        Mode0            = "משולב (מומלץ): חלוקה לדוברים + ניקוי קל"
        Mode1            = "חלוקה לדוברים + חותמות זמן (verbatim)"
        Mode2            = "תמלול חכם נקי (ללא חלוקה לדוברים)"
        IdleLbl          = "כיבוי אוטומטי לאחר דקות ללא קבצים (0 = ללא כיבוי)"
        SaveBtn          = "שמור הגדרות"
        CloseBtn         = "סגור"
        ClearedMsg       = "המפתח נוקה מהשדה. לחץ 'שמור הגדרות' כדי למחוק אותו מ-.env לפני שיתוף."
        ClearedTitle     = "ניקוי מפתח"
        SavedMsg         = "ההגדרות נשמרו בהצלחה! אם השירות כבר רץ ברקע, לחץ קליק ימני על האייקון במגש ובחר 'הפעל מחדש שירות'."
        SavedTitle       = "נשמר"
        UpToDate         = "הגרסה שלך מעודכנת! (v{0} · {1})"
        UpdateAsk        = "נמצא עדכון חדש (v{0} · {1}):`n{2}`n`nלהתקין עכשיו? ה-.env וההיסטוריה שלך יישמרו."
        UpdateDone       = "העדכון הותקן בהצלחה ({0})! לחץ קליק ימני על האייקון במגש -> 'הפעל מחדש שירות'."
        UpdateTitle      = "עדכונים"
        SrvStopped       = "שירות הרקע אינו פועל כרגע. הפעל את התוכנה תחילה כדי להשתמש בעדכון בלחיצה."
        DangerousDirMsg  = "אנא בחר תת-תיקייה ייעודית להרצאות (לא כונן שורש כמו C:\, לא תיקיית מערכת ולא תיקיית המשתמש הראשית)."
        InvalidDirTitle  = "תיקיית מעקב לא תקינה"
    }
}

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Settings – Automatic Lecture Transcriber"
        Width="660" SizeToContent="Height"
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

        <!-- Modern Dark ComboBoxItem -->
        <Style TargetType="ComboBoxItem">
            <Setter Property="Background" Value="#0F172A"/>
            <Setter Property="Foreground" Value="#F1F5F9"/>
            <Setter Property="Padding" Value="10,7"/>
            <Setter Property="FontSize" Value="13"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="ComboBoxItem">
                        <Border x:Name="itemBd" Background="{TemplateBinding Background}" Padding="{TemplateBinding Padding}">
                            <ContentPresenter/>
                        </Border>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsHighlighted" Value="True">
                                <Setter TargetName="itemBd" Property="Background" Value="#334155"/>
                            </Trigger>
                            <Trigger Property="IsSelected" Value="True">
                                <Setter TargetName="itemBd" Property="Background" Value="#1D4ED8"/>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
        </Style>

        <!-- Modern Dark ComboBox -->
        <Style TargetType="ComboBox" x:Key="DarkCombo">
            <Setter Property="Foreground" Value="#F1F5F9"/>
            <Setter Property="Background" Value="#0F172A"/>
            <Setter Property="BorderBrush" Value="#334155"/>
            <Setter Property="BorderThickness" Value="1"/>
            <Setter Property="Height" Value="36"/>
            <Setter Property="FontSize" Value="13"/>
            <Setter Property="MaxDropDownHeight" Value="240"/>
            <Setter Property="SnapsToDevicePixels" Value="True"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="ComboBox">
                        <Grid>
                            <Grid.ColumnDefinitions>
                                <ColumnDefinition Width="*"/>
                                <ColumnDefinition Width="30"/>
                            </Grid.ColumnDefinitions>
                            <Border x:Name="comboBd" Grid.ColumnSpan="2" Background="#0F172A" BorderBrush="#334155" BorderThickness="1" CornerRadius="6"/>
                            <ToggleButton x:Name="ToggleButton" Grid.Column="0" Grid.ColumnSpan="2" Focusable="False" ClickMode="Press" Cursor="Hand"
                                          IsChecked="{Binding Path=IsDropDownOpen, Mode=TwoWay, RelativeSource={RelativeSource TemplatedParent}}">
                                <ToggleButton.Template>
                                    <ControlTemplate TargetType="ToggleButton">
                                        <Border Background="Transparent">
                                            <Grid>
                                                <Grid.ColumnDefinitions>
                                                    <ColumnDefinition Width="*"/>
                                                    <ColumnDefinition Width="30"/>
                                                </Grid.ColumnDefinitions>
                                                <Path Grid.Column="1" HorizontalAlignment="Center" VerticalAlignment="Center"
                                                      Data="M 0 0 L 4.5 5 L 9 0 Z" Fill="#94A3B8"/>
                                            </Grid>
                                        </Border>
                                    </ControlTemplate>
                                </ToggleButton.Template>
                            </ToggleButton>
                            <ContentPresenter x:Name="ContentSite" Grid.Column="0" IsHitTestVisible="False"
                                              Content="{TemplateBinding SelectionBoxItem}"
                                              ContentTemplate="{TemplateBinding SelectionBoxItemTemplate}"
                                              Margin="10,0,4,0" VerticalAlignment="Center" HorizontalAlignment="Left"/>
                            <TextBox x:Name="PART_EditableTextBox" Grid.Column="0" Visibility="Collapsed"
                                     Background="Transparent" Foreground="#F1F5F9" CaretBrush="#38BDF8"
                                     BorderThickness="0" Padding="10,0,4,0" VerticalContentAlignment="Center"
                                     IsReadOnly="{TemplateBinding IsReadOnly}"/>
                            <Popup x:Name="PART_Popup" Placement="Bottom"
                                   PlacementTarget="{Binding RelativeSource={RelativeSource TemplatedParent}}"
                                   IsOpen="{Binding Path=IsDropDownOpen, Mode=TwoWay, RelativeSource={RelativeSource TemplatedParent}}"
                                   AllowsTransparency="True" Focusable="False" StaysOpen="False" PopupAnimation="Slide">
                                <Border x:Name="DropDownBorder" Background="#0F172A" BorderBrush="#475569" BorderThickness="1" CornerRadius="6"
                                        MinWidth="{Binding ActualWidth, RelativeSource={RelativeSource TemplatedParent}}"
                                        MaxHeight="{TemplateBinding MaxDropDownHeight}" Margin="0,3,0,0">
                                    <ScrollViewer VerticalScrollBarVisibility="Auto" SnapsToDevicePixels="True">
                                        <ItemsPresenter KeyboardNavigation.DirectionalNavigation="Contained"/>
                                    </ScrollViewer>
                                </Border>
                            </Popup>
                        </Grid>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsEditable" Value="True">
                                <Setter TargetName="PART_EditableTextBox" Property="Visibility" Value="Visible"/>
                                <Setter TargetName="ContentSite" Property="Visibility" Value="Collapsed"/>
                                <Setter TargetName="ToggleButton" Property="Grid.Column" Value="1"/>
                                <Setter TargetName="ToggleButton" Property="Grid.ColumnSpan" Value="1"/>
                            </Trigger>
                            <Trigger Property="IsDropDownOpen" Value="True">
                                <Setter TargetName="ToggleButton" Property="IsHitTestVisible" Value="False"/>
                                <Setter TargetName="comboBd" Property="BorderBrush" Value="#38BDF8"/>
                            </Trigger>
                            <Trigger Property="IsMouseOver" Value="True">
                                <Setter TargetName="comboBd" Property="BorderBrush" Value="#38BDF8"/>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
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
                <ColumnDefinition Width="Auto"/>
                <ColumnDefinition Width="*"/>
                <ColumnDefinition Width="Auto"/>
            </Grid.ColumnDefinitions>
            <Image x:Name="HeaderIcon" Grid.Column="0" Width="38" Height="38" Margin="0,0,12,0" VerticalAlignment="Center"/>
            <StackPanel Grid.Column="1" VerticalAlignment="Center">
                <TextBlock x:Name="HeaderTitle" Foreground="#F8FAFC" FontSize="19" FontWeight="Bold"/>
                <TextBlock x:Name="HeaderSub" Foreground="#94A3B8" FontSize="12" Margin="0,2,0,0"/>
            </StackPanel>
            <Button x:Name="LangBtn" Grid.Column="2" Style="{StaticResource SecondaryBtn}" VerticalAlignment="Center" Padding="12,6"/>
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
                <Grid Margin="0,0,0,6">
                    <Grid.ColumnDefinitions>
                        <ColumnDefinition Width="*"/>
                        <ColumnDefinition Width="12"/>
                        <ColumnDefinition Width="*"/>
                    </Grid.ColumnDefinitions>
                    <StackPanel Grid.Column="0">
                        <TextBlock x:Name="LblTr" Style="{StaticResource FieldLabel}"/>
                        <ComboBox x:Name="CmbTr" Style="{StaticResource DarkCombo}" IsEditable="True" FlowDirection="LeftToRight"/>
                    </StackPanel>
                    <StackPanel Grid.Column="2">
                        <TextBlock x:Name="LblSum" Style="{StaticResource FieldLabel}"/>
                        <ComboBox x:Name="CmbSum" Style="{StaticResource DarkCombo}" IsEditable="True" FlowDirection="LeftToRight"/>
                    </StackPanel>
                </Grid>
                <Grid Margin="0,0,0,14">
                    <Grid.ColumnDefinitions>
                        <ColumnDefinition Width="*"/>
                        <ColumnDefinition Width="Auto"/>
                    </Grid.ColumnDefinitions>
                    <TextBlock x:Name="TxtModelsStatus" Grid.Column="0" Foreground="#94A3B8" FontSize="11.5" VerticalAlignment="Center"/>
                    <Button x:Name="BtnRefreshModels" Grid.Column="1" Style="{StaticResource SecondaryBtn}" Padding="10,4" FontSize="11.5"/>
                </Grid>

                <!-- Speaker Diarization Mode -->
                <TextBlock x:Name="LblMode" Style="{StaticResource FieldLabel}"/>
                <ComboBox x:Name="CmbMode" Style="{StaticResource DarkCombo}" Margin="0,0,0,14"/>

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
        <Grid Grid.Row="2" Margin="0,16,0,0">
            <Grid.ColumnDefinitions>
                <ColumnDefinition Width="Auto"/>
                <ColumnDefinition Width="*"/>
                <ColumnDefinition Width="Auto"/>
            </Grid.ColumnDefinitions>
            <Button x:Name="BtnUpdate" Grid.Column="0" Style="{StaticResource SecondaryBtn}" MinWidth="135"/>
            <StackPanel Grid.Column="2" Orientation="Horizontal">
                <Button x:Name="BtnClose" Style="{StaticResource SecondaryBtn}" Margin="0,0,10,0" MinWidth="95"/>
                <Button x:Name="BtnSave" Style="{StaticResource PrimaryBtn}" MinWidth="145"/>
            </StackPanel>
        </Grid>
    </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)

# Apply custom blue waveform icon to Window title bar, Windows Taskbar (Win32 WM_SETICON), and header
$iconAssets = New-AppIconAssets
$script:appIconBitmap = $iconAssets.Bitmap
$script:appHIcon = [IntPtr]::Zero
$appIconImg = $iconAssets.ImageSource
$window.Icon = $appIconImg
$window.Add_SourceInitialized({
    try {
        $hwnd = (New-Object System.Windows.Interop.WindowInteropHelper($window)).Handle
        $script:appHIcon = $script:appIconBitmap.GetHicon()
        [TaskbarIconHelper]::SendMessage($hwnd, 0x0080, [IntPtr]1, $script:appHIcon) | Out-Null
        [TaskbarIconHelper]::SendMessage($hwnd, 0x0080, [IntPtr]0, $script:appHIcon) | Out-Null
    } catch {}
})
$window.Add_Closed({
    try {
        if ($script:appHIcon -ne [IntPtr]::Zero) {
            [TaskbarIconHelper]::DestroyIcon($script:appHIcon) | Out-Null
            $script:appHIcon = [IntPtr]::Zero
        }
        if ($script:appIconBitmap) {
            $script:appIconBitmap.Dispose()
            $script:appIconBitmap = $null
        }
    } catch {}
})

$RootGrid         = $window.FindName("RootGrid")
$HeaderIcon       = $window.FindName("HeaderIcon")
$HeaderTitle      = $window.FindName("HeaderTitle")
$HeaderSub        = $window.FindName("HeaderSub")
$LangBtn          = $window.FindName("LangBtn")
$LblApiKey        = $window.FindName("LblApiKey")
$PwdApiKey        = $window.FindName("PwdApiKey")
$TxtApiKey        = $window.FindName("TxtApiKey")
$BtnToggleKey     = $window.FindName("BtnToggleKey")
$BtnClearKey      = $window.FindName("BtnClearKey")
$LblDir           = $window.FindName("LblDir")
$TxtDir           = $window.FindName("TxtDir")
$BtnBrowse        = $window.FindName("BtnBrowse")
$LblTr            = $window.FindName("LblTr")
$CmbTr            = $window.FindName("CmbTr")
$LblSum           = $window.FindName("LblSum")
$CmbSum           = $window.FindName("CmbSum")
$TxtModelsStatus  = $window.FindName("TxtModelsStatus")
$BtnRefreshModels = $window.FindName("BtnRefreshModels")
$LblMode          = $window.FindName("LblMode")
$CmbMode          = $window.FindName("CmbMode")
$LblIdle          = $window.FindName("LblIdle")
$TxtIdle          = $window.FindName("TxtIdle")
$BtnUpdate        = $window.FindName("BtnUpdate")
$BtnSave          = $window.FindName("BtnSave")
$BtnClose         = $window.FindName("BtnClose")

$HeaderIcon.Source = $appIconImg

$MODE_VALUES = @("diarize_smart", "diarize_verbatim", "smart")

$PwdApiKey.Password = $currentKey
$TxtApiKey.Text = $currentKey
$TxtDir.Text = $currentDir
$TxtIdle.Text = $currentIdle
$script:showingKey = $false
$script:modelsSource = "default"
$script:modelsLiveCount = 0

function Get-T {
    if ($script:isHebrew) { return $STRINGS["he"] }
    return $STRINGS["en"]
}

function Set-ComboModels($combo, $models, $preserveText) {
    $keep = if ($preserveText) { $preserveText } else { $combo.Text }
    $combo.Items.Clear()
    foreach ($m in $models) {
        if ($m) { [void]$combo.Items.Add([string]$m) }
    }
    $combo.Text = $keep
}

$defaultTrModels = @("gemini-transcribe-1", "gemini-3.5-flash-lite", "gemini-3.8-flash")
$defaultSumModels = @("gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-4-hydrogen", "gemini-4-neon")
Set-ComboModels $CmbTr $defaultTrModels $currentTranscribe
Set-ComboModels $CmbSum $defaultSumModels $currentSummary

$selectedModeIdx = [Array]::IndexOf($MODE_VALUES, $currentMode)
if ($selectedModeIdx -lt 0) { $selectedModeIdx = 0 }

function Update-ModelsStatusLabel {
    $t = Get-T
    if ($script:modelsSource -eq "live") {
        $TxtModelsStatus.Text = [string]::Format($t.ModelsLive, $script:modelsLiveCount)
        $TxtModelsStatus.Foreground = [System.Windows.Media.BrushConverter]::new().ConvertFromString("#4ADE80")
    } elseif ($script:modelsSource -eq "loading") {
        $TxtModelsStatus.Text = $t.LoadingModels
        $TxtModelsStatus.Foreground = [System.Windows.Media.BrushConverter]::new().ConvertFromString("#38BDF8")
    } else {
        $TxtModelsStatus.Text = $t.ModelsDefault
        $TxtModelsStatus.Foreground = [System.Windows.Media.BrushConverter]::new().ConvertFromString("#94A3B8")
    }
}

function Load-LiveModels {
    $BtnRefreshModels.IsEnabled = $false
    $script:modelsSource = "loading"
    Update-ModelsStatusLabel

    $trList = $null
    $sumList = $null
    $source = "default"

    # 1. Try local dashboard server first if running
    try {
        $res = Invoke-RestMethod -Uri "http://127.0.0.1:$dashboardPort/api/models" -TimeoutSec 4 -ErrorAction Stop
        if ($res -and $res.source -eq "live" -and $res.summaryModels) {
            $trList = @($res.transcribeModels)
            $sumList = @($res.summaryModels)
            $source = "live"
        }
    } catch {}

    # 2. Fallback: query Gemini API directly if background service is stopped
    if ($source -ne "live") {
        $key = if ($script:showingKey) { $TxtApiKey.Text.Trim() } else { $PwdApiKey.Password.Trim() }
        if ($key -and $key -ne "your_gemini_api_key_here") {
            try {
                [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
                $headers = @{ "x-goog-api-key" = $key }
                $apiRes = Invoke-RestMethod -Uri "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200" -Headers $headers -TimeoutSec 8 -ErrorAction Stop
                $rawModels = @($apiRes.models)
                $trFound = New-Object System.Collections.Generic.List[string]
                $sumFound = New-Object System.Collections.Generic.List[string]
                $excludeRegex = 'embedding|imagen|veo|lyria|tts|image|live|robotics|aqa|bisheng|nano-banana|genie|decision'
                foreach ($m in $rawModels) {
                    $id = ([string]$m.name) -replace '^models/', ''
                    if (-not $id) { continue }
                    $lower = $id.ToLowerInvariant()
                    $methods = @($m.supportedGenerationMethods)
                    if ($lower -like '*transcribe*' -and $lower -notlike '*live*') {
                        $trFound.Add($id)
                        continue
                    }
                    if (-not $lower.StartsWith('gemini-')) { continue }
                    if ($lower -match $excludeRegex) { continue }
                    if ($methods.Count -gt 0 -and ($methods -notcontains 'generateContent')) { continue }
                    $sumFound.Add($id)
                }
                $trSorted = @($trFound | Sort-Object -Descending -Unique)
                $sumSorted = @($sumFound | Sort-Object -Descending -Unique)
                if ($sumSorted.Count -gt 0) {
                    $topSum = $sumSorted | Select-Object -First 6
                    $trList = @($trSorted + $topSum | Select-Object -Unique)
                    $sumList = $sumSorted
                    $source = "live"
                }
            } catch {}
        }
    }

    if ($source -eq "live") {
        Set-ComboModels $CmbTr $trList $CmbTr.Text
        Set-ComboModels $CmbSum $sumList $CmbSum.Text
        $script:modelsSource = "live"
        $script:modelsLiveCount = $sumList.Count
    } else {
        $script:modelsSource = "default"
        $script:modelsLiveCount = 0
    }
    Update-ModelsStatusLabel
    $BtnRefreshModels.IsEnabled = $true
}

function Apply-Language {
    $langKey = if ($script:isHebrew) { "he" } else { "en" }
    $t = $STRINGS[$langKey]
    $window.Title = $t.WindowTitle
    $RootGrid.FlowDirection = if ($script:isHebrew) { [System.Windows.FlowDirection]::RightToLeft } else { [System.Windows.FlowDirection]::LeftToRight }
    $HeaderTitle.Text = $t.HeaderTitle
    $HeaderSub.Text = $t.HeaderSub
    $LangBtn.Content = $t.LangBtn
    $BtnUpdate.Content = $t.UpdateBtn
    $LblApiKey.Text = $t.ApiKeyLbl
    $BtnClearKey.Content = $t.ClearBtn
    $BtnToggleKey.Content = if ($script:showingKey) { $t.HideBtn } else { $t.ShowBtn }
    $LblDir.Text = $t.DirLbl
    $BtnBrowse.Content = $t.BrowseBtn
    $LblTr.Text = $t.TrLbl
    $LblSum.Text = $t.SumLbl
    $BtnRefreshModels.Content = $t.RefreshModelsBtn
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
    Update-ModelsStatusLabel
}

Apply-Language

$window.Add_ContentRendered({ Load-LiveModels })
$BtnRefreshModels.Add_Click({ Load-LiveModels })

$LangBtn.Add_Click({
    $script:isHebrew = -not $script:isHebrew
    Apply-Language
})

$BtnUpdate.Add_Click({
    $t = Get-T
    $BtnUpdate.IsEnabled = $false
    $BtnUpdate.Content = $t.CheckingBtn
    try {
        $baseUrl = "http://127.0.0.1:$dashboardPort"
        $res = Invoke-RestMethod -Uri "$baseUrl/api/update/check" -TimeoutSec 10 -ErrorAction Stop
        if (-not $res.configured) {
            [System.Windows.MessageBox]::Show($res.message, $t.UpdateTitle, "OK", "Information") | Out-Null
        } elseif (-not $res.hasUpdate) {
            $msg = [string]::Format($t.UpToDate, $res.remoteVersion, $res.remoteCommit)
            [System.Windows.MessageBox]::Show($msg, $t.UpdateTitle, "OK", "Information") | Out-Null
        } else {
            $ask = [string]::Format($t.UpdateAsk, $res.remoteVersion, $res.remoteCommit, $res.commitMessage)
            $choice = [System.Windows.MessageBox]::Show($ask, $t.UpdateTitle, "YesNo", "Question")
            if ($choice -eq [System.Windows.MessageBoxResult]::Yes) {
                $up = Invoke-RestMethod -Uri "$baseUrl/api/update/apply" -Method Post -Headers (Get-SessionHeaders) -TimeoutSec 60 -ErrorAction Stop
                $doneMsg = [string]::Format($t.UpdateDone, $up.commit)
                [System.Windows.MessageBox]::Show($doneMsg, $t.UpdateTitle, "OK", "Information") | Out-Null
            }
        }
    } catch {
        [System.Windows.MessageBox]::Show($t.SrvStopped, $t.UpdateTitle, "OK", "Warning") | Out-Null
    } finally {
        $BtnUpdate.IsEnabled = $true
        $BtnUpdate.Content = $t.UpdateBtn
    }
})

$BtnToggleKey.Add_Click({
    $t = Get-T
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
    $t = Get-T
    $PwdApiKey.Password = ""
    $TxtApiKey.Text = ""
    [System.Windows.MessageBox]::Show($t.ClearedMsg, $t.ClearedTitle, "OK", "Information") | Out-Null
})

$BtnBrowse.Add_Click({
    $t = Get-T
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = $t.BrowseDesc
    if (Test-Path -LiteralPath $TxtDir.Text) { $dlg.SelectedPath = $TxtDir.Text }
    if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $TxtDir.Text = $dlg.SelectedPath
    }
})

function Test-DangerousWatchDir($dirPath) {
    if (-not $dirPath) { return $true }
    try {
        $full = [System.IO.Path]::GetFullPath($dirPath).TrimEnd('\', '/').ToLowerInvariant()
        $root = [System.IO.Path]::GetPathRoot($full).TrimEnd('\', '/').ToLowerInvariant()
        if ($full -eq $root) { return $true }
        $homeNorm = [System.IO.Path]::GetFullPath($env:USERPROFILE).TrimEnd('\', '/').ToLowerInvariant()
        if ($full -eq $homeNorm) { return $true }
        $blocked = @('c:\users', 'c:\windows', 'c:\program files', 'c:\program files (x86)', 'c:\programdata')
        return ($blocked -contains $full)
    } catch {
        return $true
    }
}

$BtnSave.Add_Click({
    $t = Get-T
    $finalKey = if ($script:showingKey) { $TxtApiKey.Text.Trim() } else { $PwdApiKey.Password.Trim() }
    $newDir = $TxtDir.Text.Trim()
    if (Test-DangerousWatchDir $newDir) {
        [System.Windows.MessageBox]::Show($t.DangerousDirMsg, $t.InvalidDirTitle, "OK", "Warning") | Out-Null
        return
    }
    $modeIdx = if ($CmbMode.SelectedIndex -ge 0) { $CmbMode.SelectedIndex } else { 0 }
    $modeVal = $MODE_VALUES[$modeIdx]
    $idleVal = 60
    [void][int]::TryParse($TxtIdle.Text.Trim(), [ref]$idleVal)
    if ($idleVal -lt 0) { $idleVal = 0 }
    if ($idleVal -gt 1440) { $idleVal = 1440 }

    $trModelClean = (($CmbTr.Text.Trim() -replace '^models/', '').ToLower() -replace '\s+', '-' -replace '-+', '-')
    $sumModelClean = (($CmbSum.Text.Trim() -replace '^models/', '').ToLower() -replace '\s+', '-' -replace '-+', '-')
    if (-not $trModelClean) { $trModelClean = "gemini-transcribe-1" }
    if (-not $sumModelClean) { $sumModelClean = "gemini-3.5-flash-lite" }

    Save-EnvMap $envFile @{
        "GEMINI_API_KEY"       = $finalKey
        "WATCH_DIR"            = $newDir
        "TRANSCRIBE_MODEL"     = $trModelClean
        "SUMMARY_MODEL"        = $sumModelClean
        "TRANSCRIBE_MODE"      = $modeVal
        "IDLE_TIMEOUT_MINUTES" = [string]$idleVal
    }

    if ($newDir -and (Test-Path -LiteralPath $newDir)) {
        try {
            $ws = New-Object -ComObject WScript.Shell
            $s = $ws.CreateShortcut((Join-Path $newDir "Start Transcriber.lnk"))
            $s.TargetPath = "wscript.exe"
            $s.Arguments = "`"$(Join-Path $scriptDir 'start_tray.vbs')`""
            $s.WorkingDirectory = $scriptDir
            $icoFile = Join-Path $scriptDir "app.ico"
            if (Test-Path -LiteralPath $icoFile) {
                $s.IconLocation = "$icoFile,0"
            } else {
                $s.IconLocation = "shell32.dll,168"
            }
            $s.Description = "Launch Automatic Lecture Transcriber"
            $s.Save()

            $p = $ws.CreateShortcut((Join-Path $newDir "Export Transcript to PDF.lnk"))
            $p.TargetPath = "wscript.exe"
            $p.Arguments = "`"$(Join-Path $scriptDir 'export_pdf.vbs')`""
            $p.WorkingDirectory = $scriptDir
            $p.IconLocation = "shell32.dll,70"
            $p.Description = "Convert Markdown lecture transcripts to clean PDF"
            $p.Save()
        } catch {}
    }

    [System.Windows.MessageBox]::Show($t.SavedMsg, $t.SavedTitle, "OK", "Information") | Out-Null
    $window.Close()
})

$BtnClose.Add_Click({ $window.Close() })

[void]$window.ShowDialog()
