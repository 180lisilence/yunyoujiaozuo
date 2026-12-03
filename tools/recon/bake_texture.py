"""Bake a texture atlas for a COLMAP mesh using xatlas + best-view projection.

Usage: python bake_texture.py <mesh.ply> <images_dir> <images.txt> <cameras.txt> <out.glb> [atlas]
"""
import sys
import numpy as np
from PIL import Image
import trimesh
import xatlas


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
            out.append(dict(name=p[9], R=R, t=t, C=-R.T @ t))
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
            cam_id = int(p[0]); model = p[1]
            w, h = int(p[2]), int(p[3]); params = list(map(float, p[4:]))
            if model == 'SIMPLE_RADIAL':
                f, cx, cy = params[0], params[1], params[2]
            elif model in ('PINHOLE', 'OPENCV'):
                f, cx, cy = params[0], params[2], params[3]
            else:
                f, cx, cy = params[0], w / 2, h / 2
            cams[cam_id] = dict(f=f, cx=cx, cy=cy, w=w, h=h)
    return cams


def project(pts, R, t, cam):
    cp = pts @ R.T + t
    z = cp[:, 2]
    z = np.where(z > 1e-6, z, 1e-6)
    u = cam['f'] * cp[:, 0] / z + cam['cx']
    v = cam['f'] * cp[:, 1] / z + cam['cy']
    return u, v, z


def bilinear(im, u, v):
    h, w = im.shape[:2]
    u = np.clip(u, 0, w - 1.001); v = np.clip(v, 0, h - 1.001)
    x0 = np.floor(u).astype(np.int32); y0 = np.floor(v).astype(np.int32)
    fx = (u - x0)[..., None]; fy = (v - y0)[..., None]
    c00 = im[y0, x0].astype(np.float32); c10 = im[y0, x0 + 1].astype(np.float32)
    c01 = im[y0 + 1, x0].astype(np.float32); c11 = im[y0 + 1, x0 + 1].astype(np.float32)
    return c00 * (1 - fx) * (1 - fy) + c10 * fx * (1 - fy) + c01 * (1 - fx) * fy + c11 * fx * fy


