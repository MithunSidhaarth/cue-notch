# Opens Windows' snipping overlay, waits for the picture it puts on the
# clipboard and saves it as a PNG. Exit 2: nothing was snipped in time.
# Usage: snip.ps1 <png path>
param([Parameter(Mandatory = $true)][string]$Path)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace Cue -Name Clip -MemberDefinition '[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();'
$before = [Cue.Clip]::GetClipboardSequenceNumber()
Start-Process explorer.exe 'ms-screenclip:'
$deadline = (Get-Date).AddSeconds(45)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 250
  if ([Cue.Clip]::GetClipboardSequenceNumber() -eq $before) { continue }
  $image = $null
  try { $image = [System.Windows.Forms.Clipboard]::GetImage() } catch {}
  if ($null -ne $image) {
    $image.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $image.Dispose()
    exit 0
  }
}
exit 2
