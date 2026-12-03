"""Build per-frame depth maps from DIS flow + triangulation, then TSDF-fuse with Open3D."""
import sys, os
import numpy as np
import cv2
import open3d as o3d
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
                f, cx, cy = params[0], params[1], params[2]
            elif model in ('PINHOLE', 'OPENCV'):
                f, cx, cy = params[0], params[2], params[3]
            else:
                f, cx, cy = params[0], w / 2, h / 2
            cam = dict(f=f, cx=cx, cy=cy, w=w, h=h)
    return imgs, cam


def project(pts, im, cam):
    cp = pts @ im['R'].T + im['t']
    z = cp[:, 2]
    ok = z > 1e-6
    zz = np.where(ok, z, 1e-6)
    return cam['f'] * cp[:, 0] / zz + cam['cx'], cam['f'] * cp[:, 1] / zz + cam['cy'], z, ok


def main():
    img_dir, images_txt, cameras_txt, out_dir = sys.argv[1:5]
    step = int(sys.argv[5]) if len(sys.argv) > 5 else 2
    os.makedirs(out_dir, exist_ok=True)
    imgs, cam = read_model(images_txt, cameras_txt)
    H, W = cam['h'], cam['w']
    depth = np.full((len(imgs), H, W), np.inf, np.float32)
    color = np.zeros((len(imgs), H, W, 3), np.uint8)

    dflat = depth.reshape(-1)
    cflat = color.reshape(-1, 3)

    def add(idx, u, v, z, cols):
        if len(u) == 0:
            return
        ui = np.round(u).astype(np.int64); vi = np.round(v).astype(np.int64)
        ok = (ui >= 0) & (ui < W) & (vi >= 0) & (vi < H) & (z > 0)
        ui, vi, z, cols = ui[ok], vi[ok], z[ok], cols[ok]
        flat = vi * W + ui + idx * H * W
        cur = dflat[flat]
        closer = (cur == np.inf) | (z < cur - 1e-4)
        np.minimum.at(dflat, flat[closer], z[closer])
        cflat[flat[closer]] = cols[closer]

    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    for i in range(len(imgs) - 1):
        a, b = imgs[i], imgs[i + 1]
        ia = cv2.imread(f'{img_dir}/{a["name"]}'); ib = cv2.imread(f'{img_dir}/{b["name"]}')
        if ia is None or ib is None:
            continue
        g1 = cv2.cvtColor(ia, cv2.COLOR_BGR2GRAY); g2 = cv2.cvtColor(ib, cv2.COLOR_BGR2GRAY)
        fwd = dis.calc(g1, g2, None); bwd = dis.calc(g2, g1, None)
        ys, xs = np.mgrid[4:H - 4:step, 4:W - 4:step]
        u1 = xs.ravel().astype(np.float32); v1 = ys.ravel().astype(np.float32)
        u2 = u1 + fwd[ys.ravel(), xs.ravel(), 0]; v2 = v1 + fwd[ys.ravel(), xs.ravel(), 1]

        def sample(field, u, v):
            u = np.clip(u, 0, W - 1.001); v = np.clip(v, 0, H - 1.001)
            x0 = np.floor(u).astype(np.int32); y0 = np.floor(v).astype(np.int32)
            fx = u - x0; fy = v - y0
            return (field[y0, x0] * (1 - fx) * (1 - fy) + field[y0, x0 + 1] * fx * (1 - fy) +
                    field[y0 + 1, x0] * (1 - fx) * fy + field[y0 + 1, x0 + 1] * fx * fy)
        ub = u2 + sample(bwd[..., 0], u2, v2); vb = v2 + sample(bwd[..., 1], u2, v2)
        fb = np.sqrt((ub - u1) ** 2 + (vb - v1) ** 2)
        ok = (fb < 0.7) & (u2 > 3) & (u2 < W - 4) & (v2 > 3) & (v2 < H - 4)
        if ok.sum() < 200:
            continue
        u1o, v1o, u2o, v2o = u1[ok], v1[ok], u2[ok], v2[ok]
        d1 = np.stack([(u1o - cam['cx']) / cam['f'], (v1o - cam['cy']) / cam['f'], np.ones_like(u1o)], 1) @ a['R']
        d2 = np.stack([(u2o - cam['cx']) / cam['f'], (v2o - cam['cy']) / cam['f'], np.ones_like(u2o)], 1) @ b['R']
        w0 = a['C'] - b['C']
        aa = np.einsum('ij,ij->i', d1, d1); bb = np.einsum('ij,ij->i', d1, d2)
        cc = np.einsum('ij,ij->i', d2, d2); dd = d1 @ w0; ee = d2 @ w0
        den = aa * cc - bb * bb; den = np.where(np.abs(den) > 1e-8, den, 1e-8)
        s = (bb * ee - cc * dd) / den; t = (aa * ee - bb * dd) / den
        good = (s > 0.05) & (t > 0.05) & (s < 1e4) & (t < 1e4)
        if good.sum() < 100:
            continue
        P = 0.5 * (a['C'] + s[:, None] * d1 + b['C'] + t[:, None] * d2)
        ua, va, za, oka = project(P, a, cam); ubb, vbb, zb, okb = project(P, b, cam)
        err = np.sqrt((ua - u1o) ** 2 + (va - v1o) ** 2) + np.sqrt((ubb - u2o) ** 2 + (vbb - v2o) ** 2)
        keep = good & oka & okb & (err < 2.5)
        if keep.sum() == 0:
            continue
        cols_a = ia[ys.ravel()[ok][keep], xs.ravel()[ok][keep]][:, ::-1]
        cols_b = ib[np.clip(np.round(v2o[keep]).astype(int), 0, H - 1), np.clip(np.round(u2o[keep]).astype(int), 0, W - 1)][:, ::-1]
        add(i, ua[keep], va[keep], za[keep], cols_a)
        add(i + 1, ubb[keep], vbb[keep], zb[keep], cols_b)
        print('pair', i, 'keep', int(keep.sum()), flush=True)

    depth[~np.isfinite(depth)] = 0
    # fill small holes and median filter
    filled = 0
    for i in range(len(imgs)):
        d = depth[i]
        if (d > 0).sum() < 1000:
            continue
        k = np.ones((5, 5), np.uint8)
        d2 = cv2.dilate(d, k, iterations=2)
        m = (d == 0) & (d2 > 0)
        d[m] = d2[m]
        # fill color from nearest valid pixel using dilation
        c = color[i]
        for ch in range(3):
            c2 = cv2.dilate(c[..., ch], k, iterations=2)
            c[..., ch][m] = c2[m]
        filled += int(m.sum())

    np.savez_compressed(os.path.join(out_dir, 'depth.npz'), depth=depth, color=color)
    valid = (depth > 0).sum()
    print('valid depth px', valid, 'filled', filled)

    # TSDF fusion
    finite = depth[depth > 0]
    med = float(np.median(finite))
    voxel = med * 0.006
    print('median depth', med, 'voxel', voxel)
    vol = o3d.pipelines.integration.ScalableTSDFVolume(
        voxel_length=voxel, sdf_trunc=4 * voxel,
        color_type=o3d.pipelines.integration.TSDFVolumeColorType.RGB8)
    intr = o3d.camera.PinholeCameraIntrinsic(W, H, cam['f'], cam['f'], cam['cx'], cam['cy'])
    for i, im in enumerate(imgs):
        if (depth[i] > 0).sum() < 1000:
            continue
        rgb = o3d.geometry.Image(np.ascontiguousarray(color[i]))
        dep = o3d.geometry.Image(np.ascontiguousarray(depth[i]))
        rgbd = o3d.geometry.RGBDImage.create_from_color_and_depth(
            rgb, dep, depth_scale=1.0, depth_trunc=med * 8, convert_rgb_to_intensity=False)
        ext = np.eye(4); ext[:3, :3] = im['R']; ext[:3, 3] = im['t']
        vol.integrate(rgbd, intr, ext)
    mesh = vol.extract_triangle_mesh()
    mesh.compute_vertex_normals()
    print('tsdf mesh', len(mesh.vertices), len(mesh.triangles))
    out_ply = os.path.join(out_dir, 'tsdf.ply')
    o3d.io.write_triangle_mesh(out_ply, mesh)
    print('wrote', out_ply)


if __name__ == '__main__':
    main()
