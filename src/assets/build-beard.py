"""Builds the clean-shaven skin patches and beard/brow strand roots for every character.

Run from the repository root: python src/assets/build-beard.py [debug-dir]
Needs numpy, scipy, Pillow and OpenCV.
Skin under a beard is rebuilt from three parts: soft shading of a clean-chinned face warped onto
the same landmarks, colour that agrees with the skin around the beard, and pores from the person's own cheek.
"""
import sys
from pathlib import Path
import cv2
import numpy as np
from PIL import Image
from scipy.interpolate import RBFInterpolator
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve

NAMES = ['ilya', 'jeff', 'marc', 'satya', 'marques']
ONLY = [n for n in __import__('os').environ.get('ONLY', '').split(',') if n]
W, H, TOP = 2172, 724, 200
DEBUG = Path(sys.argv[1]) if len(sys.argv) > 1 else None
sheet = lambda n: 'src/assets/sheet.png' if n == 'ilya' else f'public/characters/{n}/sheet.jpg'
photos = {n: np.asarray(Image.open(sheet(n)).convert('RGB')).astype(np.float32) for n in NAMES}

# nose base, alae, mouth corners, lips, chin, face outline, jaw corners, mid jaw, neck, lobes, inner eyes
LAND = {
 'ilya': [
  [(372,425),(322,420),(426,418),(298,500),(446,500),(372,468),(372,520),(374,642),(184,500),(560,500),(212,565),(541,565),(283,617),(464,615),(212,680),(545,680),(374,705),(180,455),(565,450),(325,307),(422,307)],
  [(1263,430),(1202,413),(1182,498),(1293,498),(1258,469),(1240,520),(1180,644),(1317,500),(1293,596),(962,547),(1045,607),(893,560),(1216,648),(1215,700),(1080,700),(913,449),(1180,305)],
  [(2043,427),(1997,407),(2000,495),(2053,472),(2049,513),(2045,532),(2045,593),(1990,634),(1903,652),(1845,597),(1770,545),(1720,455),(1880,713),(1720,700),(1923,305)]],
 'satya': [
  [(385,447),(322,435),(441,432),(297,507),(470,503),(385,486),(380,520),(380,648),(174,500),(562,500),(204,560),(535,565),(275,618),(478,608),(202,690),(537,690),(380,700),(175,495),(566,505),(325,324),(422,325)],
  [(1237,443),(1162,423),(1130,505),(1273,502),(1220,483),(1213,520),(1180,637),(1313,500),(1287,597),(962,540),(1040,593),(893,560),(1221,642),(1213,700),(1080,700),(900,502),(1153,322)],
  [(2052,445),(2008,417),(2000,505),(2061,483),(2068,513),(2062,547),(2072,593),(2040,630),(1937,648),(1860,590),(1787,537),(1747,500),(1897,720),(1720,700),(1940,326)]],
 'marc': [
  [(373,423),(313,412),(428,410),(283,476),(458,478),(372,455),(372,500),(374,622),(163,476),(572,476),(193,545),(534,545),(265,600),(470,605),(196,660),(540,660),(374,700),(160,450),(574,445),(327,306),(402,305)],
  [(1207,420),(1140,403),(1098,476),(1245,478),(1177,453),(1180,498),(1173,622),(1303,477),(1253,600),(913,533),(1013,590),(874,560),(1219,643),(1222,697),(1080,697),(877,456),(1133,303)],
  [(2050,418),(2007,390),(1985,476),(2053,448),(2062,493),(2060,520),(2070,563),(2053,608),(1960,665),(1847,590),(1773,533),(1740,463),(1903,717),(1720,700),(1930,303)]],
 'jeff': [
  [(362,417),(305,402),(420,402),(265,477),(463,474),(366,462),(366,495),(370,618),(180,478),(568,478),(202,545),(545,545),(270,600),(470,600),(203,690),(553,690),(374,700),(180,490),(568,485),(322,290),(404,290)],
  [(1240,413),(1172,397),(1123,477),(1300,467),(1230,462),(1227,492),(1180,613),(1333,477),(1307,577),(967,533),(1040,577),(907,560),(1250,630),(1250,700),(1080,700),(930,493),(1158,286)],
  [(2053,413),(2013,387),(1980,477),(2063,460),(2070,487),(2060,520),(2077,563),(2040,613),(1927,637),(1860,577),(1793,533),(1752,495),(1885,717),(1720,700),(1940,303)]],
 'marques': [[(362, 441), (309, 423), (417, 425), (270, 498), (455, 505), (366, 484), (364, 530), (366, 644), (183, 486), (561, 488), (202, 558), (538, 532), (267, 619), (464, 618), (198, 684), (547, 567), (369, 689), (182, 498), (561, 493), (320, 305), (405, 304)], [(1231, 431), (1164, 414), (1117, 496), (1292, 489), (1231, 474), (1223, 515), (1168, 632), (1320, 492), (1295, 592), (961, 539), (1031, 588), (903, 564), (1238, 649), (1235, 714), (1066, 713), (926, 496), (1148, 297)], [(2043, 425), (2013, 395), (2003, 475), (2063, 458), (2060, 490), (2048, 520), (2053, 575), (2018, 625), (1918, 620), (1868, 560), (1818, 500), (1758, 455), (1890, 715), (1600, 700), (1950, 300)]],
}
# Beard areas, then lips kept from the photo, then eyebrows. One entry for each of the three views.
BEARD = {
 'ilya': [
  [(168,300),(192,300),(196,380),(208,425),(222,452),(258,470),(290,450),(326,431),(346,419),(400,419),(428,434),(470,462),(500,470),(524,444),(546,404),(556,300),(590,300),(590,560),(545,600),(480,652),(380,676),(280,656),(205,605),(170,560)],
  [(936,300),(984,296),(998,340),(1012,390),(1034,432),(1064,438),(1100,474),(1140,468),(1180,446),(1222,432),(1240,421),(1296,421),(1330,440),(1345,600),(1300,650),(1226,666),(1120,672),(1040,652),(985,608),(938,560),(928,505),(932,440)],
  [(1762,308),(1822,306),(1840,345),(1852,400),(1874,436),(1908,452),(1950,482),(1976,454),(2010,434),(2030,422),(2075,424),(2085,610),(2040,652),(1915,672),(1840,652),(1775,600),(1738,560),(1724,520),(1734,470),(1756,440)]],
 'jeff': [
  [(150,478),(185,478),(215,488),(250,486),(236,470),(250,448),(280,432),(306,419),(330,413),(400,413),(430,420),(468,434),(492,456),(500,476),(530,482),(566,474),(600,474),(600,560),(520,622),(462,664),(376,672),(290,656),(236,612),(180,560)],
  [(945,480),(985,484),(1050,484),(1100,484),(1088,464),(1106,444),(1140,424),(1176,412),(1210,406),(1290,408),(1318,440),(1345,470),(1350,560),(1290,630),(1215,680),(1110,676),(1040,640),(985,580),(946,530)],
  [(1780,472),(1830,484),(1900,484),(1960,484),(1964,460),(1980,436),(2004,420),(2040,408),(2085,410),(2100,560),(2040,632),(1910,680),(1850,660),(1800,600),(1772,540)]],
 'marc': [
  [(170,400),(200,455),(232,452),(256,436),(290,418),(345,420),(400,420),(450,420),(482,450),(500,480),(560,440),(560,540),(500,625),(400,690),(330,680),(250,640),(185,560)],
  [(896,370),(940,400),(960,470),(1060,470),(1074,440),(1100,418),(1130,416),(1230,420),(1262,440),(1300,500),(1290,580),(1220,660),(1120,680),(1020,650),(920,560),(896,500)],
  [(1764,380),(1840,430),(1880,480),(1965,480),(1980,440),(2004,420),(2060,418),(2085,500),(2085,600),(1985,690),(1900,690),(1800,640),(1752,560),(1752,480)]],
 'satya': [
  [(180,520),(262,500),(262,470),(290,442),(320,440),(445,440),(485,462),(500,500),(550,520),(530,580),(450,640),(380,654),(290,632),(205,570)],
  [(965,500),(1085,505),(1090,480),(1110,450),(1150,436),(1260,442),(1290,470),(1310,520),(1305,590),(1240,645),(1130,636),(1040,590),(975,550)],
  [(1795,500),(1970,505),(1984,480),(2006,440),(2065,442),(2095,520),(2090,600),(2040,646),(1935,640),(1860,592),(1800,545)]],
 'marques': [[(150, 473), (188, 489), (219, 505), (255, 506), (242, 489), (255, 467), (285, 452), (309, 439), (332, 435), (398, 437), (426, 442), (462, 457), (485, 482), (492, 500), (522, 502), (559, 486), (593, 469), (593, 501), (514, 574), (457, 639), (371, 676), (285, 668), (232, 625), (179, 567)], [(940, 484), (980, 491), (1044, 497), (1094, 502), (1083, 480), (1100, 460), (1133, 441), (1168, 430), (1202, 424), (1281, 428), (1309, 461), (1332, 482), (1335, 553), (1277, 646), (1201, 697), (1096, 691), (1028, 652), (977, 588), (941, 535)], [(1800, 434), (1864, 455), (1932, 469), (1986, 480), (1990, 457), (2000, 436), (2014, 424), (2033, 419), (2067, 425), (2071, 576), (2018, 645), (1911, 670), (1838, 648), (1790, 579), (1784, 506)]],
}
LIPS = {
 'ilya': [[(300,499),(325,484),(345,474),(360,470),(372,473),(386,470),(400,474),(422,484),(446,499),(425,509),(400,519),(372,523),(344,519),(320,509)],
  [(1184,498),(1212,485),(1240,473),(1254,470),(1264,473),(1280,471),(1290,477),(1296,488),(1292,508),(1280,520),(1246,520),(1212,508)],
  [(2002,496),(2020,484),(2040,473),(2056,469),(2056,486),(2044,493),(2052,506),(2051,519),(2036,517),(2018,506)]],
 'jeff': [[(284,479),(306,478),(330,470),(350,464),(385,464),(420,473),(446,477),(425,486),(395,497),(340,497),(306,484)],
  [(1130,477),(1180,475),(1205,467),(1262,465),(1290,471),(1275,480),(1255,493),(1200,491),(1165,482)],
  [(1990,477),(2030,471),(2050,461),(2070,458),(2064,474),(2074,484),(2070,495),(2045,494),(2015,481)]],
 'marc': [[(281,476),(305,467),(335,453),(372,450),(405,453),(440,468),(460,480),(440,492),(400,501),(340,501),(300,490)],
  [(1096,476),(1125,466),(1155,453),(1180,451),(1215,451),(1235,466),(1248,479),(1230,492),(1190,501),(1140,494),(1110,482)],
  [(1983,476),(2010,466),(2040,449),(2056,446),(2056,468),(2066,484),(2062,498),(2040,497),(2005,483)]],
 'satya': [[(296,507),(325,499),(350,489),(385,484),(420,489),(450,498),(470,504),(440,512),(410,521),(350,521),(320,512)],
  [(1130,505),(1170,497),(1200,485),(1230,481),(1260,488),(1276,502),(1258,514),(1222,519),(1180,512)],
  [(1999,505),(2030,494),(2048,483),(2064,484),(2060,497),(2071,512),(2064,522),(2040,517),(2015,509)]],
 'marques': [[(284, 506), (305, 506), (329, 494), (350, 487), (384, 487), (416, 502), (440, 509), (420, 522), (391, 534), (338, 534), (306, 515)], [(1124, 496), (1176, 491), (1204, 480), (1260, 480), (1283, 494), (1268, 503), (1251, 516), (1195, 514), (1159, 501)], [(2010, 475), (2039, 468), (2054, 458), (2067, 458), (2061, 474), (2063, 487), (2058, 498), (2044, 492), (2027, 478)]],
}
BROWS = {
 'ilya': [[[(206,292),(206,270),(222,250),(252,226),(290,232),(322,240),(356,246),(356,270),(338,277),(300,275),(262,268),(236,274)],[(384,272),(388,247),(420,238),(452,229),(490,224),(520,244),(544,268),(544,292),(520,284),(494,268),(450,273),(410,277)]],
  [[(1048,290),(1050,270),(1080,248),(1115,232),(1140,226),(1180,238),(1214,244),(1240,252),(1238,276),(1212,277),(1176,272),(1130,264),(1090,276)],[(1258,280),(1262,256),(1290,238),(1318,226),(1350,230),(1350,284),(1322,282),(1290,276)]],
  [[(1898,286),(1900,268),(1940,250),(1970,236),(1986,232),(2020,242),(2055,246),(2055,276),(2032,288),(2008,280),(1980,274),(1940,280)]]],
 'jeff': [[[(192,302),(194,262),(208,230),(236,216),(268,212),(300,212),(326,234),(336,252),(322,256),(300,250),(270,248),(236,252),(212,276),(204,302)],[(398,256),(400,234),(428,212),(460,208),(500,218),(530,246),(544,282),(526,284),(512,262),(490,246),(450,246),(422,254)]],
  [[(1014,290),(1018,254),(1040,226),(1068,212),(1110,208),(1150,206),(1180,226),(1188,244),(1168,248),(1140,242),(1096,244),(1060,256),(1036,284)],[(1230,246),(1240,226),(1264,206),(1300,206),(1350,216),(1350,262),(1318,262),(1306,248),(1270,246)]],
  [[(1902,284),(1904,258),(1930,236),(1960,216),(1998,212),(2018,220),(2050,216),(2050,262),(2022,262),(2012,250),(1990,246),(1960,248),(1930,266)]]],
 'marc': [[[(214,262),(220,240),(250,236),(290,240),(326,264),(334,278),(318,282),(290,268),(258,258)],[(396,276),(410,256),(440,240),(474,234),(500,242),(508,262),(488,262),(460,256),(424,270),(406,284)]],
  [[(1030,254),(1040,234),(1080,232),(1120,244),(1148,266),(1152,280),(1136,280),(1108,262),(1078,254)],[(1206,276),(1220,256),(1250,238),(1284,234),(1300,264),(1270,258),(1240,264),(1216,278)]],
  [[(1922,250),(1940,234),(1980,234),(2010,244),(2030,262),(2012,272),(1990,264),(1960,256)]]],
 'satya': [[[(196,322),(200,298),(222,276),(252,260),(290,258),(330,266),(362,280),(362,296),(336,298),(300,292),(262,288),(236,298),(214,322)],[(396,298),(400,276),(430,266),(466,258),(504,264),(534,288),(548,318),(528,318),(504,298),(470,286),(430,292)]],
  [[(1018,322),(1020,300),(1044,276),(1078,256),(1120,250),(1160,256),(1204,276),(1204,292),(1178,298),(1150,290),(1110,284),(1070,292),(1040,318)],[(1222,296),(1232,276),(1260,264),(1290,258),(1312,270),(1345,276),(1345,322),(1318,322),(1304,300),(1276,290),(1244,298)]],
  [[(1916,324),(1920,304),(1950,276),(1990,260),(2020,260),(2060,270),(2060,302),(2036,304),(2014,296),(1980,296),(1950,308)]]],
 'marques': [[[(194, 309), (197, 265), (211, 230), (238, 215), (269, 210), (301, 214), (327, 240), (337, 261), (322, 264), (300, 255), (271, 250), (237, 254), (213, 281), (205, 310)], [(401, 259), (403, 233), (431, 210), (464, 207), (503, 218), (530, 246), (542, 288), (525, 292), (513, 265), (493, 247), (451, 248), (424, 257)]], [[(1006, 289), (1010, 250), (1031, 220), (1059, 206), (1101, 203), (1141, 204), (1171, 227), (1179, 248), (1159, 251), (1131, 242), (1086, 242), (1050, 254), (1027, 283)], [(1224, 250), (1236, 227), (1262, 208), (1301, 210), (1362, 217), (1362, 266), (1317, 270), (1303, 254), (1267, 249)]], [[(1914, 276), (1913, 252), (1935, 236), (1961, 221), (1993, 223), (2010, 234), (2037, 235), (2036, 280), (2014, 275), (2005, 262), (1987, 254), (1962, 251), (1938, 263)]]],
}
PORES = {'ilya': (1850,340,1960,440), 'jeff': (1830,392,1950,470), 'marc': (1880,390,1975,470), 'satya': (1840,400,1950,500), 'marques': (1890,330,1960,420)}
VIEWS = [(0, 724), (724, 1448), (1448, 2172)]


