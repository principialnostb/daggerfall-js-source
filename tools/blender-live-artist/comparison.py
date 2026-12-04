"""Compare two views of the same piece. Pixels and landmarks use top-left origin."""
import argparse
import base64
import hashlib
import json
import math
from collections import Counter
from io import BytesIO
from pathlib import Path
from statistics import median

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps


MAX_PIXELS = 24_000_000
MAX_BYTES = 32 * 1024 * 1024
BACKGROUND = (27, 29, 32)
REF_ONLY = (251, 164, 87)
CURRENT_ONLY = (63, 202, 222)
COMMON = (112, 120, 128)


def _load(data):
    if len(data) > MAX_BYTES:
        raise ValueError("Image exceeds 32 MiB")
    with Image.open(BytesIO(data)) as source:
        if source.width * source.height > MAX_PIXELS:
            raise ValueError("Image exceeds 24 megapixels")
        return ImageOps.exif_transpose(source).convert("RGBA")


def _border_samples(image):
    width, height = image.size
    xs = [round(i * (width - 1) / 63) for i in range(64)]
    ys = [round(i * (height - 1) / 63) for i in range(64)]
    positions = ([(x, y) for x in xs for y in (0, height - 1)] +
                 [(x, y) for y in ys for x in (0, width - 1)])
    return [image.getpixel(point) for point in positions]


