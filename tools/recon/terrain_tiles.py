"""Build a textured terrain GLB from Mapzen Terrarium DEM + Esri World Imagery.

Usage: python terrain_tiles.py <id> <lat> <lon> <radius_km> <out.glb> [grid]
"""
import sys, os, math, io, urllib.request
import numpy as np
from PIL import Image
from trimesh.visual.material import PBRMaterial

CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache')


def deg2num(lat, lon, z):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.log(math.tan(math.radians(lat)) + 1.0 / math.cos(math.radians(lat))) / math.pi) / 2.0 * n
    return x, y


def num2deg(x, y, z):
    n = 2 ** z
    lon = x / n * 360.0 - 180.0
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    return lat, lon


def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 100:
        return Image.open(path).convert('RGB')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': 'yunyou-demo/1.0'})
    data = urllib.request.urlopen(req, timeout=30).read()
    with open(path, 'wb') as f:
        f.write(data)
    return Image.open(io.BytesIO(data)).convert('RGB')


def merge_tiles(z, x0, y0, x1, y1, url_fn, tag, ts=1.0):
    imgs = []
    for y in range(y0, y1 + 1):
        row = []
        for x in range(x0, x1 + 1):
            p = os.path.join(CACHE, tag, str(z), str(x), f'{y}.png')
            try:
                row.append(fetch(url_fn(x, y, z), p))
            except Exception as e:
                print('tile fail', z, x, y, e)
                row.append(Image.new('RGB', (256, 256), (90, 90, 90)))
        imgs.append(row)
    w = len(imgs[0]) * 256
    h = len(imgs) * 256
    out = Image.new('RGB', (w, h))
    for r, row in enumerate(imgs):
        for c, im in enumerate(row):
            out.paste(im.resize((256, 256)) if im.size != (256, 256) else im, (c * 256, r * 256))
    if ts != 1.0:
        out = out.resize((int(w * ts), int(h * ts)))
    return out


def lat2y_np(lat, z):
    return (1.0 - np.log(np.tan(np.radians(lat)) + 1.0 / np.cos(np.radians(lat))) / np.pi) / 2.0 * (2 ** z)


