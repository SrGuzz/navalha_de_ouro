# Gera os bitmaps da marca a partir do SVG, sem fontes ou dependências de rede.
# Execute no Windows: ./scripts/generate-brand-icons.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$publicDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../public'))
[xml]$svg = Get-Content -LiteralPath (Join-Path $publicDirectory 'favicon.svg') -Raw

function Draw-Cell($graphics, [float]$x, [float]$y, [float]$width, [float]$height, [float]$radius, [string]$fill) {
    $diameter = 2 * $radius
    $brush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml($fill))
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
    $path.AddArc($x + $width - $diameter, $y, $diameter, $diameter, 270, 90)
    $path.AddArc($x + $width - $diameter, $y + $height - $diameter, $diameter, $diameter, 0, 90)
    $path.AddArc($x, $y + $height - $diameter, $diameter, $diameter, 90, 90)
    $path.CloseFigure()
    $graphics.FillPath($brush, $path)
    $path.Dispose(); $brush.Dispose()
}

foreach ($spec in @(
    @('favicon-32x32.png', 32, 1.0, $false),
    @('apple-touch-icon-180x180.png', 180, 0.76, $true),
    @('pwa-192x192.png', 192, 0.76, $true),
    @('pwa-512x512.png', 512, 0.76, $true),
    # Logo inteiro dentro do círculo seguro de raio 40% do ícone maskable.
    @('pwa-maskable-512x512.png', 512, 0.55, $true)
)) {
    $name = [string]$spec[0]; $size = [int]$spec[1]; $ratio = [float]$spec[2]; $full = [bool]$spec[3]
    $canvas = [System.Drawing.Bitmap]::new($size * 2, $size * 2)
    $graphics = [System.Drawing.Graphics]::FromImage($canvas)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#161616'))
    $padding = $size * (1 - $ratio)
    $graphics.TranslateTransform($padding, $padding)
    $graphics.ScaleTransform(($size * 2 * $ratio / 64), ($size * 2 * $ratio / 64))
    if ($full) {
        foreach ($position in @(@(18, 2), @(34, 2), @(34, 18), @(18, 34), @(18, 50), @(34, 50))) {
            Draw-Cell $graphics $position[0] $position[1] 12 12 3 '#363636'
        }
    }
    foreach ($rect in $svg.SelectNodes('//*[local-name()="rect"]')) {
        if ([float]$rect.width -eq 64) { continue }
        $fill = if ($rect.fill) { [string]$rect.fill } else { [string]$rect.ParentNode.fill }
        $radius = if ($full) { 3 } else { 2 }
        Draw-Cell $graphics ([float]$rect.x) ([float]$rect.y) 12 12 $radius $fill
    }
    $graphics.Dispose()
    $target = [System.Drawing.Bitmap]::new($size, $size)
    $resize = [System.Drawing.Graphics]::FromImage($target)
    $resize.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $resize.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $resize.DrawImage($canvas, 0, 0, $size, $size)
    $target.Save((Join-Path $publicDirectory $name), [System.Drawing.Imaging.ImageFormat]::Png)
    $resize.Dispose(); $target.Dispose(); $canvas.Dispose()
}

# ICO com frame PNG (32x32), para navegadores que pedem /favicon.ico diretamente.
$png = [IO.File]::ReadAllBytes((Join-Path $publicDirectory 'favicon-32x32.png'))
$stream = [IO.MemoryStream]::new()
$writer = [IO.BinaryWriter]::new($stream)
$writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]1)
$writer.Write([byte]32); $writer.Write([byte]32); $writer.Write([byte]0); $writer.Write([byte]0)
$writer.Write([uint16]1); $writer.Write([uint16]32)
$writer.Write([uint32]$png.Length); $writer.Write([uint32]22); $writer.Write($png)
[IO.File]::WriteAllBytes((Join-Path $publicDirectory 'favicon.ico'), $stream.ToArray())
[IO.File]::WriteAllBytes((Join-Path $PSScriptRoot '../../backend/public/favicon.ico'), $stream.ToArray())
$writer.Dispose(); $stream.Dispose()
