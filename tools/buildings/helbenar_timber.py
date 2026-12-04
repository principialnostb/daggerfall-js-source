"""Oak trusses and projecting purlins at both ends of the store roof."""

import numpy as np


_PEAK = 20 + 5 * 326 / 308


def _roof_y(x):
    return _PEAK + abs(x - 512) * 326 / 308


def _roof_x(y, sign):
    return 512 + sign * (y - _PEAK) * 308 / 326


def _timber(m, z, sign, outline, grain, depth, seed):
    """Plane the face and its arrises from a continuous length of archival oak."""
    profile = np.array(outline, dtype=float)
    edge = np.roll(profile, -1, axis=0) - profile
    area = np.sum(profile[:,0] * edge[:,1] - profile[:,1] * edge[:,0])
    inward = np.column_stack((-edge[:,1], edge[:,0])) * np.sign(area)
    inward /= np.linalg.norm(inward, axis=1)[:,None]
    previous = np.roll(inward, 1, axis=0)
    inset = (inward + previous) / (1 + (inward * previous).sum(axis=1))[:,None]
    arris = .95
    inner = profile + arris * inset
    def points(xy, relief):
        return np.column_stack((xy,np.full(len(xy),z + sign*relief)))
    back = points(profile, 0)
    shoulder = points(profile, depth-1)
    face = points(inner, depth)
    axis_sample = m.to_world(np.array([(512.,148.,z), (512+grain[0],148+grain[1],z)]))
    along = np.diff(axis_sample[:,:2], axis=0)[0]
    along /= np.linalg.norm(along)
    cross = np.array([-along[1],along[0]])
    center = m.to_world(face)[:,:2].mean(axis=0)
    # A hand-hewn beam is sawn from one board, with grain parallel to its axis.
    # Position each strip between the archive's longitudinal plank joints.
    def uv(p):
        q = m.to_world(p)[:,:2] - center
        return np.column_stack((seed*97 + (q@along)*133, 41+(seed%10)*89 + (q@cross)*117))
    m.face(face, "wood", uv(face), (0,0,sign))
    for i, n in enumerate(inward):
        j = (i+1) % len(profile)
        bevel = np.array([shoulder[i],shoulder[j],face[j],face[i]])
        m.face(bevel, "wood", uv(bevel), (-n[0],-n[1],sign))
        reveal = np.array([back[i],back[j],shoulder[j],shoulder[i]])
        lip_uv = uv(shoulder[[i,j]])
        thickness = abs(m.to_world(shoulder[[i]])[0,2] - m.to_world(back[[i]])[0,2])*117
        m.face(reveal, "wood", [lip_uv[0]-[0,thickness],lip_uv[1]-[0,thickness],
                                lip_uv[1],lip_uv[0]], (-n[0],-n[1],0))


# Centre and half-extents of the hand-cut purlin heads in the front elevation.
# The same carvings form the exposed end grain on the other gable.
_PURLINS = ((512,64,8,10),(475,96,6.3,8.0),(552,99,6.7,8.6),
            (434,139,7.3,8.0),(590,141,7.0,9.0),(382,190,7.0,8.2),
            (359,217,6.3,7.5),(660,214,6.9,8.2),(315,264,6.3,8.1),
            (709,265,7.7,8.0),(259,324,8.1,10.0),(769,323,8.7,9.5))


def _purlin(m, z, sign, x, y, rx, ry):
    # The long round-shouldered timber runs from the truss through the overhang.
    # Its little end extends just past the fascia and has its own end-grain face.
    end_z = 7 if sign < 0 else 653
    dx = x if sign < 0 else 1024-x
    points = np.array([[-.81,-.83],[-.37,-1],[.51,-.98],[.91,-.69],
                       [1,.60],[.78,.92],[-.74,1],[-1,.70]]) * [rx,ry]
    end = points*.90
    def ring(section, at):
        return [(dx + px, y + py, at) for px,py in section]
    rear = ring(points, z)
    shoulder = ring(points, end_z-sign*1.05)
    front = ring(end,end_z)
    sample_x = 1 if sign < 0 else -1
    uv = [(x+sample_x*px*.86,y+py*.86) for px,py in end]
    m.face(front, "frontArt", uv, (0,0,sign))
    for i,p in enumerate(points):
        j = (i+1) % len(points)
        tang = points[j]-p
        normal = (tang[1],-tang[0],0)
        edge_size = np.linalg.norm(tang)*2.5
        span = abs(m.to_world(np.asarray([rear[i],shoulder[i]]))[1,2]
                   - m.to_world(np.asarray([rear[i]]))[0,2])*146
        v = 41 + ((round(x)+i) % 10)*89
        m.face([rear[i],rear[j],shoulder[j],shoulder[i]], "wood",
               [(88,v),(88,v+edge_size),(88+span,v+edge_size),(88+span,v)], normal)
        rim = [(x+sample_x*px*.94,y+py*.94) for px,py in points[[i,j]]]
        m.face([shoulder[i],shoulder[j],front[j],front[i]], "frontArt",
               [*rim,uv[j],uv[i]], (normal[0],normal[1],sign))


def build(m, z, sign):
    for direction in (-1,1):
        # The outside of each principal rafter follows the actual roof soffit.
        # Both halves butt on the centre line; the post and braces lap the joint.
        outer = _roof_x(335,direction)
        outline = [(512,_PEAK),(outer,335),(outer-direction*27,335),(512,_PEAK+28)]
        _timber(m,z,sign,outline,(direction*308,326),7.8,4 if direction<0 else 7)
    for y,h,depth,seed in [(316,19,8.9,1),(148,18,6.9,8),(276,13,1.8,5)]:
        outline = [(_roof_x(y,-1),y),(_roof_x(y,1),y),
                   (_roof_x(y+h,1),y+h),(_roof_x(y+h,-1),y+h)]
        _timber(m,z,sign,outline,(1,0),depth,seed)
    # The outside studs are notched into the sloped rafters. The exact height
    # at each edge keeps the joint closed on both sides of each post.
    for left,right,seed in [(362,380,2),(646,664,3)]:
        _timber(m,z,sign,[(left,_roof_y(left)+7),(right,_roof_y(right)+7),
                          (right,320),(left,320)], (0,1),4.8,seed)
    for center,seed in [(474,6),(549,9)]:
        _timber(m,z,sign,[(center-8,161),(center+8,161),
                          (center+8,320),(center-8,320)], (0,1),1.6,seed)
    _timber(m,z,sign,[(503,40),(521,40),(521,151),(503,151)], (0,1),6,1)
    for direction in (-1,1):
        outer = 512 + direction*80
        inner = 512 + direction*3
        _timber(m,z,sign,[(outer,_roof_y(outer)+4),(outer-direction*10,_roof_y(outer)-3),
                          (inner,144),(inner,155),(inner+direction*14,154)],
                (-direction,1),4.9,3 if direction<0 else 5)
    for params in _PURLINS:
        _purlin(m,z,sign,*params)

