"""Prepare repeatable material details and the painted elevations for the store."""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from helbenar_window_stone import paint_window_bricks
from helbenar_window_art import PANE_BOXES, SILL_BOX, pane_art, sill_art
from helbenar_corners import REPEAT_METRES, corner_sheet


MAPS = ("front", "back", "side", "frontArt", "sideArt",
        "plaster", "brick", "stone", "wood", "shingles", "corners", "backArt")
TILES = {"plaster", "brick", "stone", "wood", "shingles"}
SLOT, GUTTER = 1024, 4
ATLAS_SIZE = np.array([4 * SLOT, 3 * SLOT])


def extend_edges(image, side):
    """Pad every exposed silhouette, including the space behind the porch."""
    data = np.asarray(image).copy()
    wide = data.astype(np.int16)
    spread = np.ptp(wide, axis=2)
    studio = (spread < 23) & (wide.min(axis=2) > 148)
    # Only remove studio-coloured pixels reachable from outside the drawing.
    # The same greys are valid highlights in the stone and window surrounds.
    # PIL's floodfill silently returns if its first pixel is read-only.
    # An L image backed by this NumPy array needs a writable copy.
    flood = Image.fromarray(np.pad(np.uint8(~studio) * 255, 1)).copy()
    ImageDraw.floodfill(flood, (0, 0), 127)
    if flood.getpixel((0, 0)) != 127:
        raise ValueError(f"Could not mask the studio background on {side}")
    inside = np.asarray(flood)[1:-1, 1:-1] != 127
    if side == "side":
        # The porch sits in front of this elevation. Its separate sideArt
        # supplies the timber; it must not seed padding for the masonry.
        inside[675:, :182] = False
    rows = np.flatnonzero(inside.any(axis=1))
    for y in rows:
        row = inside[y]
        # The two antialiased edge pixels still carry backdrop colour. Take
        # donors from inside the material and fill internal gaps on both sides.
        stable = np.convolve(row.astype(int), np.ones(5, dtype=int), mode="same") == 5
        valid = np.flatnonzero(stable if stable.any() else row)
        holes = np.flatnonzero(~stable)
        j = np.searchsorted(valid, holes)
        left, right = valid[np.maximum(j-1, 0)], valid[np.minimum(j, len(valid)-1)]
        nearest = np.where(holes-left < right-holes, left, right)
        data[y, holes] = data[y, nearest]
    data[:rows[0]] = data[rows[0]]
    data[rows[-1]+1:] = data[rows[-1]]
    return Image.fromarray(data)


def texture_elevation(image, side, materials):
    data = np.asarray(image, dtype=float)
    y, x = np.indices(data.shape[:2])
    r, g, b = data.transpose(2, 0, 1)
    wall = (y >= 338) & (y < 888)
    plaster = wall & (r > 140) & (g > .60*r) & (b > .38*r) & (g < .86*r)
    edge = (x < np.where(y < 500, 273, np.where(y < 690, 250, 213))) | (
        x > np.where(y < 500, 750, np.where(y < 690, 771, 804)))
    masks = {"plaster": plaster, "brick": wall & edge & (r-g > 32),
             "stone": (y >= 890), "wood": (y < 339) & (r < 155)}
    if side == "side":
        masks["shingles"] = y < 338
        masks.pop("wood")
    elif side == "frontArt":
        masks["shingles"] = (x > 198) & (x < 421) & (y > 697) & (y < 777)
    result = data.copy()
    for name, mask in masks.items():
        size = 365 if name == "shingles" else 321
        sample = materials[name].resize((size, size), Image.Resampling.LANCZOS)
        grain = np.asarray(sample, dtype=float) - np.asarray(sample.filter(ImageFilter.GaussianBlur(2.4)), dtype=float)
        result[mask] += (.44 if name == "plaster" else .28) * grain[(y[mask] + 37) % size, x[mask] % size]
    return extend_edges(Image.fromarray(np.uint8(np.clip(result, 0, 255))), side)


