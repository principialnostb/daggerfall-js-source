"""Timber porch in the pixel coordinates of the store elevations."""
from math import cos, sin
from random import Random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def ivy_texture(refs):
    """Keep the leaves, stems and blossoms in the facade photograph."""
    art = Image.open(refs / 'front.png').convert('RGB')
    r, g, b = np.asarray(art, dtype=float).transpose(2, 0, 1)
    region = Image.new('L', art.size)
    ImageDraw.Draw(region).polygon([
        (266, 536), (300, 540), (312, 571), (324, 588), (338, 611),
        (365, 605), (372, 578), (390, 568), (383, 613), (378, 636),
        (354, 654), (360, 674), (397, 671), (415, 652), (445, 663),
        (477, 682), (470, 704), (448, 717), (448, 747), (442, 752),
        (445, 774), (440, 798), (442, 828), (420, 834), (415, 802),
        (414, 751), (420, 729), (417, 705), (381, 700), (327, 701),
        (293, 712), (261, 720), (231, 726), (214, 740), (202, 779),
        (211, 800), (210, 833), (173, 834), (167, 797), (177, 774),
        (178, 748), (173, 739), (181, 702), (203, 687), (181, 682),
        (185, 657), (210, 662), (229, 677), (252, 666), (246, 641),
        (238, 622), (257, 611), (249, 583), (266, 585),
    ], fill=255)
    leaf = (g > .82 * r) & (g > 1.48 * b + 3) & (r < 186)
    bloom = (b > 1.03 * g + 4) & (r > 1.15 * g) & (r > 66)
    core = np.asarray(region) > 0
    strong = core & (leaf | bloom)
    # A single olive pixel from the painted shutter otherwise grows into a
    # floating 5x5 square of wood. Only connected colour samples seed stems.
    h, w = strong.shape
    pad = np.pad(strong.astype(np.uint8), 1)
    support = sum(pad[dy:dy+h, dx:dx+w] for dy in range(3) for dx in range(3))
    strong &= support > 1
    near_leaf = np.asarray(Image.fromarray(strong).convert('L').filter(ImageFilter.MaxFilter(5))) > 0
    stem = near_leaf & (r < 121) & (g > .60 * r) & (g > b + 6)
    mask = Image.fromarray((strong | (core & stem)).astype('uint8') * 255)
    # Keep neighbouring RGB from the original for filtering at each silhouette.
    art.putalpha(mask)
    return art


def _beam(m, start, end, width, depth, *, front=False):
    a = np.array(start, dtype=float)
    b = np.array(end, dtype=float)
    length = np.linalg.norm(b - a)
    axis = (b - a) / length
    seed = (0, 0, 1) if abs(axis[2]) < .85 else (1, 0, 0)
    u = np.cross(axis, seed)
    u /= np.linalg.norm(u)
    v = np.cross(axis, u)
    ring = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    offsets = [(u * width * i + v * depth * j) * .5 for i, j in ring]
    wood_u = 1.85  # Straight along the grain in the source timber.
    for i, offset in enumerate(offsets):
        nxt = offsets[(i + 1) % 4]
        pts = [a + offset, a + nxt, b + nxt, b + offset]
        normal = offset + nxt
        if front and normal[2] < -.95 * np.linalg.norm(normal):
            m.face(pts, 'frontArt', [(p[0], p[1]) for p in pts], normal)
        else:
            w = np.linalg.norm(nxt - offset) * 2.15
            off = 143 + 117 * i
            m.face(pts, 'wood', [(31, off), (31, off + w),
                                (31 + length * wood_u, off + w),
                                (31 + length * wood_u, off)], normal)
    for center, norm in [(a, -axis), (b, axis)]:
        m.face([center + o for o in offsets], 'wood',
               [(368 + 1.4 * i * width, 170 + 1.4 * j * depth)
                for i, j in ring], norm)


def _frame(m, collision):
    # Rear uprights sit against the plaster, with the two loose feet on the street.
    for z, top_y in [(-92, 789), (-10, 727)]:
        for x in (219, 396):
            _beam(m, (x, 963 if collision else 958, z), (x, top_y, z),
                  19, 19, front=z == -92)
            if not collision:
                _beam(m, (x, 963, z), (x, 943, z), 24, 23, front=z == -92)
    _beam(m, (204, 790, -92), (412, 790, -92), 13, 17, front=True)
    _beam(m, (205, 724, -9), (411, 724, -9), 13, 15)
    if collision:
        return
    for x, direction in [(219, 1), (396, -1)]:
        _beam(m, (x, 838, -92), (x + direction * 46, 789, -92), 10, 11,
              front=True)
        _beam(m, (x, 841, -91), (x, 788, -46), 10, 12)
        _beam(m, (x, 787, -106), (x, 787, -6), 13, 13)
        _beam(m, (x, 781, -119), (x, 701, -1), 11, 12)
    for x in (265, 311, 358):
        _beam(m, (x, 780, -119), (x, 703, -2), 8, 10)


