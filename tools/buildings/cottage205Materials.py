"""Rebuild Helbenar cottage 205's opaque material atlas and glazing mask.

Run with Python, Pillow and NumPy. Pass the original cottage_texture_pack.zip
and optionally an output directory. Artwork is read directly from the ZIP.
"""

import argparse
import io
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile

import numpy as np
from PIL import Image, ImageFilter


HERE = Path(__file__).resolve().parent
LAYOUT = json.loads((HERE / "cottage205Charts.json").read_text())
CHARTS = LAYOUT["charts"]
LANCZOS = Image.Resampling.LANCZOS
TILEABLE = {"thatch", "plaster", "foundation", "stone", "ridge", "thatchEdge", "wood"}


def image(rgb):
    return Image.fromarray(np.uint8(np.clip(np.rint(rgb), 0, 255)))


def pigment(art, target, contrast=1.0, saturation=1.0):
    """Keep local pigment/edge variation while matching the village palette."""
    rgb = np.asarray(art, dtype=float)
    delta = rgb - rgb.mean(axis=(0, 1))
    luma = delta @ [0.30, 0.59, 0.11]
    return image(np.asarray(target) + contrast * (saturation * delta + (1-saturation) * luma[..., None]))


def close_edges(art, margin=4, horizontal=True, vertical=True):
    """Reconcile the few edge texels left unmatched by the source sheet."""
    rgb = np.array(art, dtype=float)
    for enabled, axis in ((horizontal, 1), (vertical, 0)):
        if not enabled:
            continue
        edge = np.swapaxes(rgb, axis, 0)
        change = (edge[-1] - edge[0]) * .5
        for i in range(margin):
            weight = (1 - i / margin) ** 2
            edge[i] += change * weight
            edge[-1-i] -= change * weight
    return image(rgb)


def periodic_sample(art, s, t):
    """Bilinear samples of a repeat tile in normalized coordinates."""
    rgb = np.asarray(art, dtype=float)
    h, w = rgb.shape[:2]
    x, y = s*w, t*h
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    lower = rgb[y0 % h, x0 % w]*(1-fx) + rgb[y0 % h, (x0+1) % w]*fx
    upper = rgb[(y0+1) % h, x0 % w]*(1-fx) + rgb[(y0+1) % h, (x0+1) % w]*fx
    return lower*(1-fy) + upper*fy


def plaster(read):
    width, height = CHARTS["plaster"][2:]
    donors = [read(name) for name in ("materials/plaster_warm", "variants/plaster_light", "details/plaster_weathered")]
    means = [np.asarray(donor).mean(axis=(0, 1)) for donor in donors]
    rng = np.random.default_rng(205)
    colour = np.zeros((height, width, 3))
    weight = np.zeros((height, width, 1))
    # Overlap small samples of limewash. The photograph's crop edges and its
    # single large peeled area must not form a repeated stripe across a house.
    step, span = 64, 144
    kernel = (np.outer(np.hanning(span), np.hanning(span)) ** 1.5)[..., None]
    for cy in range(0, height, step):
        for cx in range(0, width, step):
            source = rng.choice(len(donors), p=[.42, .34, .24])
            donor = donors[source]
            side = int(rng.integers(62, 115))
            left = int(rng.integers(donor.width - side + 1))
            top = int(rng.integers(donor.height - side + 1))
            patch = donor.crop((left, top, left+side, top+side)).resize((span, span), LANCZOS)
            sample = np.rot90(np.asarray(patch, dtype=float), int(rng.integers(4))) - means[source]
            grain = sample - sample.mean(axis=(0, 1))
            tint = np.array([202, 162, 116]) + rng.uniform(-5, 5)
            patch_colour = tint + .64 * grain + .19 * sample
            x = (cx + rng.integers(-14, 15) + np.arange(span)) % width
            y = (cy + rng.integers(-14, 15) + np.arange(span)) % height
            at = np.ix_(y, x)
            colour[at] += patch_colour * kernel
            weight[at] += kernel
    return image(colour / weight)


def brick_face(sheet, box, patina, name, colour):
    # The isolated brick is only a few dozen source pixels. The pack's
    # painted mineral grain supplies the small chips, without a second
    # mortar line or highlights baked into the modeled bevel.
    size = tuple(CHARTS[name][2:])
    clay = pigment(sheet.crop(box), colour, .94, .8).resize(size, LANCZOS)
    grain = patina.resize(size, LANCZOS).convert("L")
    fine = np.asarray(grain,dtype=float) - np.asarray(grain.filter(ImageFilter.GaussianBlur(2)),dtype=float)
    return image(np.asarray(clay) + .57*fine[...,None])