def wall_backing(photo, side, materials, to_world):
    """Make clean receivers for the projected artwork and pad the roof profiles."""
    # The playable long walls use the same maps directly at full resolution.
    # This projected backing follows their world-space scale for the gable
    # infill and keeps all painted objects out of the three base elevations.
    y, x = np.indices((1024, 1024))
    z = x - 182 if side == "side" else np.zeros_like(x)
    xyz = np.column_stack((x.ravel(), y.ravel(), z.ravel()))
    world = to_world(xyz).reshape(1024, 1024, 3)
    across = world[:, :, 2 if side == "side" else 0]
    phase = {"front": .173, "back": .607, "side": .371}[side]
    full = photo.copy()
    for name in ("plaster", "stone"):
        tile = materials[name].convert("RGB")
        period = REPEAT_METRES[name]
        # The projection's sampling rate is well below the native 1k repeat:
        # prefilter the archival grains to avoid speckling in the elevations.
        tile = np.asarray(tile.resize((256,256), Image.Resampling.LANCZOS))
        u = np.floor((across/period + phase) * 256).astype(int) % 256
        v = np.floor((.781 - world[:, :, 1]/period) * 256).astype(int) % 256
        sample = Image.fromarray(tile[v,u])
        if name == "stone":
            full.paste(sample.crop((0,888,1024,1024)), (0,888))
            continue
        top = 361
        full.paste(sample.crop((0,top,1024,888)), (0,top))
        if side != "side":
            # Between the main crossbeam and the studs, remove the complete
            # window/sill silhouettes, including their dark cast shadows.
            panel = ((x >= 358) & (x < 666) & (y >= 173) & (y < 306)
                     & (np.abs(x - 512) < (y - 25) * 308/326 - 32))
            full.paste(sample, (0,0), Image.fromarray(np.uint8(panel) * 255))
            # The vertical members continue behind the individual 3D windows.
            # Sample only the unoccluded post ends below the photographed sills.
            for left, right, head in [(362,376,214),(453,469,165),(554,569,165),(646,661,214)]:
                donor = np.asarray(photo)[292:316,left:right]
                rows = np.mod(np.arange(320-head), 2*len(donor))
                rows = np.minimum(rows, 2*len(donor)-1-rows)
                full.paste(Image.fromarray(donor[rows]), (left,head))
    return full


def bake(refs, material_dir, output):
    from helbenar_store import site_coordinates
    names = {"stone": "stone_foundation", "shingles": "roof_shingles"}
    materials = {name: Image.open(material_dir / (names.get(name, name) + ".png")).convert("RGB")
                 for name in TILES}
    # The archive shows bare orange plaster. Match the ochre lime finish on
    # weathered areas of the reference while retaining the plaster's fine grit.
    lime = np.asarray(materials["plaster"]) * [.82, .88, .81] + [26, 18, 31]
    materials["plaster"] = Image.fromarray(np.uint8(np.clip(lime, 0, 255)))
    art = {name: Image.open(refs / (name + ".png")).convert("RGB") for name in ("front", "side", "back")}
    if any(im.size != (1024, 1024) for im in art.values()):
        raise ValueError("The traced elevations must be 1024 by 1024")
    surfaces = {}
    for side, original in art.items():
        name = side + "Art"
        surfaces[name] = extend_edges(original, name)
        # Pad the original silhouette before replacing the walls. Roof and
        # rafter faces still sample near the outline of each elevation.
        painted = texture_elevation(original, side, materials)
        surfaces[side] = wall_backing(painted, side, materials, site_coordinates)
    surfaces["corners"] = corner_sheet(materials["brick"], site_coordinates)
    surfaces.update(materials)
    for variant, box in enumerate(PANE_BOXES):
        glass_colour, _ = pane_art(art["front"], variant)
        surfaces["backArt"].paste(glass_colour, box[:2])
    surfaces["backArt"].paste(sill_art(materials["stone"]), SILL_BOX[:2])
    paint_window_bricks(surfaces["backArt"], materials["brick"])
    atlas = Image.new("RGB", tuple(ATLAS_SIZE), (120, 84, 55))
    for index, name in enumerate(MAPS):
        im = surfaces[name].resize((SLOT - 2*GUTTER, SLOT - 2*GUTTER), Image.Resampling.LANCZOS)
        pixels = np.pad(np.asarray(im), ((GUTTER, GUTTER), (GUTTER, GUTTER), (0, 0)),
                        mode="wrap" if name in TILES else "edge")
        atlas.paste(Image.fromarray(pixels), (index % 4 * SLOT, index // 4 * SLOT))
    atlas.save(output / "store245.webp", quality=96, method=5)
