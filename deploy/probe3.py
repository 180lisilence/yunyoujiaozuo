import os
import paramiko

host = os.environ["SSH_HOST"]
user = os.environ["SSH_USER"]
pw = os.environ["SSH_PASS"]
cmds = [
    "grep -E '^user' /www/nginx/conf/nginx.conf /etc/nginx/nginx.conf /www/server/nginx/conf/nginx.conf 2>/dev/null",
    "ps -o user= -p $(pgrep -f 'nginx: worker' | head -1)",
    "ls -ld /www/wwwroot/blog2.1 /www/wwwroot/heimamusic",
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
