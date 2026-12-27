param([switch]$BundleNode)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$release = Join-Path $root 'release'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'Install .NET Framework 4.8 to build the Windows launcher.' }
New-Item -ItemType Directory -Force -Path $release | Out-Null
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$sdk = & (Join-Path $PSScriptRoot 'webview2.ps1')
$archive = Join-Path $release 'app.zip'
$ico = Join-Path $release 'leaf.ico'
$exe = Join-Path $release 'GitLeaf.exe'
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a stable version in package.json' }
$assembly = Join-Path $release 'AssemblyVersion.cs'
Set-Content -LiteralPath $assembly -Encoding ASCII -Value ('[assembly: System.Reflection.AssemblyVersion("' + $version + '.0")]')
if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive }
$zip = [IO.Compression.ZipFile]::Open($archive, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in 'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll','LICENSE.txt','NOTICE.txt') {
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $sdk $file),"webview2/$file") | Out-Null
  }
  foreach ($name in @('public','server','LICENSE','LICENSE-lucide','package.json')) {
    Get-ChildItem -LiteralPath (Join-Path $root $name) -File -Recurse | ForEach-Object {
      $entry = $_.FullName.Substring($root.Length+1).Replace('\','/')
      [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$_.FullName,$entry) | Out-Null
    }
  }
} finally { $zip.Dispose() }

# Draw the launcher icon from the same sizes and colors used by public/leaf.svg.
$bitmap = [Drawing.Bitmap]::new(72,72)
$g = [Drawing.Graphics]::FromImage($bitmap)
$g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
$brush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#3463ed'))
$pen = [Drawing.Pen]::new([Drawing.Color]::White,5)
$path = [Drawing.Drawing2D.GraphicsPath]::new()
$path.AddArc(3,5,54,54,180,90)
$path.AddLine(30,5,64,5)
$path.AddArc(59,5,10,10,270,90)
$path.AddArc(11,9,58,58,0,90)
$path.AddArc(3,35,32,32,90,90)
$path.CloseFigure()
$g.FillPath($brush,$path)
$g.DrawLine($pen,23,24,23,49)
$g.DrawBezier($pen,23,49,23,32,48,42,48,25)
$g.FillEllipse([Drawing.Brushes]::White,17,17,12,12)
$g.FillEllipse([Drawing.Brushes]::White,42,17,12,12)
$g.FillEllipse([Drawing.Brushes]::White,17,43,12,12)
$icon = [Drawing.Icon]::FromHandle($bitmap.GetHicon())
$stream = [IO.File]::Create($ico)
try { $icon.Save($stream) } finally {
  $stream.Dispose()
  $icon.Dispose()
  $path.Dispose()
  $brush.Dispose()
  $pen.Dispose()
  $g.Dispose()
  $bitmap.Dispose()
}
function Build-GitLeafLauncher([string]$OutputPath, [string]$Mode) {
  & $compiler /nologo /target:winexe /platform:x64 /optimize+ "/win32manifest:$PSScriptRoot\app.manifest" /codepage:65001 "/define:$Mode" "/win32icon:$ico" "/out:$OutputPath" "/resource:$archive,app.zip" /reference:System.IO.Compression.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "/reference:$sdk\Microsoft.Web.WebView2.Core.dll" "/reference:$sdk\Microsoft.Web.WebView2.WinForms.dll" (Join-Path $PSScriptRoot 'Launcher.cs') (Join-Path $PSScriptRoot 'Desktop.cs') $assembly
  if ($LASTEXITCODE -ne 0) { throw 'Compilation failed' }
  Get-Item -LiteralPath $OutputPath | Select-Object FullName,Length
}

$stage = Join-Path $release ('package-' + [guid]::NewGuid().ToString('N'))
try {
  Build-GitLeafLauncher $exe 'LITE'
  if ($BundleNode) {
    $arch = & node -p 'process.arch'
    if ($LASTEXITCODE -ne 0 -or $arch -ne 'x64') { throw 'Expected x64 Node.js' }
    $portable = Join-Path $stage 'GitLeaf'
    $runtime = Join-Path $portable 'runtime'
    $bundle = Join-Path $release "GitLeaf-Windows-$arch.zip"
    New-Item -ItemType Directory -Path $runtime -Force | Out-Null
    & node (Join-Path $root 'scripts\runtime.mjs') (Join-Path $runtime 'node.exe') (Join-Path $runtime 'LICENSE-node')
    if ($LASTEXITCODE -ne 0) { throw 'Could not bundle the Node.js runtime and license' }
    Copy-Item -LiteralPath (Join-Path $root 'LICENSE'),(Join-Path $root 'LICENSE-lucide') -Destination $portable
    Copy-Item -LiteralPath (Join-Path $sdk 'LICENSE.txt') -Destination (Join-Path $portable 'LICENSE-WebView2.txt')
    Copy-Item -LiteralPath (Join-Path $sdk 'NOTICE.txt') -Destination (Join-Path $portable 'NOTICE-WebView2.txt')
    Build-GitLeafLauncher (Join-Path $portable 'GitLeaf.exe') 'BUNDLED'
    [IO.Compression.ZipFile]::CreateFromDirectory($stage, "$stage.zip")
    Move-Item -LiteralPath "$stage.zip" -Destination $bundle -Force
    Get-Item -LiteralPath $bundle | Select-Object FullName,Length
  }
} finally {
  Remove-Item -LiteralPath $ico,$archive,$assembly -ErrorAction SilentlyContinue
  if ((Test-Path -LiteralPath $stage) -and (Split-Path -Parent ([IO.Path]::GetFullPath($stage))) -eq $release) {
    Remove-Item -LiteralPath $stage -Recurse -Force
  }
}
