"""Build the jointed hand mesh and one photo skin per character.

Shape, joints and skin weights start from the generic WebXR hand (npm package
@webxr-input-profiles/assets 1.0.20, dist/profiles/generic-hand/left.glb, MIT). It is
subdivided, given a forearm, and wrapped in the palm and back photos of the hand
reference sheet, matched joint by joint and edge by edge.
Run from this folder: python build-hand.py SHEET.png left.glb
"""
import json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.interpolate import RBFInterpolator
from scipy.ndimage import binary_closing, binary_erosion, binary_fill_holes, distance_transform_edt, gaussian_filter, gaussian_filter1d, label
from skimage.color import rgb2lab, lab2rgb

here = Path(__file__).parent
unit = lambda v: v/np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))
ramp = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))

# ---------------------------------------------------------------- photo masks
X0, Y0 = 65, 12
img = np.asarray(Image.open(sys.argv[1]).convert('RGB').crop((X0, Y0, 942, 720)), float)
H, W = img.shape[:2]
lab = rgb2lab(img/255)
fg = np.hypot(lab[..., 1]-np.median(lab[:9, :, 1]), lab[..., 2]-np.median(lab[:9, :, 2])) > 6.5
fg = binary_fill_holes(binary_closing(np.pad(fg, 8, mode='edge'), iterations=3))[8:-8, 8:-8]
ids, _ = label(fg)
trim = lambda m: gaussian_filter(np.pad(binary_erosion(np.pad(m, 9, mode='edge'), iterations=2), 9, mode='edge').astype(float), 1.6)[18:-18, 18:-18] > .5
palm, back = (trim(ids == ids[440, px]) for px in (235-X0+60, 755-X0))
assert palm.sum() > 40000 and back.sum() > 40000 and not (palm & back).any()

# ---------------------------------------------------------------- source hand
raw = Path(sys.argv[2]).read_bytes()
size = struct.unpack('<I', raw[12:16])[0]
gltf, blob = json.loads(raw[20:20+size]), raw[28+size:]
def read(i):
    a = gltf['accessors'][i]; v = gltf['bufferViews'][a['bufferView']]
    kind = np.dtype({5126: '<f4', 5123: '<u2', 5121: 'u1', 5125: '<u4'}[a['componentType']])
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    o = v.get('byteOffset', 0)+a.get('byteOffset', 0); s = v.get('byteStride') or kind.itemsize*n
    return np.stack([np.frombuffer(blob, kind, n, o+k*s) for k in range(a['count'])])
prim = gltf['meshes'][0]['primitives'][0]; at = prim['attributes']
axes = np.array([[0, 0, 1], [0, -1, 0], [1, 0, 0.]])*1000     # x across, y to the fingertips, z out of the palm
V = read(at['POSITION'])@axes.T; F = read(prim['indices']).reshape(-1, 3).astype(int)
J, Wt = read(at['JOINTS_0']).astype(int), read(at['WEIGHTS_0']).astype(float)
if Wt.max() > 1.5: Wt /= Wt.sum(1, keepdims=True)
skin = gltf['skins'][0]; rest = np.linalg.inv(read(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float))
source = {gltf['nodes'][j]['name']: k for k, j in enumerate(skin['joints'])}
head = {n: axes@rest[k][:3, 3] for n, k in source.items()}
turn = {n: axes@rest[k][:3, :3]/1000 for n, k in source.items()}

fingers = ['index', 'middle', 'ring', 'pinky']
names = ['forearm', 'wrist']+[f'thumb-{p}' for p in ('metacarpal', 'phalanx-proximal', 'phalanx-distal')]
for f in fingers: names += [f'{f}-finger-{p}' for p in ('metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal')]
parent = [-1, 0, 1, 2, 3]+[p for k in range(4) for p in (1, 5+4*k, 6+4*k, 7+4*k)]
weights = np.zeros((len(V), len(names)))
for n, k in source.items():
    m = (n.replace('tip', 'phalanx-distal') if n.endswith('tip') else n)
    weights[:, names.index(m)] += np.where(J == k, Wt, 0).sum(1)

