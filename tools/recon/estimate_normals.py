"""Estimate oriented normals for a COLMAP sparse PLY point cloud.

Usage: python estimate_normals.py <sparse.ply> <images.txt> <out.ply> [k]
Normals are PCA normals oriented toward the nearest camera center.
"""
import sys
import numpy as np
from scipy.spatial import cKDTree


def load_ply_points(path):
    import trimesh
    obj = trimesh.load(path, process=False)
    return np.asarray(obj.vertices, dtype=np.float64)


def load_camera_centers(images_txt):
    centers = []
    with open(images_txt, 'r', encoding='utf-8') as f:
        for line in f:
            if line.startswith('#') or not line.strip():
                continue
            parts = line.split()
            if len(parts) < 10:
                continue
            if not parts[9].lower().endswith(('.jpg', '.jpeg', '.png', '.tif', '.tiff')):
                continue
            qw, qx, qy, qz = map(float, parts[1:5])
            tx, ty, tz = map(float, parts[5:8])
            R = np.array([
                [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
                [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
                [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
            ])
            centers.append(-R.T @ np.array([tx, ty, tz]))
    return np.array(centers)


def main():
    ply, images_txt, out = sys.argv[1], sys.argv[2], sys.argv[3]
    k = int(sys.argv[4]) if len(sys.argv) > 4 else 20
    pts = load_ply_points(ply)
    print('points', len(pts))
    cam = load_camera_centers(images_txt)
    print('cams', len(cam))
    tree = cKDTree(pts)
    _, idx = tree.query(pts, k=k)
    neigh = pts[idx]  # N k 3
    neigh = neigh - neigh.mean(axis=1, keepdims=True)
    cov = np.einsum('nki,nkj->nij', neigh, neigh) / k
    w, v = np.linalg.eigh(cov)
    normals = v[:, :, 0]  # smallest eigenvalue
    # orient toward nearest camera
    cam_tree = cKDTree(cam)
    _, ci = cam_tree.query(pts, k=1)
    direction = cam[ci] - pts
    flip = np.einsum('ni,ni->n', normals, direction) < 0
    normals[flip] *= -1
    with open(out, 'w', encoding='ascii') as f:
        f.write('ply\nformat ascii 1.0\n')
        f.write(f'element vertex {len(pts)}\n')
        f.write('property float x\nproperty float y\nproperty float z\n')
        f.write('property float nx\nproperty float ny\nproperty float nz\n')
        f.write('end_header\n')
        for p, n in zip(pts, normals):
            f.write(f'{p[0]:.6f} {p[1]:.6f} {p[2]:.6f} {n[0]:.6f} {n[1]:.6f} {n[2]:.6f}\n')
    print('wrote', out)


if __name__ == '__main__':
    main()
