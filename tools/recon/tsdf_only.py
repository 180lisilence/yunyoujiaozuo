"""TSDF fusion from cached depth/color npz."""
import sys, os
import numpy as np
import open3d as o3d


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
    with open(cameras_txt, 'r', encoding='utf-8') as f:
        for line in f:
            if line.startswith('#') or not line.strip():
                continue
            p = line.split()
            if len(p) < 5:
                continue
            w, h = int(p[2]), int(p[3])
            params = list(map(float, p[4:]))
            if p[1] in ('PINHOLE', 'OPENCV'):
                f, cx, cy = params[0], params[2], params[3]
            else:
                f, cx, cy = params[0], params[1], params[2]
    return imgs, dict(f=f, cx=cx, cy=cy, w=w, h=h)


def main():
    images_txt, cameras_txt, npz_path, out_ply = sys.argv[1:5]
    voxel = float(sys.argv[5]) if len(sys.argv) > 5 else 0.1
    imgs, cam = read_model(images_txt, cameras_txt)
    z = np.load(npz_path)
    depth, color = z['depth'], z['color']
    med = float(np.median(depth[depth > 0]))
    print('frames', len(imgs), 'median depth', med, 'voxel', voxel)
    far = med * 4
    depth[(depth > far)] = 0
    vol = o3d.pipelines.integration.ScalableTSDFVolume(
        voxel_length=voxel, sdf_trunc=4 * voxel,
        color_type=o3d.pipelines.integration.TSDFVolumeColorType.RGB8)
    intr = o3d.camera.PinholeCameraIntrinsic(cam['w'], cam['h'], cam['f'], cam['f'], cam['cx'], cam['cy'])
    for i, im in enumerate(imgs):
        if (depth[i] > 0).sum() < 500:
            continue
        rgb = o3d.geometry.Image(np.ascontiguousarray(color[i]))
        dep = o3d.geometry.Image(np.ascontiguousarray(depth[i]))
        rgbd = o3d.geometry.RGBDImage.create_from_color_and_depth(
            rgb, dep, depth_scale=1.0, depth_trunc=far, convert_rgb_to_intensity=False)
        ext = np.eye(4); ext[:3, :3] = im['R']; ext[:3, 3] = im['t']
        vol.integrate(rgbd, intr, ext)
    mesh = vol.extract_triangle_mesh()
    mesh.compute_vertex_normals()
    print('mesh', len(mesh.vertices), len(mesh.triangles))
    o3d.io.write_triangle_mesh(out_ply, mesh, write_ascii=False, compressed=False)
    print('wrote', out_ply)


if __name__ == '__main__':
    main()
