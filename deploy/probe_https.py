"""只读评估：线上 nginx 域名/证书现状与端口监听暴露（不改任何配置）。
凭据从环境变量 SSH_HOST / SSH_USER / SSH_PASS 读取。
"""
import os
import paramiko

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(
    os.environ["SSH_HOST"], port=22,
    username=os.environ["SSH_USER"], password=os.environ["SSH_PASS"], timeout=15,
)

def run(cmd):
    _, stdout, stderr = client.exec_command(cmd, timeout=30)
    return (stdout.read().decode(errors="replace") + stderr.read().decode(errors="replace")).strip()

print("=== nginx vhost 站点（server_name / listen / ssl） ===")
print(run("grep -rnE 'server_name|listen|ssl_certificate' /www/server/panel/vhost/nginx/ 2>/dev/null"))

print("\n=== 证书目录 ===")
print(run("ls -1 /www/server/panel/vhost/cert/ 2>/dev/null || echo 'no cert dir'"))

print("\n=== 监听端口（tcp） ===")
print(run("ss -tlnp 2>/dev/null | awk 'NR==1 || /LISTEN/'"))

print("\n=== 80 / 443 / 22682 / 8888 监听确认 ===")
for port in ["80", "443", "8888", "22682"]:
    print(port, "->", run(f"ss -tln 2>/dev/null | grep ':{port} ' || echo 'not listening'"))

client.close()
