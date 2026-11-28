import os, paramiko
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect(os.environ["SSH_HOST"], 22, username=os.environ["SSH_USER"], password=os.environ["SSH_PASS"], timeout=15)
def run(cmd):
    _, o, e = c.exec_command(cmd, timeout=20)
    return o.read().decode(errors="replace") + e.read().decode(errors="replace")
print("=== cert SAN ===")
print(run("openssl x509 -in /etc/letsencrypt/live/lizyi.asia/fullchain.pem -noout -text | grep -A1 'Subject Alternative Name'"))
print("=== DNS 解析：yy.lizyi.asia 是否存在 ===")
print(run("getent hosts yy.lizyi.asia || echo 'no resolution'"))
c.close()
