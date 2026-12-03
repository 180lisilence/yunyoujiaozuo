"""Clean dense Poisson mesh: drop NaN, keep largest component, decimate, export."""
import sys
import numpy as np
import trimesh
import fast_simplification

src, dst = sys.argv[1], sys.argv[2]
target = int(sys.argv[3]) if len(sys.argv) > 3 else 300000

mesh = trimesh.load(src, process=False)
v = np.asarray(mesh.vertices, dtype=np.float64)
f = np.asarray(mesh.faces)
nanv = np.isnan(v).any(axis=1)
badf = nanv[f].any(axis=1)
f = f[~badf]
used = np.unique(f)
remap = -np.ones(len(v), dtype=np.int64)
remap[used] = np.arange(len(used))
v = v[used]; f = remap[f]
mesh = trimesh.Trimesh(v, f, process=False)
print('after nan', len(mesh.vertices), len(mesh.faces))

mesh.update_faces(mesh.nondegenerate_faces())
mesh.update_faces(mesh.unique_faces())
parts = mesh.split(only_watertight=False)
if len(parts) > 1:
    areas = np.array([p.area for p in parts])
    mesh = parts[int(np.argmax(areas))]
    print('components', len(parts), 'kept', len(mesh.faces))
mesh = trimesh.Trimesh(np.asarray(mesh.vertices), np.asarray(mesh.faces), process=False)

reduction = max(0.0, min(0.95, 1 - target / max(1, len(mesh.faces))))
sv, sf = fast_simplification.simplify(mesh.vertices.astype(np.float32), mesh.faces.astype(np.int32), target_reduction=reduction)
mesh = trimesh.Trimesh(sv, sf, process=False)
trimesh.repair.fill_holes(mesh)
mesh.visual.vertex_colors = (150, 160, 150, 255)
mesh.export(dst)
print('final', len(mesh.vertices), len(mesh.faces), 'watertight', mesh.is_watertight)
