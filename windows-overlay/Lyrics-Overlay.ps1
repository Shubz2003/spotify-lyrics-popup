# Spotify Lyrics Overlay for Windows - transparent, always-on-top lyrics card over every app.
# No install, no Node, no .exe: this is a plain script for the Windows PowerShell 5.1 that ships with Windows.
#
# Standalone: reads what's playing from Windows media controls (Spotify desktop app, or the Spotify web player
# in Brave/Chrome/Edge) and fetches synced lyrics from LRCLIB (https://lrclib.net).
# Optional: the companion browser extension POSTs richer data to http://127.0.0.1:38457/state and takes priority.
#
# NOTE for editors: PowerShell variable names are case-insensitive ($p and $P are the same variable).

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms, System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class LyricsNative {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v);
}
'@
[void][LyricsNative]::SetProcessDPIAware()   # crisp text on scaled displays

# ---- single instance ----
$mutexCreated = $false
$script:mutex = New-Object System.Threading.Mutex($true, 'Local\SpotifyLyricsOverlay', [ref]$mutexCreated)
if (-not $mutexCreated) { exit }

# ---- settings ----
$dataDir = Join-Path $env:APPDATA 'SpotifyLyricsOverlay'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$settingsFile = Join-Path $dataDir 'settings.json'
$logFile = Join-Path $dataDir 'error.log'
$script:lastLog = ''
function Write-Log($msg) {
  # tiny error log (only writes when the message changes, keeps the last ~100KB)
  try {
    if ($msg -eq $script:lastLog) { return }
    $script:lastLog = $msg
    if ((Test-Path $logFile) -and (Get-Item $logFile).Length -gt 100000) { Remove-Item $logFile -Force }
    Add-Content -Path $logFile -Value ("{0} {1}" -f (Get-Date -Format 's'), $msg)
  } catch { }
}
$Cfg = @{ w = 400; h = 162; font = 15; opacity = 0.85; offset = 0; x = $null; y = $null }
if (Test-Path $settingsFile) {
  try {
    $saved = Get-Content $settingsFile -Raw | ConvertFrom-Json
    foreach ($key in @($Cfg.Keys)) { if ($null -ne $saved.$key) { $Cfg[$key] = $saved.$key } }
  } catch { }
}
function Save-Settings { try { ($Cfg | ConvertTo-Json) | Set-Content -Path $settingsFile -Encoding UTF8 } catch { } }
function NowMs { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

$Sym = @{ Note = [string][char]0x266A; Half = [string][char]0x25D4; Full = [string][char]0x25CF; Cross = [string][char]0x2715; Minus = [string][char]0x2212; Dash = [string][char]0x2014 }

# ---- window ----
$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowInTaskbar="False"
        ResizeMode="NoResize" ShowActivated="False" Focusable="False" Width="400" Height="162"
        FontFamily="Segoe UI" UseLayoutRounding="True" SnapsToDevicePixels="True">
  <Border x:Name="Card" CornerRadius="14" Background="#D9121212" BorderBrush="#22FFFFFF" BorderThickness="1" Cursor="SizeAll">
    <Grid>
      <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="*"/></Grid.RowDefinitions>
      <DockPanel Grid.Row="0" LastChildFill="True" Margin="10,8,8,2">
        <Border x:Name="PlayBtn" DockPanel.Dock="Left" Width="22" Height="22" CornerRadius="11" Background="#1ED760" Margin="0,0,8,0" Cursor="Hand">
          <Grid>
            <Path x:Name="PauseIcon" Fill="#121212" Data="M3.5,2 L7,2 L7,14 L3.5,14 Z M9,2 L12.5,2 L12.5,14 L9,14 Z" Stretch="Uniform" Width="10" Height="10" HorizontalAlignment="Center" VerticalAlignment="Center"/>
            <Path x:Name="PlayIcon" Fill="#121212" Data="M4,2.5 L4,13.5 L13.5,8 Z" Stretch="Uniform" Width="10" Height="10" HorizontalAlignment="Center" VerticalAlignment="Center" Visibility="Collapsed"/>
          </Grid>
        </Border>
        <StackPanel x:Name="Tools" DockPanel.Dock="Right" Orientation="Horizontal" VerticalAlignment="Center" Opacity="0">
          <TextBlock x:Name="BtnFontMinus" Padding="6,2" Margin="1,0" Background="#14FFFFFF" Foreground="#CCFFFFFF" FontSize="11" Cursor="Hand" ToolTip="Smaller text"/>
          <TextBlock x:Name="BtnFontPlus" Padding="6,2" Margin="1,0" Background="#14FFFFFF" Foreground="#CCFFFFFF" FontSize="11" Cursor="Hand" ToolTip="Larger text"/>
          <TextBlock x:Name="BtnLess" Padding="6,2" Margin="1,0" Background="#14FFFFFF" Foreground="#CCFFFFFF" FontSize="11" Cursor="Hand" ToolTip="More see-through"/>
          <TextBlock x:Name="BtnMore" Padding="6,2" Margin="1,0" Background="#14FFFFFF" Foreground="#CCFFFFFF" FontSize="11" Cursor="Hand" ToolTip="More solid"/>
          <TextBlock x:Name="BtnClose" Padding="6,2" Margin="1,0" Background="#14FFFFFF" Foreground="#CCFFFFFF" FontSize="11" Cursor="Hand" ToolTip="Close (click the tray icon to bring it back)"/>
        </StackPanel>
        <TextBlock x:Name="Title" Foreground="#E0FFFFFF" FontSize="11" VerticalAlignment="Center" TextTrimming="CharacterEllipsis">
          <TextBlock.Effect><DropShadowEffect ShadowDepth="0" BlurRadius="4" Color="#000000" Opacity="1"/></TextBlock.Effect>
        </TextBlock>
      </DockPanel>
      <StackPanel Grid.Row="1" VerticalAlignment="Center" Margin="12,0,12,12">
        <StackPanel.Effect><DropShadowEffect ShadowDepth="0" BlurRadius="4" Color="#000000" Opacity="1"/></StackPanel.Effect>
        <TextBlock x:Name="Prev" Foreground="#B0FFFFFF" FontSize="12" TextAlignment="Center" TextTrimming="CharacterEllipsis"/>
        <TextBlock x:Name="Cur" Foreground="#FFFFFFFF" FontSize="17" FontWeight="Bold" TextAlignment="Center" TextWrapping="Wrap" Margin="0,4"/>
        <TextBlock x:Name="Next" Foreground="#B0FFFFFF" FontSize="12" TextAlignment="Center" TextTrimming="CharacterEllipsis"/>
      </StackPanel>
      <Border x:Name="Grip" Grid.Row="1" HorizontalAlignment="Right" VerticalAlignment="Bottom" Width="18" Height="18" Background="Transparent" Cursor="SizeNWSE" Opacity="0">
        <Path Data="M14,4 L4,14 M14,9 L9,14" Stroke="#99FFFFFF" StrokeThickness="1.5"/>
      </Border>
    </Grid>
  </Border>
</Window>
'@
$win = [Windows.Markup.XamlReader]::Parse($xaml)
foreach ($name in 'Card','PlayBtn','PauseIcon','PlayIcon','Tools','BtnFontMinus','BtnFontPlus','BtnLess','BtnMore','BtnClose','Title','Prev','Cur','Next','Grip') {
  Set-Variable -Name ('ui' + $name) -Value $win.FindName($name)
}
$uiBtnFontMinus.Text = 'A' + $Sym.Minus
$uiBtnFontPlus.Text = 'A+'
$uiBtnLess.Text = $Sym.Half
$uiBtnMore.Text = $Sym.Full
$uiBtnClose.Text = $Sym.Cross

$work = [System.Windows.SystemParameters]::WorkArea
$win.Width = [Math]::Max(220.0, [double]$Cfg.w)
$win.Height = [Math]::Max(90.0, [double]$Cfg.h)
$vx = [System.Windows.SystemParameters]::VirtualScreenLeft; $vy = [System.Windows.SystemParameters]::VirtualScreenTop
$vw = [System.Windows.SystemParameters]::VirtualScreenWidth; $vh = [System.Windows.SystemParameters]::VirtualScreenHeight
$onScreen = ($null -ne $Cfg.x) -and ($null -ne $Cfg.y) -and ($Cfg.x -gt $vx - $win.Width + 80) -and ($Cfg.x -lt $vx + $vw - 80) -and ($Cfg.y -gt $vy) -and ($Cfg.y -lt $vy + $vh - 40)
if ($onScreen) { $win.Left = [double]$Cfg.x; $win.Top = [double]$Cfg.y }
else { $win.Left = $work.Left + ($work.Width - $win.Width) / 2; $win.Top = $work.Bottom - $win.Height - 24 }

function Apply-Look {
  $alpha = [byte][Math]::Round(255 * [Math]::Min(1.0, [Math]::Max(0.1, [double]$Cfg.opacity)))
  $uiCard.Background = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromArgb($alpha, 18, 18, 18))
  $f = [double]$Cfg.font
  $uiTitle.FontSize = $f * 0.75
  $uiCur.FontSize = $f * 1.15
  $uiPrev.FontSize = $f * 0.8
  $uiNext.FontSize = $f * 0.8
}
Apply-Look

