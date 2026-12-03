"""Dense-ish point cloud from video via DIS optical flow + multi-view triangulation.

Usage: python dense_triangulate.py <images_dir> <images.txt> <cameras.txt> <out.ply> [step]
"""
import sys
import numpy as np
import cv2
import trimesh


def quat_to_rot(qw, qx, qy, qz):
    return np.array([
        [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
        [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
        [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
    ])


def read_model(images_txt, cameras_txt):
    imgs = []
    with open(images_txt, 'r', encoding='utf-8') as f:
        for line in f:
            if line.startswith('#') or not line.strip():
                continue
            p = line.split()
            if len(p) < 10 or not p[9].lower().endswith(('.jpg', '.jpeg', '.png')):
                continue
            R = quat_to_rot(*map(float, p[1:5]))
            t = np.array(list(map(float, p[5:8])))
            imgs.append(dict(name=p[9], R=R, t=t, C=-R.T @ t))
    cam = None
    with open(cameras_txt, 'r', encoding='utf-8') as f:
        for line in f:
            if line.startswith('#') or not line.strip():
                continue
            p = line.split()
            if len(p) < 5:
                continue
            model = p[1]; w, h = int(p[2]), int(p[3]); params = list(map(float, p[4:]))
            if model == 'SIMPLE_RADIAL':
                f, cx, cy, k = params[0], params[1], params[2], params[3] if len(params) > 3 else 0
            elif model in ('PINHOLE', 'OPENCV'):
                f, cx, cy = params[0], params[2], params[3]; k = 0
            else:
                f, cx, cy, k = params[0], w / 2, h / 2, 0
            cam = dict(f=f, cx=cx, cy=cy, w=w, h=h, k=k)
    return imgs, cam


def project(pts, im, cam):
    cp = pts @ im['R'].T + im['t']
    z = cp[:, 2]
    ok = z > 1e-6
    zz = np.where(ok, z, 1e-6)
    u = cam['f'] * cp[:, 0] / zz + cam['cx']
    v = cam['f'] * cp[:, 1] / zz + cam['cy']
    return u, v, z, ok


def main():
    img_dir, images_txt, cameras_txt, out_ply = sys.argv[1:5]
    step = int(sys.argv[5]) if len(sys.argv) > 5 else 4
    imgs, cam = read_model(images_txt, cameras_txt)
    print('frames', len(imgs), 'cam', cam)

    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    all_pts, all_cols = [], []
    for i in range(len(imgs) - 1):
        a, b = imgs[i], imgs[i + 1]
        ia = cv2.imread(f'{img_dir}/{a["name"]}')
        ib = cv2.imread(f'{img_dir}/{b["name"]}')
        if ia is None or ib is None:
            continue
        g1 = cv2.cvtColor(ia, cv2.COLOR_BGR2GRAY)
        g2 = cv2.cvtColor(ib, cv2.COLOR_BGR2GRAY)
        fwd = dis.calc(g1, g2, None)
        bwd = dis.calc(g2, g1, None)
        h, w = g1.shape
        ys, xs = np.mgrid[8:h - 8:step, 8:w - 8:step]
        u1 = xs.ravel().astype(np.float32); v1 = ys.ravel().astype(np.float32)
        u2 = u1 + fwd[ys.ravel(), xs.ravel(), 0]
        v2 = v1 + fwd[ys.ravel(), xs.ravel(), 1]
        # forward-backward consistency
        def sample(field, u, v):
            hh, ww = field.shape[:2]
            u = np.clip(u, 0, ww - 1.001); v = np.clip(v, 0, hh - 1.001)
            x0 = np.floor(u).astype(np.int32); y0 = np.floor(v).astype(np.int32)
            fx = u - x0; fy = v - y0
            c00 = field[y0, x0]; c10 = field[y0, x0 + 1]
            c01 = field[y0 + 1, x0]; c11 = field[y0 + 1, x0 + 1]
            return c00 * (1 - fx) * (1 - fy) + c10 * fx * (1 - fy) + c01 * (1 - fx) * fy + c11 * fx * fy

        ub = u2 + sample(bwd[..., 0], u2, v2)
        vb = v2 + sample(bwd[..., 1], u2, v2)
        fb = np.sqrt((ub - u1) ** 2 + (vb - v1) ** 2)
        ok = (fb < 0.8) & (u2 > 4) & (u2 < w - 5) & (v2 > 4) & (v2 < h - 5)
        if ok.sum() < 100:
            continue
        u1o, v1o, u2o, v2o = u1[ok], v1[ok], u2[ok], v2[ok]
        d1 = np.stack([(u1o - cam['cx']) / cam['f'], (v1o - cam['cy']) / cam['f'], np.ones_like(u1o)], axis=1) @ a['R']
        d2 = np.stack([(u2o - cam['cx']) / cam['f'], (v2o - cam['cy']) / cam['f'], np.ones_like(u2o)], axis=1) @ b['R']
        w0 = a['C'] - b['C']
        aa = np.einsum('ij,ij->i', d1, d1); bb = np.einsum('ij,ij->i', d1, d2)
        cc = np.einsum('ij,ij->i', d2, d2); dd = d1 @ w0; ee = d2 @ w0
        den = aa * cc - bb * bb
        den = np.where(np.abs(den) > 1e-8, den, 1e-8)
        s = (bb * ee - cc * dd) / den
        t = (aa * ee - bb * dd) / den
        good = (s > 0.1) & (t > 0.1) & (s < 1e4) & (t < 1e4)
        if good.sum() < 50:
            continue
        P = 0.5 * (a['C'] + s[:, None] * d1 + b['C'] + t[:, None] * d2)
        # reprojection error
        ua, va, za, oka = project(P, a, cam)
        ub2, vb2, zb, okb = project(P, b, cam)
        err = np.sqrt((ua - u1o) ** 2 + (va - v1o) ** 2) + np.sqrt((ub2 - u2o) ** 2 + (vb2 - v2o) ** 2)
        keep = good & oka & okb & (err < 3.0)
        if keep.sum() == 0:
            continue
        all_pts.append(P[keep])
        all_cols.append(ia[ys.ravel()[ok][keep], xs.ravel()[ok][keep]][:, ::-1])
        if i % 10 == 0:
            print('pair', i, 'kept', int(keep.sum()), 'total', sum(len(p) for p in all_pts))
    P = np.concatenate(all_pts); C = np.concatenate(all_cols)
    print('raw points', len(P))
    lo = np.percentile(P, 0.5, axis=0); hi = np.percentile(P, 99.5, axis=0)
    inside = ((P > lo) & (P < hi)).all(axis=1)
    P = P[inside]; C = C[inside]
    print('after outlier trim', len(P))
    diag = np.linalg.norm(np.percentile(P, 99, axis=0) - np.percentile(P, 1, axis=0))
    voxel = diag * 0.002
    keys = np.round(P / voxel).astype(np.int64)
    _, idx = np.unique(keys, axis=0, return_index=True)
    P = P[idx]; C = C[idx]
    print('downsampled', len(P), 'voxel', voxel)
    pc = trimesh.PointCloud(P, colors=C)
    pc.export(out_ply)
    print('wrote', out_ply)


if __name__ == '__main__':
    main()