def main():
    mesh_path, img_dir, images_txt, cameras_txt, out_glb = sys.argv[1:6]
    atlas_size = int(sys.argv[6]) if len(sys.argv) > 6 else 2048
    mesh = trimesh.load(mesh_path, process=False)
    mesh.update_faces(mesh.nondegenerate_faces())
    mesh.update_faces(mesh.unique_faces())
    mesh.remove_unreferenced_vertices()
    V = np.asarray(mesh.vertices, dtype=np.float64)
    F = np.asarray(mesh.faces, dtype=np.int64)
    print('verts', len(V), 'faces', len(F))

    imgs = read_images(images_txt); cams = read_cameras(cameras_txt)
    tri = V[F]  # F 3 3
    centers = tri.mean(axis=1)
    normals = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    normals /= np.linalg.norm(normals, axis=1, keepdims=True) + 1e-12

    best = np.full(len(F), -1, dtype=np.int32)
    best_score = np.zeros(len(F))
    images = {}
    for ci, im in enumerate(imgs):
        cam = cams[1]
        C = im['C']
        view = C - centers
        view /= np.linalg.norm(view, axis=1, keepdims=True) + 1e-12
        facing = np.einsum('ij,ij->i', normals, view)
        u, v, z = project(centers, im['R'], im['t'], cam)
        ok = (facing > 0.15) & (z > 0.5) & (u > 2) & (u < cam['w'] - 3) & (v > 2) & (v < cam['h'] - 3)
        if ok.sum() == 0:
            continue
        # projected triangle area of all verts for score
        us, vs, zs = project(V, im['R'], im['t'], cam)
        u3 = us[F]; v3 = vs[F]; z3 = zs[F]
        area = 0.5 * np.abs((u3[:, 1] - u3[:, 0]) * (v3[:, 2] - v3[:, 0]) - (u3[:, 2] - u3[:, 0]) * (v3[:, 1] - v3[:, 0]))
        allin = (z3 > 0.5).all(axis=1) & (u3 > 2).all(axis=1) & (u3 < cam['w'] - 3).all(axis=1) & (v3 > 2).all(axis=1) & (v3 < cam['h'] - 3).all(axis=1)
        score = area * np.clip(facing, 0, 1) * allin.astype(float)
        upd = ok & (score > best_score)
        best[upd] = ci
        best_score[upd] = score[upd]

    if (best < 0).any():
        print('faces without view', int((best < 0).sum()))
    for ci in np.unique(best[best >= 0]):
        images[ci] = np.asarray(Image.open(f'{img_dir}/{imgs[ci]["name"]}').convert('RGB'))

    # xatlas parametrization on original mesh
    vmapping, indices, uvs = xatlas.parametrize(V.astype(np.float32), F.astype(np.uint32))
    nv = len(vmapping)
    atlas = np.zeros((atlas_size, atlas_size, 3), dtype=np.uint8)
    atlas[..., :] = 40
    uv_px = uvs * atlas_size

    Vn = V[vmapping]
    for fi in range(len(F)):
        ci = best[fi]
        if ci < 0:
            continue
        im = images[ci]
        cam = cams[1]
        tri_uv = uv_px[indices[fi]]  # 3 2
        tri_xyz = Vn[indices[fi]]  # 3 3
        xmin = max(int(np.floor(tri_uv[:, 0].min())), 0); xmax = min(int(np.ceil(tri_uv[:, 0].max())), atlas_size - 1)
        ymin = max(int(np.floor(tri_uv[:, 1].min())), 0); ymax = min(int(np.ceil(tri_uv[:, 1].max())), atlas_size - 1)
        if xmax <= xmin or ymax <= ymin:
            continue
        xs = np.arange(xmin, xmax + 1); ys = np.arange(ymin, ymax + 1)
        gx, gy = np.meshgrid(xs, ys)
        px = gx.ravel() + 0.5; py = gy.ravel() + 0.5
        # barycentric
        d = (tri_uv[1, 1] - tri_uv[2, 1]) * (tri_uv[0, 0] - tri_uv[2, 0]) + (tri_uv[2, 0] - tri_uv[1, 0]) * (tri_uv[0, 1] - tri_uv[2, 1])
        if abs(d) < 1e-9:
            continue
        w0 = ((tri_uv[1, 1] - tri_uv[2, 1]) * (px - tri_uv[2, 0]) + (tri_uv[2, 0] - tri_uv[1, 0]) * (py - tri_uv[2, 1])) / d
        w1 = ((tri_uv[2, 1] - tri_uv[0, 1]) * (px - tri_uv[2, 0]) + (tri_uv[0, 0] - tri_uv[2, 0]) * (py - tri_uv[2, 1])) / d
        w2 = 1 - w0 - w1
        inside = (w0 >= -0.5) & (w1 >= -0.5) & (w2 >= -0.5)
        if inside.sum() == 0:
            continue
        X = w0[:, None] * tri_xyz[0] + w1[:, None] * tri_xyz[1] + w2[:, None] * tri_xyz[2]
        u, v, z = project(X, imgs[ci]['R'], imgs[ci]['t'], cam)
        col = bilinear(im, u, v)
        rr = gy.ravel()[inside]; cc = gx.ravel()[inside]
        atlas[rr, cc] = col[inside].astype(np.uint8)

    # flip to three.js y-up and normalize
    V[:] = V.copy()
    Vn[:, 1] *= -1
    Vn[:, 2] *= -1
    # uv still valid; geometry transform only affects positions
    out_v = Vn.copy()
    out_v -= out_v.mean(axis=0)
    ext = out_v.max(axis=0) - out_v.min(axis=0)
    out_v *= 11.0 / max(ext)

    tex = Image.fromarray(atlas)
    material = trimesh.visual.material.PBRMaterial(
        baseColorTexture=tex, metallicFactor=0.0, roughnessFactor=1.0, doubleSided=True
    )
    out_mesh = trimesh.Trimesh(vertices=out_v, faces=np.asarray(indices), process=False)
    out_mesh.visual = trimesh.visual.TextureVisuals(uv=np.asarray(uvs), material=material)
    out_mesh.export(out_glb)
    tex.save(out_glb.replace('.glb', '_atlas.png'))
    print('exported', out_glb, 'atlas', atlas_size, 'uv islands verts', nv)


if __name__ == '__main__':
    main()