# click-through: the window ignores the mouse unless the pointer is over the visible card
$script:hwnd = [IntPtr]::Zero
$script:clickThrough = $null
$win.Add_SourceInitialized({
  $script:hwnd = (New-Object System.Windows.Interop.WindowInteropHelper($win)).Handle
  $ex = [LyricsNative]::GetWindowLong($script:hwnd, -20)
  [void][LyricsNative]::SetWindowLong($script:hwnd, -20, ($ex -bor 0x80 -bor 0x08000000))   # tool window, never takes focus
})
function Set-ClickThrough([bool]$on) {
  if ($script:hwnd -eq [IntPtr]::Zero -or $script:clickThrough -eq $on) { return }
  $script:clickThrough = $on
  $ex = [LyricsNative]::GetWindowLong($script:hwnd, -20)
  if ($on) { $ex = $ex -bor 0x20 } else { $ex = $ex -band (-bnot 0x20) }
  [void][LyricsNative]::SetWindowLong($script:hwnd, -20, $ex)
}

# ---- drag / resize / buttons ----
$script:dragging = $false
$script:resizing = $false
$uiCard.Add_MouseLeftButtonDown({
  param($sender, $e)
  if ($e.Handled) { return }
  $script:dragging = $true
  try { $win.DragMove() } catch { }
  $script:dragging = $false
  $Cfg.x = $win.Left; $Cfg.y = $win.Top
  Save-Settings
})
$uiGrip.Add_MouseLeftButtonDown({ param($sender, $e) $e.Handled = $true; $script:resizing = $true; [void]$uiGrip.CaptureMouse() })
$uiGrip.Add_MouseMove({
  if ($script:resizing) {
    $pt = [System.Windows.Input.Mouse]::GetPosition($win)
    $win.Width = [Math]::Max(220.0, $pt.X + 9)
    $win.Height = [Math]::Max(90.0, $pt.Y + 9)
  }
})
$uiGrip.Add_MouseLeftButtonUp({
  if ($script:resizing) {
    $script:resizing = $false
    $uiGrip.ReleaseMouseCapture()
    $Cfg.w = $win.Width; $Cfg.h = $win.Height
    Save-Settings
  }
})
function Bind-Button($element, [scriptblock]$action) {
  $element.Add_MouseLeftButtonDown({ param($sender, $e) $e.Handled = $true })
  $element.Add_MouseLeftButtonUp($action)
}
Bind-Button $uiBtnFontMinus { $Cfg.font = [Math]::Max(9, $Cfg.font - 1); Apply-Look; Save-Settings }
Bind-Button $uiBtnFontPlus  { $Cfg.font = [Math]::Min(44, $Cfg.font + 1); Apply-Look; Save-Settings }
Bind-Button $uiBtnLess      { $Cfg.opacity = [Math]::Max(0.1, [Math]::Round([double]$Cfg.opacity - 0.1, 2)); Apply-Look; Save-Settings }
Bind-Button $uiBtnMore      { $Cfg.opacity = [Math]::Min(1.0, [Math]::Round([double]$Cfg.opacity + 0.1, 2)); Apply-Look; Save-Settings }
Bind-Button $uiBtnClose     { $script:dismissedAt = NowMs; $script:sig = '' }
Bind-Button $uiPlayBtn      { Toggle-Playback }

