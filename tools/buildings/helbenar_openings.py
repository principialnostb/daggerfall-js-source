"""Model the store's openings in the coordinates of the three reference elevations."""

from math import cos, hypot, pi, sin

import numpy as np

from helbenar_window_art import SILL_BOX, pane_uv
from helbenar_window_stone import CELL_HEIGHT, CELL_WIDTH, brick_cell


_NORMAL = {"front": (0, 0, -1), "back": (0, 0, 1),
           "left": (-1, 0, 0), "right": (1, 0, 0)}
_TANGENT = {"front": (1, 0, 0), "back": (-1, 0, 0),
            "left": (0, 0, 1), "right": (0, 0, 1)}


def _rect(left, top, right, bottom):
    return [(left, top), (right, top), (right, bottom), (left, bottom)]


def _relief(m, side, outline, start, end, side_material, scale=3, photo=None, face_uv=None):
    """Keep the original pixels on the face and close the exposed edges."""
    back = [m.facade(side, s, y, start) for s, y in outline]
    front = [m.facade(side, s, y, end) for s, y in outline]
    photo = photo or (side if side in ("front", "back") else "side")
    m.face(front, photo, outline if face_uv is None else face_uv, _NORMAL[side])
    area = sum(s * outline[(i + 1) % len(outline)][1] -
               y * outline[(i + 1) % len(outline)][0]
               for i, (s, y) in enumerate(outline))
    sign = 1 if area > 0 else -1
    axis = _TANGENT[side]
    for i, (s, y) in enumerate(outline):
        j = (i + 1) % len(outline)
        ds, dy = outline[j][0] - s, outline[j][1] - y
        outward = (sign * dy * axis[0], -sign * ds, sign * dy * axis[2])
        length = hypot(ds, dy)
        # Sample a narrow sliver of the photographed material for wrought iron.
        if side_material is None:
            shift_s = -sign * dy / length * 1.5
            shift_y = sign * ds / length * 1.5
            edge_uv = [(s+shift_s, y+shift_y),
                       (s+ds+shift_s, y+dy+shift_y), outline[j], outline[i]]
        else:
            u, v = s * scale, y * scale
            edge_uv = [(u, v), (u + length * scale, v),
                       (u + length * scale, v + (end-start) * scale),
                       (u, v + (end-start) * scale)]
        m.face([back[i], back[j], front[j], front[i]], side_material or photo,
               edge_uv, outward)


def _iron(m, side, outline, start, end):
    # Lay the highlight of the original door iron along the actual bar.
    xs, ys = zip(*outline)
    w, h = max(xs)-min(xs), max(ys)-min(ys)
    uv = []
    for x, y in outline:
        u, v = (x-min(xs))/w, (y-min(ys))/h
        if h > w:
            u, v = v, u
        uv.append((486+u*50, 783+v*4.5))
    _relief(m, side, outline, start, end, "wood", photo="frontArt", face_uv=uv)


