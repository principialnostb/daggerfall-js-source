"""Bake a continuous undercoat and directional cutout swatches for the five fur courses."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SOURCE = Path("src/assets/mw/source")
atlas = Image.new("RGBA", (2048, 1024))
y, x = np.mgrid[0:1024, 0:512]
u, t = (x + .5) / 512, (y + .5) / 1024
# Crop different neighbouring locks out of the original winter-coat study.
# Their grain and natural dark/pale partings survive at both texture scales.
winter = Image.open(SOURCE / "wolf_winter_coat.png").convert("RGBA")
winter_rgb = np.array(winter)
windows = ((.06,.44,.18,.64),(.32,.68,.30,.82),(.58,.94,.17,.65))
swatches = []
for i,(left,right,top,bottom) in enumerate(windows):
    sx = left+(right-left)*u + .018*np.sin(4*t+i) - .012*(u-.5)
    sy = top+(bottom-top)*t + .018*np.sin(5*u+i)
    crop = winter_rgb[(sy*(winter.height-1)).astype(int),(sx*(winter.width-1)).astype(int)].copy()
    lum = np.mean(crop[:,:,:3],axis=2)
    low = np.array(Image.fromarray(lum.astype("uint8")).filter(ImageFilter.GaussianBlur(4)))
    grain = np.clip((lum-low)/45,-1,1)
    # Each cut ends in several tapered guard bundles and a few individual
    # shafts. The windows lie inside the source, so no backdrop is sampled.
    shape = .85 + .10*np.cos((u-.5)*4.5) + .040*np.sin(19*u+i) + .022*np.sin(41*u-i)
    shape -= .105*(2*u-1)**2
    aa = np.clip((shape-t+.015*grain)/.035+.5,0,1)
    aa *= np.clip(np.minimum(u,1-u)/.062 + .28*grain,0,1)
    crop[:,:,3] = np.rint(crop[:,:,3]*aa)
    swatches.append(Image.fromarray(crop))



def fibre_matte(value, seed):
    # Estimate the grain from the local structure tensor. Trace overlapping
    # short bundles through it so even an interior card has open spaces.
    dy, dx = np.gradient(value)
    def smooth(a):
        # Keep the low-energy tensor in floating point: in the dim underhair,
        # 8-bit quantisation would turn all its directions into one diagonal.
        for axis in (0,1):
            a = np.swapaxes(a,0,axis)
            padded = np.pad(a, ((10,10),(0,0)),mode="edge")
            prefix = np.pad(np.cumsum(padded, axis=0), ((1,0),(0,0)))
            a = np.swapaxes((prefix[21:]-prefix[:-21])/21,0,axis)
        return a
    angle = .5*np.arctan2(2*smooth(dx*dy),smooth(dx*dx-dy*dy))
    slope = np.clip(-np.tan(angle), -.76, .76)
    rng = np.random.default_rng(seed)
    mask = Image.new("L", (512,1024))
    brush = ImageDraw.Draw(mask)
    for _ in range(3400):
        px, py = rng.uniform(-25,537), rng.uniform(-125,975)
        length = rng.uniform(32,135)
        width = rng.choice((1,2,2,3,4,6))
        lean = rng.normal(0,.055)
        for step in range(10):
            col, row = int(np.clip(px,0,511)), int(np.clip(py,0,1023))
            end = (px+(slope[row,col]+lean)*length/10, py+length/10)
            brush.line(((px,py),end), fill=255, width=max(1,round(width*(1-.75*step/9))))
            px, py = end
    return np.asarray(mask.filter(ImageFilter.GaussianBlur(.48)), dtype=float)/255

for i, swatch in enumerate(swatches):
    pixels = np.array(swatch)
    value = np.asarray(swatch.convert("L"), dtype=float)
    local = np.asarray(swatch.convert("L").filter(ImageFilter.GaussianBlur(6)), dtype=float)
    # Binary alpha testing removes thin strands at sprite scale. The visible
    # body of a broad fold needs a dense coat all the way up to the next fold.
    # Reserve the porous margins for short guard hairs and the last free shafts.
    shaft = np.clip((value - local) / 37, -1, 1)
    side = np.minimum(u, 1-u)
    strands = fibre_matte(value, 9863+i)
    native_alpha = pixels[:, :, 3].astype(float)
    fibres = np.clip(.24 + .64*strands + .37*shaft, 0, 1)
    body_density = np.clip((side-.012)/.105,0,1)*np.clip((.96-t)/.13,0,1)
    pixels[:, :, 3] = np.rint(native_alpha*(body_density+(1-body_density)*fibres))
    loose_root = np.clip((t-.06-.04*np.sin(u*13+i))/.17,0,1)
    guard_density = np.clip((side-.075)/.18,0,1)*np.clip((.90-t)/.23,0,1)*loose_root
    guard_alpha = np.rint(native_alpha*(guard_density+(1-guard_density)*fibres)*loose_root)

    # Pigment changes once over the exposed fold. The larger markings in the
    # source belong to the fleece, while the small local differences describe
    # individual shafts. Large contrasts repeated on every UV island made
    # vertical bands compete with the overlapping shapes after minification.
    grain = np.asarray(swatch.convert("L").filter(ImageFilter.GaussianBlur(13)),dtype=float)
    base = np.asarray(swatch.convert("L").filter(ImageFilter.GaussianBlur(48)),dtype=float)
    fibre = np.clip((value+21)/(grain+21),.55,1.65)
    bundle = np.clip((grain+16)/(np.mean(grain)+16),.52,1.64)
    cluster = np.clip((grain-base)/27,-1.4,1.4)
    silver = np.clip((grain-base+5)/25,0,1)
    texture_detail = (fibre**.94 * bundle**.61 * (1+.085*cluster))[:, :, None]
    # Warm sepia depths, smoke-brown guard coat and intermittent fawn tips.
    # Each course has its own exposure, so its broad shadow survives minification.
    for band,(shade,light) in enumerate(((.86,.83),(1.00,.97),(.96,.94),
                                         (.98,1.01),(1.02,1.04),(.88,.82))):
        advance = t + .084*cluster + .085*(base-np.mean(base))/48
        body_mix = np.clip((advance-.09)/.56,0,1)
        body_mix = body_mix*body_mix*(3-2*body_mix)
        tip = np.clip((advance-.49)/.44,0,1)
        root_rgb = np.array([57,43,35])*shade
        mid_rgb = np.array([141,112,90])*shade
        tip_rgb = np.array([214,183,151])*light
        body_rgb = root_rgb + body_mix[:,:,None]*(mid_rgb-root_rgb)
        painted = body_rgb + tip[:,:,None]*(tip_rgb-mid_rgb)
        painted += (tip*silver)[:,:,None]*np.array([19,20,21])
        pixels[:,:,:3] = np.clip(painted*texture_detail,0,246)
        tile = Image.fromarray(pixels).resize((256,256),Image.Resampling.LANCZOS)
        atlas.paste(tile,(256*band,256*i))
        if band in (3,4):
            atlas.paste(tile,(256*(i+3*(band==4)),768))


    # Short, interrupted guard tufts sit on the common fold. Eight value
    # swatches let the entire course carry the root-to-tip colour change
    # while individual hairs stay approximately the same physical length.
    if i<2:
        pixels[:,:,3] = guard_alpha
        for k,(low,high) in enumerate((((54,42,35),(94,76,62)),((81,64,53),(138,112,90)),
                                      ((118,95,76),(183,153,125)),((153,126,102),(211,186,157)))):
            rise = np.clip((t-.26+.105*cluster)/.67,0,1)
            tip = np.clip((t-.56+.105*cluster)/.35,0,1)*silver
            col = np.array(low)+(np.array(high)-np.array(low))*rise[:,:,None]
            col += tip[:,:,None]*np.array([21,22,23])
            pixels[:,:,:3] = np.clip(col*texture_detail,0,246)
            atlas.paste(Image.fromarray(pixels).resize((256,256),Image.Resampling.LANCZOS),(256*(6+i),256*k))

# Lay the short coat with its grain diverging slightly off the spine. Sample
# only the filled interiors so the backing has fur all the way to its hem.
sample_u = u + .045*np.sin(7*t + u*3) - .11*(u-.5)*t
sample_y = (120 + 570*t + 29*np.sin(7*u + 4*t)).astype(int)
weight_sum = np.zeros_like(u)
rgb = np.zeros((*u.shape, 3))
for i, swatch in enumerate(swatches):
    center = (i+.5)/3
    weight = np.exp(-((sample_u-center)/.18)**2)
    sample_x = np.clip(256+(sample_u-center)*870, 82, 430).astype(int)
    rgb += np.asarray(swatch)[sample_y, sample_x, :3] * weight[:, :, None]
    weight_sum += weight
rgb /= weight_sum[:, :, None]
spine = np.exp(-((u-.50-.035*np.sin(6*t))/.15)**2)
rgb *= (.80 - .13*spine)[:, :, None]
Image.fromarray(rgb.clip(0, 255).astype("uint8")).convert("RGBA").save(SOURCE / "wolf_mantle_undercoat.png")

atlas.save(SOURCE / "wolf_mantle_groom.png")