# ---- Windows media controls (SMTC) ----
$script:mgr = $null
$asTaskMethod = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*' })[0]
function Await($operation, $resultType) {
  $task = $asTaskMethod.MakeGenericMethod($resultType).Invoke($null, @($operation))
  [void]$task.Wait(5000)
  $task.Result
}
try {
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $MgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
  $PropsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
  $script:mgr = Await ($MgrType::RequestAsync()) $MgrType
} catch { }

$script:sessions = @()
function Poll-Media {
  if ($null -eq $script:mgr) { return }
  $found = @()
  try {
    foreach ($sess in @($script:mgr.GetSessions())) {
      $props = Await ($sess.TryGetMediaPropertiesAsync()) $PropsType
      $info = $sess.GetPlaybackInfo()
      $tl = $sess.GetTimelineProperties()
      $posMs = 0; $endMs = 0; $updMs = 0
      if ($tl) {
        $posMs = [int64]$tl.Position.TotalMilliseconds
        $endMs = [int64]$tl.EndTime.TotalMilliseconds
        $updMs = ([DateTimeOffset]$tl.LastUpdatedTime).ToUnixTimeMilliseconds()
      }
      $found += [pscustomobject]@{
        app = $sess.SourceAppUserModelId; title = $props.Title; artist = $props.Artist
        status = "$($info.PlaybackStatus)"; type = "$($info.PlaybackType)"
        pos = $posMs; end = $endMs; updated = $updMs
      }
    }
  } catch { }
  $script:sessions = $found
}