def poly(points):
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [np.array(points, np.int32)], 255, cv2.LINE_AA)
    return m.astype(np.float32) / 255


def blur(a, s):
    return gaussian_filter(a, (s, s, 0) if a.ndim == 3 else s, mode='nearest')


def fill(values, unknown, known):
    """Harmonic fill of `unknown` pixels; pixels that are neither known nor unknown act as walls."""
    ys, xs = np.where(unknown)
    index = -np.ones(unknown.shape, int)
    index[ys, xs] = np.arange(len(ys))
    n = len(ys)
    rows, cols, data, diag = [], [], [], np.zeros(n)
    rhs = np.zeros((n, values.shape[2]))
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        yy, xx = np.clip(ys + dy, 0, unknown.shape[0] - 1), np.clip(xs + dx, 0, unknown.shape[1] - 1)
        inner, edge = unknown[yy, xx], known[yy, xx] & ~unknown[yy, xx]
        k = np.where(inner)[0]
        rows.append(k); cols.append(index[yy[k], xx[k]]); data.append(-np.ones(len(k)))
        diag += inner + edge
        rhs[edge] += values[yy[edge], xx[edge]]
    diag += 1e-5
    a = coo_matrix((np.concatenate(data + [diag]), (np.concatenate(rows + [np.arange(n)]), np.concatenate(cols + [np.arange(n)]))), shape=(n, n)).tocsc()
    out = values.copy()
    out[ys, xs] = np.column_stack([spsolve(a, rhs[:, c]) for c in range(values.shape[2])])
    return out


