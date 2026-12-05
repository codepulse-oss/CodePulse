param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$CliArgs
)
$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
& node (Join-Path $RootDir "packages\cli\dist\index.js") @CliArgs