function Toggle-Playback {
  try {
    # Spotify desktop app -> its session; Spotify in the browser -> the browser session carrying the same title
    $target = $script:loc.app
    $extFresh = $script:ext -and $script:ext.now -and ((NowMs) - $script:extAt) -lt 12000
    if ($extFresh) {
      $match = $script:sessions | Where-Object { $_.title -eq $script:ext.now.title } | Select-Object -First 1
      if ($match) { $target = $match.app }
    }
    if ($target) {
      foreach ($sess in @($script:mgr.GetSessions())) {
        if ($sess.SourceAppUserModelId -eq $target) { [void]$sess.TryTogglePlayPauseAsync(); return }
      }
    }
  } catch { }
}

# ---- state: Windows media controls (local) and optional extension push ----
$script:loc = @{ now = $null; lyrics = $null; app = $null }
$script:est = $null
$script:ext = $null
$script:extAt = 0
$script:shownAt = 0
$script:dismissedAt = 0
$script:preview = $false
$script:cache = @{}
$script:fetch = $null
$script:sig = ''

function Update-Local {
  # Spotify only: the Spotify desktop app is read here; Spotify in a browser comes from the extension
  # (which only reads open.spotify.com). Everything else (YouTube, other players) is ignored.
  $ok = @($script:sessions | Where-Object { $_.title -and $_.app -match 'spotify' -and ($_.status -eq 'Playing' -or $_.status -eq 'Paused') })
  if (-not $ok.Count) { $script:loc.now = $null; $script:loc.app = $null; $script:est = $null; return }
  $pick = $ok | Sort-Object -Descending -Property @{ Expression = { if ($_.status -eq 'Playing') { 1 } else { 0 } } } | Select-Object -First 1
  $artists = @(($pick.artist -split '\s*[,;&]\s*') | Where-Object { $_ })
  if (-not $artists.Count) { $artists = @([string]$pick.artist) }
  $key = $pick.title + '|' + $artists[0]
  $playing = ($pick.status -eq 'Playing')
  $nowMs = NowMs
  if ($pick.end -gt 0) {
    # the player reports a timeline: position at its last update + time elapsed since
    $posMs = $pick.pos
    if ($playing) { $posMs += [Math]::Max(0, $nowMs - $pick.updated) }
    $script:est = $null
  } else {
    # no timeline: count time ourselves from the start of the track
    if ($null -eq $script:est -or $script:est.key -ne $key) { $script:est = @{ key = $key; pos = 0; at = $nowMs; playing = $playing } }
    else {
      if ($script:est.playing) { $script:est.pos += $nowMs - $script:est.at }
      $script:est.at = $nowMs; $script:est.playing = $playing
    }
    $posMs = $script:est.pos
  }
  $script:loc.app = $pick.app
  $script:loc.now = @{ key = $key; title = $pick.title; artists = $artists; playing = $playing; posMs = $posMs; anchor = $nowMs; durationMs = $pick.end }
  $lyr = $script:loc.lyrics
  if ($null -eq $lyr -or $lyr.key -ne $key -or ($lyr.status -eq 'error' -and ($nowMs - $lyr.at) -gt 15000)) { Start-Lyrics $script:loc.now }
}