# Weld the seams, then one round of Loop subdivision.
_, first, back_to = np.unique(np.round(V, 3), axis=0, return_index=True, return_inverse=True)
back_to = back_to.ravel(); V, weights, F = V[first], weights[first], back_to[F]
F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
n = np.cross(V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]])
F = F[~((unit(n)[:, 1] < -.8) & (V[F, 1].max(1) < -60))]    # open the wrist
def subdivide(X, F):
    n = len(X); E = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1)
    opp = np.concatenate([F[:, 2], F[:, 0], F[:, 1]])
    edge, inv, count = np.unique(E, axis=0, return_inverse=True, return_counts=True); inv = inv.ravel()
    far = np.zeros((len(edge), X.shape[1])); np.add.at(far, inv, X[opp])
    mid = (X[edge[:, 0]]+X[edge[:, 1]])/2
    new = np.where(count[:, None] == 2, .75*mid+far/8, mid)
    around = np.zeros_like(X); deg = np.zeros(n)
    for a, b in (edge.T, edge.T[::-1]): np.add.at(around, a, X[b]); np.add.at(deg, a, 1)
    beta = (.625-(.375+.25*np.cos(2*np.pi/deg))**2)/deg
    old = X*(1-deg*beta)[:, None]+around*beta[:, None]
    rim = edge[count == 1]; on = np.zeros_like(X); hit = np.zeros(n)
    for a, b in (rim.T, rim.T[::-1]): np.add.at(on, a, X[b]); np.add.at(hit, a, 1)
    old[hit > 0] = .75*X[hit > 0]+.125*on[hit > 0]
    k = n+inv.reshape(3, -1).T
    return np.vstack([old, new]), np.vstack([np.column_stack([F[:, 0], k[:, 0], k[:, 2]]), np.column_stack([k[:, 0], F[:, 1], k[:, 1]]), np.column_stack([k[:, 2], k[:, 1], F[:, 2]]), k])
def normals(V, F):
    n = np.cross(V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]]); N = np.zeros_like(V)
    for k in range(3): np.add.at(N, F[:, k], n)
    return unit(N)
both, F = subdivide(np.hstack([V, weights]), F)
V, weights = both[:, :3], np.maximum(both[:, 3:], 0)
V += .28*normals(V, F)                                    # give back what smoothing shrinks

# ---------------------------------------------------------------- forearm
wrist = head['wrist']
E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
key = {tuple(e) for e in E}; rim = {a: b for a, b in E if (b, a) not in key}
start = next(iter(rim)); loop = [start]
while rim[loop[-1]] != start: loop.append(rim[loop[-1]])
loop = np.array(loop); ring = V[loop]; middle = ring.mean(0)
print('wrist ring centre', (middle-wrist).round(1), 'half size', (np.ptp(ring, 0)/2).round(1))
angle = np.arctan2(ring[:, 2]-middle[2], ring[:, 0]-middle[0])
layers, floor = [loop], -150.
for k in range(1, 10):
    t = k/9; y = ring[:, 1]*(1-t)+floor*t
    oval = np.column_stack([wrist[0]+(29+5*t)*np.cos(angle), y, wrist[2]+(21+5*t)*np.sin(angle)])
    m = ramp(0, .6, t); layer = ring*(1-m)+oval*m; layer[:, 1] = y
    base = len(V); V = np.vstack([V, layer]); weights = np.vstack([weights, np.eye(len(names))[np.ones(len(loop), int)]])
    now = np.arange(base, base+len(loop)); was = layers[-1]; layers.append(now)
    F = np.vstack([F, np.column_stack([np.roll(was, -1), was, now]), np.column_stack([np.roll(was, -1), now, np.roll(now, -1)])])
bend = ramp(wrist[1]+13, wrist[1]-15, V[:, 1])
hold = weights[:, 1]*bend; weights[:, 1] -= hold; weights[:, 0] += hold
weights /= weights.sum(1, keepdims=True)
N = normals(V, F)
head['forearm'], turn['forearm'] = wrist, turn['wrist']

