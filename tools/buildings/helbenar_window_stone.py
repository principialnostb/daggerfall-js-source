"""Dress the individual arch bricks with the grain of the archived terracotta."""

import numpy as np
from PIL import Image


BRICK_BOX = (8, 504, 1016, 860)
CELL_WIDTH, CELL_HEIGHT = 252, 178


def brick_cell(key):
    return BRICK_BOX[0] + key % 4 * CELL_WIDTH, BRICK_BOX[1] + key // 4 * CELL_HEIGHT


def _seam(cost):
    """Minimum squared-colour seam running from the top to the bottom."""
    sums = cost[0].copy()
    offsets = []
    for row in cost[1:]:
        padded = np.pad(sums, 1, constant_values=np.inf)
        choices = np.stack((padded[:-2], padded[1:-1], padded[2:]))
        parent = choices.argmin(axis=0)
        offsets.append(parent - 1)
        sums = row + choices.min(axis=0)
    path = [sums.argmin()]
    for parents in reversed(offsets):
        path.append(path[-1] + parents[path[-1]])
    return np.array(path[::-1])


def _samples(brick):
    # The normalized row coordinates are the mortar lines in the archived
    # running bond. Stay inside a stone, excluding vertical joints and chips
    # which are so large they would read as a second course of masonry.
    im = np.asarray(brick.convert("RGB"), dtype=np.float32)
    rows = (8,79,155,229,307,376,454,521,591,667,741,813,888,961,1032)
    height, width = 46, 88
    samples = []
    for top, bottom in zip(rows, rows[1:]):
        y = round((top+bottom)*.5*im.shape[0]/1024 - height/2)
        for x in range(8, im.shape[1]-width-8, 13):
            patch = im[y:y+height,x:x+width]
            r,g,b = patch.transpose(2,0,1)
            mortar = .7*g + .3*b - .28*r
            if (mortar.mean(axis=0).max() < 33 and
                    r.mean(axis=0).min() > 125 and r.mean(axis=1).min() > 142):
                samples.append(patch)
    if not samples:
        raise ValueError("No solid terracotta in the store's archive brick texture")
    return np.stack(samples)


def paint_window_bricks(sheet, brick):
    samples = _samples(brick)
    rng = np.random.default_rng(245350)
    # Each block uses one of the oxidised red and ochre tones seen in the
    # original arch. Preserve the archive's rock chips at their native scale.
    tones = [(165,95,60), (180,114,72), (156,89,58), (183,122,82),
             (169,104,67), (175,106,65), (172,109,74), (166,98,63)]
    baseline = np.median(samples, axis=(1,2), keepdims=True)
    grain = (samples-baseline)*[.84,.85,.85]
    ph,pw = samples.shape[1:3]
    overlap = 12
    for key,tone in enumerate(tones):
        tile = np.zeros((CELL_HEIGHT,CELL_WIDTH,3), dtype=np.float32)
        for y in range(0, CELL_HEIGHT, ph-overlap):
            for x in range(0, CELL_WIDTH, pw-overlap):
                h,w = min(ph,CELL_HEIGHT-y), min(pw,CELL_WIDTH-x)
                old = tile[y:y+h, x:x+w]
                options = grain[rng.choice(len(samples),24),:h,:w] + tone
                error = np.square(options-old).mean(axis=3)
                cost = np.zeros(len(options))
                if x:
                    cost += error[:,:,:overlap].mean(axis=(1,2))
                if y:
                    cost += error[:,:overlap,:].mean(axis=(1,2))
                choice = rng.choice(np.argsort(cost)[:3])
                use = np.ones((h,w),bool)
                if x:
                    use &= np.arange(w)[None,:] >= _seam(error[choice,:,:overlap])[:,None]
                if y:
                    use &= np.arange(h)[:,None] >= _seam(error[choice,:overlap,:].T)[None,:]
                old[use] = options[choice][use]
        # The shallow recess between blocks reads a two-centimetre strip of
        # darker mortar from the margin of the same material cell.
        tile[:8] = tile[:8]*.46 + [12,13,13]
        sheet.paste(Image.fromarray(np.uint8(np.clip(tile,0,255))), brick_cell(key))

