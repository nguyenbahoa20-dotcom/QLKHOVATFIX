param(
  [Parameter(Mandatory = $true)][string]$SourceDirectory,
  [Parameter(Mandatory = $true)][string]$DestinationPath
)

$ErrorActionPreference = 'Stop'
$releaseRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\release')).Path
$source = (Resolve-Path -LiteralPath $SourceDirectory).Path
$sourceParent = [System.IO.Path]::GetDirectoryName($source)
$destination = [System.IO.Path]::GetFullPath($DestinationPath)
$destinationParent = [System.IO.Path]::GetDirectoryName($destination)

if ($sourceParent -ne $releaseRoot) {
  throw 'Release source must stay inside the release directory.'
}
if ($destinationParent -ne $releaseRoot) {
  throw 'Release archive must be created directly inside the release directory.'
}
if (-not (Test-Path -LiteralPath $destination)) {
  Compress-Archive -LiteralPath $source -DestinationPath $destination -CompressionLevel Optimal
} else {
  Compress-Archive -LiteralPath $source -DestinationPath $destination -CompressionLevel Optimal -Force
}

Write-Output "Created $destination"
