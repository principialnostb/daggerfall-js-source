"""Bake the store glazing and the four faces of its entrance lantern."""

import numpy as np
from PIL import Image

from helbenar_surfaces import ATLAS_SIZE, GUTTER, MAPS, SLOT
from helbenar_window_art import PANE_BOXES, pane_art


def _lantern_mask(elevation):
    source = np.asarray(elevation.convert("RGB"), dtype=np.float32)
    if source.shape != (1024, 1024, 3):
        raise ValueError("Expected a 1024px front elevation for the store lantern")
    r, g, _ = source.transpose(2, 0, 1)
    y, x = np.ogrid[:source.shape[0], :source.shape[1]]
    lantern = (y >= 765) & (y <= 791) & (np.abs(x - 611) < 11.6 - (y - 765) * .10)
    glass = np.clip((r - 143) / 86, 0, 1) * np.clip((g - 99) / 82, 0, 1)
    return Image.fromarray(np.uint8(source * (glass * lantern)[:, :, None]))


def bake_glass(refs, output):
    """Emit only where an actual glazed surface samples the opaque atlas."""
    width, height = (int(value) for value in ATLAS_SIZE)
    mask = Image.new("RGB", (width // 2, height // 2))
    with Image.open(refs / "front.png") as front:
        glazing = Image.new("RGB", (1024, 1024))
        for variant, box in enumerate(PANE_BOXES):
            glazing.paste(pane_art(front,variant)[1], box[:2])
        lamps = _lantern_mask(front)

    columns = width // SLOT
    size = (SLOT - 2 * GUTTER) // 2
    for name, sheet in (("frontArt", lamps), ("backArt", glazing)):
        idx = MAPS.index(name)
        mask.paste(sheet.resize((size, size), Image.Resampling.BOX),
                   ((idx % columns * SLOT + GUTTER) // 2,
                    (idx // columns * SLOT + GUTTER) // 2))
    mask.save(output / "store245-glow.png", optimize=True)
