@echo off
setlocal
cd /d "%~dp0"

set "PS1=%TEMP%\conv-images-%RANDOM%-%RANDOM%.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p='%~f0'; $t=[System.IO.File]::ReadAllText($p); $i=$t.LastIndexOf('#__PS_BEGIN__'); if($i -lt 0){ exit 1 }; [System.IO.File]::WriteAllText('%PS1%', $t.Substring($i + 13), [System.Text.Encoding]::UTF8)"
if errorlevel 1 (
  echo [conv-images] failed to prepare PowerShell script
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%"
set "CODE=%ERRORLEVEL%"
del "%PS1%" >nul 2>nul
if not "%CODE%"=="0" pause
exit /b %CODE%

#__PS_BEGIN__
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$code = @'
using System;
using System.Drawing;

public static class ImagePatch {
    public static void FeatherPatch(Bitmap dest, Bitmap src, Rectangle rect, Point source, int feather) {
        int f = Math.Max(1, feather);
        for (int y = 0; y < rect.Height; y++) {
            for (int x = 0; x < rect.Width; x++) {
                int dx = rect.X + x;
                int dy = rect.Y + y;
                int sx = source.X + x;
                int sy = source.Y + y;
                if (sx < 0 || sy < 0 || sx >= src.Width || sy >= src.Height) continue;
                Color s = src.GetPixel(sx, sy);
                Color d = dest.GetPixel(dx, dy);
                double fx = Math.Min(1.0, Math.Min(x, rect.Width - 1 - x) / (double)f);
                double fy = Math.Min(1.0, Math.Min(y, rect.Height - 1 - y) / (double)f);
                double a = Math.Min(fx, fy);
                if (a < 0) a = 0;
                if (a > 1) a = 1;
                int r = (int)Math.Round(d.R * (1 - a) + s.R * a);
                int g = (int)Math.Round(d.G * (1 - a) + s.G * a);
                int b = (int)Math.Round(d.B * (1 - a) + s.B * a);
                dest.SetPixel(dx, dy, Color.FromArgb(r, g, b));
            }
        }
    }
}
'@
Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing

function Test-IsPng([string]$path) {
    $bytes = New-Object byte[] 8
    $fs = [System.IO.File]::OpenRead($path)
    try {
        $n = $fs.Read($bytes, 0, 8)
    } finally {
        $fs.Dispose()
    }
    return $n -eq 8 -and $bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50 -and $bytes[2] -eq 0x4E -and $bytes[3] -eq 0x47
}

$dir = (Get-Location).Path
$files = Get-ChildItem -LiteralPath $dir -Filter '*.png' -File | Sort-Object Name
if ($files.Count -eq 0) {
    Write-Host '[conv-images] no png files found'
    exit 0
}

$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$encoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
$encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]88)

$processed = 0
$skipped = 0

foreach ($file in $files) {
    if (-not (Test-IsPng $file.FullName)) {
        Write-Host ("[skip] " + $file.Name + " (already JPEG)")
        $skipped++
        continue
    }

    $img = [System.Drawing.Bitmap]::FromFile($file.FullName)
    try {
        $w = $img.Width
        $h = $img.Height

        $patched = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $g0 = [System.Drawing.Graphics]::FromImage($patched)
        try {
            $g0.DrawImageUnscaled($img, 0, 0)
        } finally {
            $g0.Dispose()
        }

        # Watermark area in the bottom-right corner, scaled by image size.
        $rectW = [Math]::Max(1, [int][Math]::Round($w * 0.1035))
        $rectH = [Math]::Max(1, [int][Math]::Round($h * 0.0608))
        $rectX = [Math]::Max(0, [Math]::Min($w - $rectW, [int][Math]::Round($w * 0.8936)))
        $rectY = [Math]::Max(0, [Math]::Min($h - $rectH, [int][Math]::Round($h * 0.9288)))
        $srcY = [Math]::Max(0, $rectY - $rectH)
        $watermark = New-Object System.Drawing.Rectangle($rectX, $rectY, $rectW, $rectH)
        $source = New-Object System.Drawing.Point($rectX, $srcY)
        $feather = [Math]::Max(4, [int][Math]::Round($rectH * 0.12))
        [ImagePatch]::FeatherPatch($patched, $patched, $watermark, $source, $feather)

        $out = New-Object System.Drawing.Bitmap(1280, 720, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $g = [System.Drawing.Graphics]::FromImage($out)
        try {
            $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
            $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
            $g.DrawImage($patched, 0, 0, 1280, 720)
        } finally {
            $g.Dispose()
        }
        $patched.Dispose()

        $tmp = $file.FullName + '.tmp.jpg'
        $out.Save($tmp, $jpegCodec, $encoderParams)
        $out.Dispose()
        $img.Dispose()
        $img = $null
        Move-Item -Force -LiteralPath $tmp -Destination $file.FullName
        Write-Host ("[ok] " + $file.Name + " -> JPEG 1280x720 (kept .png suffix)")
        $processed++
    } finally {
        if ($img -ne $null) { $img.Dispose() }
    }
}

$encoderParams.Dispose()
Write-Host ("[conv-images] done: processed=" + $processed + ", skipped=" + $skipped)
exit 0
