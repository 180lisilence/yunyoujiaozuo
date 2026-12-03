import numpy as np, open3d as o3d
w, h, fx, cx, cy = 1280, 720, 500.0, 640.0, 360.0
d = np.full((h, w), 10.0, np.float32)
c = np.full((h, w, 3), 128, np.uint8)
vol = o3d.pipelines.integration.ScalableTSDFVolume(voxel_length=0.05, sdf_trunc=0.2,
    color_type=o3d.pipelines.integration.TSDFVolumeColorType.RGB8)
intr = o3d.camera.PinholeCameraIntrinsic(w, h, fx, fx, cx, cy)
rgbd = o3d.geometry.RGBDImage.create_from_color_and_depth(o3d.geometry.Image(c), o3d.geometry.Image(d), depth_scale=1.0, depth_trunc=50, convert_rgb_to_intensity=False)
ext = np.eye(4)
vol.integrate(rgbd, intr, ext)
m = vol.extract_triangle_mesh()
print('identity mesh', len(m.vertices), len(m.triangles))
vol2 = o3d.pipelines.integration.ScalableTSDFVolume(voxel_length=0.05, sdf_trunc=0.2,
    color_type=o3d.pipelines.integration.TSDFVolumeColorType.RGB8)
ext2 = np.eye(4); ext2[2, 3] = 10.0
vol2.integrate(rgbd, intr, ext2)
m2 = vol2.extract_triangle_mesh()
print('translated mesh', len(m2.vertices), len(m2.triangles))
