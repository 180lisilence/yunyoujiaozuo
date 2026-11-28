"""只读：查看现有 nginx vhost 的 listen 与 root，确认 8888 未被占用。"""
import os
import paramiko

host = os.environ["SSH_HOST"]
user = os.environ["SSH_USER"]
pw = os.environ["SSH_PASS"]

cmds = [
    "grep -nE 'listen|server_name|root|location' /www/server/panel/vhost/nginx/blog2.1.conf",
    "grep -nE 'listen|server_name|root' /www/server/panel/vhost/nginx/blog-sentinel.conf",
    "grep -rn '8888' /www/server/panel/vhost/nginx/ 2>/dev/null",
    "nginx -T 2>/dev/null | grep -n 'listen 8888'",
]

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(host, port=22, username=user, password=pw, timeout=15)

for cmd in cmds:
    stdin, stdout, stderr = client.exec_command(cmd, timeout=20)
    print("$", cmd)
    print(stdout.read().decode(errors="replace") + stderr.read().decode(errors="replace"))
    print("=" * 50)

client.close()
