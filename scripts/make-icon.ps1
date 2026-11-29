Add-Type -AssemblyName System.Drawing
$size = 1024
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.Clear([System.Drawing.Color]::Transparent)
$r = 220
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddArc(0, 0, $r, $r, 180, 90); $path.AddArc($size - $r, 0, $r, $r, 270, 90)
$path.AddArc($size - $r, $size - $r, $r, $r, 0, 90); $path.AddArc(0, $size - $r, $r, $r, 90, 90); $path.CloseFigure()
$rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
$grad = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 58, 123, 255)), ([System.Drawing.Color]::FromArgb(255, 163, 92, 255)), 45
$g.FillPath($grad, $path)
# glass highlight
$hl = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(70, 255, 255, 255))
$g.FillEllipse($hl, -200, -560, 1424, 1000)
# microphone
$white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(245, 255, 255, 255))
$mic = New-Object System.Drawing.Drawing2D.GraphicsPath
$mic.AddArc(392, 200, 240, 240, 180, 180); $mic.AddArc(392, 400, 240, 240, 0, 180); $mic.CloseFigure()
$g.FillPath($white, $mic)
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(245, 255, 255, 255)), 48
$pen.StartCap = 'Round'; $pen.EndCap = 'Round'
$g.DrawArc($pen, 300, 340, 424, 400, 0, 180)
$g.DrawLine($pen, 512, 740, 512, 840)
$g.DrawLine($pen, 400, 840, 624, 840)
$g.Dispose()
$out = Join-Path $PSScriptRoot 'app-icon.png'
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
Write-Output "Saved $out"
