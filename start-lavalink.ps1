$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$jar = Join-Path $root "lavalink\Lavalink.jar"
$config = Join-Path $root "lavalink"
if (-not (Test-Path $jar)) { throw "Missing lavalink/Lavalink.jar." }
$javaCommand = Get-Command java -ErrorAction SilentlyContinue
if (-not $javaCommand) {
  $javaCandidates = @(
    "C:\Program Files\Eclipse Adoptium\jdk-17*\bin\java.exe",
    "C:\Program Files\Java\jdk-17*\bin\java.exe"
  ) | ForEach-Object { Get-ChildItem $_ -ErrorAction SilentlyContinue } | Select-Object -First 1
  if ($javaCandidates) { $javaCommand = $javaCandidates.FullName }
}
if (-not $javaCommand) { throw "Java 17 or newer is required. Restart Windows, finish the Java installation, then run this script again." }
Set-Location $config
& $javaCommand -jar $jar
