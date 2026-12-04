"""Lead and amber glass for the store windows, sampled at close-up resolution."""

import numpy as np
from PIL import Image


# Unused area of the back detail sheet. UVs refer to pixel edges of the
# full slot, like the photographed door and its hardware on frontArt.
PANE_BOX = (536, 8, 1016, 488)
PANE_BOXES = (PANE_BOX, (8, 8, 488, 488))
SILL_BOX = (24, 876, 440, 990)
_MARGIN = 8
_SIZE = PANE_BOX[2] - PANE_BOX[0]
_FACE = _SIZE - 2 * _MARGIN


def pane_uv(u, v, variant=0):
    left, top, _, _ = PANE_BOXES[variant]
    return left + _MARGIN + _FACE * u, top + _MARGIN + _FACE * v


def sill_art(stone):
    """Dry cut stone, prepared from uninterrupted faces of two archive blocks."""
    w, h = SILL_BOX[2] - SILL_BOX[0], SILL_BOX[3] - SILL_BOX[1]
    blocks = []
    for left, top, right, bottom in [(475, 116, 662, 181), (351, 318, 484, 385)]:
        # Coordinates refer to the normalised 1024 px archive sheet. Crop
        # from its native resolution, excluding the mossy bed and old joints.
        box = (round(left*stone.width/1024), round(top*stone.height/1024),
               round(right*stone.width/1024), round(bottom*stone.height/1024))
        patch = stone.crop(box).resize((round(h*(right-left)/(bottom-top)), h), Image.Resampling.LANCZOS)
        luminosity = np.asarray(patch.convert("L"), dtype=float)
        blocks.append(luminosity - np.median(luminosity))
    west, east = blocks
    overlap = west.shape[1] + east.shape[1] - w
    ramp = np.linspace(0, 1, overlap)
    mixed = west[:, -overlap:]*(1-ramp) + east[:, :overlap]*ramp
    grain = np.column_stack((west[:, :-overlap], mixed, east[:, overlap:]))
    rgb = [145, 124, 101] + .92*grain[..., None]
    return Image.fromarray(np.uint8(np.clip(rgb, 0, 255)))


def _grain(rng, size):
    noise = rng.normal(0, .6, (size, size)).astype(np.float32)
    return np.asarray(Image.fromarray(noise).resize((_SIZE, _SIZE), Image.Resampling.BICUBIC))


def pane_art(front_reference, variant=0):
    # Read the colour of the glass itself, avoiding the arch and stone sill.
    sample = np.asarray(front_reference.convert("RGB"), dtype=float)[800:837, 673:737]
    r, g, b = sample.transpose(2, 0, 1)
    amber = sample[(r > 164) & (g > 88) & (g - b > 45)]
    lead = sample[(r < 90) & (g < 61)]
    if not len(amber) or not len(lead):
        raise ValueError("Expected amber panes and dark lead in the traced front window")
    dark, gold, light = np.percentile(amber, [4, 53, 98], axis=0)
    dark *= [.83, .67, .67]
    metal = np.percentile(lead, 42, axis=0)

    y, x = (np.indices((_SIZE, _SIZE)) + .5 - _MARGIN) / _FACE
    rng = np.random.default_rng(8245 + variant)
    ripple, fine = _grain(rng, 24), _grain(rng, 118)
    # Two families of slightly uneven lead cames. The moulding and the
    # central upright/crossbar are real geometry in front of this pane.
    a = 4.85*x + 4.05*y + .21 + .35*variant + .067*_grain(rng, 6)
    b = 4.85*x - 4.05*y + .64 - .18*variant + .067*_grain(rng, 7)
    da = a - np.rint(a)
    db = b - np.rint(b)
    nearest = np.where(np.abs(da) < np.abs(db), da, db)
    distance = np.abs(nearest)
    cell_a = np.floor(a).astype(int)
    cell_b = np.floor(b).astype(int)
    panes = rng.uniform(-.23, .21, (cell_a.max()-cell_a.min()+1, cell_b.max()-cell_b.min()+1))
    waviness = np.sin(45*x + 19*y + 4.5*ripple) * .032
    rolled = np.sqrt(np.clip((np.abs(da)-.070)/.43, 0, 1) *
                     np.clip((np.abs(db)-.070)/.43, 0, 1))
    tone = (.13 + panes[cell_a-cell_a.min(), cell_b-cell_b.min()] +
            .89*rolled**.68 + .18*ripple + .055*fine + waviness)
    tone = np.clip(tone, 0, 1)[..., None]
    # Warm amber towards the junctions, brighter towards the middle of
    # the small irregular pieces. The lead catches a narrow bevel highlight.
    glass = dark + (gold-dark)*np.minimum(2*tone, 1) + (light-gold)*np.maximum(2*tone-1, 0)
    rim = np.exp(-((nearest+.038)/.023)**2)
    solder = np.exp(-(da*da + db*db)/.004)
    iron = metal * (.72 + .13*ripple[..., None] + .05*fine[..., None]) + (rim+.45*solder)[..., None]*[32, 24, 16]
    clear = np.clip((distance-.067)/.022, 0, 1)[..., None]
    colour = iron*(1-clear) + glass*clear
    glow = glass * clear * (.23 + .76*tone)
    return tuple(Image.fromarray(np.uint8(np.clip(m, 0, 255))) for m in (colour, glow))
