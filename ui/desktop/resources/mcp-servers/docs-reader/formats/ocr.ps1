# Text recognition with the OCR engine built into Windows. Prints one JSON line per page.
param([Parameter(Mandatory)][string]$Path, [string]$Pages = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
[void][Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$methods = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$asOperation = $methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$asAction = $methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Wait-Operation($Operation, [Type]$Result) {
  $task = $asOperation.MakeGenericMethod($Result).Invoke($null, @($Operation))
  $task.GetAwaiter().GetResult()
}
function Wait-Action($Action) { $asAction.Invoke($null, @($Action)).GetAwaiter().GetResult() | Out-Null }

$engines = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($_) })
if ($engines.Count -eq 0) { throw 'Windows has no text recognition language installed' }
$maxSide = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension

# Engines read one script each: the text with the most letters of its own script wins line-for-line accuracy.
function Get-Score($Text, $Tag) {
  $cyrillic = [regex]::Matches($Text, '[\u0400-\u04FF]').Count
  $latin = [regex]::Matches($Text, '[A-Za-z]').Count
  if ($Tag -match '^(ru|uk|be|bg|sr|kk|mk)') { return $cyrillic * 2 + $latin * 0.5 }
  return $latin
}

function Read-Stream($Stream, [int]$Page) {
  $decoder = Wait-Operation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($Stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $width = $decoder.OrientedPixelWidth; $height = $decoder.OrientedPixelHeight
  $transform = New-Object Windows.Graphics.Imaging.BitmapTransform
  $longest = [Math]::Max($decoder.PixelWidth, $decoder.PixelHeight)
  $scale = 1.0
  if ($longest -gt $maxSide) { $scale = $maxSide / $longest } elseif ($longest -lt 1000) { $scale = 2.0 }
  $transform.ScaledWidth = [uint32][Math]::Max(1, [Math]::Floor($decoder.PixelWidth * $scale))
  $transform.ScaledHeight = [uint32][Math]::Max(1, [Math]::Floor($decoder.PixelHeight * $scale))
  $transform.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Cubic
  $bitmap = Wait-Operation ($decoder.GetSoftwareBitmapAsync(
      [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $transform,
      [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
      [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $best = ''; $bestScore = -1
  foreach ($engine in $engines) {
    $result = Wait-Operation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $text = ($result.Lines | ForEach-Object { $_.Text }) -join "`n"
    $score = Get-Score $text $engine.RecognizerLanguage.LanguageTag
    if ($score -gt $bestScore) { $best = $text; $bestScore = $score }
  }
  $bitmap.Dispose()
  @{ page = $Page; width = $width; height = $height; text = $best } | ConvertTo-Json -Compress
}

$file = Wait-Operation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Path)) ([Windows.Storage.StorageFile])
if ([IO.Path]::GetExtension($Path) -ne '.pdf') {
  $stream = Wait-Operation ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  Read-Stream $stream 1
  exit 0
}
$pdf = Wait-Operation ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
foreach ($number in ($Pages -split ',' | Where-Object { $_ })) {
  $page = $pdf.GetPage([uint32]([int]$number - 1))
  $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $options = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  # Two and a half pixels per point is about 240 dpi: enough for small print.
  $options.DestinationWidth = [uint32][Math]::Min($maxSide, [Math]::Round($page.Size.Width * 2.5))
  Wait-Action ($page.RenderToStreamAsync($stream, $options))
  Read-Stream $stream ([int]$number)
  $stream.Dispose(); $page.Dispose()
}
