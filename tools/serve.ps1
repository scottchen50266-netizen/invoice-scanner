# Minimal static file server (no Python/Node needed, no admin needed)
# Usage: powershell -ExecutionPolicy Bypass -File serve.ps1 [-Port 8000]
param([int]$Port = 8000)

$root = Split-Path $PSScriptRoot -Parent
$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.png' = 'image/png'; '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.txt' = 'text/plain; charset=utf-8'
}

$listener = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Any, $Port)
try { $listener.Start() } catch { Write-Host "Cannot listen on port $Port : $($_.Exception.Message)" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "  Invoice Scanner server is running" -ForegroundColor Green
Write-Host "  Folder: $root"
Write-Host "  Open one of these URLs on your phone:" -ForegroundColor Yellow
Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
  ForEach-Object {
    $tag = if ($_.IPAddress -eq '192.168.137.1') { '  <-- Windows Mobile Hotspot' } else { '' }
    Write-Host ("    http://{0}:{1}/{2}" -f $_.IPAddress, $Port, $tag)
  }
Write-Host "  Press Ctrl+C to stop."
Write-Host ""

function Send-Response($stream, [int]$code, [string]$status, [string]$type, [byte[]]$body) {
  $hdr = "HTTP/1.1 $code $status`r`nContent-Type: $type`r`nContent-Length: $($body.Length)`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n"
  $h = [System.Text.Encoding]::ASCII.GetBytes($hdr)
  $stream.Write($h, 0, $h.Length)
  if ($body.Length) { $stream.Write($body, 0, $body.Length) }
}

try {
  while ($true) {
    if (-not $listener.Pending()) { Start-Sleep -Milliseconds 20; continue }
    $client = $listener.AcceptTcpClient()
    try {
      $client.ReceiveTimeout = 5000
      $stream = $client.GetStream()
      $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 4096, $true)
      $line = $reader.ReadLine()
      while (($h = $reader.ReadLine()) -ne $null -and $h -ne '') { }
      if (-not $line) { continue }
      $parts = $line.Split(' ')
      $method = $parts[0]; $url = $parts[1]
      $path = [System.Uri]::UnescapeDataString(($url -split '\?')[0])
      if ($path.EndsWith('/')) { $path += 'index.html' }
      $full = [System.IO.Path]::GetFullPath((Join-Path $root ($path.TrimStart('/') -replace '/', '\')))
      $ip = $client.Client.RemoteEndPoint.Address
      if ($method -ne 'GET' -and $method -ne 'HEAD') {
        Send-Response $stream 405 'Method Not Allowed' 'text/plain' ([byte[]]@())
      } elseif (-not $full.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $full -PathType Leaf)) {
        Send-Response $stream 404 'Not Found' 'text/plain; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes('404 Not Found'))
        Write-Host "$ip 404 $path"
      } else {
        $ext = [System.IO.Path]::GetExtension($full).ToLower()
        $type = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
        $body = if ($method -eq 'HEAD') { [byte[]]@() } else { [System.IO.File]::ReadAllBytes($full) }
        Send-Response $stream 200 'OK' $type $body
        Write-Host "$ip 200 $path"
      }
    } catch {
      Write-Host "Error: $($_.Exception.Message)" -ForegroundColor DarkYellow
    } finally {
      $client.Close()
    }
  }
} finally {
  $listener.Stop()
}
