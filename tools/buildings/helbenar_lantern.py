"""Reconstruct the small patch of plaster hidden by the lamp in the elevation."""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def clean_lantern_wall(front):
    # Work in the painted wall itself. The standing lantern has its own mesh
    # and samples the original photograph from the frontArt atlas slot.
    left, top, right, bottom = 583, 709, 640, 814
    box = (left, top, right, bottom)
    original = np.asarray(front.crop(box).convert("RGB"), dtype=float)
    bounds = [(716,603,619), (738,602,620), (744,600,622),
              (758,590,633), (764,591,632), (786,596,626),
              (792,594,628), (798,598,625), (805,605,618), (808,608,615)]
    outline = [(a-left,y-top) for y,a,_ in bounds]
    outline += [(b-left,y-top) for y,_,b in reversed(bounds)]
    mask = Image.new("L", (right-left, bottom-top))
    ImageDraw.Draw(mask).polygon(outline, fill=255)
    # Include the antialiased edge before interpolating from clean plaster.
    mask = mask.filter(ImageFilter.MaxFilter(5))
    hidden = np.asarray(mask) != 0
    colour = original.copy()
    for row in np.flatnonzero(hidden.any(axis=1)):
        xs = np.flatnonzero(hidden[row])
        a, b = xs[0]-1, xs[-1]+1
        colour[row,xs] = np.linspace(colour[row,a], colour[row,b], b-a+1)[1:-1]
    for _ in range(320):
        mean = (colour[:-2,1:-1] + colour[2:,1:-1] +
                colour[1:-1,:-2] + colour[1:-1,2:]) * .25
        np.copyto(colour[1:-1,1:-1], mean, where=hidden[1:-1,1:-1,None])

    # A nearby unoccluded patch supplies only fine grain. Its mean colour and
    # its lighting are already accounted for by interpolation from the edges.
    grain = front.crop((598, 821, 644, 885)).convert("RGB")
    detail = np.asarray(grain,dtype=float) - np.asarray(grain.filter(ImageFilter.GaussianBlur(2.4)))
    pad_y, pad_x = bottom-top-grain.height, right-left-grain.width
    detail = np.pad(detail, ((0,pad_y), (0,pad_x), (0,0)), mode="reflect")
    soft = np.asarray(mask.filter(ImageFilter.GaussianBlur(1.7)), dtype=float)/255
    result = np.where(hidden[...,None], colour + detail*soft[...,None], original)
    wall = front.copy()
    wall.paste(Image.fromarray(np.uint8(np.clip(result,0,255))), (left,top))
    return wall
