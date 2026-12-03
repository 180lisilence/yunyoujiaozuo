import sys, numpy as np, open3d as o3d
sys.path.insert(0, r'E:\doubaowork\yunyou-jiaozuo-1.0\tools\recon')
from tsdf_only import read_model

root = r'E:\doubaowork\yunyou-jiaozuo-1.0\tools\recon\xuandi'
imgs, cam = read_model(root + r'\sparse_txt\images.txt', root + r'\sparse_txt\cameras.txt')
z = np.load(root + r'\tsdf\depth.npz')
d, c = z['depth'], z['color']
frame = int(sys.argv[1]) if len(sys.argv) > 1 else 24
voxel = 0.03
vol = o3d.pipelines.integration.ScalableTSDFVolume(voxel_length=voxel, sdf_trunc=4*voxel,
    color_type=o3d.pipelines.integration.TSDFVolumeColorType.RGB8)
intr = o3d.camera.PinholeCameraIntrinsic(cam['w'], cam['h'], cam['f'], cam['f'], cam['cx'], cam['cy'])
rgb = o3d.geometry.Image(np.ascontiguousarray(c[frame]))
dep = o3d.geometry.Image(np.ascontiguousarray(d[frame]))
rgbd = o3d.geometry.RGBDImage.create_from_color_and_depth(rgb, dep, depth_scale=1.0, depth_trunc=200, convert_rgb_to_intensity=False)
ext = np.eye(4); ext[:3,:3] = imgs[frame]['R']; ext[:3,3] = imgs[frame]['t']
vol.integrate(rgbd, intr, ext)
m = vol.extract_triangle_mesh(); m.compute_vertex_normals()
print('frame', frame, 'mesh', len(m.vertices), len(m.triangles))
o3d.io.write_triangle_mesh(root + rf'\tsdf\single_{frame}.ply', m)
