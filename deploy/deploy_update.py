"""增量更新线上 Demo 静态产物：远端先备份旧版 → 清旧 hash 产物 → 上传本地 dist。
nginx 站点配置已存在且本轮无变化，不重写、不 reload。凭据走环境变量，不落盘。
"""
import os
import posixpath
import paramiko

LOCAL = r"E:\doubaowork\yunyou-jiaozuo-1.0\dist"
REMOTE = "/www/wwwroot/yunyou-jiaozuo"

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(os.environ["SSH_HOST"], port=22, username=os.environ["SSH_USER"],
               password=os.environ["SSH_PASS"], timeout=15)

def run(cmd):
    _, o, e = client.exec_command(cmd, timeout=60)
    out = o.read().decode(errors="replace")
    err = e.read().decode(errors="replace")
    return out + err

# 1. 远端备份旧版（便于回滚）
stamp = run("date +%Y%m%d-%H%M%S").strip()
bak = f"/root/backup-yunyou-{stamp}"
print("=== backup ===")
print(run(f"mkdir -p {bak} && cp -a {REMOTE}/. {bak}/ && echo backed-up:{bak}"))

# 2. 清空旧产物（保留站点目录）
print("=== clean old ===")
print(run(f"find {REMOTE} -mindepth 1 -delete && echo cleaned"))

# 3. 上传本地 dist
sftp = client.open_sftp()
count = 0
for root, _dirs, files in os.walk(LOCAL):
    rel = os.path.relpath(root, LOCAL).replace(os.sep, "/")
    rdir = REMOTE if rel == "." else posixpath.join(REMOTE, rel)
    run(f"mkdir -p {rdir}")
    for f in files:
        lp = os.path.join(root, f)
        rp = posixpath.join(rdir, f)
        sftp.put(lp, rp)
        sftp.chmod(rp, 0o644)
        count += 1
        print("put", rp)
sftp.close()
print(f"--- uploaded {count} files ---")

# 4. 验收：远端清单 + index 引用 + 本机状态
print("=== remote after ===")
print(run(f"find {REMOTE} -type f -printf '%P\t%s\n' | sort"))
print("=== index refs ===")
print(run(f"grep -oE 'assets/[^\"]+' {REMOTE}/index.html"))
print("=== curl 8888 ===")
print(run("curl -s -o /dev/null -w 'HTTP %{http_code}\n' http://127.0.0.1:8888/"))
client.close()