def quilt(source, h, w, rng, size=30, lap=10):
    """Image quilting, so the pores never repeat in a visible tile."""
    step = size - lap
    out = np.zeros((h + size, w + size, 3), np.float32)
    sh, sw = source.shape[:2]
    for y in range(0, h, step):
        for x in range(0, w, step):
            best, cost = None, 1e18
            for _ in range(26):
                sy, sx = rng.integers(0, sh - size), rng.integers(0, sw - size)
                p = source[sy:sy + size, sx:sx + size]
                if rng.random() < .5: p = p[:, ::-1]
                c = 0
                if x: c += ((p[:, :lap] - out[y:y + size, x:x + lap]) ** 2).sum()
                if y: c += ((p[:lap] - out[y:y + lap, x:x + size]) ** 2).sum()
                if c < cost: best, cost = p, c
            weight = np.ones((size, size))
            for axis in (0, 1):
                if not (y if axis == 0 else x): continue
                diff = ((best - out[y:y + size, x:x + size]) ** 2).sum(2)
                if axis == 0: diff = diff.T
                e = diff[:, :lap].copy()
                for i in range(1, size):
                    prev = np.pad(e[i - 1], 1, constant_values=1e9)
                    e[i] += np.minimum(np.minimum(prev[:-2], prev[1:-1]), prev[2:])
                j = int(e[-1].argmin()); cut = np.ones((size, size))
                for i in range(size - 1, -1, -1):
                    if i < size - 1:
                        lo = max(0, j - 1); j = lo + int(e[i, lo:j + 2].argmin())
                    cut[i, :j] = 0; cut[i, j] = .5
                weight *= cut.T if axis == 0 else cut
            region = out[y:y + size, x:x + size]
            region[:] = region * (1 - weight[..., None]) + best * weight[..., None]
    return out[:h, :w]