def foundation(read):
    # Choose full rows between mortar beds. Each strip starts/ends at a
    # joint, then wraps at a different offset so the three joints stagger.
    art = read("details/stone_foundation")
    rows = [(0, 89, 107, 498, 35), (89, 176, 75, 414, 173), (176, 256, 113, 494, 60)]
    width, height = CHARTS["foundation"][2:]
    output = Image.new("RGB", (width, height))
    for i, (y0, y1, x0, x1, offset) in enumerate(rows):
        top, bottom = i*height//3, (i+1)*height//3
        strip = art.crop((x0, y0, x1, y1)).resize((width, bottom-top), LANCZOS)
        strip = close_edges(strip, horizontal=True, vertical=False)
        output.paste(Image.fromarray(np.roll(np.asarray(strip), offset, axis=1)), (0, top))
    return pigment(output, [123, 108, 86], .86, .86)


def glazing(read):
    # The brass/lead joints repeat every 64 x 84 px in the pack's pane.
    # Select an interior repeat, away from the border which has painted trim.
    tile = close_edges(read("details/window_blue_lattice").crop((31, 43, 95, 211)), 2)
    width, height = CHARTS["glass"][2:]
    yy, xx = np.indices((height, width))
    s, t = (xx+.5)/width, (yy+.5)/height
    rgb = periodic_sample(tile, 4.5*s+.24, 1.75*t+.13)
    r, g, b = rgb.transpose(2, 0, 1)
    # Glass is cool blue in the source; metal is warm even at its brightest.
    # DFO controls the light colour. Only the glass transmits that light.
    clear = np.clip((b - r - 2) / 17, 0, 1)
    value = np.clip((b-35)/83, 0, 1)
    # Each small hand-cut pane varies slightly independently of its neighbours.
    diamond = np.floor(4.5*s+3.5*t+.50) + 7*np.floor(4.5*s-3.5*t+.24)
    value = np.clip(value + .09*np.sin(23*diamond), 0, 1)
    cold = np.array([31,54,70]) + value[...,None]*np.array([28,39,42])
    metal_value = .46*r + .44*g + .10*b
    metal = metal_value[...,None]*np.array([.65,.63,.61]) + np.array([7,9,10])
    albedo = image(cold*clear[...,None] + metal*(1-clear[...,None]))
    transmission = image(clear*(150 + 83*value))
    return albedo, transmission


