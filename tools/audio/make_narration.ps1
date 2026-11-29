# 批量合成九个点位的中文讲解旁白 WAV（本机 SAPI 引擎）。
# 输出到 public/audio/narration/{id}.wav，供 audioManager.playNarration 加载。
Add-Type -AssemblyName System.Speech

$syn = New-Object System.Speech.Synthesis.SpeechSynthesizer
$syn.Rate = -1
$syn.Volume = 100
$zh = $syn.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq 'zh-CN' } | Select-Object -First 1
if ($zh) { $syn.SelectVoice($zh.VoiceInfo.Name) }

$items = @(
  @{ id = 'yuntaishan';     text = '云台山。焦作代表性五 A 级景区，峡谷、瀑布与山体景观集中，是云游焦作的核心山水名片。' },
  @{ id = 'qingtianhe';    text = '青天河。河谷水面与沿岸山体，乘船游览可见两岸青山对峙、碧水蜿蜒。' },
  @{ id = 'shennongshan';  text = '神农山。山地与植被景观，主峰视野开阔，可远眺太行山脉起伏。' },
  @{ id = 'longyuanhu';    text = '龙源湖公园。城市中心湖面公园，环湖步道、绿化与夜景灯光，是市民休闲好去处。' },
  @{ id = 'dashahe';       text = '大沙河生态长廊。沿河绿带与慢行系统，串联城市片区，适合步行与骑行游览。' },
  @{ id = 'fengshanzhen';  text = '缝山针公园。山体公园，可俯瞰城市背景，是城郊休闲登山点位。' },
  @{ id = 'filmcity';      text = '焦作影视城。仿古建筑群，呈现古都风貌，是影视拍摄与文化游览地标。' },
  @{ id = 'jiaozuostation'; text = '焦作站。城市交通门户，站前广场与站房体块，作为漫游出生片区参照。' },
  @{ id = 'city-sandtable'; text = '城市全景沙盘。微缩城市全景模型，集中呈现焦作主要片区、地标与水系的整体格局。' }
)

$outDir = Join-Path $PSScriptRoot '..\..\public\audio\narration'
New-Item -ItemType Directory -Force $outDir | Out-Null

foreach ($it in $items) {
  $path = Join-Path $outDir "$($it.id).wav"
  $syn.SetOutputToWaveFile($path)
  $syn.Speak($it.text)
  $syn.SetOutputToNull()
  Write-Output ("NARR {0} {1} bytes" -f $it.id, (Get-Item $path).Length)
}
$syn.Dispose()
Write-Output 'NARRATION_DONE'
