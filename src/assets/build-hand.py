"""Generate a welded palm, wrist, thumb and four fingers for the browser rig."""
from pathlib import Path
import numpy as np
from skimage.measure import marching_cubes

step = .90
minimum = np.array([-59., -50., -32.])
maximum = np.array([52., 141., 31.])
grid = np.stack(np.meshgrid(
    *(np.arange(lo, hi, step, dtype=np.float32) for lo, hi in zip(minimum, maximum)),
    indexing='ij',
), axis=-1)
field = np.full(grid.shape[:3], 100, dtype=np.float32)

def join(new, smoothness=3.4):
    global field
    blend = np.maximum(smoothness - np.abs(field - new), 0) / smoothness
    field = np.minimum(field, new) - .25 * blend**2 * smoothness

def ellipsoid(center, radii):
    coords = (grid - np.array(center, dtype=np.float32)) / np.array(radii, dtype=np.float32)
    return (np.linalg.norm(coords, axis=-1) - 1) * min(radii)

def finger_segment(a, b, r1, r2):
    a = np.array(a, dtype=np.float32)
    b = np.array(b, dtype=np.float32)
    delta = b - a
    t = np.clip(np.einsum('...j,j->...', grid - a, delta) / (delta @ delta), 0, 1)
    return np.linalg.norm(grid - a - t[..., None] * delta, axis=-1) - (r1 + t * (r2 - r1))

join(ellipsoid((0,14,0), (28,39,12.5)))
join(ellipsoid((-14,5,5), (13,25,9.5)))
join(ellipsoid((12,7,2), (15,25,10)))
join(ellipsoid((1,-16,-1), (17,24,10)))
join(ellipsoid((0,-29,-1), (16,12,9)))
for offset,length,radius,spread,curl in [
    (-19,61,8.1,-10,.11),(-4,72,8.5,-2,.15),(11,66,7.7,5,.21),(24,49,6.7,11,.28)
]:
    y = 37 - abs(offset)*.14
    roots = [
        (offset, y, 1),
        (offset+spread*.41, y+length*.41, 3+curl*10),
        (offset+spread*.77, y+length*.72, 6+curl*18),
        (offset+spread, y+length, 10+curl*20),
    ]
    for i, profile in enumerate([(1,.84),(.84,.72),(.72,.63)]):
        join(finger_segment(roots[i],roots[i+1],radius*profile[0],radius*profile[1]), 1.55)
thumb = [(-18,1,2),(-34,17,6),(-42,33,12)]
join(finger_segment(thumb[0],thumb[1],10.8,8.7))
join(finger_segment(thumb[1],thumb[2],8.7,6.5),2.6)

vertices, faces, _, _ = marching_cubes(field, level=0, spacing=(step,step,step), allow_degenerate=False)
vertices += minimum
signed_volume = (vertices[faces[:,0]] * np.cross(vertices[faces[:,1]],vertices[faces[:,2]])).sum()
if signed_volume < 0:
    faces = faces[:,::-1]

# Delta and varint compression aren't necessary. Signed positions retain sub-millimeter precision.
out = Path(__file__).with_name('hand.bin')
with out.open('wb') as stream:
    np.array([len(vertices),faces.size],dtype='<u4').tofile(stream)
    np.rint(vertices*96).astype('<i2').tofile(stream)
    faces.astype('<u2' if len(vertices)<65536 else '<u4').tofile(stream)
print(f'{len(vertices)} vertices, {len(faces)} triangles, {out.stat().st_size} bytes')