# ---------------------------------------------------------------- joints: x = bend axis, y = back of the hand, z = towards the wrist
frame = {n: turn[n] for n in names}
frame['forearm'] = frame['wrist'] = np.column_stack([[-1, 0, 0], [0, 0, -1], [0, -1, 0]]).astype(float)
for n in names:
    if np.linalg.det(frame[n]) < 0: raise SystemExit('left-handed frame '+n)

# ---------------------------------------------------------------- photo wrap
owner = np.argmax(np.column_stack([weights[:, 2:5].sum(1)]+[weights[:, 6+4*k:9+4*k].sum(1) for k in range(4)]+[weights[:, [0, 1, 5, 9, 13, 17]].sum(1)]), 1)
digits = ['thumb']+fingers
# Joint centres in both photos, base to tip: knuckle, web, middle joint, end joint, tip (thumb: root, knuckle, joint, tip).
photo = {
 'thumb': ([[290,460],[375,385],[423,327],[473,277]], [[690,460],[612,388],[586,330],[549,266]]),
 'index': ([[312,310],[322,245],[337,190],[352,137],[361,69]], [[700,300],[695,243],[682,180],[680,115],[681,55]]),
 'middle': ([[255,300],[263,233],[270,162],[275,102],[277,27]], [[762,295],[762,235],[758,165],[763,90],[765,20]]),
 'ring': ([[203,305],[207,245],[203,188],[197,133],[195,61]], [[815,305],[817,245],[822,190],[835,120],[837,53]]),
 'pinky': ([[158,330],[150,277],[139,238],[122,197],[112,137]], [[865,330],[868,282],[883,243],[901,200],[915,143]])}
web = {'index': .42, 'middle': .40, 'ring': .52, 'pinky': .63}
def along(chain, p):
    """Nearest place on a joint chain: running index and the point itself."""
    best = np.full(len(p), 1e9); t = np.zeros(len(p)); q = np.zeros_like(p)
    for k in range(len(chain)-1):
        a, d = chain[k], chain[k+1]-chain[k]; s = (p-a)@d/(d@d)
        s = np.clip(s, 0 if k else -9, 1 if k < len(chain)-2 else 9); c = a+s[:, None]*d; r = np.linalg.norm(p-c, axis=1)
        near = r < best-1e-6; best[near], t[near], q[near] = r[near], k+s[near], c[near]
    return t, q
def at_index(chain, t):
    k = np.clip(t.astype(int), 0, len(chain)-2); return chain[k]+(t-k)[:, None]*(chain[k+1]-chain[k])
def half_width(mask, chain, t):
    """Distance from the finger's centre line to its two photo edges."""
    c = at_index(chain, t); d = unit(at_index(chain, t+.15)-at_index(chain, t-.15)); perp = np.column_stack([-d[:, 1], d[:, 0]]); out = []
    for sign in (1, -1):
        r = np.arange(4, 46, .5); s = c[:, None]+sign*r[None, :, None]*perp[:, None]
        inside = mask[np.clip(np.rint(s[..., 1]).astype(int), 0, H-1), np.clip(np.rint(s[..., 0]).astype(int), 0, W-1)]
        out.append(r[np.where(inside.all(1), len(r)-1, np.argmin(inside, 1))])
    return c, perp, out