# ---- lyrics (fetched on a background runspace so the card never freezes) ----
$LyricsScript = @'
param($Title, $Artists, $DurMs)
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Api = 'https://lrclib.net/api'
$UA = 'SpotifyLyricsOverlay/1.0 (https://github.com/Shubz2003/spotify-lyrics-popup)'
function Get-Json($path, $params) {
  $pairs = foreach ($entry in $params.GetEnumerator()) { $entry.Key + '=' + [uri]::EscapeDataString([string]$entry.Value) }
  $url = $Api + '/' + $path + '?' + ($pairs -join '&')
  $req = [System.Net.HttpWebRequest]::Create($url)
  $req.UserAgent = $UA; $req.Timeout = 8000
  try { $resp = $req.GetResponse() }
  catch [System.Net.WebException] {
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 404) { return $null }
    throw
  }
  $reader = New-Object System.IO.StreamReader($resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
  $text = $reader.ReadToEnd(); $reader.Close(); $resp.Close()
  return ($text | ConvertFrom-Json)
}
function Clean-Title($text) { ($text -replace '\s*[\(\[].*?[\)\]]', '' -replace '\s+-\s+.*$', '').Trim() }
function Norm($text) { (([string]$text).ToLowerInvariant().Normalize([System.Text.NormalizationForm]::FormKD) -replace '[^\p{L}\p{N}]+', ' ').Trim() }
function Same-Song($r, $song, $names) {
  $t1 = Norm (Clean-Title $song); $t2 = Norm (Clean-Title $r.trackName)
  $titleOk = $t1 -and $t2 -and ($t1 -eq $t2 -or $t1.Contains($t2) -or $t2.Contains($t1))
  $a2 = Norm $r.artistName
  $artistOk = $false
  foreach ($nm in $names) { $a1 = Norm $nm; if ($a1 -and $a2 -and ($a1 -eq $a2 -or $a1.Contains($a2) -or $a2.Contains($a1))) { $artistOk = $true } }
  return ($titleOk -and $artistOk)
}
function Parse-Lrc($text) {
  $lines = New-Object System.Collections.ArrayList
  foreach ($raw in ($text -split '\r?\n')) {
    $stamps = [regex]::Matches($raw, '\[(\d+):(\d+(?:[.:]\d+)?)\]')
    if (-not $stamps.Count) { continue }
    $line = ([regex]::Replace([regex]::Replace($raw, '\[[^\]]*\]', ''), '<[^>]*>', '')).Trim()
    foreach ($m in $stamps) {
      $secs = [double]::Parse($m.Groups[2].Value.Replace(':', '.'), [Globalization.CultureInfo]::InvariantCulture)
      [void]$lines.Add([pscustomobject]@{ t = [int][Math]::Round(([int]$m.Groups[1].Value * 60 + $secs) * 1000); text = $line })
    }
  }
  return @($lines | Sort-Object -Property t)
}
try {
  $artist = $Artists[0]
  $dur = 0
  if ($DurMs -gt 0) { $dur = [int][Math]::Round($DurMs / 1000) }
  $query = @{ track_name = $Title; artist_name = $artist }
  if ($dur) { $query.duration = $dur }
  $hit = Get-Json 'get' $query
  if (-not $hit) {
    $cleanTitle = Clean-Title $Title
    $all = @()
    $all += @(Get-Json 'search' @{ track_name = $cleanTitle; artist_name = $artist })
    $all += @(Get-Json 'search' @{ q = ($cleanTitle + ' ' + $artist) })
    $all = @($all | Where-Object { $_ -and (Same-Song $_ $Title $Artists) })
    $pool = $all
    if ($dur) {
      $close = @($all | Where-Object { [Math]::Abs($_.duration - $dur) -le 5 })
      if ($close.Count) { $pool = $close }
    }
    $hit = $pool | Where-Object { $_.syncedLyrics } | Select-Object -First 1
    if (-not $hit) { $hit = $pool | Where-Object { $_.plainLyrics } | Select-Object -First 1 }
    if (-not $hit) { $hit = $pool | Select-Object -First 1 }
  }
  if (-not $hit) { return [pscustomobject]@{ status = 'none' } }
  if ($hit.instrumental) { return [pscustomobject]@{ status = 'instrumental' } }
  if ($hit.syncedLyrics) {
    $parsed = Parse-Lrc $hit.syncedLyrics
    if ($parsed.Count) { return [pscustomobject]@{ status = 'ok'; lines = $parsed } }
  }
  if ($hit.plainLyrics) { return [pscustomobject]@{ status = 'plain'; plain = $hit.plainLyrics } }
  return [pscustomobject]@{ status = 'none' }
} catch { return [pscustomobject]@{ status = 'error' } }
'@

function Start-Lyrics($now) {
  $key = $now.key
  if ($script:fetch -and $script:fetch.key -eq $key) { return }
  if ($script:cache.ContainsKey($key)) { $script:loc.lyrics = $script:cache[$key]; return }
  $script:loc.lyrics = @{ key = $key; status = 'loading'; at = (NowMs) }
  $runspace = [runspacefactory]::CreateRunspace()
  $runspace.Open()
  $ps = [powershell]::Create()
  $ps.Runspace = $runspace
  [void]$ps.AddScript($LyricsScript).AddArgument([string]$now.title).AddArgument([string[]]$now.artists).AddArgument([int64]$now.durationMs)
  $script:fetch = @{ key = $key; ps = $ps; rs = $runspace; handle = $ps.BeginInvoke() }
}

