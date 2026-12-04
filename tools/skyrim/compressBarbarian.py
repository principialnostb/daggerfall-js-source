"""Encode the equipment atlas and its authored alpha cutouts as a BC mip chain."""
from io import BytesIO
from pathlib import Path
import struct
import sys
from PIL import Image

def encode(source, target, alpha, guardhair=False, separate_alpha=False):
    im=Image.open(source).convert('RGBA' if alpha else 'RGB')
    if guardhair:
        im=im.resize((2048,2048),Image.Resampling.LANCZOS)
    encoded=[]
    header=None
    while True:
        buf=BytesIO()
        im.save(buf,format='DDS',pixel_format='DXT5' if alpha else 'DXT1')
        data=buf.getvalue()
        if header is None:header=bytearray(data[:128])
        encoded.append(data[128:])
        if im.size==(1,1):break
        size = tuple(max(1,v//2) for v in im.size)
        if separate_alpha:
            # Groom RGB extends underneath its opacity mask. RGBA resize would
            # unpremultiply tiny alpha values into saturated BC3 endpoints.
            im = Image.merge('RGBA', tuple(channel.resize(size, Image.Resampling.BOX) for channel in im.split()))
        else:
            im = im.resize(size, Image.Resampling.BOX)
    struct.pack_into('<I',header,8,struct.unpack_from('<I',header,8)[0]|0x20000)
    struct.pack_into('<I',header,28,len(encoded))
    struct.pack_into('<I',header,108,0x401008)
    Path(target).write_bytes(header+b''.join(encoded))

if __name__=='__main__':encode(sys.argv[1],sys.argv[2],sys.argv[3] in ('cutout','guardhair'),sys.argv[3]=='guardhair')

