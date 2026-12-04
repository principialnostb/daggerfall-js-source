"""Bake the approved town-sign Blender scene for the DFO mesh pipeline.

blender --background all-19-signs.blend --python tools/blender/bakeTownShopProps.py
"""
from array import array
import base64
from collections import Counter
import gzip
import json
import math
from pathlib import Path
import re
import struct
import zlib

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'src/assets/buildings/shop-props'
TILE = 384
PAD = 16
SPAN = 5 * TILE
PNG = bytearray(SPAN * SPAN * 3)
APPROVED = [2, 3, 4, 18, 9, 13]
TEMPLE = [0, 1, 5, 6, 10, 11, 15, 16]
TRADE = [7, 8, 12, 14, 17]
SURFACES = [
    ((.16, .081, .034), (.51, .28, .115)),
    ((.23, .102, .042), (.62, .363, .157)),
    ((.114, .107, .101), (.38, .371, .353)),
    ((.20, .120, .043), (.57, .405, .176)),
    ((.086, .067, .055), (.34, .243, .147)),
]
CABINET = 20

def kind(obj):
    return re.sub(r'\.\d+$', '', obj.name)

def clamp(value, lo=0.0, hi=1.0):
    return min(hi, max(lo, value))

def source_tile(record):
    if record in APPROVED:
        return 'carved-oak-atlas.png', 3, APPROVED.index(record)
    if record in TEMPLE:
        return 'temple-oak-atlas.png', 4, TEMPLE.index(record)
    return 'trade-oak-atlas.png', 3, TRADE.index(record)

