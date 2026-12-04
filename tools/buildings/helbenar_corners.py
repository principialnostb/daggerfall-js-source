"""Materials on the four elevations, measured after registration in the game world."""

import numpy as np
from PIL import Image


GROUND = (173, 839, 0, 680)
MIDDLE = (215, 800, 20, 651)
UPPER = (237, 785, 36, 634)

# Ground stone repeats about every 3 m (ten courses), the plaster every 4.8 m.
REPEAT_METRES = {"stone": 3.0, "plaster": 4.8}


def ring_uv(world, material, *, coping=False):
    """Unroll a wall perimeter exactly once, with a square physical texel."""
    spans = np.linalg.norm(np.roll(world[:, (0, 2)], -1, axis=0) - world[:, (0, 2)], axis=1)
    perimeter = spans.sum()
    density = 1024 * round(perimeter / REPEAT_METRES[material]) / perimeter
    u = 173 + np.r_[0, np.cumsum(spans)] * density
    height = world[0, 1]
    # Keep mortar courses horizontal on the footing. Copings sample the middle
    # of a block; their geometric bevel supplies the top and bottom edges.
    phase = 541 if coping else (817 if material == "stone" else 803)
    v = phase - height * density
    return [(s, v) for s in u]


QUOINS_LOWER = ((699, 721, 39), (726, 749, 21), (755, 774, 21), (778, 796, 39),
                 (802, 820, 21), (825, 844, 39), (851, 861, 21), (867, 886, 35))
QUOINS_MIDDLE = ((515, 533, 36), (539, 558, 19), (565, 574, 19), (579, 595, 36),
                  (601, 620, 19), (625, 642, 36), (647, 657, 19), (663, 681, 35))
QUOINS_UPPER = ((365, 384, 20), (391, 408, 35), (416, 435, 19),
                 (441, 456, 35), (463, 474, 19), (480, 494, 34))


QUOIN_COURSES = QUOINS_UPPER + QUOINS_MIDDLE + QUOINS_LOWER
QUOIN_DENSITY = 104


def corner_center(corner, course):
    return 256 * corner + 128, 46 * course + 23


def corner_sheet(brick, to_world):
    """Wrap each of the 88 quoin stones in its own continuous archived clay face."""
    source = np.asarray(brick.resize((1024, 1024), Image.Resampling.LANCZOS))
    sheet = np.empty((1024, 1024, 3), np.uint8)
    joints = (8, 84, 160, 233, 306, 380, 454, 520, 596, 672, 745, 818, 892, 965)
    x = np.arange(256) - 128 + .5
    y = np.arange(46) - 23 + .5
    for course, (top, bottom, width) in enumerate(QUOIN_COURSES):
        world = to_world(np.asarray([(500,top,300),(501,top,300),(500,top,301),(500,bottom,300)]))
        dx = abs(world[1,0] - world[0,0]) * QUOIN_DENSITY
        dz = abs(world[2,2] - world[0,2]) * QUOIN_DENSITY
        half_height = (world[0,1] - world[3,1]) * QUOIN_DENSITY / 2
        for corner in range(4):
            seed = 4 * course + corner
            row = (seed * 5) % (len(joints) - 1)
            lo, hi = joints[row] + 8, joints[row+1] - 8
            # Find a large clay face between the light joints of the running bond.
            region = source[lo:hi].astype(np.float32)
            red, green, blue = region.transpose(2, 0, 1)
            mortar = np.mean(.7*green + .3*blue - .28*red, axis=0)
            anchor = 122 + (seed * 211) % 774
            candidates = np.arange(max(91, anchor-83), min(933, anchor+84))
            cost = np.convolve(mortar, np.ones(137) / 137, mode="same")
            center = candidates[np.argmin(cost[candidates])]
            patch = source[lo:hi, center-70:center+70]
            def mirror(v, size):
                v = np.mod(v.astype(int), 2*size)
                return np.where(v < size, v, 2*size-1-v)
            clay = patch[mirror(y + len(patch)//2, len(patch))[:,None], mirror(x+70,140)]
            toned = clay * [.87,.87,.85] + [10,23,24]
            # Both wings of the corner are consecutive material samples. Only
            # the physical ends and the bed joints have a chipped edge.
            western, eastern = (dz,dx) if corner % 2 == 0 else (dx,dz)
            left = (width+2.8)*western + x
            right = (width+2.8)*eastern - x
            vertical = np.minimum(left,right)[None,:]
            end = half_height + y if corner % 2 == 0 else half_height - y
            top_edge = (half_height + y)[:,None]
            bottom_edge = (half_height - y)[:,None]
            curl = np.maximum(0, 3.6 - np.abs(end))[:,None]
            rim = np.minimum(np.minimum(top_edge,bottom_edge),vertical-.65*curl)
            # The archive's actual granular relief breaks up the patina at the
            # narrow edge. It continues around the fold without a painted seam.
            grit = (clay[:,:,0].astype(float) - np.median(clay[:,:,0])) / 35
            rim = rim + np.clip(grit,-1.7,1.7)
            edge = np.clip((2.3-rim)/2.8,0,1)
            shadow = np.clip((1.6-bottom_edge)/2.6,0,1)
            wear = np.clip(1-np.abs(rim-1.6)/1.4,0,1)
            toned = toned * (1-.13*edge[:,:,None]-.13*shadow[:,:,None])
            toned += wear[:,:,None]*[10,7,5]
            v,u = course*46,corner*256
            sheet[v:v+46,u:u+256] = np.uint8(np.clip(toned,0,255))
    sheet[len(QUOIN_COURSES)*46:] = sheet[len(QUOIN_COURSES)*46-1]
    return Image.fromarray(sheet)
