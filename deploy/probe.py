"""只读探查服务器现状：nginx vhost、监听端口、防火墙、站点目录。
凭据从环境变量读取，不落盘：SSH_HOST / SSH_USER / SSH_PASS。
"""
import os
import paramiko

host = os.environ["SSH_HOST"]
user = os.environ["SSH_USER"]
pw = os.environ["SSH_PASS"]

cmds = [
    "hostname; uname -r",
    "ss -tlnp",
    "ls -la /www/server/panel/vhost/nginx/ 2>/dev/null",
    "ls -la /www/wwwroot/ 2>/dev/null",
    "ufw status 2>/dev/null",
    "nginx -v 2>&1",
]

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(host, port=22, username=user, password=pw, timeout=15)

for cmd in cmds:
    stdin, stdout, stderr = client.exec_command(cmd, timeout=20)
    out = stdout.read().decode(errors="replace")
    err = stderr.read().decode(errors="replace")
    print("$", cmd)
    print(out + err)
    print("=" * 50)

client.close()
