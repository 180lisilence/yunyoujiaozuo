# 批量合成五条地标的中文讲解旁白 WAV（本机 SAPI 引擎）。
# 输出到 public/audio/narration/{id}.wav，供 audioManager.playNarration 优先加载；
# 素材缺失或加载失败时自动回退提示音（chime）。
Add-Type -AssemblyName System.Speech

$syn = New-Object System.Speech.Synthesis.SpeechSynthesizer
$syn.Rate = -1
$syn.Volume = 100
$zh = $syn.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq 'zh-CN' } | Select-Object -First 1
if ($zh) { $syn.SelectVoice($zh.VoiceInfo.Name) }

$items = @(
  @{ id = 'fenglinxia'; text = '峰林峡。位于太行山中的高峡平湖，翡翠色的湖面被赤壁丹崖环抱。这里有游船、索道与天空之恋玻璃廊桥，山环水绕，是焦作山水景观里兼具开阔与灵秀的一处峡谷湖泊。' },
  @{ id = 'qinglongxia'; text = '青龙峡。峡长谷幽，潭、泉、溪、瀑遍布其间，和云台山主景区形成山水互补。峡谷内林木掩映、清凉湿润，适合徒步穿行与避暑游览，是太行峡谷地貌的典型代表之一。' },
  @{ id = 'chenjiagou'; text = '陈家沟。太极拳的发源地，这里建有陈氏太极拳祖祠与太极拳博物馆，日常还有拳师现场展演。漫步村中，可以了解太极拳的源流、套路与传承，感受厚重的中华武术文化现场。' },
  @{ id = 'jiayingguan'; text = '嘉应观。清代皇家治水建筑群，红墙黄瓦，格局严整，内藏铜皮铁身碑与历代治水史料，被称为黄河故宫。它集中记录了黄河治理的历史，是了解黄河文化与清代官式建筑的重要点位。' },
  @{ id = 'xidajing'; text = '西大井百年矿区。百年王封矿的工业遗存，保留了英式井架、坑口电厂与反帝大罢工陈列馆。这里由煤矿旧址改造为红色工业文旅地标，见证了焦作近代工业与工人运动的历史。' }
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