def background(im, limit=34):
    m = ((np.ptp(im, axis=2) < 17) & (np.abs(im.mean(2) - np.median(im[5:60, 5:60].mean(2))) < limit)).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m)
    keep = np.isin(lab, [i for i in range(1, n) if stats[i, 4] > 4000])
    return cv2.dilate(keep.astype(np.uint8), np.ones((9, 9))) > 0


def pores(name, rng):
    x0, y0, x1, y1 = PORES[name]
    log = np.log(photos[name][y0:y1, x0:x1] + 4)
    high = log - blur(log, 4)
    return quilt(np.clip(high, -.16, .13), H, W, rng)


def masks(name):
    beard = np.max([poly(p) for p in BEARD[name]], 0)
    lips = np.max([poly(p) for p in LIPS[name]], 0)
    brows = np.max([poly(p) for view in BROWS[name] for p in view], 0)
    return beard * (1 - lips), brows


clean_low = {}
results = {}
for name in [n for n in ['satya', 'marc', 'ilya', 'jeff', 'marques'] if not ONLY or n in ONLY or n == 'marc']:
    rng = np.random.default_rng(7)
    im = photos[name]
    beard, brows = masks(name)
    grey = np.zeros((H, W), bool)
    for a, b in VIEWS: grey[:, a:b] = background(im[:, a:b], 20 if name == 'jeff' else 34)
    log = np.log(im + 4)
    skin_texture = pores(name, rng)
    mask = np.maximum(beard, brows)
    # Average only real skin when taking the soft colour around the edge.
    good = ((mask < .02) & ~grey).astype(np.float32)[..., None]
    soft = blur(log * good, 5) / np.maximum(blur(good, 5), 1e-3)
    # Lips and nostrils would tint the skin next to them, so the fill treats them as walls.
    lips = np.max([poly(p) for p in LIPS[name]], 0)
    dark = blur(log.mean(2), 1.5) < np.log({'satya': 70, 'marques': 62}.get(name, 84))
    known = (good[..., 0] > 0) & (lips < .02) & ~dark
    for v in range(3):
        x, y = LAND[name][v][0]
        known[y - 30:y + 26, x - 62:x + 62] = False
    low = np.where(known[..., None], soft, blur(log, 2)).astype(np.float64)
    if name in ('satya', 'marc'):
        # A light shadow only: keep the photographed shape, lift out stubble dots and grey tint.
        inside = beard > .02
        own = blur(np.log(cv2.medianBlur(im.astype(np.uint8), 5).astype(np.float32) + 4), 4)
        tint = own - own.mean(2, keepdims=True)
        base = own.astype(np.float64).copy()
        tone = np.where(known[..., None], tint, 0).astype(np.float64)
        smooth = fill(tone, inside, known)
        base += (smooth - tint) * .55
        base += .028
        low = np.where(inside[..., None], base, low)
        clean_low[name] = np.where(inside[..., None], base, blur(log, 4))
        low = fill(low, brows > .02, known)
    elif name == 'marques':
        # Dark skin under a black beard: fill the shaved area smoothly from the cheeks above and the neck below.
        inside = (beard > .02)
        for v, (a0, b0) in enumerate(VIEWS):
            chin = LAND[name][v][7 if v != 1 else 6][1]
            neck = np.zeros((H, W), bool); neck[chin + 10:, a0:b0] = True
            known |= neck & (good[..., 0] > 0) & (lips < .02)
        low = np.where(known[..., None], soft, low)
        if DEBUG:
            Image.fromarray((np.stack([known, inside, dark], 2) * 255).astype(np.uint8)).save(DEBUG / 'known-marques.png')
        # Fill around the mean skin tone; the solver's tiny leak would otherwise darken a wide region.
        mean = low[known].mean(0)
        low = fill(low - mean, inside, known) + mean
        if DEBUG: print('dbg known', np.exp(low[known]).mean(0) - 4, 'inside', np.exp(low[inside]).mean(0) - 4, flush=True)
        low = fill(low, brows > .02, known)
    else:
        donor = 'marc'
        for v, (a, b) in enumerate(VIEWS):
            here = np.zeros((H, W), bool); here[:, a:b] = True
            yy, xx = np.where((beard > .02) & here | known & here & (cv2.dilate((beard > .02).astype(np.uint8), np.ones((9, 9))) > 0))
            warp = RBFInterpolator(np.array(LAND[name][v], float), np.array(LAND[donor][v], float), smoothing=2, kernel='thin_plate_spline')
            q = warp(np.column_stack([xx, yy]).astype(float))
            q[:, 0] = np.clip(q[:, 0], a + 2, b - 3); q[:, 1] = np.clip(q[:, 1], 0, H - 2)
            # Background and mouth in the donor would bleed in, so extend its skin over them first.
            src = clean_low[donor]
            bad = background(photos[donor][:, a:b]) | (poly(LIPS[donor][v])[:, a:b] > .02)
            bad = cv2.dilate(bad.astype(np.uint8), np.ones((7, 7))) > 0
            tile = src[:, a:b].astype(np.float64)
            tile = fill(np.where(bad[..., None], 0, tile), bad, ~bad)
            shade = np.column_stack([map_coordinates(tile[..., c], [q[:, 1], q[:, 0] - a], order=1) for c in range(3)])
            # Take the modelling of the jaw from the donor but hardly any of the donor's own colouring.
            tone = shade.mean(1, keepdims=True)
            shade = tone * .88 + (shade - tone) * .22
            ref = np.zeros((H, W, 3)); ref[yy, xx] = shade
            ring = known & here & (ref[..., 0] != 0)
            delta = fill(np.where(ring[..., None], low - ref, 0), (beard > .02) & here, ring)
            inside = (beard > .02) & here
            low[inside] = (ref + delta)[inside]
        low = fill(low, brows > .02, known)
    final = np.exp(low + skin_texture * (1.0 if name != 'satya' else .8)) - 4
    if DEBUG: print('dbg final inside', final[beard > .02].mean(0), 'tex', skin_texture[beard > .02].mean(), flush=True)
    # A razor leaves a cool shadow and cut-off dots wherever the beard was thick.
    y0, y1 = final.mean(2), im.mean(2)
    rough = np.sqrt(blur((y1 - blur(y1, 3)) ** 2, 4))
    thick = blur(np.clip((y0 - y1) / y0 * 1.7, 0, 1) + np.clip((rough - 7) / 22, 0, .6), 9) * mask
    thick = np.clip(thick, 0, 1) * (~grey)
    thick *= 1 - .55 * brows
    dots = blur((rng.random((H, W)) > .945).astype(np.float32), .55)
    dots = np.clip(dots / .5, 0, 1) * thick
    strength = {'ilya': .78, 'jeff': .55, 'marc': .5, 'satya': .6, 'marques': .5}[name]
    final = final * (1 - strength * (thick[..., None] * np.array([.125, .10, .075]) + dots[..., None] * .16))
    results[name] = (final, beard, brows, grey)
    if DEBUG:
        m = blur(mask, 1.5)[..., None]
        Image.fromarray(np.clip(im * (1 - m) + final * m, 0, 255).astype(np.uint8)).save(DEBUG / f'clean-{name}.png')
    print(name, 'skin ready', flush=True)

