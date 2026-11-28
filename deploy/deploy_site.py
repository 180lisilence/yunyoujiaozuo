"""部署焦作 Demo 静态产物到服务器独立端口 8888。
凭据从环境变量读取：SSH_HOST / SSH_USER / SSH_PASS。
"""
import os
import posixpath
import paramiko

LOCAL = r"E:\doubaowork\yunyou-jiaozuo-1.0\dist"
REMOTE = "/www/wwwroot/yunyou-jiaozuo"
CONF = "/www/server/panel/vhost/nginx/yunyou-jiaozuo.conf"

NGINX_CONF = """server {
    listen 8888;
    listen [::]:8888;
    server_name 206.187.214.190;

    root /www/wwwroot/yunyou-jiaozuo;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location ~* \\.(js|css|png|jpg|jpeg|gif|ico|svg|woff2?|ttf|mp3|wasm)$ {
        expires 7d;
        add_header Cache-Control "public";
    }

    location ~ /\\. {
        deny all;
    }
}
"""

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(
    os.environ["SSH_HOST"], port=22,
    username=os.environ["SSH_USER"], password=os.environ["SSH_PASS"], timeout=15,
)


def run(cmd):
    _, stdout, stderr = client.exec_command(cmd, timeout=30)
    out = stdout.read().decode(errors="replace")
    err = stderr.read().decode(errors="replace")
    return out + err


# 清空旧产物（保留目录），避免残留旧 hash 资源
run(f"mkdir -p {REMOTE} && find {REMOTE} -mindepth 1 -delete")

sftp = client.open_sftp()
for root, dirs, files in os.walk(LOCAL):
    rel = os.path.relpath(root, LOCAL).replace(os.sep, "/")
    if rel == "data":  # 空目录，不上传
        continue
    rdir = REMOTE if rel == "." else posixpath.join(REMOTE, rel)
    run(f"mkdir -p {rdir}")
    for f in files:
        lp = os.path.join(root, f)
        rp = posixpath.join(rdir, f)
        sftp.put(lp, rp)
        sftp.chmod(rp, 0o644)
        print("put", rp)

with sftp.open(CONF, "w") as fh:
    fh.write(NGINX_CONF)
sftp.chmod(CONF, 0o644)
sftp.close()

print("--- nginx -t ---")
print(run("nginx -t 2>&1"))
print("--- reload ---")
print(run("nginx -s reload 2>&1"))
print("--- local curl ---")
print(run("curl -s -o /dev/null -w 'HTTP %{http_code}\\n' http://127.0.0.1:8888/"))

client.close()
