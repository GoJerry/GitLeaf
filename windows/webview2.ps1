# Build-only dependency. Use the installed Evergreen renderer at runtime.
$version = '1.0.4402.50'
$sha = 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
$id = "microsoft.web.webview2.$version.nupkg"
$folder = Join-Path (Split-Path -Parent $PSScriptRoot) "node_modules\.webview2\$version"
New-Item -ItemType Directory -Path $folder -Force | Out-Null
$package = Join-Path $folder $id
if (-not (Test-Path -LiteralPath $package)) {
  $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/$id"
  $temporary = Join-Path $folder ([guid]::NewGuid().ToString('N') + '.tmp')
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $temporary
  if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash -ne $sha) { throw 'Unexpected WebView2 SDK hash' }
  Move-Item -LiteralPath $temporary -Destination $package
}
if ((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash -ne $sha) { throw 'Invalid cached WebView2 SDK' }
$source = [IO.Compression.ZipFile]::OpenRead($package)
try {
  foreach ($entry in 'lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','runtimes/win-x64/native/WebView2Loader.dll','LICENSE.txt','NOTICE.txt') {
    $item = $source.GetEntry($entry)
    $output = Join-Path $folder $item.Name
    [IO.Compression.ZipFileExtensions]::ExtractToFile($item,$output,$true)
  }
} finally { $source.Dispose() }
return $folder