local, blend, chains = np.zeros((len(V), 2, 2)), np.zeros(len(V)), {}
side = N[:, 2].copy()
anchors, targets = [[], []], [[], []]
for i, digit in enumerate(digits):
    stem = digit if digit == 'thumb' else digit+'-finger'
    end = f'{stem}-phalanx-distal'; mine = owner == i
    joints = [head[n] for n in names if n.startswith(stem)]
    if digit != 'thumb': joints = joints[1:]
    out = -frame[end][:, 2]; tip = joints[-1]+out*((V[mine]-joints[-1])@out).max(); joints.append(tip)
    if digit != 'thumb': joints.insert(1, joints[0]+web[digit]*(joints[1]-joints[0]))
    chain = np.array(joints); chains[digit] = chain; p = V[mine]
    t, c = along(chain, p); last = len(chain)-1
    across, dorsal = frame[end][:, 0], frame[end][:, 1]
    lateral = (p-c)@across
    grid = np.linspace(0, last, 40)
    width = np.array([np.abs(lateral[np.abs(t-g) < .22]).max() if (np.abs(t-g) < .22).any() else np.nan for g in grid])
    width = np.interp(grid, grid[~np.isnan(width)], width[~np.isnan(width)]); width = gaussian_filter1d(width, 1.2)
    q = np.clip(lateral/np.interp(t, grid, width), -1, 1)
    q = .5*q+.5*np.arcsin(q)*2/np.pi                       # unroll the sides so their skin does not smear
    limit = last-.04
    for view, mask in enumerate((palm, back)):
        guide = np.array(photo[digit][view], float)-[X0, Y0]
        u = np.linspace(.8, last-.12, 50); _, _, w2 = half_width(mask, guide, u)
        if digit != 'thumb':                               # neighbours touch near the web: trust the open part
            w2 = [np.minimum(w, w[np.searchsorted(u, 1.75)]*1.02) for w in w2]
        # The end cap closes: follow the photo's own rounding.
        c2 = at_index(guide, np.minimum(t, limit)); tt = np.minimum(t, limit)
        d = unit(at_index(guide, tt+.15)-at_index(guide, tt-.15)); perp = np.column_stack([-d[:, 1], d[:, 0]])
        # Which way is "across" in this photo: x runs right-to-left on the palm, left-to-right on the back.
        mirror = np.array([-1, -1]) if view == 0 else np.array([1, -1])
        flip = np.sign(((across[:2]*mirror)*perp.mean(0)).sum()) if digit != 'thumb' else (1 if view == 0 else -1)
        reach = np.where(flip*q > 0, np.interp(t, u, gaussian_filter1d(w2[0], 2)), np.interp(t, u, gaussian_filter1d(w2[1], 2)))
        local[mine, view] = c2+(flip*q*reach*.95)[:, None]*perp
    blend[mine] = ramp(.45, 1.05, t) if digit != 'thumb' else ramp(.55, 1.15, t)
    facing = -(N[mine]@dorsal); m = blend[mine]; side[mine] = side[mine]*(1-m)+facing*m
    # Anchors that tie the palm to this digit.
    for v in (0, 1):
        pick = np.nonzero(mine)[0][(t > (.75 if digit != 'thumb' else 1.)) & (t < 1.25) & (facing*(1-2*v) > .1)][::2]
        anchors[v].append(V[pick]); targets[v].append(local[pick, v])
        anchors[v].append(chain[:1]); targets[v].append(np.array(photo[digit][v][:1], float)-[X0, Y0])

# Palm and wrist edges, row by row.
row = lambda y: 330-Y0+(18-y)*(175/68)
trunk = owner == 5
for y in (15, 0, -15, -30, -44, -56, -66, -76, -82):
    near = np.abs(V[:, 1]-y) < 2.5; r = int(np.clip(row(y), 0, 597-Y0))
    hi, lo = V[near & trunk, 0].max(), V[near, 0].min()
    e = 2 if y > -50 else 11                                # stay clear of the hairy outline at the wrist
    p0, p1 = np.nonzero(palm[r])[0][[0, -1]]; b0, b1 = np.nonzero(back[r])[0][[0, -1]]
    [a.append([[hi, y, 0]]) for a in anchors]; targets[0].append([[p0+e, r]]); targets[1].append([[b1-e, r]])
    if y <= -15: [a.append([[lo, y, 0]]) for a in anchors]; targets[0].append([[p1-e, r]]); targets[1].append([[b0+e, r]])
anchors[0].append([[-29.6, 17, 0]]); targets[0].append([[358-X0, 357-Y0]])
query = V[:, :2].copy()
soft = np.where(query[:, 1] < -80, np.minimum(-160-query[:, 1], -52), query[:, 1])   # mirror the skin on under the cuff
query = np.column_stack([query[:, 0], soft])
bulge = np.linalg.norm(N[:, :2], axis=1); inset = 9*(bulge-2/np.pi*np.arcsin(np.clip(bulge, 0, 1)))
query -= unit(N[:, :2])*inset[:, None]
uv = np.zeros((len(V), 2, 2))
for view, mask in enumerate((palm, back)):
    A, T = np.vstack(anchors[view])[:, :2], np.vstack(targets[view]).astype(float)
    _, keep = np.unique(np.round(A, 1), axis=0, return_index=True)
    body = RBFInterpolator(A[keep], T[keep], smoothing=6)(query)
    m = blend[:, None]; p = body*(1-m)+local[:, view]*m
    inner = binary_erosion(mask, iterations=2)
    near = distance_transform_edt(~inner, return_distances=False, return_indices=True)
    iy, ix = np.clip(np.rint(p[:, 1]).astype(int), 0, H-1), np.clip(np.rint(p[:, 0]).astype(int), 0, W-1)
    out = ~inner[iy, ix]; p[out] = np.column_stack([near[1, iy, ix], near[0, iy, ix]])[out]
    uv[:, view] = p/[W, H]