def _dressed_block(m, side, outline, depth, seed, *, axis=(1,0), sill=False):
    """Fold one physically scaled cut-stone texture over the bevel and returns."""
    outline = np.asarray(outline, dtype=float)
    edge = np.roll(outline,-1,axis=0)-outline
    along = edge / np.linalg.norm(edge, axis=1)[:,None]
    area = np.sum(outline[:,0]*edge[:,1] - outline[:,1]*edge[:,0])
    inward = np.sign(area) * along[:,::-1]*[-1,1]
    prev = np.roll(inward,1,axis=0)
    bisector = (prev+inward) / (1 + (prev*inward).sum(axis=1))[:,None]
    gap, bevel = (.16,.90) if sill else (.34,.80)
    shoulder, cap = outline+gap*bisector, outline+(gap+bevel)*bisector
    step = .86
    basis = np.array([axis,(-axis[1],axis[0])]).T
    # The window frame uses sixteen mm per reference unit in every direction.
    texels = .016 * (414 if sill else 320)
    x,y = brick_cell(seed%8)
    if sill:
        sx,sy,ex,ey = SILL_BOX
        basis = basis @ np.diag([(-1,1)[seed%2], (-1,1)[(seed//3)%2]])
        # Neighbours expose different grain. Work out the available travel
        # on this particular slab so every face keeps a full sampling gutter.
        span = np.ptp(cap,axis=0)*texels
        room = (np.array([ex-sx,ey-sy])-span)*.5-15
        phase = np.array([((seed*19)%37)/18.-1, ((seed*13)%31)/15.-1])
        anchor = np.array([(sx+ex)/2, (sy+ey)/2]) + phase*np.maximum(room,0)
    else:
        anchor = np.array([x+CELL_WIDTH/2+(seed%5-2)*3, y+CELL_HEIGHT/2+3])
    uv = anchor + (cap-outline.mean(axis=0)) @ basis * texels
    back_d = 2 if not sill else .9

    def ring(poly, distance):
        return [m.facade(side,s,y,distance) for s,y in poly]

    # Neighbouring full outlines meet in this recessed mortar plane. The lip
    # of each stone stops half a joint short and throws a real raking shadow.
    mortar = [(x+CELL_WIDTH/2+(s-outline[:,0].mean())*2, y+3.5) for s,_ in outline]
    m.face(ring(outline,back_d), "backArt", mortar, _NORMAL[side])
    lower = ring(shoulder,0)
    upper = ring(shoulder,depth-step)
    face = ring(cap,depth)
    m.face(face, "backArt", uv, _NORMAL[side])
    for i in range(len(cap)):
        j = (i+1)%len(cap)
        shift = shoulder[[i,j]]-cap[[i,j]]
        # Unfold the bevel using its physical sloping length. Fold the
        # edge UVs inwards so even the deep sill reads the same slab.
        lip_uv = uv[[i,j]] + texels*(
            (shift @ along[i])[:,None] * (along[i] @ basis) +
            np.hypot(shift @ inward[i],step)[:,None] * (inward[i] @ basis))
        low_uv = lip_uv + (depth-step)*texels*(inward[i] @ basis)
        m.face([upper[i],upper[j],face[j],face[i]], "backArt",
               [*lip_uv,uv[j],uv[i]], _NORMAL[side])
        tx,_,tz = _TANGENT[side]
        ns,ny = -inward[i]
        m.face([lower[i],lower[j],upper[j],upper[i]], "backArt",
               [*low_uv,lip_uv[1],lip_uv[0]], (ns*tx,ny,ns*tz))


def _window(m, side, center, crown, spring, base, half_width, stone, jambs, shared, sill, mirror, variant):
    def arc(radius, rise, angle):
        return center + cos(angle)*radius, spring - sin(angle)*rise/sin(4*pi/9)

    segments = 9
    rise = spring - crown
    steps = [pi*i/segments for i in range(segments+1)]
    inner = [arc(half_width, rise, a) for a in steps]
    bead = [arc(half_width-1.6, rise-1.6, a) for a in steps]
    outer = [arc(half_width+jambs[int(cos(a)>0)], rise+stone, a) for a in steps]
    pane = [*inner, (center-half_width, base), (center+half_width, base)]
    seed = int(center*3+crown+list(_NORMAL).index(side)*11)
    flip = -1 if mirror else 1
    uv = [pane_uv(.5 + flip*(x-center)/(2*half_width), (y-crown)/(base-crown), variant)
          for x, y in pane]
    m.face([m.facade(side, x, y, .9) for x, y in pane], "backArt", uv, _NORMAL[side])
    for i in range(segments):
        _iron(m, side, [bead[i], inner[i], inner[i+1], bead[i+1]], .9, 2.45)
        profile = np.array([inner[i], outer[i], outer[i+1], inner[i+1]])
        angle = (steps[i]+steps[i+1])*.5
        if i == segments//2:
            profile[1:3,1] -= .85
        _dressed_block(m,side,profile,5.25+(.2,.48,0)[i%3]+(i==segments//2)*.7,
                       seed+i*3+i//3, axis=(sin(angle),cos(angle)))
    for sign in (-1, 1):
        right = int(sign>0)
        if not (sign < 0 and shared[0]):
            # A common pier spans the full space between neighbouring openings.
            width = jambs[right]*(2 if shared[right] else 1)
            a,b = sorted((center+sign*half_width, center+sign*(half_width+width)))
            joint = (spring+base)*.5
            for n,(top,bottom) in enumerate(((spring,joint),(joint,base))):
                _dressed_block(m,side,_rect(a,top,b,bottom),5.2+n*.28,seed+7*right+n*3)
        a, b = sorted((center+sign*half_width, center+sign*(half_width-1.6)))
        _iron(m, side, _rect(a,spring,b,base), .9, 2.45)

    # One central upright and two abutting spans make one crossbar.
    half_bar = 1.35
    _iron(m, side, _rect(center-half_bar,crown+1.6,center+half_bar,base), .9, 2.5)
    for a, b in ((center-half_width+1.6,center-half_bar),
                 (center+half_bar,center+half_width-1.6)):
        _iron(m, side, _rect(a,spring-1,b,spring+1), .9, 2.35)

    left, right, bottom = sill
    split = (left+right)*.5 + (seed%3-1)*1.6
    for i,(a,b) in enumerate(((left,split),(split,right))):
        _dressed_block(m,side,_rect(a,base,b,bottom),8.5-i*.1,seed*2+i*3,sill=True)


def _shutter(m, side, outer, inner, top, bottom, straps):
    direction = 1 if inner > outer else -1
    width = abs(inner-outer)

    def x(f):
        return outer + direction*width*f

    def head(f):
        return top + float(np.interp(f, [0,.17,.48,.78,1], [2,0,.7,3.8,9]))

    boards = max(2, round(width/10))
    for board in range(boards):
        # The dark joint is a narrow return between individually bevelled
        # boards. Keep the timber grain vertical through each board.
        f0, f1 = board/boards, (board+1)/boards
        a, b = x(f0), x(f1)
        outline = [(a,head(f0)+1), (a+direction*.75,head(f0)),
                   (b-direction*.75,head(f1)), (b,head(f1)+1),
                   (b,bottom-.5), (b-direction*.75,bottom),
                   (a+direction*.75,bottom), (a,bottom-.5)]
        u0 = (int(outer)*11 + board*73) % 600
        v0 = 44 + 88*((int(outer)+board*3)%10)
        uv = [(u0 + (y-top)*4, v0 + (s-(a+b)/2)*3.2) for s,y in outline]
        _relief(m, side, outline, 0, 6.15+(board%3)*.17, "wood", photo="wood", face_uv=uv)
    for y in straps:
        rail = [(x(.08),y), (x(.18),y-1.6), (x(.97),y-.8),
                (x(.97),y+2.6), (x(.18),y+3.1), (x(.08),y+1.5)]
        _iron(m, side, rail, 6.55, 7.65)
        for f in (.22,.84):
            pin = [(x(f)+1.2*cos(k*pi/3), y+.7+1.2*sin(k*pi/3)) for k in range(6)]
            _iron(m, side, pin, 7.65, 8.55)


def _door(m):
    def relief(outline, start, end, material):
        _relief(m, "front", outline, start, end, material, photo="frontArt")

    # Door extends past the 3-pixel projection of the masonry foundation.
    relief(_rect(468, 752, 570, 949), 0, 4.2, "wood")
    # Trace the individual masonry blocks. On the right the middle stones are
    # flush with the plaster. Both jambs end at the top of the stone foundation.
    for inner, stones in (
        (468, ((452,754,775), (449,779,797), (450,801,819),
               (448,823,843), (450,847,863), (449,867,887))),
        (571, ((584,755,776), (588,779,797), (589,867,887))),
    ):
        for outer, top, bottom in stones:
            sign = 1 if outer > inner else -1
            relief([(inner,top), (outer-2*sign,top+.5), (outer,top+3),
                    (outer,bottom-2), (outer-3*sign,bottom), (inner,bottom)],
                   0, 3.9, None)
    for i, (a, b) in enumerate(zip((457,480,503,527,552), (480,503,527,552,581))):
        relief([(a,752), (a+1,735), (b-1,733), (b,752)], 0, 7.2+i%2, "brick")

    for y in (786, 920):
        relief([(471,y-1), (476,y-3), (558,y-2), (567,y), (563,y+2),
                (477,y+2)], 4.2, 6, None)
    # A raised escutcheon and an open ring cast their own shadows on the boards.
    relief([(484,849), (488,845), (494,850), (498,858), (495,867),
            (488,874), (482,867), (480,858)], 4.2, 5.8, None)
    for i in range(8):
        a = i*pi/4
        b = (i+1)*pi/4
        def ring(t, rx, ry):
            return (488.6+rx*cos(t), 860.1+ry*sin(t))
        relief([ring(a,6.1,7.3),ring(b,6.1,7.3),ring(b,4.0,5.1),
                ring(a,4.0,5.1)], 5.8, 8.4, None)
    threshold(m)


def threshold(m):
    """The visible doorstep and collision tread share one outline."""
    _relief(m, "front", [(463,949), (578,949), (582,960), (580,962),
                         (460,962), (460,957)], 0, 13, "stone", photo="frontArt")


def _lantern(m):
    # A bracket joins the wall to a four-sided metal and amber-glass lantern.
    # All four sides use the lantern photograph at the same physical scale.
    def ring(y, width, depth):
        return [(611-width, y, 24+depth), (611+width, y, 24+depth),
                (611+width, y, 24-depth), (611-width, y, 24-depth)]

    def xyz(point):
        return m.facade("front", *point)

    def plate(points, uv, outward):
        m.face([xyz(p) for p in points], "frontArt", uv, outward)

    _relief(m, "front", _rect(606, 720, 615, 743), 0, 4.2, None, photo="frontArt")
    _relief(m, "front", _rect(608.3, 723, 613, 728), 4.2, 24, None, photo="frontArt")
    bands = [(726,2.1,2.3),(740,3.8,3.3),(746,6,5),(758,18,14),
             (762,17.2,13),(764,12.5,10),(791,9.5,8),(794,12,10),
             (798,10,8),(800,3.5,3),(804,2,2)]
    normals = [(0,0,-1), (1,0,0), (0,0,1), (-1,0,0)]
    for (a, wa, da), (b, wb, db) in zip(bands, bands[1:]):
        upper, lower = ring(a,wa,da), ring(b,wb,db)
        for i, normal in enumerate(normals):
            j = (i+1)%4
            uv = [(611-wa,a),(611+wa,a),(611+wb,b),(611-wb,b)]
            plate([upper[i],upper[j],lower[j],lower[i]], uv, normal)
    for row, direction in ((bands[0], -1), (bands[-1], 1)):
        y, width, depth = row
        plate(ring(*row), _rect(611-width, y-depth, 611+width, y+depth),
              (0,direction,0))


# Each centre, clear opening, and sill is registered independently to its
# own elevation. Shared jambs meet edge-to-edge between adjacent arches.
WINDOW_ROWS = {
    "front": [
        (215,244,274,31,16,288, [(420,374,466),(511,466,557),(601,557,647)]),
        (384,416,454,33,16,466, [(426,380,470),(596,550,642)]),
        (562,593,631,34,14,644, [(421,377,468),(520,470,568),(615,569,658)]),
        (764,799,841,37,15,856, [(705,651,758)]),
    ],
    "back": [
        (214,242,273,30,15,288, [(420,375,465),(510,465,556),(600,556,647)]),
        (383,415,453,32,15,467, [(431,382,478),(595,546,644)]),
        (561,594,631,32,16,646, [(410,360,461),(509,461,558),(610,558,661)]),
        (771,802,841,32,17,856, [(357,309,408),(460,410,510),
                                 (562,512,612),(665,614,714)]),
    ],
    "side": [
        (385,417,456,32,16,470, [(440,391,489),(586,537,634)]),
        (563,595,633,34,14,648, [(422,379,469),(520,470,568),(619,569,665)]),
        (772,805,846,33,17,860, [(413,358,464),(515,465,563),
                                 (615,565,663),(714,665,763)]),
    ],
}


_SHUTTERS = {
    ("front",384): [(355,391,384,454,(403,439)), (486,460,384,454,(403,439)),
                    (543,563,384,454,(403,439)), (665,630,384,454,(403,439))],
    ("front",562): [(346,385,557,633,(578,617)), (695,651,557,633,(578,617))],
    ("side",385): [(370,406,384,456,(405,442)), (503,473,384,456,(405,442)),
                   (528,552,384,456,(405,442)), (659,620,384,456,(405,442))],
    ("side",563): [(343,386,557,634,(579,619)), (697,653,557,634,(579,619))],
}


class _WindowFrame:
    """Anchor a whole row at its sill while fitting each photo pixel to 16 mm."""
    def __init__(self, mesh, side, center, base):
        self.mesh = mesh
        self.center = center
        self.base = base
        points = [mesh.facade(side, center+ds, base+dy, depth)
                  for ds, dy, depth in ((0,0,0), (1,0,0), (0,1,0), (0,0,1))]
        world = mesh.to_world(np.array(points))
        self.scale = .016 / np.linalg.norm(world[1:] - world[0], axis=1)

    def facade(self, side, x, y, depth):
        sx, sy, sz = self.scale
        return self.mesh.facade(side, self.center+(x-self.center)*sx,
                                self.base+(y-self.base)*sy, depth*sz)

    def face(self, points, mat, uv, outward):
        self.mesh.face(points, mat, uv, outward)


def build(m):
    for side in ("front","back","left","right"):
        photo = side if side in ("front","back") else "side"
        for tier, row in enumerate(WINDOW_ROWS[photo]):
            crown, spring, base, width, stone, sill_bottom, windows = row
            center = (windows[0][0]+windows[-1][0])*.5
            frame = _WindowFrame(m, side, center, base)
            for i, (x, left, right) in enumerate(windows):
                jambs = [stone, stone]
                shared = [False,False]
                for end, neighbor in ((0,i-1), (1,i+1)):
                    if 0 <= neighbor < len(windows):
                        gap = abs(x-windows[neighbor][0])-2*width
                        if gap <= 2*stone+8:
                            shared[end] = True
                            jambs[end] = gap*.5
                            if end == 0:
                                left = (left+windows[neighbor][2])*.5
                            else:
                                right = (right+windows[neighbor][1])*.5
                _window(frame, side, x, crown, spring, base, width, stone, jambs, shared,
                        (left, right, sill_bottom), i%2, (i+tier+list(_NORMAL).index(side))%2)
            for shutter in _SHUTTERS.get((photo,crown), ()):
                _shutter(frame, side, *shutter)


def build_entry(m):
    """The host supplies the metric frame anchored at the original door centre."""
    _door(m)
    _lantern(m)
