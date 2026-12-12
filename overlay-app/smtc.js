// Reads what's playing from Windows' System Media Transport Controls (SMTC) — the same media
// info that powers the volume flyout. Spotify (desktop app and web player in Chromium browsers)
// publishes title, artist, play state and position there. Implemented with a small long-lived
// Windows PowerShell process, so no native modules are needed.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

// NOTE: PowerShell variable names are case-insensitive ($p and $P are the same variable) - keep names distinct.
const SETUP = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$gen = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*' })[0]
function Await($op, $type) { $t = $gen.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(5000); $t.Result }
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$MgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$PropsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$mgr = Await ($MgrType::RequestAsync()) $MgrType
`;

const READER = SETUP + String.raw`
while ($true) {
  $out = @()
  foreach ($s in @($mgr.GetSessions())) {
    $props = Await ($s.TryGetMediaPropertiesAsync()) $PropsType
    $pb = $s.GetPlaybackInfo()
    $tl = $s.GetTimelineProperties()
    $pos = 0; $end = 0; $upd = 0
    if ($tl) {
      $pos = [int64]$tl.Position.TotalMilliseconds
      $end = [int64]$tl.EndTime.TotalMilliseconds
      $upd = ([DateTimeOffset]$tl.LastUpdatedTime).ToUnixTimeMilliseconds()
    }
    $out += [pscustomobject]@{
      app = $s.SourceAppUserModelId; title = $props.Title; artist = $props.Artist
      status = "$($pb.PlaybackStatus)"; type = "$($pb.PlaybackType)"
      pos = $pos; end = $end; updated = $upd
      now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
  }
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject @($out) -Compress))
  Start-Sleep -Milliseconds 400
}
`;

const COMMANDS = SETUP + String.raw`
while (($line = [Console]::In.ReadLine()) -ne $null) {
  $cmd, $app = $line -split '\|', 2
  foreach ($s in @($mgr.GetSessions())) {
    if ($s.SourceAppUserModelId -eq $app -and $cmd -eq 'toggle') { [void](Await ($s.TryTogglePlayPauseAsync()) ([bool])) }
  }
}
`;

let reader = null;
let commander = null;
let stopped = false;
let dir = null;

function psArgs(file) {
  return ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file];
}

function start(userDataDir, onSessions) {
  dir = userDataDir;
  stopped = false;
  const file = path.join(dir, "smtc-reader.ps1");
  fs.writeFileSync(file, READER, "utf8");

  const launch = () => {
    if (stopped) return;
    reader = spawn("powershell.exe", psArgs(file), { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    reader.stdout.setEncoding("utf8");
    let buf = "";
    reader.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          const parsed = JSON.parse(line);
          onSessions(Array.isArray(parsed) ? parsed : [parsed]);
        } catch {
          /* partial/garbled line; ignore */
        }
      }
    });
    reader.on("exit", () => {
      reader = null;
      if (!stopped) setTimeout(launch, 2000);
    });
  };
  launch();
}

function toggle(appId) {
  if (!dir) return false;
  if (!commander) {
    const file = path.join(dir, "smtc-commands.ps1");
    fs.writeFileSync(file, COMMANDS, "utf8");
    commander = spawn("powershell.exe", psArgs(file), { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
    commander.stdin.on("error", () => {});
    commander.on("exit", () => { commander = null; });
  }
  commander.stdin.write(`toggle|${appId}\n`);
  return true;
}

function stop() {
  stopped = true;
  reader?.kill();
  commander?.kill();
}

module.exports = { start, toggle, stop };
