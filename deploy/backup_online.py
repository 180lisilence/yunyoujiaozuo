"""备份线上当前站点产物到本地 backup/dist-v1.0.0（Step 0 基线，可回滚）。
凭据从环境变量读取：SSH_HOST / SSH_USER / SSH_PASS。
"""
import os
import posixpath
import stat
import paramiko

REMOTE = "/www/wwwroot/yunyou-jiaozuo"
LOCAL = r"E:\doubaowork\yunyou-jiaozuo-1.0\backup\dist-v1.0.0"

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(
    os.environ["SSH_HOST"], port=22,
    username=os.environ["SSH_USER"], password=os.environ["SSH_PASS"], timeout=15,
)
sftp = client.open_sftp()


def walk(path):
    dirs, files = [], []
    for entry in sftp.listdir_attr(path):
        if stat.S_ISDIR(entry.st_mode):
            dirs.append(entry.filename)
        else:
            files.append(entry.filename)
    yield path, dirs, files
    for d in dirs:
        yield from walk(posixpath.join(path, d))


os.makedirs(LOCAL, exist_ok=True)
count = 0
for r, _dirs, files in walk(REMOTE):
    rel = posixpath.relpath(r, REMOTE)
    ldir = LOCAL if rel == "." else os.path.join(LOCAL, rel.replace("/", os.sep))
    os.makedirs(ldir, exist_ok=True)
    for f in files:
        sftp.get(posixpath.join(r, f), os.path.join(ldir, f))
        count += 1
        print("get", posixpath.join(r, f))

sftp.close()
client.close()
print(f"--- backed up {count} files to {LOCAL} ---")
