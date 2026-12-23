$ErrorActionPreference='Stop'
$line=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:GVS_TEXT))
$voice=New-Object -ComObject SAPI.SpVoice
$voices=@($voice.GetVoices() | ForEach-Object {$_})
if ($env:GVS_VOICE -eq 'list') {
  $voices | ForEach-Object { $_.GetDescription() }
  exit
}
$voice.Voice=$voices[[int]$env:GVS_VOICE]
$stream=New-Object -ComObject SAPI.SpFileStream
$stream.Format.Type=22
$stream.Open($env:GVS_FILE,3,$false)
$voice.AudioOutputStream=$stream
try { $null=$voice.Speak($line,16) } finally { $stream.Close() }