function Finish-Lyrics {
  $job = $script:fetch
  if ($null -eq $job -or -not $job.handle.IsCompleted) { return }
  $script:fetch = $null
  $result = $null
  try { $out = @($job.ps.EndInvoke($job.handle)); if ($out.Count) { $result = $out[0] } } catch { }
  try { $job.ps.Dispose(); $job.rs.Dispose() } catch { }
  if ($null -eq $result) { $result = [pscustomobject]@{ status = 'error' } }
  $entry = @{ key = $job.key; status = $result.status; lines = $result.lines; plain = $result.plain; at = (NowMs) }
  if ($result.status -ne 'error') {
    $script:cache[$job.key] = $entry
    if ($script:cache.Count -gt 80) { $script:cache.Remove(($script:cache.Keys | Select-Object -First 1)) }
  }
  if ($script:loc.now -and $script:loc.now.key -eq $job.key) { $script:loc.lyrics = $entry }
}

# ---- optional link from the browser extension (loopback only; web pages are rejected) ----
$script:queue = New-Object 'System.Collections.Concurrent.ConcurrentQueue[string]'
$ServerScript = @'
param($Queue)
$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 38457)
try { $listener.Start() } catch { return }
$crlf = [string][char]13 + [string][char]10
function Reply($stream, $status, $body) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
  $head = [System.Text.Encoding]::ASCII.GetBytes('HTTP/1.1 ' + $status + $crlf + 'Content-Length: ' + $bytes.Length + $crlf + 'Connection: close' + $crlf + $crlf)
  $stream.Write($head, 0, $head.Length); if ($bytes.Length) { $stream.Write($bytes, 0, $bytes.Length) }
}
while ($true) {
  try { $client = $listener.AcceptTcpClient() } catch { break }
  try {
    $client.ReceiveTimeout = 3000
    $stream = $client.GetStream()
    $buf = New-Object byte[] 65536
    $mem = New-Object System.IO.MemoryStream
    $headerEnd = -1
    while ($headerEnd -lt 0) {
      $n = $stream.Read($buf, 0, $buf.Length); if ($n -le 0) { break }
      $mem.Write($buf, 0, $n)
      $headerEnd = [System.Text.Encoding]::ASCII.GetString($mem.ToArray()).IndexOf($crlf + $crlf)
    }
    if ($headerEnd -lt 0) { continue }
    $all = $mem.ToArray()
    $head = [System.Text.Encoding]::ASCII.GetString($all, 0, $headerEnd)
    $origin = [regex]::Match($head, '(?im)^origin:\s*(.+?)\s*$').Groups[1].Value
    if ($origin -and -not $origin.StartsWith('chrome-extension://')) { Reply $stream '403 Forbidden' ''; continue }
    if (-not $head.StartsWith('POST /state')) { Reply $stream '200 OK' 'Spotify Lyrics Overlay is running'; continue }
    $len = [int][regex]::Match($head, '(?im)^content-length:\s*(\d+)').Groups[1].Value
    $start = $headerEnd + 4
    while ($all.Length - $start -lt $len) {
      $n = $stream.Read($buf, 0, $buf.Length); if ($n -le 0) { break }
      $mem.Write($buf, 0, $n); $all = $mem.ToArray()
    }
    $Queue.Enqueue([System.Text.Encoding]::UTF8.GetString($all, $start, [Math]::Min($len, $all.Length - $start)))
    Reply $stream '204 No Content' ''
  } catch { } finally { try { $client.Close() } catch { } }
}
'@
$serverRunspace = [runspacefactory]::CreateRunspace()
$serverRunspace.Open()
$serverPs = [powershell]::Create()
$serverPs.Runspace = $serverRunspace
[void]$serverPs.AddScript($ServerScript).AddArgument($script:queue)
[void]$serverPs.BeginInvoke()

function Read-Extension {
  $latest = $null
  $item = $null
  while ($script:queue.TryDequeue([ref]$item)) { $latest = $item }
  if ($null -ne $latest) {
    try { $script:ext = $latest | ConvertFrom-Json; $script:extAt = NowMs } catch { }
  }
}

# ---- rendering ----
function Show-Lines($songTitle, $prev, $cur, $next, [bool]$isMessage, [bool]$paused) {
  $signature = ($songTitle, $prev, $cur, $next, $isMessage, $paused, $Cfg.font) -join '|'
  if ($signature -eq $script:sig) { return }
  $script:sig = $signature
  $uiCard.Visibility = 'Visible'
  $uiTitle.Text = $songTitle
  $uiPrev.Text = $prev
  $uiCur.Text = $cur
  $uiNext.Text = $next
  if ($isMessage) { $uiCur.FontWeight = 'Normal'; $curAlpha = 140 } else { $uiCur.FontWeight = 'Bold'; $curAlpha = 255; if ($paused) { $curAlpha = 190 } }
  $uiCur.Foreground = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromArgb($curAlpha, 255, 255, 255))
  if ($paused) {
    $uiPauseIcon.Visibility = 'Collapsed'; $uiPlayIcon.Visibility = 'Visible'
    $uiPlayBtn.Background = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromArgb(217, 255, 255, 255))
  } else {
    $uiPauseIcon.Visibility = 'Visible'; $uiPlayIcon.Visibility = 'Collapsed'
    $uiPlayBtn.Background = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromRgb(30, 215, 96))
  }
}
function Hide-Card { if ($script:sig -ne 'hidden') { $script:sig = 'hidden'; $uiCard.Visibility = 'Collapsed' } }

