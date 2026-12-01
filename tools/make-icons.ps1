Add-Type -AssemblyName System.Drawing
$dir = Join-Path (Split-Path $PSScriptRoot -Parent) 'icons'
New-Item -ItemType Directory -Force $dir | Out-Null
foreach ($size in 192, 512) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear([System.Drawing.Color]::FromArgb(15, 118, 110))
  # 白色收據
  $w = $size * 0.46; $h = $size * 0.56
  $x = ($size - $w) / 2; $y = ($size - $h) / 2
  $g.FillRectangle([System.Drawing.Brushes]::White, [float]$x, [float]$y, [float]$w, [float]$h)
  # QR 樣式方塊
  $q = $w * 0.30; $pad = $w * 0.10
  $dark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(15, 23, 42))
  foreach ($pos in @(@(0, 0), @(1, 0), @(0, 1))) {
    $qx = $x + $pad + $pos[0] * ($w - 2 * $pad - $q)
    $qy = $y + $pad + $pos[1] * ($q + $pad)
    $g.FillRectangle($dark, [float]$qx, [float]$qy, [float]$q, [float]$q)
    $g.FillRectangle([System.Drawing.Brushes]::White, [float]($qx + $q * 0.2), [float]($qy + $q * 0.2), [float]($q * 0.6), [float]($q * 0.6))
    $g.FillRectangle($dark, [float]($qx + $q * 0.35), [float]($qy + $q * 0.35), [float]($q * 0.3), [float]($q * 0.3))
  }
  # 文字線
  $lineY = $y + $pad * 3 + $q * 2
  for ($i = 0; $i -lt 2; $i++) {
    $g.FillRectangle($dark, [float]($x + $pad), [float]($lineY + $i * $h * 0.09), [float]($w - 2 * $pad), [float]($h * 0.04))
  }
  $g.Dispose()
  $bmp.Save((Join-Path $dir "icon-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
Write-Host "Icons created in $dir"