def _mask(image, threshold, supplied):
    if supplied is not None:
        return supplied.convert("L").point(lambda value: 255 if value >= 128 else 0), "supplied mask", []
    alpha = image.getchannel("A")
    if min(_border_samples(alpha)) < 16:
        return alpha.point(lambda a: 255 if a >= 128 else 0), "alpha", []
    rgb = image.convert("RGB")
    samples = _border_samples(rgb)
    bins = Counter(tuple(v // 16 for v in pixel) for pixel in samples)
    dominant = bins.most_common(1)[0][0]
    similar = [pixel for pixel in samples if tuple(v // 16 for v in pixel) == dominant]
    background = tuple(round(median(channel)) for channel in zip(*similar))
    diff = ImageChops.difference(rgb, Image.new("RGB", rgb.size, background))
    red, green, blue = diff.split()
    distance = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    mask = distance.point(lambda v: 255 if v > threshold else 0)
    # Remove isolated background noise while retaining detached parts of a set.
    if min(mask.size) >= 32:
        mask = mask.filter(ImageFilter.MedianFilter(3))
    notes = []
    coverage = sum(max(abs(v - b) for v, b in zip(pixel, background)) <= threshold
                   for pixel in samples) / len(samples)
    if coverage < 0.7:
        notes.append("Border is mixed. Check the mask visually or supply an explicit silhouette mask.")
    return mask, "background estimate", notes


def _piece(data, crop, mask_data, threshold):
    image = _load(data)
    supplied = _load(mask_data) if mask_data is not None else None
    if supplied and supplied.size != image.size:
        raise ValueError("Mask must have the same dimensions and orientation as its source")
    if crop is None:
        crop = (0, 0, *image.size)
    if (len(crop) != 4 or any(type(v) is not int for v in crop) or
            not (0 <= crop[0] < crop[2] <= image.width and 0 <= crop[1] < crop[3] <= image.height)):
        raise ValueError("Crop must be [left,top,right,bottom] in source pixel coordinates")
    source_size = image.size
    image = image.crop(crop)
    mask, method, notes = _mask(image, threshold, supplied.crop(crop) if supplied else None)
    bounds = mask.getbbox()
    if not bounds:
        raise ValueError("Empty foreground. Check the crop, mask, or background threshold.")
    if 0 in bounds[:2] or bounds[2] == image.width or bounds[3] == image.height:
        notes.append("Foreground touches crop or image border. Check for clipping or adjacent pieces.")
    return dict(image=image, mask=mask, bounds=bounds, method=method, notes=notes, crop=crop,
                source_size=source_size, sha256=hashlib.sha256(data).hexdigest()[:16])


def _place(piece, size, bounds, scale):
    source = piece["image"].crop(bounds)
    matte = piece["mask"].crop(bounds)
    width, height = (max(1, min(size, round(length * scale))) for length in source.size)
    rgb = Image.new("RGB", source.size, BACKGROUND)
    rgb.paste(source.convert("RGB"), mask=source.getchannel("A"))
    panel = Image.new("RGB", (size, size), BACKGROUND)
    mask = Image.new("L", panel.size, 0)
    offset = ((size - width) // 2, (size - height) // 2)
    panel.paste(rgb.resize((width, height), Image.Resampling.LANCZOS), offset)
    mask.paste(matte.resize((width, height), Image.Resampling.NEAREST), offset)
    sx, sy = width / source.width, height / source.height
    x0, y0 = bounds[0] + piece["crop"][0], bounds[1] + piece["crop"][1]

    def project(point):
        x, y = point
        if not (x0 <= x < x0 + source.width and y0 <= y < y0 + source.height):
            raise ValueError("Landmark outside framing bounds")
        return (offset[0] + (x - x0) * sx, offset[1] + (y - y0) * sy)

    return panel, mask, project


def _summarize(piece):
    x, y, right, bottom = piece["bounds"]
    return dict(image_id=piece["sha256"], source_px=piece["source_size"],
                bounds_px=[x + piece["crop"][0], y + piece["crop"][1],
                           right + piece["crop"][0], bottom + piece["crop"][1]],
                width_to_height=round((right - x) / (bottom - y), 3),
                segmentation=piece["method"], notes=piece["notes"])


def _contour_changes(ref, current):
    # Compare outer edges where both masks contain foreground on the same row.
    bounds = ref.getbbox()
    if not bounds:
        return []
    top, bottom = bounds[1], bounds[3]
    height = bottom - top
    changes = []
    for band in range(8):
        first, last = top + height * band // 8, top + height * (band + 1) // 8
        left, right = [], []
        for row in range(first, last):
            span = (0, row, ref.width, row + 1)
            a, b = ref.crop(span).getbbox(), current.crop(span).getbbox()
            if a and b:
                left.append((a[0] - b[0]) / height)
                right.append((b[2] - a[2]) / height)
        if not left:
            continue
        for side, delta in (("left", median(left)), ("right", median(right))):
            if abs(delta) >= .02:
                changes.append(dict(side=side, height_from_top=[band / 8, (band + 1) / 8],
                                    current_outward_shift_heights=round(delta, 3)))
    return sorted(changes, key=lambda item: abs(item["current_outward_shift_heights"]), reverse=True)[:4]


def compare_images(reference_bytes, current_bytes, *, landmarks=None, size=256, threshold=8,
                   reference_crop=None, current_crop=None, reference_mask=None, current_mask=None,
                   alignment="bounds"):
    """Return (PNG bytes, metrics). 'frame' preserves placement in matching source frames.

    Landmarks take the form {"horn tip": {"reference": [x,y], "current": [x,y]}}.
    Each point uses original oriented image pixels. Side by side + orange/cyan mismatch.
    """
    if type(size) is not int or not 160 <= size <= 640:
        raise ValueError("Panel size must be 160..640")
    if type(threshold) is not int or not 0 <= threshold <= 255:
        raise ValueError("Threshold must be 0..255")
    ref = _piece(reference_bytes, reference_crop, reference_mask, threshold)
    current = _piece(current_bytes, current_crop, current_mask, threshold)
    pieces = (ref, current)
    if alignment == "bounds":
        frames = [p["bounds"] for p in pieces]
        # Both foregrounds get the SAME pixel height, preserving each aspect ratio.
        aspect = max((r - l) / (b - t) for l, t, r, b in frames)
        scaled_height = (size - 12) / max(1, aspect)
        scales = [scaled_height / (b - t) for _, t, _, b in frames]
    elif alignment == "frame":
        if ref["source_size"] != current["source_size"] or ref["crop"] != current["crop"]:
            raise ValueError("Frame alignment needs matching dimensions and crops")
        frames = [(0, 0, p["image"].width, p["image"].height) for p in pieces]
        scales = [(size - 12) / max(p["image"].size) for p in pieces]
    else:
        raise ValueError("Choose bounds or frame alignment")

    ref_panel, ref_mask, project_ref = _place(ref, size, frames[0], scales[0])
    current_panel, cur_mask, project_cur = _place(current, size, frames[1], scales[1])
    overlay = Image.new("RGB", ref_mask.size, BACKGROUND)
    overlay.paste(REF_ONLY, mask=ImageChops.subtract(ref_mask, cur_mask))
    overlay.paste(CURRENT_ONLY, mask=ImageChops.subtract(cur_mask, ref_mask))
    overlay.paste(COMMON, mask=ImageChops.darker(ref_mask, cur_mask))
    deltas = {}
    if landmarks is None:
        landmarks = {}
    if not isinstance(landmarks, dict) or len(landmarks) > 20:
        raise ValueError("Supply up to 20 named landmark pairs")
    for index, (name, pair) in enumerate(landmarks.items(), 1):
        if not isinstance(name, str) or not 1 <= len(name) <= 48 or not isinstance(pair, dict):
            raise ValueError("Each landmark needs a short name, reference and current")
        for point in (pair.get("reference"), pair.get("current")):
            if not isinstance(point, (tuple, list)) or len(point) != 2 or not all(
                    type(v) in (int, float) and math.isfinite(v) for v in point):
                raise ValueError("Expected finite x,y in source pixels for each landmark")
        points = (project_ref(pair["reference"]), project_cur(pair["current"]))
        for panel, point, color in zip((ref_panel, current_panel), points, (REF_ONLY, CURRENT_ONLY)):
            x, y = point
            draw = ImageDraw.Draw(panel)
            draw.ellipse((x-3, y-3, x+3, y+3), fill=color, outline="black")
            draw.text((x + 4, y - 7), str(index), fill="white", stroke_width=1, stroke_fill="black")
        dx, dy = (points[1][i] - points[0][i] for i in (0, 1))
        denom = (ref["bounds"][3] - ref["bounds"][1]) * scales[0]
        deltas[name] = dict(id=index, dx_height=round(dx / denom, 3), dy_height=round(dy / denom, 3))
    sheet = Image.new("RGB", (size * 3, size + 24), BACKGROUND)
    draw = ImageDraw.Draw(sheet)
    for i, (label, panel, color) in enumerate(zip(("Reference", "Current", "Overlay"),
                                                  (ref_panel, current_panel, overlay),
                                                  (REF_ONLY, CURRENT_ONLY, COMMON))):
        sheet.paste(panel, (i * size, 24))
        draw.text((i * size + 7, 5), label, fill=color)
    measured = dict(alignment=alignment, reference=_summarize(ref), current=_summarize(current),
                    largest_contour_changes=_contour_changes(ref_mask, cur_mask),
                    landmarks=deltas, overlay_legend={"reference_only":"orange","current_only":"cyan","shared":"gray"})
    output = BytesIO()
    sheet.save(output, format="PNG")
    return output.getvalue(), measured


def _read_file(path):
    if path.stat().st_size > MAX_BYTES:
        raise ValueError("Image exceeds 32 MiB")
    return path.read_bytes()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("current", type=Path)
    parser.add_argument("--size", type=int, default=256)
    parser.add_argument("--threshold", type=int, default=8)
    parser.add_argument("--alignment", choices=("bounds", "frame"), default="bounds")
    parser.add_argument("--landmarks", type=json.loads)
    for side in ("reference", "current"):
        parser.add_argument(f"--{side}-crop", type=json.loads)
        parser.add_argument(f"--{side}-mask", type=Path)
    args = vars(parser.parse_args())
    ref, current = (_read_file(args.pop(key)) for key in ("reference", "current"))
    for key in ("reference_mask", "current_mask"):
        if args[key]:
            args[key] = _read_file(args[key])
    data, metrics = compare_images(ref, current, **args)
    print(json.dumps(dict(data=base64.b64encode(data).decode("ascii"), metrics=metrics), allow_nan=False))


if __name__ == "__main__":
    main()
