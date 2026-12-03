import sqlite3, sys
p = sys.argv[1]
c = sqlite3.connect(p)
tabs = [r[0] for r in c.execute("select name from sqlite_master where type='table'")]
print('tables:', ','.join(tabs))
for t in ['images', 'keypoints', 'descriptors', 'matches', 'two_view_geometries']:
    if t in tabs:
        print(t, c.execute(f'select count(*) from {t}').fetchone()[0])