function Render {
  Read-Extension
  Finish-Lyrics
  $extFresh = $script:ext -and $script:ext.now -and ((NowMs) - $script:extAt) -lt 12000
  if ($extFresh) {
    $enabled = ($script:ext.enabled -ne $false); $video = [bool]$script:ext.video
    $now = $script:ext.now; $lyr = $script:ext.lyrics; $offset = [double]$script:ext.offset
    $shown = [Math]::Max([double]$script:ext.shownAt, [double]$script:shownAt)
  } else {
    $enabled = $true; $video = $false
    $now = $script:loc.now; $lyr = $script:loc.lyrics; $offset = [double]$Cfg.offset
    $shown = [double]$script:shownAt
  }
  if ($script:dismissedAt -gt 0 -and $shown -gt $script:dismissedAt) { $script:dismissedAt = 0 }

  if ($script:dismissedAt -gt 0 -or -not $enabled -or $video -or -not $now) {
    Write-Log "card hidden: closedWithX=$($script:dismissedAt -gt 0) popupOff=$(-not $enabled) videoPlaying=$video nothingFromSpotify=$(-not $now) extensionConnected=$([bool]$extFresh)"
    if ($script:preview) { Show-Lines "Sample $($Sym.Dash) Spotify Lyrics" 'Drag me anywhere on screen' 'Resize me from the corner' 'Use A- A+ and the dots when you hover me' $false $false }
    else { Hide-Card }
    return
  }

  $songTitle = "$($now.title) $($Sym.Dash) $(@($now.artists) -join ', ')"
  $playing = [bool]$now.playing
  $paused = -not $playing
  if ($null -eq $lyr -or $lyr.key -ne $now.key -or $lyr.status -eq 'loading') { Show-Lines $songTitle '' 'Searching lyrics...' '' $true $paused; return }
  switch ($lyr.status) {
    'none' { Show-Lines $songTitle '' 'No lyrics found for this song' '' $true $paused; return }
    'instrumental' { Show-Lines $songTitle '' ($Sym.Note + ' Instrumental ' + $Sym.Note) '' $true $paused; return }
    'plain' { Show-Lines $songTitle '' "Lyrics for this song aren't time-synced" '' $true $paused; return }
    'error' { Hide-Card; return }
  }
  $lines = @($lyr.lines)
  $pos = [double]$now.posMs + $offset
  if ($playing) { $pos += (NowMs) - [double]$now.anchor }
  $idx = -1
  for ($i = 0; $i -lt $lines.Count -and $lines[$i].t -le $pos; $i++) { $idx = $i }
  $prevText = ''; $nextText = ''; $curText = [string]$Sym.Note
  if ($idx - 1 -ge 0) { $prevText = [string]$lines[$idx - 1].text }
  if ($idx -ge 0 -and $lines[$idx].text) { $curText = [string]$lines[$idx].text }
  if ($idx + 1 -lt $lines.Count) { $nextText = [string]$lines[$idx + 1].text }
  Show-Lines $songTitle $prevText $curText $nextText $false $paused
}

# ---- timers ----
$renderTimer = New-Object System.Windows.Threading.DispatcherTimer
$renderTimer.Interval = [TimeSpan]::FromMilliseconds(100)
$renderTimer.Add_Tick({ try { Render } catch { Write-Log "Render: $_" } })
$pollTimer = New-Object System.Windows.Threading.DispatcherTimer
$pollTimer.Interval = [TimeSpan]::FromMilliseconds(500)
$pollTimer.Add_Tick({ try { Poll-Media; Update-Local } catch { Write-Log "Poll: $_" } })
$hoverTimer = New-Object System.Windows.Threading.DispatcherTimer
$hoverTimer.Interval = [TimeSpan]::FromMilliseconds(40)
$hoverTimer.Add_Tick({
  try {
    $inside = $false
    if ($uiCard.Visibility -eq 'Visible') {
      $cursor = [System.Windows.Forms.Cursor]::Position
      $rel = $win.PointFromScreen((New-Object System.Windows.Point($cursor.X, $cursor.Y)))
      $inside = ($rel.X -ge 0 -and $rel.Y -ge 0 -and $rel.X -le $win.ActualWidth -and $rel.Y -le $win.ActualHeight)
    }
    $active = $inside -or $script:dragging -or $script:resizing
    Set-ClickThrough (-not $active)
    $level = 0
    if ($active) { $level = 1 }
    $uiTools.Opacity = $level
    $uiGrip.Opacity = $level
  } catch { }
})

