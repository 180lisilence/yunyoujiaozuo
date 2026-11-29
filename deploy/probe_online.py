"""只读盘点线上 Demo 站点：文件清单、index.html 引用、本机 8888 状态。"""
import os
import paramiko

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(os.environ["SSH_HOST"], port=22, username=os.environ["SSH_USER"],
               password=os.environ["SSH_PASS"], timeout=15)

def run(cmd):
    _, o, e = client.exec_command(cmd, timeout=30)
    return o.read().decode(errors="replace") + e.read().decode(errors="replace")

REMOTE = "/www/wwwroot/yunyou-jiaozuo"
print("=== remote files ===")
print(run(f"find {REMOTE} -type f -printf '%P\t%s bytes\n' | sort"))
print("=== index.html refs ===")
print(run(f"grep -oE 'assets/[^\"]+|models/[^\"]+|spot-images/[^\"]+' {REMOTE}/index.html"))
print("=== local curl 8888 ===")
print(run("curl -s -o /dev/null -w 'HTTP %{http_code}\n' http://127.0.0.1:8888/"))
client.close()