def tile_offset(slot):
    return (slot % 5) * TILE, (slot // 5) * TILE

def write_tile(slot, fn):
    left, top = tile_offset(slot)
    inner = TILE - 2 * PAD
    for y in range(TILE):
        v = (0.5 + clamp(y - PAD, 0, inner - 1)) / inner
        for x in range(TILE):
            u = (0.5 + clamp(x - PAD, 0, inner - 1)) / inner
            i = ((top + y) * SPAN + left + x) * 3
            PNG[i:i+3] = bytes(round(clamp(c) * 255) for c in fn(u, v))

def texture_atlas():
    files = {name: bpy.data.images[name] for name, _, _ in map(source_tile, range(19))}
    pixels = {name: img.pixels[:] for name, img in files.items()}
    for record in range(19):
        name, cols, index = source_tile(record)
        image = files[name]
        img, (w, h) = pixels[name], image.size
        ix, iy = index % cols, index // cols
        def pixel(u, v):
            px = min(w - 1, int((ix + .008 + .984 * u) * w / cols))
            py = min(h - 1, int((2 - iy - .008 - .984 * v) * h / 2))
            p = (py * w + px) * 4
            return img[p:p+3]
        write_tile(record, pixel)
    for index, (dark, bright) in enumerate(SURFACES):
        def pattern(u, v):
            if index in (2, 3):
                n = math.sin(401*u+609*v) * math.cos(267*u-703*v)
                k = .50 + .14 * n + .11 * math.sin(119*u) * math.sin(123*v)
            else:
                tail = .47 * math.sin(u * 13 + v * 3) + .21 * math.cos(u * 35 - v * 7)
                thread = math.sin((v + .006 * math.sin(u * 25)) * 810 + tail)
                k = .49 + .19 * thread + .12 * math.sin(v * 190 + tail) + .09 * math.cos(u * 91 + v * 624)
            return [a + (b-a)*clamp(k) for a,b in zip(dark,bright)]
        write_tile(CABINET + index, pattern)
    def chunk(key,payload):
        return struct.pack('>I',len(payload))+key+payload+struct.pack('>I',zlib.crc32(key+payload))
    scan = b''.join(b'\0' + PNG[y*SPAN*3:(y+1)*SPAN*3] for y in range(SPAN))
    image = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR',struct.pack('>2I5B',SPAN,SPAN,8,2,0,0,0))
    image += chunk(b'IDAT',zlib.compress(scan,9)) + chunk(b'IEND',b'')
    (OUT/'shop-props.png').write_bytes(image)

def game_uv(slot,u,v):
    x,y=tile_offset(slot)
    scale=TILE-2*PAD-1
    # The atlas is a top-down PNG. The vendor texture loader uploads bottom-up rows.
    return ((x+PAD+.5+clamp(u)*scale)/SPAN,1-(y+PAD+.5+clamp(v)*scale)/SPAN)

def face_uv(record,uv):
    _,cols,i=source_tile(record)
    return game_uv(record,(uv.x*cols-i%cols-.008)/.984,(1-i//cols+.992-uv.y*2)/.984)

def material_slot(material):
    name=material.name.lower() if material else ''
    if 'bronze' in name or 'gild' in name or 'brass' in name:
        return CABINET+3
    if 'iron' in name or 'scale' in name:
        return CABINET+2
    if 'end' in name or 'weathered' in name or 'warm' in name:
        return CABINET+1
    if 'split' in name or 'checks' in name:
        return CABINET+4
    return CABINET

def numeric(code, values):
    return base64.b64encode(array(code, values).tobytes()).decode('ascii')

def xyz(point, origin, cart):
    x,y,z=point-origin
    # The sign's face lies in YZ, in the world's left-handed projection.
    return (x,z,-y) if cart else (-y,z,x)

def support_bounds(packed):
    return [fn(p[d] for p in packed) for fn in (min,max) for d in range(3)]

def solid(kind_name,cart):
    if cart:
        if kind_name in ('Cart bed plank','Single axle','Segmented oak felloe','Long tapered draw shaft'):
            return kind_name, 0
    elif kind_name in ('Hewn standing oak post','Deep-grained split oak standard','Split oak jamb'):
        return 'post',0
    elif kind_name=='Solid oak backing':
        return 'board',1
    return None

def collision_from(boxes,cart):
    if not cart:
        return boxes
    decks=[b[1:] for b in boxes if b[0]=='Cart bed plank']
    body=[fn(b[d] for b in decks) for fn in (min,max) for d in range(3)]
    # The cargo bed slats, short walls and support beams form one walking solid.
    body[1]-=.11
    body[4]+=.53
    return [[0,*body], *[[0,*b[1:]] for b in boxes if b[0] in ('Segmented oak felloe','Long tapered draw shaft')]]

def pack_collection(col,record,cart=False):
    pos,norm,uv,ix=[],[],[],[]
    vertex_map={}
    collisions=[]
    objects=list(sorted(col.objects,key=lambda o:o.name))
    shape=next((ob for ob in objects if kind(ob)=='Solid oak backing'),None)
    if cart:
        origin=Vector((-1.52,.40,0))
    else:
        verts=[shape.matrix_world @ v.co for v in shape.data.vertices]
        x=(min(v.x for v in verts)+max(v.x for v in verts))/2
        floor=min((ob.matrix_world@Vector(v)).z for ob in objects if ob.type=='MESH' for v in ob.bound_box)
        origin=Vector((x,0,floor))
    panel_tags={'Solid oak backing','Single-piece incised oak surface','Folded and riveted perimeter'}
    panel_slots=0
    if not cart:
        objects.sort(key=lambda ob: kind(ob) not in panel_tags)
    for ob in objects:
        tag=kind(ob)
        if tag in ('Checks and worn grain on timber','Wood split'):
            continue
        if ob.type not in ('MESH','CURVE'):
            continue
        collider=solid(tag,cart)
        if collider:
            area=support_bounds([xyz(ob.matrix_world@Vector(v),origin,cart) for v in ob.bound_box])
            collisions.append([collider[0] if cart else collider[1],*area])
        # Fine engraved geometry contributes normals but can share a simplified silhouette in the game.
        decimation = None
        art=tag=='Single-piece incised oak surface'
        for mod in ob.modifiers:
            if mod.type=='BEVEL':
                mod.segments=1
        if art or tag in ('Hand-forged suspension link','Forged chain link','Continuous flat iron tire','Segmented oak felloe'):
            decimation=ob.modifiers.new('Game relief budget','DECIMATE')
            decimation.ratio=.16 if art else .54
        evaluated=ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh=evaluated.to_mesh()
        mesh.calc_loop_triangles()
        transform=ob.matrix_world
        normal_matrix=transform.to_3x3().inverted_safe().transposed()
        vertices=[xyz(transform@v.co,origin,cart) for v in mesh.vertices]
        bounds=support_bounds([tuple(v.co) for v in mesh.vertices]) if mesh.vertices else [0]*6
        span=[max(.001,bounds[i+3]-bounds[i]) for i in range(3)]
        long_axis=max(range(3),key=lambda d:span[d])
        art_uv=mesh.uv_layers.get('Carving UV') or mesh.uv_layers.get('Relief atlas') or mesh.uv_layers.get('Atlas')
        for tri in mesh.loop_triangles:
            material=mesh.materials[tri.material_index] if len(mesh.materials)>tri.material_index else None
            winding=tri.loops if cart else reversed(tri.loops)
            for loop_index in winding:
                li=mesh.loops[loop_index]
                p=vertices[li.vertex_index]
                n=(normal_matrix @ mesh.corner_normals[loop_index].vector).normalized()
                n=xyz(n,Vector(),cart)
                if art and art_uv:
                    tex_uv=face_uv(record,art_uv.data[loop_index].uv)
                else:
                    vertex=mesh.vertices[li.vertex_index].co
                    # Choose local axes so the long grain follows the beam or the plank.
                    major=min(range(3),key=lambda d:abs(mesh.corner_normals[loop_index].vector[d])+(0 if d==long_axis else .12))
                    minor=min((d for d in range(3) if d!=major),key=lambda d:abs(mesh.corner_normals[loop_index].vector[d]))
                    tex_uv=game_uv(material_slot(material),(vertex[major]-bounds[major])/span[major],
                                   (vertex[minor]-bounds[minor])/span[minor])
                key=tuple(round(q,5) for q in (*p,*n,*tex_uv))
                index=vertex_map.get(key)
                if index is None:
                    index=len(pos)//3
                    vertex_map[key]=index
                    pos.extend(p)
                    norm.extend(round(clamp(q,-1,1)*127) for q in n)
                    uv.extend(round(q*65535) for q in tex_uv)
                ix.append(index)
        if not cart and tag in panel_tags:
            panel_slots=len(ix)
        evaluated.to_mesh_clear()
        if decimation:
            ob.modifiers.remove(decimation)
    assert len(pos)//3 < 65536 and len(ix)%3==0
    return [numeric('f',pos),numeric('b',norm),numeric('H',uv),numeric('H',ix),collision_from(collisions,cart),panel_slots],len(ix)//3

def bake():
    OUT.mkdir(parents=True,exist_ok=True)
    records={int(c['texture_record']):c for c in bpy.data.collections if 'texture_record' in c}
    assert sorted(records)==list(range(19))
    texture_atlas()
    entries={}
    counts={}
    for i,c in sorted(records.items()):
        entries[str(i)],counts[i]=pack_collection(c,i)
    cart=bpy.data.collections['Телега']
    cart.hide_viewport=False
    cart.hide_render=False
    bpy.context.view_layer.update()
    entries['cart'],counts['cart']=pack_collection(cart,19,cart=True)
    body=json.dumps(entries,separators=(',',':')).encode('utf-8')
    (OUT/'shop-props.mesh.gz').write_bytes(gzip.compress(body,compresslevel=9,mtime=0))
    print('Triangle counts:',counts)

bake()