# ---------------------------------------------------------------- write
top = np.argsort(-weights, 1)[:, :4]; tw = np.take_along_axis(weights, top, 1); tw /= tw.sum(1, keepdims=True)
tw = np.rint(tw*255).astype(int); tw[:, 0] += 255-tw.sum(1)
def quat(M):
    q = np.array([1+M[0,0]+M[1,1]+M[2,2], 0, 0, 0]); K = np.array([[M[0,0]-M[1,1]-M[2,2], 0, 0, 0], [M[0,1]+M[1,0], M[1,1]-M[0,0]-M[2,2], 0, 0], [M[0,2]+M[2,0], M[1,2]+M[2,1], M[2,2]-M[0,0]-M[1,1], 0], [M[2,1]-M[1,2], M[0,2]-M[2,0], M[1,0]-M[0,1], M[0,0]+M[1,1]+M[2,2]]])/3
    w, v = np.linalg.eigh(K, 'L'); return v[:, -1]
assert len(V) < 65536
with (here/'hand.bin').open('wb') as f:
    np.array([len(V), F.size, len(names), len(digits)], '<u4').tofile(f)
    for n, p in zip(names, parent): np.r_[p, head[n]-wrist, quat(frame[n])].astype('<f4').tofile(f)
    for d in digits: (chains[d][-1]-wrist).astype('<f4').tofile(f)
    np.rint((V-wrist)*160).astype('<i2').tofile(f)
    np.rint(np.clip(uv, 0, 1)*65535).astype('<u2').tofile(f)
    F.astype('<u2').tofile(f)
    top.astype('u1').tofile(f); tw.astype('u1').tofile(f)
    np.rint(np.clip(side, -1, 1)*127).astype('i1').tofile(f)
print(len(V), 'vertices', len(F), 'triangles', V.min(0).round(1), V.max(0).round(1))
if len(sys.argv) > 3: np.savez(sys.argv[3], V=V, F=F, N=N, uv=uv, side=side, weights=weights, owner=owner)

# ---------------------------------------------------------------- skins
# Spread edge colours outward so no backdrop shows at the silhouette.
solid = binary_erosion(np.pad(palm | back, 4, mode='edge'), iterations=1)[4:-4, 4:-4]
ni = distance_transform_edt(~solid, return_distances=False, return_indices=True)
L = rgb2lab(img[ni[0], ni[1]]/255)
warm = 1/(1+np.exp(-(L[..., 2]-1)/2.0))          # shirt is blue, skin is warm
ref = np.median(L[solid & (L[..., 2] > 8)], 0)
# name: skin colour (Lab) sampled from each character's face, and crease strength for age
people = {'ilya': (None, 1.0), 'jeff': ((68, 17, 20), 1.35), 'marc': ((71, 19, 17), 1.2), 'satya': ((61, 14, 25), 1.3), 'marques': ((36, 15, 19), 1.0)}
for name, (target, age) in people.items():
    q = L.copy()
    fine = q[..., 0]-gaussian_filter(q[..., 0], 5)
    q[..., 0] += warm*(age-1)*fine
    if target is not None:
        for k in range(3): q[..., k] += warm*(target[k]-ref[k])
    rgb = np.clip(lab2rgb(q)*255, 0, 255).astype('uint8')
    Image.fromarray(rgb).save(here/f'hand-{name}.jpg', quality=90, optimize=True)
print('reference skin Lab', ref.round(1))
