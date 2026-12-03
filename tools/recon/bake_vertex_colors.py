"""Bake per-vertex colors onto a COLMAP mesh from calibrated video frames.

Usage: python bake_vertex_colors.py <mesh.ply> <images_dir> <images.txt> <cameras.txt> <out.glb>
"""
import sys
import numpy as np
from PIL import Image
import trimesh


def quat_to_rot(qw, qx, qy, qz):
    return np.array([
        [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
        [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
        [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
    ])


def read_images(path):
    out = []
    with open(path, 'r', encoding='utf-8') as f:
        for line in f:
            if line.startswith('#') or not line.strip():
                continue
            p = line.split()
            if len(p) < 10 or not p[9].lower().endswith(('.jpg', '.jpeg', '.png')):
                continue
            R = quat_to_rot(*map(float, p[1:5]))
            t = np.array(list(map(float, p[5:8])))
            out.append((p[9], R, t))
    return out


def read_cameras(path):
    cams = {}
    with open(path, 'r', encoding='utf-8') as f:
        for line in f:
            if line.startswith('#') or not line.strip():
                continue
            p = line.split()
            if len(p) < 5:
                continue
            cam_id = int(p[0])
            model = p[1]
            w, h = int(p[2]), int(p[3])
            params = list(map(float, p[4:]))
            if model == 'SIMPLE_RADIAL':
                f, cx, cy, _k = params[:4]
            elif model in ('PINHOLE', 'OPENCV'):
                fx, fy, cx, cy = params[:4]
                f = fx
            else:
                f, cx, cy = params[0], w / 2, h / 2
            cams[cam_id] = dict(f=f, cx=cx, cy=cy, w=w, h=h)
    return cams


def main():
    mesh_path, img_dir, images_txt, cameras_txt, out_path = sys.argv[1:6]
    mesh = trimesh.load(mesh_path, process=False)
    finite = np.isfinite(np.asarray(mesh.vertices)).all(axis=1)
    if not finite.all():
        mesh.update_faces(finite[mesh.faces].all(axis=1))
        mesh.remove_unreferenced_vertices()
    verts = np.asarray(mesh.vertices, dtype=np.float64)
    print('verts', len(verts), 'faces', len(mesh.faces))
    imgs = read_images(images_txt)
    cams = read_cameras(cameras_txt)
    samples = [[] for _ in range(len(verts))]

    for name, R, t in imgs:
        cam = cams.get(1)
        if cam is None:
            continue
        cam_pts = verts @ R.T + t
        z = cam_pts[:, 2]
        valid = z > 1e-3
        if valid.sum() < 3:
            continue
        u = cam['f'] * cam_pts[:, 0] / np.where(valid, z, 1) + cam['cx']
        v = cam['f'] * cam_pts[:, 1] / np.where(valid, z, 1) + cam['cy']
        inside = valid & (u >= 1) & (u < cam['w'] - 2) & (v >= 1) & (v < cam['h'] - 2)
        if inside.sum() < 3:
            continue
        im = np.asarray(Image.open(f'{img_dir}/{name}').convert('RGB'))
        h, w = im.shape[:2]
        uu = np.clip(u[inside], 0, w - 2)
        vv = np.clip(v[inside], 0, h - 2)
        x0 = np.floor(uu).astype(int); y0 = np.floor(vv).astype(int)
        fx = (uu - x0)[:, None]; fy = (vv - y0)[:, None]
        c00 = im[y0, x0].astype(np.float64)
        c10 = im[y0, x0 + 1].astype(np.float64)
        c01 = im[y0 + 1, x0].astype(np.float64)
        c11 = im[y0 + 1, x0 + 1].astype(np.float64)
        col = (c00 * (1 - fx) * (1 - fy) + c10 * fx * (1 - fy) + c01 * (1 - fx) * fy + c11 * fx * fy)
        idx = np.where(inside)[0]
        for i, c in zip(idx, col):
            samples[i].append(c)

    colors = np.zeros((len(verts), 3), dtype=np.uint8)
    for i, s in enumerate(samples):
        if s:
            colors[i] = np.median(np.array(s), axis=0).astype(np.uint8)
        else:
            colors[i] = (110, 110, 105)

    # COLMAP uses y-down camera convention; flip to three.js y-up and center
    verts[:, 1] *= -1
    verts[:, 2] *= -1
    verts -= verts.mean(axis=0)
    ext = verts.max(axis=0) - verts.min(axis=0)
    scale = 11.0 / max(ext)
    verts *= scale
    mesh.vertices = verts
    mesh.visual = trimesh.visual.ColorVisuals(mesh, vertex_colors=colors)
    mesh.export(out_path)
    print('exported', out_path, 'scale', round(scale, 4), 'ext', ext.round(3).tolist())


if __name__ == '__main__':
    main()
