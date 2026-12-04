"""Bake repeatable Stonefalls finishes from the three local Helbenar exterior assets.

python tools/buildings/stonefallsMaterials.py [output directory]    (Pillow, NumPy)
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / "src/assets/buildings"
SIZE = 512
Y, X = np.indices((SIZE, SIZE))
U, V = X / SIZE, Y / SIZE
TAU = np.pi * 2
LANCZOS = Image.Resampling.LANCZOS


def bitmap(rgb):
    return Image.fromarray(np.uint8(np.clip(np.rint(rgb), 0, 255)))


def colours(texture):
    return np.asarray(texture, dtype=float)


def luminance(rgb):
    return rgb @ [.30, .58, .12]


def tone(rgb, target, contrast=1.0, saturation=.8):
    delta = rgb - rgb.mean(axis=(0, 1))
    return np.array(target) + contrast * (saturation * delta + (1-saturation) * luminance(delta)[..., None])


def sample(texture, u, v):
    """Sample a wrapped donor. Coordinate 0 and 1 address the same texel."""
    rgb = colours(texture)
    h, w = rgb.shape[:2]
    xp, yp = np.broadcast_arrays(u*w, v*h)
    ix, iy = np.floor(xp).astype(int), np.floor(yp).astype(int)
    a, b = xp-ix, yp-iy
    if rgb.ndim == 3:
        a, b = a[..., None], b[..., None]
    top = rgb[iy % h, ix % w] * (1-a) + rgb[iy % h, (ix+1) % w] * a
    low = rgb[(iy+1) % h, ix % w] * (1-a) + rgb[(iy+1) % h, (ix+1) % w] * a
    return top*(1-b) + low*b


def noise(rng, length):
    """Periodic value noise at a given feature size in pixels."""
    n = max(2, int(round(SIZE/length)))
    knots = rng.normal(0, 1, (n, n))
    s, t = U*n, V*n
    col, row = np.floor(s).astype(int), np.floor(t).astype(int)
    fx, fy = s-col, t-row
    fx, fy = fx*fx*(3-2*fx), fy*fy*(3-2*fy)
    upper = knots[row, col]*(1-fx) + knots[row, (col+1) % n]*fx
    lower = knots[(row+1) % n, col]*(1-fx) + knots[(row+1) % n, (col+1) % n]*fx
    result = upper*(1-fy) + lower*fy
    return (result-result.mean()) / max(.01, result.std())


def sources():
    store = Image.open(ART / "helbenar/store245.webp").convert("RGB")
    layout = json.loads((ROOT / "tools/buildings/cottage205Charts.json").read_text())
    cottage = Image.open(ART / "helbenar/house205.webp").convert("RGB")
    result = {k:cottage.crop((x,y,x+w,y+h)) for k,(x,y,w,h) in layout["charts"].items()}
    # These are the individual building materials in the store baker.
    for key, index in [('wash',5),('brickwork',6),('foundation245',7),('oak',8),('shake',9)]:
        x, y = 1024*(index % 4)+4, 1024*(index//4)+4
        result[key] = store.crop((x,y,x+1016,y+1016))
    # Roof/stucco detail in the 156 wall bake also gives a second mineral grain.
    elevations = Image.open(ART / "helbenar/house156-elevations.png").convert("RGB")
    result["fine-wash"] = elevations.crop((69,1072,373,1343))
    return result


# Interior faces measured on the shop's 1016px sheets. Sampling inside each
# unit retains mineral fractures, wood fibres and lichen without painting
# one brick's outline onto the middle of a much larger block.
STONE_FACES = [(31,6,99,44),(114,7,181,43),(201,6,267,43),(290,7,349,42),
               (363,7,433,44),(65,56,138,94),(153,55,216,94),(239,55,324,94)]
CLAY_FACES = [(44,5,116,29),(137,5,206,29),(222,4,284,28),(302,4,368,30),
              (92,45,165,68),(183,45,246,67),(263,44,327,68),(352,44,406,67)]


def face_samples(texture, rects, extent, ids, u, v, rng):
    indices = rng.integers(len(rects),size=ids.max()+1)[ids]
    rect = np.asarray(rects)[indices]/extent
    flip = rng.random(ids.max()+1)[ids] > .5
    a = np.where(flip,1-u,u)
    return sample(texture,rect[...,0]+(rect[...,2]-rect[...,0])*np.clip(a,0,1),
                  rect[...,1]+(rect[...,3]-rect[...,1])*np.clip(v,0,1))


def plaster(src, key, target, seed):
    rng = np.random.default_rng(seed)
    broad, flecks, chalk = (noise(rng, size) for size in (90, 19, 3))
    donor = sample(src[key], U+.04*broad, V+.035*flecks)
    mineral = sample(src["fine-wash"], 3*U+.21, 3*V+.34)
    # Grazing light picks up trowel marks but erosion stays below joint contrast.
    result = tone(.78*donor + .22*mineral, target, .80)
    chips = np.clip(-1.38*flecks-broad-1.6, 0, 1)
    return bitmap(result + (2.9*broad+1.6*chalk-6*chips)[..., None])


def course_ids(rng, cols, rows, ragged, stagger):
    """Hand-set rectangular courses. Joint lines may wander but the bond closes."""
    vx = (X + ragged*noise(rng, 35) + .43*ragged*noise(rng, 7)) % SIZE
    vy = (Y + ragged*noise(rng, 58) + .30*ragged*noise(rng, 5)) % SIZE
    h = rng.uniform(.86, 1.14, rows)
    cuts = np.r_[0,np.cumsum(h) / h.sum() * SIZE]
    rr = np.clip(np.searchsorted(cuts, vy, side='right')-1, 0, rows-1)
    ids = np.empty_like(X)
    xfrac, yfrac = np.empty_like(U), (vy-cuts[rr])/(cuts[rr+1]-cuts[rr])
    for row in range(rows):
        mask = rr==row
        lengths = rng.uniform(1-stagger, 1+stagger, cols)
        ends = np.r_[0,np.cumsum(lengths)/lengths.sum()*SIZE]
        along = (vx[mask] + (row % 2)*SIZE/(cols*2) + rng.uniform(-5,5)) % SIZE
        col = np.clip(np.searchsorted(ends, along, side='right')-1, 0, cols-1)
        ids[mask] = row*cols+col
        xfrac[mask] = (along-ends[col])/(ends[col+1]-ends[col])
    return ids, xfrac, yfrac


def rubble_ids(rng):
    # Squat fieldstones bed horizontally; split and rotated joints interrupt courses.
    cols, rows = 7, 11
    deform_x = noise(rng,35)*.062 + noise(rng,7)*.02
    deform_y = noise(rng,48)*.075 + noise(rng,8)*.023
    xx, yy = (U*cols + deform_x) % cols, (V*rows + deform_y) % rows
    cx, cy = rng.uniform(.08,.92,(rows,cols)), rng.uniform(.15,.85,(rows,cols))
    col, row = xx.astype(int), yy.astype(int)
    best, ids = np.full_like(U, 100.), np.zeros_like(X)
    local_x, local_y = np.zeros_like(U), np.zeros_like(V)
    for dz in (-1,0,1):
        for dx in (-1,0,1):
            rx, ry = (col+dx) % cols, (row+dz) % rows
            ax, ay = xx-col-dx-cx[ry,rx], yy-row-dz-cy[ry,rx]
            dist = ax*ax + ay*ay + .2*np.abs(ay)
            closer = dist < best
            ids[closer], best[closer] = (ry*cols+rx)[closer], dist[closer]
            local_x[closer], local_y[closer] = ax[closer], ay[closer]
    # Keep the texture on the intact face in undistorted world coordinates;
    # only the line of contact between fitted fieldstones meanders.
    return ids, .5+.52*(local_x-deform_x), .5+.53*(local_y-deform_y)


def stonework(src, seed, base, joint, cols, rows, *, rubble=False, lichens=0, roughness=1.0):
    rng = np.random.default_rng(seed)
    if rubble:
        ids, u, v = rubble_ids(rng)
    else:
        ids, u, v = course_ids(rng, cols, rows, 1.2*roughness, .24 if rows < 14 else .10)
    count = ids.max()+1
    # Distance to a mortar bed is built from wrapped neighbours so relief also
    # continues across a repeated UV border at grazing angles and distant mips.
    joint_line = (ids != np.roll(ids,1,1)) | (ids != np.roll(ids,1,0))
    grown = joint_line.copy()
    distance = np.zeros_like(U)
    for _ in range(8):
        distance += ~grown
        grown = grown | np.roll(grown,1,0) | np.roll(grown,-1,0) | np.roll(grown,1,1) | np.roll(grown,-1,1)
    coarse, fine, grit = noise(rng,53), noise(rng,9), noise(rng,2)
    height = np.clip((distance - (.40 if rows<14 else .10) - .38*fine) / (3.4 if roughness>1 else 2.5), 0, 1)
    relief = height*height*(3-2*height)
    shading = (np.roll(relief,-1,0)-np.roll(relief,1,0))*16 + (np.roll(relief,-1,1)-np.roll(relief,1,1))*8
    fired = seed in (26,97)
    donor = 'brickwork' if fired else 'foundation245'
    detail = face_samples(src[donor], CLAY_FACES if fired else STONE_FACES, 508, ids,u,v,rng)
    mineral = tone(detail,base,1.08 if not fired else .92, .57)
    shades = rng.normal(0,6.0,(count,1)) + rng.normal(0,2.4,(count,1))*[1,.16,-.74]
    faces = mineral + shades[ids] + (2.1*coarse+1.8*fine+1.0*grit)[...,None]
    mortar = np.array(joint) + (4*fine+2.1*grit)[..., None]
    rgb = mortar*(1-relief[...,None]) + faces*relief[...,None] + shading[...,None]
    bloom = lichens*np.clip(.7*fine+.66*coarse+.22*grit-1.0, 0, .90)
    rgb += bloom[...,None]*np.array([-18,-5,-29])
    return bitmap(rgb)


def quoin_strip(src, seed, clay, target, mortar):
    """Five courses of dressed corner stones; UV origins coincide on both returns."""
    rng = np.random.default_rng(seed)
    undulation = .008*noise(rng, 58) + .002*noise(rng, 13)
    y = (V*5+undulation) % 5
    row = y.astype(int)
    v = y-row
    donor = src['brickwork' if clay else 'foundation245']
    rects = CLAY_FACES if clay else STONE_FACES
    detail = face_samples(donor, rects, 508, row, .06+.88*U, v, rng)
    stone = tone(detail, target, .81, .64) + rng.normal(0, 4, (5,1))[row]
    distance = np.minimum(v,1-v)
    relief = np.clip((distance-.018)/.048, 0, 1)
    face = relief*relief*(3-2*relief)
    grain = noise(rng,3) + .7*noise(rng,13)
    bed = np.array(mortar) + 2.8*grain[...,None]
    light = 12*np.exp(-((v-.061)/.026)**2) - 13*np.exp(-((v-.953)/.026)**2)
    return bitmap(bed*(1-face[...,None]) + stone*face[...,None] + light[...,None])


def terrace_flags(src):
    """Split paving slabs laid flush over a sealed, dust-filled joint."""
    rng = np.random.default_rng(815)
    ids, u, v = course_ids(rng, 4, 4, .45, .34)
    grain = face_samples(src['foundation245'], STONE_FACES, 508, ids, u, v, rng)
    mineral = tone(grain, [154,145,124], .47, .44)
    coarse, fine, grit = noise(rng, 47), noise(rng, 10), noise(rng, 2)
    slab = mineral + rng.normal(0, 5, (ids.max()+1,1))[ids]
    slab += (1.7*coarse+.85*fine+1.5*grit)[...,None]
    # A few broken tips expose the same lime bedding as the sealed joints.
    du, dv = np.minimum(u,1-u)*SIZE/4, np.minimum(v,1-v)*SIZE/4
    chip = rng.uniform(0,3.8,ids.max()+1)[ids]
    distance = np.minimum(np.minimum(du,dv), (du+dv-chip)*.71)
    rise = np.clip((distance-.58-.12*fine)/1.30, 0, 1)
    relief = rise*rise*(3-2*rise)
    bed = np.array([119,111,93]) + (2.1*fine+2.6*grit)[...,None]
    dust = np.exp(-distance.clip(0)/4.3)*(2+.9*grit)
    bevel = (np.roll(relief,-1,0)-np.roll(relief,1,0))*6
    return bitmap(bed*(1-relief[...,None]) + slab*relief[...,None] + (dust+bevel)[...,None])


def shake(src, aged):
    rng = np.random.default_rng(128 if aged else 11)
    # Each strip starts and ends at an actual split in 245's cedar sheet.
    # Retain the chipped butts, knots and splits of whole shingles, including
    # their shadows. Six courses span 2.4 m of roof at the game's UV scale.
    strips = np.array([(104,223,742,283),(196,283,861,343),(115,343,829,405),
                       (66,405,711,466),(182,466,869,527),(135,527,835,588)]) / 1024
    row = np.floor(V*6).astype(int)
    ordered = strips[rng.permutation(len(strips))]
    rect = ordered[row]
    along = (U+rng.uniform(0,1,6)[row]) % 1
    along = np.where(row % 2, along, 1-along)
    down = (V*6) % 1
    wood = sample(src['shake'], rect[...,0]+along*(rect[...,2]-rect[...,0]),
                  rect[...,1]+down*(rect[...,3]-rect[...,1]))
    if aged:
        # Washed silver in the exposed fibres with warm cedar in the clefts.
        luma = luminance(wood)
        colour = tone(wood,[113,105,90],1.10,.28)
        silver = np.clip((luma-74)/85,0,1) * (.74+.12*noise(rng,41))
        colour += silver[...,None]*np.array([3,8,14])
    else:
        colour = tone(wood,[125,83,48],1.09,.91)
    # Give individual shakes different exposure. Locate the splits in the
    # donor across the middle of each course so the tint ends at a real joint.
    grain = luminance(colours(src['shake']))
    height, width = grain.shape
    for i, (x0,y0,x1,y1) in enumerate(ordered):
        x0,x1 = round(x0*width),round(x1*width)
        middle = grain[round((y0*.7+y1*.3)*height):round((y0*.3+y1*.7)*height),x0:x1]
        profile = np.convolve(middle.mean(axis=0), np.ones(3)/3, mode='valid')
        gap = max(20, len(profile)//15)
        splits = [0,len(profile)]
        darkest = np.percentile(profile,28)
        for column in np.argsort(profile):
            if profile[column] > darkest:
                break
            if min(abs(column-s) for s in splits) > gap:
                splits.append(column)
        spans = np.sort(splits)/len(profile)
        tile = np.searchsorted(spans[1:-1], along[row==i])
        tint = rng.uniform(-12,12,len(spans)-1)
        colour[row==i] += tint[tile,None]*[1,.89,.73]
    return bitmap(colour)


def thatch(src, reed):
    rng = np.random.default_rng(311 if reed else 80)
    # Use one tuft layer from the 205 chart per physical course. Doubling V
    # here used to turn cut straw tips into rows of thin horizontal dashes.
    row = np.floor(V*4).astype(int)
    down = (V*4) % 1
    shift = rng.uniform(0,1,4)[row]
    wave = .016*np.sin(TAU*(U*3+shift)) + .009*np.sin(TAU*(U*7-shift))
    along = U + shift + (.017 if reed else .026)*np.sin(TAU*(U*2+V))
    layer = rng.permutation(4)[row]
    # Keep a ragged tip in the lowest part of each layer and sheltered straw
    # at its head. Stalks follow gravity over the whole exposed length.
    donor = sample(src['thatch'], along, (layer+.09+.90*down+wave)/4)
    tips = noise(rng,17)*.025 + wave
    shelter = np.exp(-down/.12)
    fringe = np.exp(-((down-.82-tips)/.09)**2)
    straw = tone(donor, [143,124,83] if reed else [159,124,76],1.17,.77)
    stalk = np.cos(TAU*(along*(133 if reed else 105) + .11*np.sin(TAU*(V*2+U))))
    shading = -13*shelter + 4*fringe + 2.2*stalk + 2.0*noise(rng,54)
    return bitmap(straw + shading[...,None])


def roof_tile(src, slate):
    rng = np.random.default_rng(402 if slate else 438)
    # Slate is laid in broken bond. A pantile's rolled side laps over
    # its neighbour and its water channel lines up in successive courses.
    rows, cols = 7, 8 if slate else 10
    row_pos = (V*rows + .008*noise(rng,25)) % rows
    row = row_pos.astype(int)
    x = (U*cols + (row%2)*.5*(1 if slate else 0) + .018*noise(rng,43)) % cols
    col = x.astype(int)
    ids, a, b = row*cols+col, x-col, row_pos-row
    count = ids.max()+1
    grain = face_samples(src['foundation245'] if slate else src['brickwork'],
                         STONE_FACES if slate else CLAY_FACES,508,ids,a,b,rng)
    if slate:
        rgb = tone(grain,[88,98,105],.49,.18)
        chip = rng.uniform(.018,.083,count)[ids]
        side = np.minimum(a,1-a)
        corner = np.clip((chip-side-(1-b))/.021,0,1)
        # On the broken tail the dark bedding is exposed. The edge above it
        # catches light; the cleaved face has just a few broad mineral bands.
        light = -30*np.exp(-b/.084) - 22*np.exp(-side/.022) - 39*corner
        light += 13*np.exp(-((1-b-np.maximum(chip-side,0)-.025)/.023)**2)
        light += 2.3*np.sin(TAU*(b*3.1-a*.57+.12*noise(rng,31)))
    else:
        rgb = tone(grain,[152,90,56],.65,.72)
        roll = np.exp(-((a-.23)/.17)**2)
        channel = np.exp(-((a-.69)/.24)**2)
        tail = .92-.075*roll
        light = 26*roll - 16*channel - 15*np.exp(-((a-.43)/.062)**2)
        light += 10*np.exp(-((b-tail)/.031)**2) - 23*np.exp(-((b-tail-.062)/.047)**2)
        light -= 18*np.exp(-b/.095)
    return bitmap(rgb + (rng.normal(0,7.5,count)[ids]+light)[...,None])


def bound_ridge(src):
    # The cottage's bent straw ends lie across the ridge. A thin paired
    # split-willow lashing crosses them at intervals along its length.
    fibre = tone(sample(src['ridge'], U, V), [149,118,74],.95,.77)
    binding = (U*4+.11*np.sin(TAU*(V-.25))) % 1
    distance = np.minimum(binding,1-binding)
    twine = np.exp(-(distance/.025)**4)
    shadow = np.exp(-((distance-.021)/.015)**2)
    return bitmap(fibre*(1-.46*twine[...,None]) + (4*np.cos(TAU*(V*19+U))*twine-10*shadow)[...,None]).resize((512,96),LANCZOS)


def ridge_cap(src, material):
    """One ridge unit along U. The roof mesh supplies its cross section along V."""
    rng = np.random.default_rng({'clay':417,'slate':229,'wood':166}[material])
    grain = noise(rng, 9)
    if material == 'wood':
        body = tone(sample(src['oak'],U,.54+.068*V),[108,83,60],.90,.60)
        edge = (U-.013*V) % 1
        shade = 3.3*grain - 28*np.exp(-edge/.022) + 10*np.exp(-((edge-.970)/.015)**2)
    else:
        clay = material == 'clay'
        donor = src['brickwork' if clay else 'foundation245']
        box = CLAY_FACES[3] if clay else STONE_FACES[5]
        left, top, right, bottom = np.array(box)/508
        grain_face = sample(donor,left+(right-left)*U,top+(bottom-top)*V)
        body = tone(grain_face,[153,91,56] if clay else [83,92,101],.55,.50 if clay else .21)
        edge = (U + (.032 if clay else .015)*np.cos(TAU*V) + .002*grain) % 1
        shade = -27*np.exp(-edge/.033) + 14*np.exp(-((edge-.90)/.039)**2)
        shade += (1.7 if clay else 2.3)*grain
    return bitmap(body+shade[...,None]).resize((224,128),LANCZOS)


def glazing(style):
    # Integer lattice periods let the builder lay one size of glass across
    # a cellar light, timber casement or an entire shopfront.
    seed, nx, ny = [(405,4,3),(455,3,3),(486,4,3)][style]
    rng = np.random.default_rng(seed)
    s, t = U+.003*noise(rng,63), V+.003*noise(rng,71)
    a, b = (s*nx+.5,t*ny+.5) if style==2 else (s*nx+t*ny,s*nx-t*ny)
    d1, d2 = np.minimum(a % 1,1-a % 1), np.minimum(b % 1,1-b % 1)
    edge = np.minimum(d1,d2)
    lead = np.clip((edge-.029)*90,0,1)
    window = 3.2*noise(rng,21) + 1.4*noise(rng,4)
    col,row = np.floor(a)+.5,np.floor(b)+.5
    if style == 2:
        pane_x,pane_y = col/nx,row/ny
    else:
        pane_x,pane_y = (col+row)/(2*nx),(col-row)/(2*ny)
    pane_tint = np.sin(TAU*(pane_x*3+pane_y*2+.17))
    value = 5.2*noise(rng,54)+2*noise(rng,8)+window+6*pane_tint
    # Straw-coloured crown glass picks up the shop's amber windows by day.
    # Both the muted blue-green quarries and smoke-blue casements stay cool.
    base = [[128,102,64],[65,96,95],[71,90,103]][style]
    rgb = np.array(base)+value[..., None]
    edge_highlight = np.clip(1-np.abs(edge-.019)/.01,0,1)
    metal = np.array([53,51,46]) + (5*noise(rng,5)+18*edge_highlight)[...,None]
    rgb = metal*(1-lead[...,None])+rgb*lead[...,None]
    emission = np.clip((164 + 1.7*value)*lead, 0, 249)
    return bitmap(rgb), bitmap(emission)


def doors(src):
    # The first leaf keeps the cottage's complete original ironwork. The
    # other two use its cleaned boards and new, independently laid fittings.
    first = bitmap(tone(colours(src['door']),[119,82,50],.93))
    output = [first]
    size = 256,448
    yy, xx = np.indices(size[::-1])
    u,v = (xx+.5)/size[0], (yy+.5)/size[1]
    for style in (1,2):
        rng = np.random.default_rng(542+style)
        cuts = np.array([0,.18,.32,.49,.665,.84,1]) if style==1 else np.array([0,.22,.46,.70,1])
        ids = np.clip(np.searchsorted(cuts,u)-1,0,len(cuts)-2)
        a = (u-cuts[ids])/(cuts[ids+1]-cuts[ids])
        board_y = rng.choice([.08,.14,.215,.38,.52,.67,.835],len(cuts))
        grain = sample(src['oak'], v*.84+rng.random(len(cuts))[ids]*.15, a*.030+board_y[ids])
        leaf = tone(grain,[122,91,59] if style==1 else [102,73,53], .96)
        leaf += (rng.normal(0,7,len(cuts))[ids]-27*np.exp(-a*30)+8*np.exp(-((a-.10)/.05)**2))[...,None]
        im=bitmap(leaf)
        draw=ImageDraw.Draw(im)
        if style==1:
            for yy0 in (87,342):
                band=bitmap(tone(sample(src['wood'],u[:26],v[:26]*12),[96,72,48],1.05))
                im.paste(band,(0,yy0))
                draw.line((0,yy0+26,255,yy0+26),fill=(59,44,33),width=2)
                for x in (13,44,78,120,165,208,240):
                    draw.ellipse((x-2,yy0+11,x+2,yy0+16),fill=(56,51,43))
                    draw.line((x-1,yy0+11,x+1,yy0+11),fill=(153,132,97))
        else:
            for y0 in (68,334):
                path=[(0,y0),(94,y0-1),(148,y0-8),(182,y0-1),(209,y0+5),(182,y0+12),(148,y0+20),(94,y0+12),(0,y0+13)]
                draw.polygon(path,fill=(61,57,51),outline=(43,42,38))
                draw.line(path[:5],fill=(139,122,100),width=2)
                for x in (13,48,88,132,170):
                    draw.ellipse((x-3,y0+2,x+3,y0+8),fill=(59,56,48),outline=(114,105,90))
        rx,ry=(219,246) if style==1 else (217,229)
        draw.polygon([(rx-10,ry-14),(rx,ry-20),(rx+11,ry-14),(rx+10,ry+8),(rx-9,ry+8)],fill=(65,61,51),outline=(40,39,35))
        draw.ellipse((rx-9,ry-1,rx+9,ry+27),outline=(40,37,32),width=5)
        draw.arc((rx-9,ry-2,rx+9,ry+26),128,318,fill=(170,151,117),width=2)
        output.append(im)
    return output


def fence_materials(src):
    """Split oak along the grain (2.4 by 0.90 m) and squared end grain (0.40 m)."""
    rng = np.random.default_rng(12845)
    oak = src['oak']
    stripe = V*4 + .045*np.sin(TAU*U) + .032*np.sin(TAU*(2*U+V))
    wood = np.zeros(U.shape + (3,))
    # From the interiors of the store's timbers. Crossfade adjacent pieces
    # across their fibres; the fence geometry supplies the actual board edges.
    for i, (centre, offset) in enumerate([(126,.21),(316,.76),(677,.45),(954,.08)]):
        across = (stripe-i+2) % 4 - 2
        w = np.clip((.65-np.abs(across))/.30,0,1)
        weight = w*w*(3-2*w)
        along = (U*(1 if i%2 else -1)+offset) % 1
        u = .09 + .80*along
        v = (centre + 52*np.clip(across,-.65,.65))/oak.height
        face = sample(oak,u,v)
        # Lap the two cut ends of the sampled run at its wrap.
        blend = np.clip((along-.88)/.12,0,1)
        blend = (blend*blend*(3-2*blend))[...,None]
        start = sample(oak,u-.80,v)
        wood += (face*(1-blend)+start*blend)*weight[...,None]
    wood = tone(wood,[119,97,72],1.04,.52)
    # Exposure bleaches raised fibres and leaves the split heartwood warm.
    exposure = np.clip(.46+.21*noise(rng,80)+.12*noise(rng,29),0,1)
    raised = np.clip((luminance(wood)-71)/72,0,1)
    wood += (raised*exposure)[...,None]*[1,8,14]
    # Short, tapered seasoning checks visible on a close post or rail.
    for _ in range(16):
        x, y = rng.random(2)
        half = rng.uniform(.033,.115)
        along = ((U-x+.5) % 1 - .5)/half
        body = np.maximum(0,1-along*along)
        bend = (.003*np.sin(along*4) + .005*along)*body
        dist = (V-y-bend+.5) % 1-.5
        width = .00055+.0021*body
        wood += (body*(6*np.exp(-((dist-width*1.6)/width)**2)
                       -29*np.exp(-(dist/width)**2)))[...,None]

    # The cottage's small end-grain chart supplies the colour of the cut.
    # Resolve its finer latewood bands separately, with unequal year widths
    # and two seasoning checks that taper to zero inside the timber.
    wave = .009*noise(rng,69)
    end = sample(src['endgrain'], .12+.72*U+wave, .15+.74*V-.7*wave)
    end = tone(end,[128,106,79],.46,.56)
    dx,dy = U-.54, V-.48
    r = np.hypot(dx+wave*.65,dy*(1.09-.12*dx))
    phase = r*34+.50*np.sin(TAU*(r*4.4+.12))+.17*np.sin(TAU*(dx*2.2+dy*.9))+wave*10
    latewood = ((phase+.5) % 1)-.5
    shade = -22*np.exp(-(latewood/.14)**2) + 7*np.exp(-((latewood-.22)/.23)**2)
    for angle,stop in [(-2.10,.17),(.69,.31)]:
        along = dx*np.cos(angle)+dy*np.sin(angle)
        across = dy*np.cos(angle)-dx*np.sin(angle)+.40*wave
        width = np.clip((along-stop)*.018,0,.0055)
        shade -= 43*(width>.0002)*np.exp(-(across/(width+.0001))**2)
    end += (shade + 2.8*noise(rng,5))[...,None]
    return {
        'fence-oak':bitmap(wood).resize((512,192),LANCZOS),
        'fence-endgrain':bitmap(end).resize((128,128),LANCZOS),
    }


def bake(destination, fences_only=False):
    destination.mkdir(parents=True, exist_ok=True)
    src = sources()
    tiles=fence_materials(src)
    if fences_only:
        write_tiles(destination, tiles)
        return
    for name,key,target,seed in [
        ('limewash','wash',[207,166,120],6),('chalkwash','plaster',[202,188,153],17),
        ('earth-render','plaster',[174,132,92],38),('wattle-render','fine-wash',[192,169,128],75),
    ]:
        tiles[name]=plaster(src,key,target,seed)
    recipes=[
        ('fieldstone',11,[137,128,110],[112,99,81],7,11,True,.45,1.3),
        ('sandstone-ashlar',19,[183,154,118],[120,109,91],5,8,False,0,.7),
        ('kiln-brick',26,[154,94,67],[115,99,80],11,18,False,0,.75),
        ('moss-plinth',43,[123,113,91],[79,75,60],6,9,False,.98,1.5),
        ('split-slate-plinth',54,[111,110,101],[89,84,72],5,15,False,.42,1.6),
        ('dressed-plinth',67,[149,132,107],[104,94,79],5,8,False,.16,.9),
        ('basalt-courses',91,[99,98,94],[89,85,73],6,9,False,.39,1.5),
        ('lichen-ashlar',18,[133,134,112],[94,93,76],6,8,False,.95,1.2),
        ('ochre-brick',97,[175,133,86],[118,103,82],9,14,False,.11,.85),
    ]
    for name,seed,base,joint,cols,rows,rough,moss,ragged in recipes:
        tiles[name]=stonework(src,seed,base,joint,cols,rows,rubble=rough,lichens=moss,roughness=ragged)
    for name,seed,clay,base,mortar in [
        ('red-quoins',244,True,[157,96,66],[118,103,84]),
        ('grey-quoins',239,False,[135,128,112],[102,96,82]),
        ('ochre-quoins',248,False,[168,139,103],[116,102,83]),
    ]:
        tiles[name]=quoin_strip(src,seed,clay,base,mortar)
    tiles['terrace-flags']=terrace_flags(src)
    tiles.update({'cedar-shakes':shake(src,False), 'silver-shakes':shake(src,True),
                  'marsh-reed':thatch(src,True), 'wheat-straw':thatch(src,False),
                  'fired-pantiles':roof_tile(src,False), 'slate-roof':roof_tile(src,True),
                  'bound-thatch-ridge':bound_ridge(src), 'cut-thatch-eave':src['thatchEdge'].resize((320,64),LANCZOS),
                  'pantile-ridge':ridge_cap(src,'clay'), 'slate-ridge':ridge_cap(src,'slate'),
                  'shake-ridge':ridge_cap(src,'wood')})
    rng=np.random.default_rng(130)
    for name,donor,s,t,target in [
        ('oak-beam','oak',U,V*.20,[113,78,48]),('weathered-beam','wood',U,V,[118,101,77]),
        ('elm-boards','boards',U,V,[123,92,60]),('brick-face','brick',U,V,[159,94,64]),
        ('stone-face','sill',U,V,[127,120,107]),('sandstone-face','brick2',U,V,[161,138,108]),
        ('sill','sill',U,V,[143,134,114]),('iron','iron',U,V,[69,65,57]),
    ]:
        if name in ('stone-face','sandstone-face','brick-face','sill'):
            box = CLAY_FACES[4] if name=='brick-face' else STONE_FACES[3 if name=='sandstone-face' else 6]
            sx,sy,ex,ey = np.asarray(box) / 508
            data = sample(src['brickwork' if name=='brick-face' else 'foundation245'],sx+(ex-sx)*s,sy+(ey-sy)*t)
        elif name == 'weathered-beam':
            data = sample(src['oak'],U,.58+V*.067)
        else:
            data = sample(src[donor],s,t)
        tile = tone(data,target,.87,.72)+(noise(rng,2)*1.5)[...,None]
        tiles[name]=bitmap(tile).resize((384, 160 if 'beam' in name else 384),LANCZOS)
    for name,im in zip(('strap-door','ledged-door','arched-strap-door'),doors(src)):
        tiles[name]=im
    for i,name in enumerate(('diamond-glass','quarry-glass','casement-glass')):
        tiles[name],glow=glazing(i)
        glow.resize((256,256),Image.Resampling.BOX).save(destination / (name+'-glow.png'),optimize=True)
    write_tiles(destination, tiles)


def write_tiles(destination, tiles):
    for name,art in tiles.items():
        if 'door' not in name and 'glass' not in name:
            rgb=colours(art)
            for axis in (0,1):
                rim=np.swapaxes(rgb,axis,0)
                correction=(rim[-1]-rim[0])*.5
                for i in range(5):
                    change=correction*(1-i/5)**2
                    rim[i]+=change
                    rim[-1-i]-=change
            art=bitmap(rgb)
        # Iron has shallow tonal gradients; lossy blocks can exceed their
        # contrast along otherwise continuous repeat boundaries.
        art.save(destination / (name+'.webp'),quality=92,method=6,lossless=name=='iron')


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination',nargs='?',type=Path,default=ART/'stonefalls')
    parser.add_argument('--fences',action='store_true',help='write only the two local fence materials')
    args=parser.parse_args()
    bake(args.destination,args.fences)
