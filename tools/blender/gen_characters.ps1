# 批量生成三个角色绑骨动画 GLB（Blender 无头）。
# 输出 public/models/{student,guide,traveler}.glb，配色对齐 src/config/characters.ts。
$blender = 'E:\blender\blender.exe'
$root = 'E:\doubaowork\yunyou-jiaozuo-1.0'
$script = Join-Path $root 'tools\blender\build_character_rig.py'

$jobs = @(
  @{ role = 'student';  id = 'student';  cloth = '4ea1ff'; accent = 'ffd166'; skin = 'f2c9a0'; hair = '3a2a20'; shoe = '4ea1ff' },
  @{ role = 'guide';    id = 'guide';    cloth = '52d98a'; accent = 'ffffff'; skin = 'f2c9a0'; hair = '5a4030'; shoe = '4a5a4a' },
  @{ role = 'traveler'; id = 'traveler'; cloth = 'ff8c42'; accent = '2b2b2b'; skin = 'e8b98a'; hair = '3a2a20'; shoe = '4a4a4a' }
)

foreach ($j in $jobs) {
  $out = Join-Path $root "public\models\$($j.id).glb"
  Write-Output "=== gen $($j.id) ==="
  & "E:\blender\blender.exe" --background --python $script -- `
    --role $j.role --cloth $j.cloth --accent $j.accent --skin $j.skin `
    --hair $j.hair --shoe $j.shoe --out $out --name $j.id
}
Write-Output 'CHARACTERS_DONE'

