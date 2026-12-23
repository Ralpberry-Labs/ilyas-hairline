"""Build the photo-shaped hand mesh and one skin atlas per character.

The outline, creases and cuff come straight from the hand reference sheet; depth is
inflated from the outline. Run from this folder: python build-hand.py SHEET.png
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.interpolate import RBFInterpolator, LinearNDInterpolator, RegularGridInterpolator
from scipy.ndimage import binary_closing, binary_erosion, binary_fill_holes, distance_transform_edt, gaussian_filter, label
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from scipy.spatial import Delaunay
from skimage.color import rgb2lab, lab2rgb
from skimage.measure import find_contours

here = Path(__file__).parent
X0, Y0 = 65, 12
img = np.asarray(Image.open(sys.argv[1]).convert('RGB').crop((X0, Y0, 942, 720)), float)
H, W = img.shape[:2]
SCALE, CX, CY = 3.9, 245-X0, 475-Y0

lab = rgb2lab(img/255)
fg = np.hypot(lab[..., 1]-np.median(lab[:9, :, 1]), lab[..., 2]-np.median(lab[:9, :, 2])) > 6.5
fg = binary_fill_holes(binary_closing(np.pad(fg, 8, mode='edge'), iterations=3))[8:-8, 8:-8]
lab_ids, _ = label(fg)
def component(px, py): return lab_ids == lab_ids[py, px]
palm, back = component(235, 440), component(755, 440)
assert palm.sum() > 40000 and back.sum() > 40000 and not (palm & back).any()
# Drop the antialiased rim, then smooth the outline.
trim = lambda m: gaussian_filter(np.pad(binary_erosion(np.pad(m, 9, mode='edge'), iterations=2), 9, mode='edge').astype(float), 1.6)[18:-18, 18:-18]
soft = trim(palm)
mask = soft > .5
back_mask = trim(back) > .5

# Inflation: solve lap(u) = -4 so round fingers get circular sections, then flatten the palm.
extra = 160
m = np.vstack([mask, np.repeat(mask[-1:], extra, 0)])[::2, ::2]
ids = -np.ones(m.shape, int); ids[m] = np.arange(m.sum())
ys, xs = np.nonzero(m); n = len(ys)
r = [np.arange(n)]; c = [np.arange(n)]; v = [np.full(n, 4.)]
for dy, dx in ((1,0),(-1,0),(0,1),(0,-1)):
    yy, xx = np.clip(ys+dy, 0, m.shape[0]-1), np.clip(xs+dx, 0, m.shape[1]-1)
    j = ids[yy, xx]; ok = j >= 0
    r.append(np.nonzero(ok)[0]); c.append(j[ok]); v.append(np.full(ok.sum(), -1.))
u = np.zeros(m.shape)
u[m] = spsolve(coo_matrix((np.concatenate(v), (np.concatenate(r), np.concatenate(c)))).tocsr(), np.full(n, 2.*4))
height = np.sqrt(np.maximum(u, 0))/SCALE
height = 15*np.tanh(height/15)
hfield = RegularGridInterpolator((np.arange(m.shape[0])*2, np.arange(m.shape[1])*2), height, bounds_error=False, fill_value=0)

# Outline and interior samples.
contour = max(find_contours(np.pad(soft, ((1, 0), (1, 1))), .5), key=len) - 1
steps = np.r_[0, np.cumsum(np.linalg.norm(np.diff(contour, axis=0), axis=1))]
s = np.arange(0, steps[-1], 3.2)
rim = np.column_stack([np.interp(s, steps, contour[:, k]) for k in (0, 1)])
bottom = H-1.
row = np.nonzero(mask[-1])[0]
rim = rim[rim[:, 0] < bottom-2]
floor = np.column_stack([np.full(24, bottom), np.linspace(row[0], row[-1], 24)])
rng = np.random.default_rng(4)
gy, gx = np.mgrid[2:H-3:4.2, 2:W-2:4.2]
inner = np.column_stack([gy.ravel(), gx.ravel()]) + rng.uniform(-.8, .8, (gy.size, 2))
dist = distance_transform_edt(np.vstack([mask, np.repeat(mask[-1:], 60, 0)]))[:H]
inner = inner[dist[np.clip(np.rint(inner[:, 0]).astype(int), 0, H-1), np.clip(np.rint(inner[:, 1]).astype(int), 0, W-1)] > 2.6]
pts = np.vstack([rim, floor, inner])
tri = Delaunay(pts).simplices
cen = pts[tri].mean(1)
tri = tri[soft[np.clip(np.rint(cen[:, 0]).astype(int), 0, H-1), np.clip(np.rint(cen[:, 1]).astype(int), 0, W-1)] > .5]
z = hfield(pts); z[:len(rim)] = 0
xy = np.column_stack([(CX-pts[:, 1])/SCALE, (CY-pts[:, 0])/SCALE])
shared = len(rim)
hem = np.clip((-32-xy[:, 1])/30, 0, 1)
mid = xy[xy[:, 1] < -58, 0].mean()
xy[:, 0] = np.where(hem > 0, mid+(xy[:, 0]-mid)*(1-.16*hem), xy[:, 0])
remap = np.r_[np.arange(shared), np.arange(shared, len(pts))+len(pts)-shared]
front = np.column_stack([xy, z]); rear = np.column_stack([xy, -.86*z])[shared:]
verts = np.vstack([front, rear])
a, b, c3 = (front[tri[:, k], :2] for k in range(3))
ccw = np.cross(b-a, c3-a) > 0
tri = np.where(ccw[:, None], tri, tri[:, ::-1])
faces = np.vstack([tri, remap[tri[:, ::-1]]])

# Match the dorsal photo to the palm outline through shared landmarks.
P = np.array([[224,619],[232,544],[240,470],[237,363],[234,287],[314,429],[168,410],[308,326],[144,322],[459,294],[402,343],[342,381],[321,263],[338,188],[349,136],[361,90],[271,248],[273,159],[274,101],[277,48],[205,248],[203,178],[198,111],[194,82],[150,278],[135,235],[124,187],[113,156]], float)-[X0, Y0]
B = np.array([[758,611],[756,544],[755,461],[758,366],[756,270],[672,423],[845,423],[666,322],[876,320],[552,286],[602,345],[663,389],[694,265],[687,184],[684,130],[683,76],[753,235],[756,158],[758,98],[766,39],[818,249],[826,185],[833,125],[837,76],[862,283],[876,240],[896,192],[911,163]], float)-[X0, Y0]
allp = np.vstack([pts, pts[shared:]])[:, ::-1]
bk = RBFInterpolator(P, B, smoothing=1.4)(allp)
near = distance_transform_edt(~binary_erosion(back_mask, iterations=2), return_distances=False, return_indices=True)
iy, ix = np.clip(np.rint(bk[:, 1]).astype(int), 0, H-1), np.clip(np.rint(bk[:, 0]).astype(int), 0, W-1)
snapped = np.column_stack([near[1, iy, ix], near[0, iy, ix]])
out = ~back_mask[iy, ix]; bk[out] = snapped[out]
uv = np.column_stack([allp/[W, H], bk/[W, H]])
(here/'hand-uv.bin').write_bytes(np.rint(np.clip(uv, 0, 1)*65535).astype('<u2').tobytes())
with (here/'hand.bin').open('wb') as f:
    np.array([len(verts), faces.size], '<u4').tofile(f)
    np.rint(verts*96).astype('<i2').tofile(f)
    faces.astype('<u2').tofile(f)
print(len(verts), 'vertices', len(faces), 'triangles', verts.min(0).round(1), verts.max(0).round(1))

# Spread edge colours outward so no backdrop shows at the silhouette.
solid = binary_erosion(np.pad(mask | back_mask, 4, mode='edge'), iterations=1)[4:-4, 4:-4]
ni = distance_transform_edt(~solid, return_distances=False, return_indices=True)
clean = img[ni[0], ni[1]]
L = rgb2lab(clean/255)
skin = 1/(1+np.exp(-(L[..., 2]-1)/2.0))          # shirt is blue, skin is warm
ref = np.median(L[solid & (L[..., 2] > 8)], 0)
# name: skin colour (Lab) sampled from each character's face, and crease strength for age
people = {'ilya': (None, 1.0), 'jeff': ((68, 17, 20), 1.35), 'marc': ((71, 19, 17), 1.2), 'satya': ((61, 14, 25), 1.3)}
for name, (target, age) in people.items():
    q = L.copy()
    fine = q[..., 0]-gaussian_filter(q[..., 0], 5)
    q[..., 0] += skin*(age-1)*fine
    if target is not None:
        for k in range(3): q[..., k] += skin*(target[k]-ref[k])
    rgb = np.clip(lab2rgb(q)*255, 0, 255).astype('uint8')
    Image.fromarray(rgb).save(here/f'hand-{name}.jpg', quality=90, optimize=True)
print('reference skin Lab', ref.round(1))