def _roof(m, collision):
    # Four distinctly overlapping courses. Seams follow the visible cuts in the front view.
    back_y, front_y, run = 695, 776, 126
    top = lambda x, y: (x, y, -(y - back_y) * run / (front_y - back_y))
    xy = lambda points: [(p[0], p[1]) for p in points]
    left = lambda y: 212 - 17 * (y - back_y) / (front_y - back_y)
    right = lambda y: 422 + 3 * (y - back_y) / (front_y - back_y)
    rows = [(695, 714, [264, 304, 320, 348, 364, 379, 399]),
            (714, 731, [234, 270, 293, 339, 377, 400]),
            (731, 753, [234, 275, 312, 335, 366, 401]),
            (753, 776, [226, 262, 304, 345, 375, 401])]
    core = [top(left(back_y), back_y), top(right(back_y), back_y),
            top(right(front_y), front_y), top(left(front_y), front_y)]
    deck = [(x, y + 6.3, z) for x, y, z in core]
    m.face(deck, 'wood', [(34, 196), (631, 196), (631, 587), (34, 587)], (0, 1, 1))
    for i, norm in [(1, (1, 0, 0)), (3, (-1, 0, 0))]:
        j = (i + 1) % 4
        edge = [core[i], core[j], deck[j], deck[i]]
        m.face(edge, 'sideArt', [(182 + p[2], p[1]) for p in edge], norm)
    eave = [core[2], core[3], deck[3], deck[2]]
    m.face(eave, 'frontArt', xy(eave), (0, 0, -1))
    if collision:
        m.face(core, 'frontArt', xy(core), (0, -1, -.65))
        return
    rng = Random(245)
    for y0, y1, cuts in rows:
        boundaries = list(zip([left(y0), *cuts, right(y0)],
                              [left(y1), *cuts, right(y1)]))
        yjoin = [y1 + rng.uniform(-.55, .55) for _ in boundaries]
        for i in range(len(boundaries) - 1):
            l, r = boundaries[i:i + 2]
            head = [top(l[0], y0), top(r[0], y0)]
            lip = [top(r[1], yjoin[i + 1]), top(l[1], yjoin[i])]
            raised = 1.75 + rng.uniform(-.30, .30)
            lip = [(x, y - raised, z) for x, y, z in lip]
            surface = [*head, *lip]
            m.face(surface, 'frontArt', xy(surface), (0, -1, -.65))
            under = [(x, y + raised + 1.1, z) for x, y, z in lip]
            edge = [*lip, under[1], under[0]]
            m.face(edge, 'frontArt', xy(edge), (0, 0, -1))
            for h, f, u, norm in [(head[0], lip[1], under[1], (-1, 0, 0)),
                                  (head[1], lip[0], under[0], (1, 0, 0))]:
                m.face([h, f, u], 'wood', [(18, 83), (81, 83), (81, 89)], norm)


def _ivy(m):
    # The crest carries its own painted leaf tips on the front-art shingles.
    # The free strands trail down beside the two rear uprights, against the wall.
    def point(x, y):
        if y <= 675:
            z = 16
        elif y <= 695:
            z = 16 - (y - 675) * 1.23
        else:
            z = -8.6
        z -= 2.3 + 1.45 * sin(x * .065) * cos(y * .081)
        return (x, y, z)

    xs = list(range(166, 478, 16)) + [478]
    ys = [536, 559, 582, 605, 628, 650, 665, 675, 683, 690, 695,
          703, 716, 731, 748, 766, 781, 800, 815, 834]
    for x0, x1 in zip(xs, xs[1:]):
        for y0, y1 in zip(ys, ys[1:]):
            uv = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
            m.face([point(*p) for p in uv], 'ivy', uv, (0, 0, -1))

    # Crossed sprays give the crown and two hanging edges a silhouette in the side view.
    rng = Random(3245)
    crops = [(271, 573, 294, 607), (274, 611, 310, 643), (307, 646, 339, 677),
             (189, 665, 213, 686), (424, 713, 447, 744)]
    for x, y in [(280, 565), (288, 593), (271, 617), (300, 630), (315, 651),
                 (261, 657), (240, 674), (282, 666), (325, 672), (214, 682),
                 (195, 713), (184, 754), (187, 791), (394, 677), (436, 706),
                 (430, 727), (431, 766)]:
        _, _, z = point(x, y)
        u0, v0, u1, v1 = rng.choice(crops)
        width, height = (u1 - u0) * .61, (v1 - v0) * .69
        for angle in (.85, -.91):
            dx, dz = cos(angle) * width * .5, sin(angle) * width * .5
            pts = [(x - dx, y, z - dz), (x + dx, y, z + dz),
                   (x + dx, y + height, z + dz - 4), (x - dx, y + height, z - dz - 4)]
            uv = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            m.face(pts, 'ivy', uv, (sin(angle), 0, -cos(angle)))
            m.face(pts, 'ivy', uv, (-sin(angle), 0, cos(angle)))


def build(m, *, collision=False):
    _frame(m, collision)
    _roof(m, collision)
    if not collision:
        _ivy(m)
