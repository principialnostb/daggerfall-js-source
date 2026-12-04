"""Architectural shell for the Helbenar store, in the reference elevations' pixels."""

import numpy as np

import helbenar_timber

from helbenar_corners import GROUND, MIDDLE, UPPER, REPEAT_METRES, corner_center, ring_uv
from helbenar_corners import QUOIN_COURSES, QUOIN_DENSITY, QUOINS_LOWER, QUOINS_MIDDLE, QUOINS_UPPER

_NORMAL = {
    "front": (0, 0, -1), "back": (0, 0, 1),
    "left": (-1, 0, 0), "right": (1, 0, 0),
}


def _project(side, points):
    if side == "front":
        return [(x, y) for x, y, z in points]
    if side == "back":
        return [(1024 - x, y) for x, y, z in points]
    return [(z + 182, y) for x, y, z in points]


def _elevation(m, side, points, outward=None):
    material = side if side in ("front", "back") else "side"
    m.face(points, material, _project(side, points), outward or _NORMAL[side])


def _perimeter(bounds, y):
    x0, x1, z0, z1 = bounds
    return [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]


def _wall_band(m, top_bounds, top, bottom_bounds, bottom):
    high = _perimeter(top_bounds, top)
    low = _perimeter(bottom_bounds, bottom)
    for i, side in enumerate(("front", "right", "back", "left")):
        j = (i + 1) % 4
        _elevation(m, side, [high[i], high[j], low[j], low[i]])


def _wrapped_band(m, top_bounds, top, bottom_bounds, bottom, *, flat_top=False):
    a = _perimeter(top_bounds, top)
    b = _perimeter(bottom_bounds, bottom)
    coping = flat_top or (497 <= top < 509) or (685 <= top < 697)
    mat = "stone" if top >= 888 or coping else "plaster"
    top_uv = ring_uv(m.to_world(np.asarray(a)), mat, coping=coping)
    bottom_uv = ring_uv(m.to_world(np.asarray(b)), mat, coping=coping)
    for i, side in enumerate(("front", "right", "back", "left")):
        j = (i + 1) % 4
        points = [a[i], a[j], b[j], b[i]]
        normal = _NORMAL[side]
        if flat_top:
            points = [(x, top, z) for x, _, z in points]
            normal = (0, -1, 0)
        uv = [top_uv[i], top_uv[i+1], bottom_uv[i+1], bottom_uv[i]]
        m.face(points, mat, uv, normal)


def _cap_ring(m, outer, inner, y, material, *, collision):
    a = _perimeter(outer, y)
    b = _perimeter(inner, y)
    for i in range(4):
        j = (i + 1) % 4
        points = [a[i], a[j], b[j], b[i]]
        # A local planar projection keeps each course at the same texel density.
        if collision:
            # The proxy retains the original subdivision of this walkable cap.
            uv = [(x * 3, z * 3) for x, _, z in points]
        else:
            uv = [(x * 1024 / REPEAT_METRES[material], z * 1024 / REPEAT_METRES[material])
                  for x, _, z in m.to_world(np.asarray(points))]
        m.face(points, material, uv, (0, -1, 0))


def _expand(b, margin):
    x0, x1, z0, z1 = b
    return x0 - margin, x1 + margin, z0 - margin, z1 + margin