def garden(read):
    # Only pigment is needed by the modeled flowers. Reject the generated
    # black matte, box, and neighbour petals before sampling these colours.
    source = np.asarray(read("details/flower_box").crop((0,0,512,108)), dtype=float)
    r, g, b = source.transpose(2,0,1)
    masks = [(g > .91*r) & (g > 1.9*b) & (g > 47),
             (r > 150) & (r > 1.18*g) & (g > b*1.6),
             (r > 162) & (g > 158) & (b > 132) & (np.abs(r-g) < 33),
             (r > 27) & (r < 90) & (r >= 1.12*g) & (b < .75*g)]
    size = CHARTS["garden"][2]//2
    y, x = np.indices((size,size))
    mix = np.clip(.52*(x+.5)/size + .48*(y+.5)/size, 0, 1)
    chart = Image.new("RGB", (2*size,2*size))
    for i, mask in enumerate(masks):
        colours = source[mask]
        if not len(colours):
            raise ValueError("No matching cottage garden pigment")
        dark, light = np.percentile(colours, [22,79], axis=0)
        rgb = dark + (light-dark)*mix[...,None]
        chart.paste(image(rgb), (size*(i%2), size*(i//2)))
    return chart


def thatching(read):
    source = np.asarray(read("materials/thatch_gold"), dtype=float)
    # The four painted layers all have the same continuous dark band. The
    # mesh supplies their actual shadow. Keep the variation between straws
    # at each height and a fraction of the broad source shading.
    row_colour = source.mean(axis=1, keepdims=True)
    straw = image(source - .72*(row_colour - source.mean(axis=(0,1))))
    h, w = source.shape[:2]
    yy, xx = np.indices((h,w))
    s,t = xx/w, yy/h
    warp = .012*np.sin(2*np.pi*(s+t)) + .007*np.sin(2*np.pi*(3*s-t))
    woven = periodic_sample(straw, s, t+warp)
    return pigment(image(woven), [146,111,71], .85, .68)


def untrimmed_leaf(door):
    # Keep every original plank, seam and knot at its x-coordinate. Borrow
    # clean wood along those same boards to remove the flattened ironwork;
    # the mesh will project the two bands and knocker from these positions.
    clean = door.copy()
    patches = [
        ((25,82,233,147), (25,146,233,211)),
        ((25,377,233,439), (25,315,233,377)),
        ((36,206,102,321), (36,142,102,212)),
    ]
    for (x0,y0,x1,y1), source in patches:
        patch = door.crop(source).resize((x1-x0,y1-y0), LANCZOS)
        mask = Image.new("L", door.size)
        mask.paste(255,(x0+2,y0+2,x1-2,y1-2))
        overlay = clean.copy()
        overlay.paste(patch, (x0,y0))
        # Feather vertically for the bands. Extend them into the hidden
        # frame at either side so no trace remains at the edge of the leaf.
        if x0 == 25:
            mask.paste(255,(0,y0+2,door.width,y1-2))
        clean = Image.composite(overlay,clean,mask.filter(ImageFilter.GaussianBlur(1.7)))
    return clean.crop((25,22,233,506))


def prepare(read):
    sheet = read("source_atlas")
    if sheet.size != (1536,1024):
        raise ValueError("Unexpected cottage artwork dimensions")
    straw = thatching(read)
    # The fascia uses short cut stalks. The ridge follows the rope along U.
    straw_edge = pigment(straw.crop((32,44,407,58)), [107,82,52], .69, .65)
    rope = read("details/thatch_ridge").crop((10,7,57,501)).transpose(Image.Transpose.ROTATE_90)
    door = read("details/wood_door")
    glass, glow = glazing(read)
    return {
        "thatch": straw,
        "thatchEdge": straw_edge,
        "ridge": pigment(rope, [150,113,63], .81,.72),
        "plaster": plaster(read),
        "foundation": foundation(read),
        "stone": pigment(read("materials/stone_plain"), [119,108,93], .91,.68),
        "wood": pigment(read("details/wood_beam").crop((3,4,252,27)), [110,76,45], .95,.83),
        "endgrain": pigment(read("details/wood_endgrain").crop((6,6,121,121)), [107,77,49]),
        "boards": pigment(untrimmed_leaf(door), [116,80,49], .93,.86),
        "door": pigment(door.crop((25,22,233,506)), [114,78,50], .93,.86),
        "brick": brick_face(sheet, (1081,386,1127,402), read("details/plaster_weathered"), "brick", [158,91,59]),
        "brick2": brick_face(sheet, (13,494,59,517), read("variants/plaster_gray"), "brick2", [143,79,51]),
        "sill": pigment(sheet.crop((389,727,461,770)), [140,126,105], .84,.65),
        "iron": pigment(sheet.crop((890,864,902,883)), [70,66,59], .85,.75),
        "glass": glass,
        "garden": garden(read)
    }, glow


def pack(tiles, glow):
    size = LAYOUT["width"], LAYOUT["height"]
    atlas = Image.new("RGB", size, (109,85,58))
    mask = Image.new("L", size)
    gutter = LAYOUT["gutter"]
    if set(tiles) != set(CHARTS):
        raise ValueError("UV layout and cottage material names differ")
    for name, art in tiles.items():
        x,y,w,h = CHARTS[name]
        fitted = art.resize((w,h), LANCZOS)
        if name in TILEABLE:
            fitted = close_edges(fitted, margin=5)
        mode = "wrap" if name in TILEABLE else "edge"
        padded = np.pad(np.asarray(fitted), ((gutter,gutter),(gutter,gutter),(0,0)), mode=mode)
        atlas.paste(Image.fromarray(padded), (x-gutter,y-gutter))
        if name == "glass":
            light = np.pad(np.asarray(glow), gutter, mode="edge")
            mask.paste(Image.fromarray(light), (x-gutter, y-gutter))
    return atlas, mask.resize((size[0]//2, size[1]//2), Image.Resampling.BOX)


def atomic_save(art, path, **options):
    with NamedTemporaryFile(dir=path.parent, suffix=path.suffix, delete=False) as handle:
        staged = Path(handle.name)
    try:
        art.save(staged, **options)
        os.replace(staged, path)
    finally:
        staged.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pack", type=Path)
    parser.add_argument("output", nargs="?", type=Path,
                        default=HERE.parents[1] / "src/assets/buildings/helbenar")
    args = parser.parse_args()
    with ZipFile(args.pack) as archive:
        def read(name):
            with Image.open(io.BytesIO(archive.read(name + ".png"))) as art:
                return art.convert("RGB")
        atlas, mask = pack(*prepare(read))
    args.output.mkdir(parents=True, exist_ok=True)
    atomic_save(atlas, args.output/"house205.webp", quality=94, method=6)
    atomic_save(mask, args.output/"house205-glow.png", optimize=True)


if __name__ == "__main__":
    main()
