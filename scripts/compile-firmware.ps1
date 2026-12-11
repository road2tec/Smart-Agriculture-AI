# Compile every sketch with arduino-cli (optional; the Arduino IDE works too).
param([string]$Cli = "arduino-cli")
$root = Join-Path $PSScriptRoot "..\esp32-firmware"
$sketches = @(
  @{ path = "main-controller"; board = "esp32:esp32:esp32" },
  @{ path = "esp32-camera"; board = "esp32:esp32:esp32cam" },
  @{ path = "hardware-tests\sensor_test"; board = "esp32:esp32:esp32" },
  @{ path = "hardware-tests\relay_pump_test"; board = "esp32:esp32:esp32" },
  @{ path = "hardware-tests\mqtt_test"; board = "esp32:esp32:esp32" }
)
$failed = 0
foreach ($sketch in $sketches) {
  Write-Host "== $($sketch.path) [$($sketch.board)]"
  & $Cli compile --fqbn $sketch.board --warnings default (Join-Path $root $sketch.path)
  if ($LASTEXITCODE -ne 0) { $failed++ }
}
if ($failed) { Write-Host "$failed sketch(es) failed."; exit 1 }
Write-Host "All sketches compiled."