def _foundation_crown(m):
    """Cut the sloping top of the plinth along its individual stone blocks."""
    # The upper row of the archival stone repeat has six bed joints. Follow
    # their actual texels around the whole footprint so the bevel breaks at a
    # mortar joint, with a shallower chip along each exposed stone.
    joints = np.array([3,181,357,520,692,867])
    foot = _expand(GROUND, 3)
    bottom = _perimeter(foot, 895)
    ring = ring_uv(m.to_world(np.asarray(bottom)), "stone")
    def section(i, u):
        t = (u - ring[i][0]) / (ring[i+1][0] - ring[i][0])
        distance = min(abs((u-joints+512) % 1024 - 512))
        recess = 2.8 * max(0, 1 - distance/9)
        top = 886.9 + .55*np.sin(u*.092) + .75*np.sin(u*.022) + recess
        points, uv = [], []
        for margin, y in ((0,top), (1.75,top+.9), (2.65,top+2.7), (3,895)):
            corners = _perimeter(_expand(GROUND,margin),y)
            j = (i+1) % 4
            p = np.array(corners[i])*(1-t) + np.array(corners[j])*t
            q = ring_uv(m.to_world(np.asarray(corners)), "stone")
            points.append(tuple(p))
            uv.append((q[i][0]*(1-t)+q[i+1][0]*t,q[i][1]))
        return points, uv
    for i, side in enumerate(("front","right","back","left")):
        start, end = ring[i][0], ring[i+1][0]
        breaks = {start, end}
        for tile in range(int(start//1024),int(end//1024)+1):
            for joint in joints:
                for offset in (-9,0,9,65):
                    u = tile*1024+joint+offset
                    if start<u<end:
                        breaks.add(u)
        spans = [section(i,u) for u in sorted(breaks)]
        nx, _, nz = _NORMAL[side]
        for (a,ua), (b,ub) in zip(spans,spans[1:]):
            for k in range(3):
                m.face([a[k],b[k],b[k+1],a[k+1]], "stone",
                       [ua[k],ub[k],ub[k+1],ua[k+1]], (nx,-1,nz))


def _ledge(m, below, above, y, band):
    # The outer lip slopes back into the wall underneath. The top terrace fills
    # the complete setback to the next storey, including all four corners.
    rim = _expand(below, 5)
    band(m, rim, y - 5, rim, y + 3)
    band(m, rim, y + 3, below, y + 7)
    if band is _wrapped_band:
        # Fold the outer three pixels of the top surface over the lip; the
        # exposed flat cap continues inside this bevel in natural stone.
        inner_rim = _expand(rim, -3)
        _wrapped_band(m, rim, y - 5, inner_rim, y - 2, flat_top=True)
        rim = inner_rim
    _cap_ring(m, rim, above, y - 5, "stone", collision=band is _wall_band)


def _gable(m, side, z, collision):
    # Intersect the actual underside of both pitches. Even a small gap here
    # shows the bright sky between the roof and the dark gable in the game.
    peak_y = 20 + 5 * 326 / 308
    half_width = (335 - peak_y) * 308 / 326
    triangle = [(512 - half_width, 335, z), (512, peak_y, z), (512 + half_width, 335, z)]
    if collision:
        _elevation(m, side, triangle)
        return
    metric = m.to_world(np.asarray(triangle))
    density = 1024 / REPEAT_METRES["plaster"]
    m.face(triangle, "plaster", [(x*density+173, 803-y*density) for x,y,_ in metric],
           _NORMAL[side])
    helbenar_timber.build(m, z, _NORMAL[side][2])


# Visible overlaps between courses in the side elevation. The lower edge of
# each course is lifted off the next one by a narrow, shadow-casting lip.
_ROOF_ROWS = (15, 36, 61, 85, 110, 136, 161, 186,
              211, 237, 264, 290, 316, 341)

_RAFTER_ENDS = (240, 324, 399, 478, 524, 613, 696, 786)


def _upper_wall(m, bounds):
    _wrapped_band(m, bounds, 335, bounds, 363)
    _wrapped_band(m, bounds, 363, bounds, 497)


def _rafter(m, side, z):
    sign = _NORMAL[side][0]
    root = 237 if sign < 0 else 785
    tip = 208 if sign < 0 else 816
    z0, z1 = z - 8, z + 8
    tip_top, tip_bottom = 343, 358
    root_top = 20 + (abs(root - 512) + 5) * 326 / 308
    depth = tip_bottom - tip_top
    section = [(root, root_top), (tip, tip_top), (tip, tip_bottom),
               (root, root_top + depth)]
    end = [(tip, tip_top, z0), (tip, tip_top, z1),
           (tip, tip_bottom, z1), (tip, tip_bottom, z0)]
    _elevation(m, side, end)
    # The wall and roof close the inner end and upper surface.
    for s, normal in ((z0, (0, 0, -1)), (z1, (0, 0, 1))):
        points = [(x, y, s) for x, y in section]
        m.face(points, "wood", [(abs(x - root) * 3, 80 + (y - root_top) * 2)
                                for x, y in section], normal)
    points = [(tip, tip_bottom, z0), (tip, tip_bottom, z1),
              (root, root_top + depth, z1), (root, root_top + depth, z0)]
    m.face(points, "wood", [(abs(x - root) * 3, 160 + (s - z0) * 3)
                            for x, y, s in points], (-sign, 1, 0))


# Inner faces of the brick quoins follow the long and short bricks picked
# out in each elevation. The small gaps between courses still show the mortar
# painted on the uninterrupted wall behind the relief.
def _quoins(m, bounds, courses):
    x0, x1, z0, z1 = bounds
    depth, bevel = 2.8, 1.15
    for corner, (x, sx, side, z, sz, end) in enumerate((
        (x0, 1, "left", z0, 1, "front"), (x1, -1, "right", z0, 1, "front"),
        (x1, -1, "right", z1, -1, "back"), (x0, 1, "left", z1, -1, "back"),
    )):
        def point(pair, y):
            return x + pair[0] * sx, y, z + pair[1] * sz

        a = (bevel - depth, -depth)
        b = (-depth, bevel - depth)
        origin = (0, 0)
        sign = 1 if corner % 2 == 0 else -1
        for top, bottom, width in courses:
            u0, v0 = corner_center(corner, QUOIN_COURSES.index((top, bottom, width)))
            # Both wings of the quoin share one continuous region of a single
            # clay brick. Match the resolution in all three game axes.
            dense = QUOIN_DENSITY
            probes = m.to_world(np.asarray([(x, top, z), (x+1, top, z),
                                           (x, top, z+1), (x, bottom, z)]))
            dx = abs(probes[1, 0] - probes[0, 0]) * dense
            dz = abs(probes[2, 2] - probes[0, 2]) * dense
            h = (probes[0, 1] - probes[3, 1]) * dense
            v1, v2 = v0-h/2, v0+h/2
            for edge, far, inner, face, step, unit, inset, normal in (
                (a,(width,-depth),(width,0),end,sign,dx,dz,(sx,0,0)),
                (b,(-depth,width),(0,width),side,-sign,dz,dx,(0,0,sz)),
            ):
                near_u = u0 + step * bevel * unit
                far_u = u0 + step * (width + depth) * unit
                in_u = far_u - step * depth * inset
                m.face([point(edge,top),point(far,top),point(far,bottom),point(edge,bottom)],
                       "corners", [(near_u,v1),(far_u,v1),(far_u,v2),(near_u,v2)], _NORMAL[face])
                for y, v, direction in ((top,v1,1),(bottom,v2,-1)):
                    inset_v = v + direction * depth * inset
                    m.face([point(p,y) for p in (edge,far,inner,origin)], "corners",
                           [(near_u,v),(far_u,v),(far_u,inset_v),(u0,inset_v)], (0,-direction,0))
                m.face([point(far,top),point(inner,top),point(inner,bottom),point(far,bottom)],
                       "corners", [(far_u,v1),(in_u,v1),(in_u,v2),(far_u,v2)], normal)
            ua, ub = u0+sign*bevel*dx, u0-sign*bevel*dz
            m.face([point(a,top),point(b,top),point(b,bottom),point(a,bottom)],
                   "corners", [(ua,v1),(ub,v1),(ub,v2),(ua,v2)], (-sx,0,-sz))
            for y, v, direction in ((top,v1,1),(bottom,v2,-1)):
                m.face([point(a,y),point(b,y),point(origin,y)], "corners",
                       [(ua,v),(ub,v),(u0,v+direction*depth*min(dx,dz))], (0,-direction,0))


def _roof(m, collision):
    z_front, z_back = 3, 657
    # Dark lower joints measured on the supplied 1024-pixel shingle tile.
    # Match each physical lip to a joint and repeat the wood along the ridge.
    joints = (161, 223, 283, 343, 405, 466, 527, 588, 649, 708, 766, 827, 887, 948)

    for sign, side in ((-1, "left"), (1, "right")):
        def pitch(y, z, lift=0):
            x = 512 + sign * (y - 15) * 308 / 326
            return x + sign * lift, y - lift, z

        # Boards under the courses give the eaves and gable ends thickness.
        inner = [pitch(15, z_front, -5), pitch(341, z_front, -5),
                 pitch(341, z_back, -5), pitch(15, z_back, -5)]
        p = m.to_world(np.asarray(inner))
        slope = np.linalg.norm(p[1] - p[0])
        run = np.linalg.norm(p[3] - p[0])
        if collision:
            timber_uv = [(0, 0), (0, 800), (1000, 800), (1000, 0)]
            m.face(inner, "wood", timber_uv, (-sign, 1, 0))
        # Both dimensions of a shingle use the same physical texel density.
        u0 = 109 if sign > 0 else 393
        u1 = u0 + run * (joints[-1] - joints[0]) / slope
        low_eave = [pitch(341, z_front, -5), pitch(341, z_back, -5),
                    pitch(341, z_back, 0), pitch(341, z_front, 0)]
        tile = "side" if collision else "shingles"
        m.face(low_eave, tile, [(u0, 948), (u1, 948), (u1, 940), (u0, 940)], _NORMAL[side])
        rows = (_ROOF_ROWS[0], _ROOF_ROWS[-1]) if collision else _ROOF_ROWS
        for i, (top, bottom) in enumerate(zip(rows, rows[1:])):
            if not collision:
                # Registration changes height scale at the wall head. Share
                # every course vertex with the rake instead of interpolating
                # the underside once across the whole slope in game space.
                deck = [pitch(top, z_front, -5), pitch(bottom, z_front, -5),
                        pitch(bottom, z_back, -5), pitch(top, z_back, -5)]
                v0, v1 = [(row - rows[0]) * slope * 360 / (rows[-1] - rows[0])
                          for row in (top, bottom)]
                m.face(deck, "wood", [(0,v0),(0,v1),(run*360,v1),(run*360,v0)],
                       (-sign, 1, 0))
            top_front = pitch(top, z_front)
            top_back = pitch(top, z_back)
            bottom_front = pitch(bottom, z_front, 2.4)
            bottom_back = pitch(bottom, z_back, 2.4)
            course = [top_front, top_back, bottom_back, bottom_front]
            v0, v1 = joints[i] + 3, joints[i+1] - 3
            m.face(course, tile, [(u0,v0),(u1,v0),(u1,v1),(u0,v1)], (sign, -1, 0))
            lip = [bottom_front, bottom_back, pitch(bottom, z_back), pitch(bottom, z_front)]
            m.face(lip, tile, [(u0,v1),(u1,v1),(u1,v1+5),(u0,v1+5)], (sign, 1, 0))
            for end, z in (("front", z_front), ("back", z_back)):
                edge = [pitch(top, z), pitch(bottom, z, 2.4),
                        pitch(bottom, z, -5), pitch(top, z, -5)]
                # The stepped geometry extends past the painted outline at the
                # foot of each course. Source its end grain inside the rake.
                uv = [(x - sign * 6, y) for x, y, _ in edge]
                m.face(edge, "frontArt", uv, _NORMAL[end])

    # The ridge is a continuous peaked cap, including its little exposed ends.
    ridge = [(503, 23), (503, 17), (512, 8), (521, 17), (521, 23), (512, 16)]
    for i, (x, y) in enumerate(ridge):
        j = (i + 1) % len(ridge)
        u, v = ridge[j]
        points = [(x, y, z_front), (u, v, z_front),
                  (u, v, z_back), (x, y, z_back)]
        m.face(points, "shingles", [(0, 0), (0, 32), (2048, 32), (2048, 0)],
               (v - y, x - u, 0))
    # Split the concave end outline into the two halves of the cap.
    for side, z in (("front", z_front), ("back", z_back)):
        for outline in (
            [(503, 23), (503, 17), (512, 8), (512, 16)],
            [(512, 16), (512, 8), (521, 17), (521, 23)],
        ):
            end = [(x, y, z) for x, y in outline]
            m.face(end, side, [(u, v + 6) for u, v in _project(side, end)], _NORMAL[side])


def build(m, *, collision=False):
    ground, middle, upper = GROUND, MIDDLE, UPPER
    band = _wall_band if collision else _wrapped_band
    footing = _expand(ground, 3)
    if collision:
        # Yard occupancy counts each ground-floor wall plane once. The 4.7 cm
        # footing lip and the wall above it form one structural boundary.
        band(m, ground, 697, ground, 963)
    else:
        band(m, footing, 895, footing, 955)
        band(m, footing, 955, footing, 963)
        _foundation_crown(m)
        band(m, ground, 697, ground, 895)
    band(m, middle, 509, middle, 685)
    if collision:
        _wall_band(m, upper, 335, upper, 497)
    else:
        _upper_wall(m, upper)
    _ledge(m, ground, middle, 690, band)
    _ledge(m, middle, upper, 502, band)
    if not collision:
        for bounds, courses in ((ground, QUOINS_LOWER), (middle, QUOINS_MIDDLE),
                                (upper, QUOINS_UPPER)):
            _quoins(m, bounds, courses)
    # Close the wall head behind the eaves. Its exposed strip is the wooden
    # wall plate, seen from below when the player is close to the building.
    for x, side in ((upper[0], "left"), (upper[1], "right")):
        y = 20 + (abs(x - 512) + 5) * 326 / 308
        plate = [(x, y, upper[2]), (x, 335, upper[2]),
                 (x, 335, upper[3]), (x, y, upper[3])]
        m.face(plate, "wood", [(z * 3, y * 3) for _, y, z in plate],
               _NORMAL[side])
        if not collision:
            for s in _RAFTER_ENDS:
                _rafter(m, side, s - 182)
    for side, z in (("front", upper[2]), ("back", upper[3])):
        _gable(m, side, z, collision)
    _roof(m, collision)
