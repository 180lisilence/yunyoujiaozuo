"""Clean a Poisson mesh: keep largest component, fill holes, smooth."""
import sys
import trimesh
import numpy as np

src, dst = sys.argv[1], sys.argv[2]
mesh = trimesh.load(src, process=False)
mesh.update_faces(mesh.nondegenerate_faces())
mesh.update_faces(mesh.unique_faces())
parts = mesh.split(only_watertight=False)
if len(parts) > 1:
    areas = [p.area for p in parts]
    mesh = parts[int(np.argmax(areas))]
    print('components', len(parts), 'kept area', max(areas))
trimesh.repair.fill_holes(mesh)
trimesh.smoothing.filter_taubin(mesh, lamb=0.5, nu=-0.53, iterations=12)
mesh.export(dst)
print('clean verts', len(mesh.vertices), 'faces', len(mesh.faces), 'watertight', mesh.is_watertight)