COLS, ROWS = 448, 285
COUNT = {'ilya': 15000, 'jeff': 13000, 'marc': 5200, 'satya': 6000, 'marques': 9000}
BROW_COUNT = {'ilya': 1300, 'jeff': 1200, 'marc': 700, 'satya': 950, 'marques': 900}
QUALITY = 90


def lum(a): return a.mean(2)


def strands(name):
    rng = np.random.default_rng(31)
    im = photos[name]
    final, beard, brows, grey = results[name]
    folder = Path('src/assets') if name == 'ilya' else Path('public/characters') / name
    shape = np.fromfile(folder / ('sculpt.bin' if name == 'ilya' else 'shape.bin'), '<i2').reshape(ROWS, COLS, 6) / 32
    uv = np.fromfile(folder / ('calibrated.bin' if name == 'ilya' else 'projection.bin'), '<i2').reshape(ROWS, COLS, 6) / 14
    pos = shape[..., :3]
    du = np.roll(pos, -1, 1) - np.roll(pos, 1, 1)
    dv = np.gradient(pos, axis=0)
    normal = np.cross(dv, du)
    area = np.linalg.norm(normal, axis=2)
    normal /= np.maximum(area, 1e-6)[..., None]
    if normal[150, 224, 2] < 0: normal = -normal
    # The turned photos only show his right side, so the left side reads the mirrored vertex.
    mirror = (COLS - np.arange(COLS)) % COLS
    turned = uv[..., 2:4].copy()
    right = np.arange(COLS) > COLS // 2
    turned[:, right] = uv[:, mirror[right], 2:4]
    views = [uv[..., 0:2], turned, uv[..., 4:6]]
    nz = np.clip(normal[..., 2], -1, 1)
    pick = np.where(nz > .35, 0, np.where(nz > .22, 1, 2))
    at = np.take_along_axis(np.stack(views), pick[None, ..., None], 0)[0]
    look = lambda a, q: map_coordinates(a, [q[..., 1], q[..., 0]], order=1)

    diff = np.abs(lum(im) - lum(final))
    cover = {'ilya': 34, 'jeff': 17, 'marc': 12, 'satya': 14, 'marques': 17}[name]
    dense = np.clip((blur(diff, 2) - cover * .28) / cover, 0, 1) * (cv2.dilate(grey.astype(np.uint8), np.ones((9, 9))) < 1)
    front = np.clip((pos[..., 2] + 5) / 25, 0, 1)
    region = np.maximum(beard, brows)
    # The turned photos put the jaw line lower than the front one. Grow hair only where both agree,
    # but let the razor clear everything that shows a beard from any side.
    facing = np.clip((nz + .12) / .15, 0, 1) * np.clip((-pos[..., 1] - 385) / 25, 0, 1)
    agree = 1 - facing * (1 - np.clip(look(blur(dense, 3), uv[..., 0:2]) * 1.8 - .5, 0, 1))
    reach = np.max([look(region, v) for v in views], 0) * (pos[..., 2] > -32)
    reach = cv2.dilate((reach > .02).astype(np.uint8), np.ones((5, 5)))[64:264, 96:352]
    # The front photo smears across the ears and temples, so the profile has the last word there.
    side = np.clip((np.abs(pos[..., 0]) - 100) / 14, 0, 1)
    agree *= 1 - side * (1 - (look(region, views[2]) > .5) * np.clip(look(blur(dense, 3), views[2]) * 3, 0, 1))
    if name in ('marc', 'satya'): agree *= np.clip((122 - np.abs(pos[..., 0])) / 16, 0, 1)
    out = []
    lo = cv2.erode(im.astype(np.uint8), np.ones((3, 3))).astype(np.float32)
    hi = cv2.dilate(im.astype(np.uint8), np.ones((3, 3))).astype(np.float32)
    for kind, region, count in ((0, beard, COUNT[name]), (1, brows, BROW_COUNT[name])):
        weight = look(dense * (region > .5), at) * front * area * agree
        weight[:20] = weight[262:] = 0
        chance = (weight / weight.sum()).ravel()
        cell = rng.choice(chance.size, count, p=chance)
        row, col = np.divmod(cell, COLS)
        r = np.clip(row + rng.random(count) - .5, 1, ROWS - 2)
        c = (col + rng.random(count) - .5) % COLS
        grid = lambda a: map_coordinates(a, [r, np.clip(c, 0, COLS - 1)], order=1)
        p = np.column_stack([grid(pos[..., k]) for k in range(3)])
        n = np.column_stack([grid(normal[..., k]) for k in range(3)])
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        q = at[row, col] + rng.normal(0, 1.6, (count, 2))
        here, bare = look(lum(im), q), look(lum(final), q)
        around = look(blur(lum(im), 6), q)
        light = {'ilya': (here > bare + 12) | (here > around + 16), 'jeff': here > bare + 2}.get(name, here < 0)
        colour = np.where(light[:, None],
                          np.column_stack([look(hi[..., k], q) for k in range(3)]),
                          np.column_stack([look(lo[..., k], q) for k in range(3)]))
        # Skin showing between hairs makes them too red.
        colour += (colour.mean(1, keepdims=True) * [1.05, 1, .95] - colour) * (.3 if name == 'marc' else .5)
        if name in ('marc', 'satya'): colour = colour * .3 + bare[:, None] * [.50, .40, .34]
        x, y = p[:, 0], -p[:, 1]
        s, b = np.sign(x) * np.clip(np.abs(x) / 9, 0, 1), np.abs(x)
        nose, mouth, chin = [np.interp(LAND[name][0][k][1], uv[:, 224, 1], -pos[:, 224, 1]) for k in (0, 3, 7)]
        if kind:
            inner = np.clip((b - 22) / 62, 0, 1)
            flow = np.column_stack([s * (.55 + .5 * inner), .85 - 1.35 * inner, -.25 * inner])
            length = {'ilya': 6.6, 'jeff': 7.4, 'marc': 4.8, 'satya': 6.4, 'marques': 5.2}[name] * rng.uniform(.65, 1.15, count)
            jitter = .22
        else:
            lip = np.clip((62 - b) / 12, 0, 1) * np.clip((mouth + 4 - y) / 10, 0, 1) * (y > nose - 8)
            flow = np.column_stack([-.10 * s, -np.ones(count), -.32 * np.clip((b - 60) / 50, 0, 1) + .12])
            flow = flow * (1 - lip[:, None]) + lip[:, None] * np.column_stack([s * (.35 + b / 62), -.95 + b / 160, 0 * x])
            low = np.clip((y - mouth - 20) / (chin - mouth - 20), 0, 1)
            if name == 'ilya':
                length = 5.4 + 6.6 * low + 1.2 * lip
                jitter = .48
            elif name == 'jeff':
                length = 4.2 + 1.6 * low
                jitter = .30
            elif name == 'marques':
                length = 2.8 + 1.8 * low
                jitter = .30
            else:
                length = np.full(count, 1.9)
                jitter = .35
            length = length * rng.uniform(.6, 1.2, count)
            # Beards thin out towards their edges.
            length *= .55 + .45 * np.clip(look(dense, at[row, col]) * 1.3, 0, 1)
        flow += rng.normal(0, jitter, flow.shape)
        flow -= n * (flow * n).sum(1, keepdims=True)
        flow /= np.maximum(np.linalg.norm(flow, axis=1, keepdims=True), 1e-5)
        out.append((r, c, flow, length, colour, np.full(count, kind)))
    r, c, flow, length, colour, kind = [np.concatenate(a) for a in zip(*out)]
    order = np.lexsort((c, np.floor(r / 4), kind))
    colour = np.clip(colour, 0, 255)[order] // 4 * 4
    parts = [np.uint32([len(order), int(kind.sum())]).tobytes(),
             np.rint(r[order] / ROWS * 65535).astype('<u2').tobytes(), np.rint(c[order] / COLS * 65535).astype('<u2').tobytes()]
    parts += [np.rint(flow[order][:, k] * 15).astype(np.int8).tobytes() for k in range(3)]
    parts += [np.clip(np.rint(length[order] * 12), 0, 255).astype(np.uint8).tobytes()]
    parts += [colour[:, k].astype(np.uint8).tobytes() for k in range(3)]
    parts.append(np.packbits(reach, bitorder='little').tobytes())
    (folder / 'beard.bin').write_bytes(b''.join(parts))

    # Lower half of the picture holds the blend mask for the skin in the upper half.
    area = np.maximum(beard, brows)
    reach = np.clip(blur(cv2.dilate(area, np.ones((15, 15))), 5), 0, 1)[..., None]
    flat = np.array([150, 115, 95])
    skin = np.clip(final * reach + flat * (1 - reach), 0, 255)[TOP:]
    alpha = np.repeat(np.clip(blur(area, 1.6)[TOP:, :, None], 0, 1) * 255, 3, 2)
    Image.fromarray(np.vstack([skin, alpha]).astype(np.uint8)).save(folder / 'shaved.webp', quality=QUALITY, method=6)
    print(name, len(order), 'strands', (folder / 'beard.bin').stat().st_size, 'skin', (folder / 'shaved.webp').stat().st_size)


for name in NAMES:
    if not ONLY or name in ONLY: strands(name)