# ---- tray icon ----
$bitmap = New-Object System.Drawing.Bitmap 32, 32
$gfx = [System.Drawing.Graphics]::FromImage($bitmap)
$gfx.SmoothingMode = 'AntiAlias'
$gfx.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(30, 215, 96))), 1, 1, 30, 30)
$gfx.Dispose()
$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = [System.Drawing.Icon]::FromHandle($bitmap.GetHicon())
$notify.Text = 'Spotify Lyrics Overlay (click to show the card)'
$notify.Visible = $true
function Show-Card { $script:shownAt = NowMs; $script:sig = '' }
$notify.Add_MouseClick({ param($sender, $e) if ($e.Button -eq 'Left') { Show-Card } })

$startupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Spotify Lyrics Overlay.lnk'
$launcher = Join-Path $PSScriptRoot 'Start-Lyrics-Overlay.vbs'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
function Add-MenuItem($text, [scriptblock]$onClick, [bool]$checkable = $false) {
  $item = New-Object System.Windows.Forms.ToolStripMenuItem $text
  $item.CheckOnClick = $checkable
  if ($onClick) { $item.Add_Click($onClick) }
  [void]$menu.Items.Add($item)
  return $item
}
$menuHeader = Add-MenuItem 'Spotify Lyrics Overlay' $null; $menuHeader.Enabled = $false
$menuHint = Add-MenuItem 'Hover the card to drag, resize and restyle it' $null; $menuHint.Enabled = $false
[void]$menu.Items.Add('-')
[void](Add-MenuItem 'Show lyrics card' { Show-Card })
$sample = Add-MenuItem 'Show sample card (to place / resize it)' { $script:preview = $sample.Checked; $script:sig = '' } $true
$timing = New-Object System.Windows.Forms.ToolStripMenuItem 'Lyrics timing'
foreach ($ms in -1000, -500, 0, 500, 1000) {
  if ($ms -eq 0) { $label = 'In sync (default)' } elseif ($ms -gt 0) { $label = "Later by $($ms / 1000)s" } else { $label = "Earlier by $([Math]::Abs($ms) / 1000)s" }
  $sub = New-Object System.Windows.Forms.ToolStripMenuItem $label
  $sub.Tag = $ms
  $sub.Checked = ([int]$Cfg.offset -eq $ms)
  $sub.Add_Click({
    param($sender, $e)
    $Cfg.offset = [int]$sender.Tag; Save-Settings
    foreach ($other in $timing.DropDownItems) { $other.Checked = ($other -eq $sender) }
  })
  [void]$timing.DropDownItems.Add($sub)
}
[void]$menu.Items.Add($timing)
[void](Add-MenuItem 'Reset position, size and look' {
  $Cfg.w = 400; $Cfg.h = 162; $Cfg.font = 15; $Cfg.opacity = 0.85; $Cfg.x = $null; $Cfg.y = $null; Save-Settings
  $win.Width = 400; $win.Height = 162
  $wa = [System.Windows.SystemParameters]::WorkArea
  $win.Left = $wa.Left + ($wa.Width - 400) / 2; $win.Top = $wa.Bottom - 162 - 24
  Apply-Look; $script:sig = ''
})
$autostart = Add-MenuItem 'Start with Windows' {
  if ($autostart.Checked) {
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($startupLink)
    $link.TargetPath = (Join-Path $env:WINDIR 'System32\wscript.exe')
    $link.Arguments = '"' + $launcher + '"'
    $link.WorkingDirectory = $PSScriptRoot
    $link.Save()
  } else { Remove-Item $startupLink -ErrorAction SilentlyContinue }
} $true
$autostart.Checked = (Test-Path $startupLink)
[void]$menu.Items.Add('-')
[void](Add-MenuItem 'Quit' {
  $notify.Visible = $false; $notify.Dispose()
  try { $script:mutex.ReleaseMutex() } catch { }
  try { $serverPs.Stop() } catch { }
  [Environment]::Exit(0)
})
$notify.ContextMenuStrip = $menu

# ---- go ----
$application = New-Object System.Windows.Application
$application.Add_DispatcherUnhandledException({ param($sender, $e) $e.Handled = $true })
Poll-Media; Update-Local
$renderTimer.Start(); $pollTimer.Start(); $hoverTimer.Start()
$win.Add_Loaded({ Set-ClickThrough $true })
[void]$application.Run($win)
