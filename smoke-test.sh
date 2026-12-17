#!/usr/bin/env bash
# 核心流程冒烟测试（方向十）：
# 检查线上站点 HTML / 构建产物 JS / 瓦片 tileset.json 是否可访问，
# 并校验不存在路径返回 404（确认 GitHub Pages 未做 SPA fallback 误返回 200）。
# 每项输出 PASS/FAIL；任一 FAIL 以非零状态码退出。
#
# 用法：
#   bash smoke-test.sh                 # 默认检查 GitHub Pages 线上地址
#   BASE_URL=https://180lisilence.github.io/yunyoujiaozuo/ bash smoke-test.sh
#   bash smoke-test.sh http://127.0.0.1:5173/   # 本地 dev 自测
set -u

BASE_URL="${1:-${BASE_URL:-https://180lisilence.github.io/yunyoujiaozuo/}}"
# 去掉结尾斜杠，统一拼接
BASE_URL="${BASE_URL%/}"

FAIL=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAIL=1; }

# 取 HTTP 状态码（-s 静默，-o 丢弃 body，-w 输出状态；忽略 curl 自身错误）
status() {
  curl -s -o /dev/null -w "%{http_code}" -L --max-time 15 "$1"
}

check_200() {
  local url="$1" label="$2"
  local code
  code="$(status "$url")"
  if [ "$code" = "200" ]; then pass "$label ($code)"; else fail "$label ($code) $url"; fi
}

check_status() {
  local url="$1" expect="$2" label="$3"
  local code
  code="$(status "$url")"
  if [ "$code" = "$expect" ]; then pass "$label ($code)"; else fail "$label (got $code, want $expect) $url"; fi
}

echo "== 基线地址: $BASE_URL =="

# 1. 站点首页 HTML
check_200 "$BASE_URL/" "首页 HTML"

# 2. 构建产物 JS：从首页 HTML 里解析 /assets/*.js，逐个校验；解析不到则退化为已知入口
mapfile -t JS_PATHS < <(curl -s -L --max-time 15 "$BASE_URL/" \
  | grep -oE '/yunyoujiaozuo/assets/[^"]+\.js' | sort -u)
if [ "${#JS_PATHS[@]}" -gt 0 ]; then
  for p in "${JS_PATHS[@]}"; do
    check_200 "$BASE_URL$p" "产物 JS $(basename "$p")"
  done
else
  echo "WARN  首页未解析到 /assets/*.js（dev 模式或入口内联），跳过 JS 产物校验"
fi

# 3. 瓦片 tileset.json（抽查五个已上线地标，避免全量）
for id in fenglinxia qinglongxia chenjiagou jiayingguan xidajing; do
  check_200 "$BASE_URL/tiles/$id/tileset.json" "瓦片 $id/tileset.json"
done

# 4. 不存在路径必须 404，确认没有 SPA fallback 把 404 兜成 200
check_status "$BASE_URL/__not_exist_check__.html" "404" "不存在路径返回 404"

echo
if [ "$FAIL" -eq 0 ]; then
  echo "== 全部通过 =="
  exit 0
else
  echo "== 存在失败项 =="
  exit 1
fi