def main():
    sid, lat, lon, radius_km, out_glb = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), sys.argv[5]
    grid = int(sys.argv[6]) if len(sys.argv) > 6 else 320
    z_dem = 14
    z_img = int(sys.argv[8]) if len(sys.argv) > 8 else 16
    shade_on = (sys.argv[9] != '0') if len(sys.argv) > 9 else True
    dlat = radius_km / 111.0
    dlon = radius_km / (111.0 * math.cos(math.radians(lat)))
    south, north = lat - dlat, lat + dlat
    west, east = lon - dlon, lon + dlon

    # DEM tiles
    xd0, yd1 = deg2num(south, west, z_dem)
    xd1, yd0 = deg2num(north, east, z_dem)
    xd0, yd0 = int(math.floor(xd0)), int(math.floor(yd0))
    xd1, yd1 = int(math.ceil(xd1)), int(math.ceil(yd1))
    dem_img = merge_tiles(z_dem, xd0, yd0, xd1, yd1,
                          lambda x, y, z: f'https://elevation-tiles-prod.s3.us-east-1.amazonaws.com/terrarium/{z}/{x}/{y}.png', 'dem')
    dem = np.asarray(dem_img, dtype=np.float64)
    elev = dem[..., 0] * 256.0 + dem[..., 1] + dem[..., 2] / 256.0 - 32768.0
    dem_h, dem_w = elev.shape

    # Imagery tiles
    xi0, yi1 = deg2num(south, west, z_img)
    xi1, yi0 = deg2num(north, east, z_img)
    xi0, yi0 = int(math.floor(xi0)), int(math.floor(yi0))
    xi1, yi1 = int(math.ceil(xi1)), int(math.ceil(yi1))
    img_img = merge_tiles(z_img, xi0, yi0, xi1, yi1,
                          lambda x, y, z: f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 'esri', ts=1.0)
    tex_size = int(sys.argv[7]) if len(sys.argv) > 7 else 1024
    img_img = img_img.resize((tex_size, tex_size), Image.LANCZOS)

    # grid over bbox
    us = np.linspace(0, 1, grid)
    vs = np.linspace(0, 1, grid)
    U, V = np.meshgrid(us, vs)
    glon = west + U * (east - west)
    glat = north - V * (north - south)
    # pixel coords in dem mosaic
    px = ((glon - num2deg(xd0, 0, z_dem)[1]) / (num2deg(xd0 + 1, 0, z_dem)[1] - num2deg(xd0, 0, z_dem)[1])) * 256.0
    pyf = lat2y_np(glat, z_dem)
    py = (pyf - yd0) * 256.0
    px = np.clip(px, 0, dem_w - 1.001); py = np.clip(py, 0, dem_h - 1.001)
    x0 = np.floor(px).astype(int); y0 = np.floor(py).astype(int)
    fx = px - x0; fy = py - y0
    E = (elev[y0, x0] * (1 - fx) * (1 - fy) + elev[y0, x0 + 1] * fx * (1 - fy) +
         elev[y0 + 1, x0] * (1 - fx) * fy + elev[y0 + 1, x0 + 1] * fx * fy)
    E = np.where(np.isfinite(E), E, 0)

    # world coords, size 13 units, vertical scale
    size = 13.0
    X = (U - 0.5) * size
    Z = (V - 0.5) * size
    center_e = float(E[grid // 2, grid // 2])
    relief = max(1.0, float(E.max() - E.min()))
    vscale = min(6.0 / relief, 0.06)
    Y = (E - E.min()) * vscale

    # 由 DEM 生成晕渲，压进卫星贴图，增强山体立体感（城市近平面基本不变）
    if shade_on:
        dxy = 2.0 * radius_km * 1000.0 / max(1, grid - 1)
        gy, gx = np.gradient(E, dxy)
        nx, ny, nz = -gx, gy, np.ones_like(E)
        nn = np.sqrt(nx * nx + ny * ny + nz * nz)
        nx, ny, nz = nx / nn, ny / nn, nz / nn
        az, alt = math.radians(315.0), math.radians(45.0)
        lx, ly, lz = math.cos(alt) * math.sin(az), math.cos(alt) * math.cos(az), math.sin(alt)
        hs = np.clip((nx * lx + ny * ly + nz * lz) / math.sin(alt), 0.0, 1.35)
        shade = 0.62 + 0.38 * hs
        shade_img = Image.fromarray((np.clip(shade, 0, 1.6) * 127.5).astype(np.uint8)).resize(
            (tex_size, tex_size), Image.BICUBIC)
        shade_np = np.asarray(shade_img, dtype=np.float32) / 127.5
        tex_np = np.asarray(img_img, dtype=np.float32) * shade_np[..., None]
        img_img = Image.fromarray(np.clip(tex_np, 0, 255).astype(np.uint8))
    jb = io.BytesIO(); img_img.save(jb, 'JPEG', quality=86); jb.seek(0)
    img_img = Image.open(jb)
    img_w, img_h = img_img.size

    # texture UV from bbox in imagery mosaic
    px_img = (glon - num2deg(xi0, 0, z_img)[1]) / (num2deg(xi0 + 1, 0, z_img)[1] - num2deg(xi0, 0, z_img)[1])
    py_img = lat2y_np(glat, z_img) - yi0
    Uv = px_img / (xi1 - xi0 + 1)
    Vv = 1.0 - py_img / (yi1 - yi0 + 1)
    Uv = np.clip(Uv, 0.001, 0.999); Vv = np.clip(Vv, 0.001, 0.999)

    # trimesh
    import trimesh
    verts = np.stack([X.ravel(), Z.ravel(), -Y.ravel()], axis=1).astype(np.float64)
    faces = []
    for r in range(grid - 1):
        for c in range(grid - 1):
            a = r * grid + c; b = a + 1; d = a + grid; e = d + 1
            faces.append([a, d, b]); faces.append([b, d, e])
    faces = np.array(faces, dtype=np.int64)
    uv = np.stack([Uv.ravel(), Vv.ravel()], axis=1)
    mesh = trimesh.Trimesh(verts, faces, process=False)
    mtl = PBRMaterial(baseColorTexture=img_img, baseColorFactor=[255, 255, 255, 255],
                      metallicFactor=0.0, roughnessFactor=0.92)
    mesh.visual = trimesh.visual.TextureVisuals(uv=uv, material=mtl)
    mesh.export(out_glb)
    print('id', sid, 'dem', dem_w, dem_h, 'img', img_w, img_h, 'grid', grid,
          'elev', round(float(E.min()), 1), round(float(E.max()), 1),
          'vscale', round(vscale, 4), 'out', out_glb, os.path.getsize(out_glb))


if __name__ == '__main__':
    main()
