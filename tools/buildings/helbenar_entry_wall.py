"""Reconstruct the masonry hidden by the old, oversized door in the elevation."""

import numpy as np
from PIL import Image, ImageFilter


def _border_colour(strip):
    # Average coarse exposure along the edge without swallowing plaster grain.
    rgb = np.uint8(np.median(strip, axis=1, keepdims=True))
    return np.asarray(Image.fromarray(rgb).filter(ImageFilter.GaussianBlur(6)), dtype=float)


def clear_entry_wall(front, rear):
    wall = np.array(front.convert("RGB"), dtype=float)
    back = np.asarray(rear.convert("RGB"), dtype=float)
    left, right, top, stone = 442, 597, 726, 888
    width = right - left
    x = np.arange(width)

    # The uninterrupted strips outside the rear ground-floor windows carry
    # plaster at the same course heights and texel density as the front.
    west = back[top:stone, 221 + np.minimum(x, 83)]
    east = back[top:stone, 717 + np.maximum(x - 70, 0)]
    blend = np.clip((x - 74) / 7, 0, 1)[None, :, None]
    plaster = west * (1 - blend) + east * blend
    original = wall[top:stone]
    l = _border_colour(original[:, left-10:left]) - _border_colour(plaster[:, :10])
    r = _border_colour(original[:, right:right+10]) - _border_colour(plaster[:, -10:])
    across = x[None, :, None] / (width - 1)
    plaster += np.clip(l * (1 - across) + r * across, -26, 26)
    edge = np.clip(np.minimum(x, width - 1 - x) / 4, 0, 1)
    weight = edge[None, :, None] * np.clip(np.arange(stone-top) / 4, 0, 1)[:, None, None]
    wall[top:stone, left:right] += (plaster - wall[top:stone, left:right]) * weight

    # Continue each foundation course from the same front photograph. Choose
    # a contiguous donor whose two side joints best match the visible stones.
    course = wall[stone:964]
    source = course[:, left:right].copy()
    borders = np.r_[0:9, width-9:width]
    shift = min(range(155, 204), key=lambda s:
                np.mean(np.abs(course[:, left+s:right+s][:, borders] - source[:, borders])))
    masonry = course[:, left+shift:right+shift]
    course[:, left:right] = source + (masonry - source) * edge[None, :, None]
    return Image.fromarray(np.uint8(np.clip(wall, 0, 255)))
