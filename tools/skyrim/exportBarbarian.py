"""Bake the equipped art in the open Blender scene. Run through importBarbarian.mjs."""
import gzip
import json
import math
import os
import struct
import sys
import zlib
from collections import Counter, defaultdict
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

OUT, PART = sys.argv[sys.argv.index('--')+1:]
OUT = Path(OUT)
OUT.mkdir(exist_ok=True,parents=True)
sc=bpy.context.scene
sc.frame_set(1)
# The atelier previews the editor's morph. The runtime applies it to the wearer's bind.
for ob in sc.objects:
    if ob.get('fittingActorScale'):
        ob.scale = (1,1,1)
    display_fit = ob.modifiers.get('Editor athletic proportions')
    if display_fit and display_fit.type == 'LATTICE':
        display_fit.show_viewport = display_fit.show_render = False
sc.render.engine='CYCLES'
sc.cycles.samples=4
sc.render.bake.margin=4
sc.render.bake.use_clear=True
sc.render.bake.target='IMAGE_TEXTURES'
sc.render.bake.margin_type='EXTEND'

def part_of(o):
    cs={c.name for c in o.users_collection}
    if 'Shoulders • Barbarian' in cs:
        return 'pauldron_left' if o.name.startswith('L ') else 'pauldron_right'
    if any(c.startswith('Previously approved helmet') for c in cs): return 'helm'
    if any(c.startswith('Waist ·') for c in cs): return 'trophy_belt'
    if any(c.startswith('Arms •') for c in cs):
        return 'bracer_left' if o.name.startswith('L ') else ('bracer_right' if o.name.startswith('R ') else None)
    if any(c.startswith('Legs •') for c in cs):
        return 'breeches' if 'breech' in o.name.lower() or 'knee fold' in o.name.lower() else 'boots'
    return None

def mesh_coords(mesh):
    v=np.empty(len(mesh.vertices)*3,dtype='f');mesh.vertices.foreach_get('co',v)
    return v.reshape(-1,3)

def set_active(ob):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True);bpy.context.view_layer.objects.active=ob

def budget(name,n):
    s=name.lower()
    if 'growth lips' in s:return n
    if PART=='trophy_belt' and 'guard banks' in s:return min(n,1100)
    if PART=='trophy_belt' and 'saddler ' in s:return n
    if PART.startswith('pauldron'):
        return n
    if PART.startswith('bracer') or PART=='boots':
        if 'overlapping guard coat' in s:return min(n,1800)
        if any(k in s for k in ('tannery plate','diagonal calf harness','asymmetric harness','cut tread and welt')):
            return min(n,1050)
        if 'saddler ' in s:return n
    if any(k in s for k in ['directed guard hairs','short winter guard coat','lock fibres','broken underfur','waist fur ·']):return 0
    # The hand-authored facets on these low-poly shells carry different materials.
    # Collapsing across a two-face bevel pulls its bright strip across the plate.
    if ' · forge ' in s and n<=960 and n>=160 and 'fleece roll' not in s:return n
    if 'forge ' in s and 'fur clumps' in s:return min(n,round(n*.36))
    if 'cut welt' in s:return min(n,550)
    if 'sole stack' in s:return min(n,580)
    if 'recessed toe stitching' in s:return min(n,150)
    if 'overlapping pelt locks' in s:return 1150 if 'calf' in s else 870
    if 'rolled pelt' in s:return 410
    if 'tailored legs' in s:return 7200
    if 'supple boot shaft' in s:return 800
    if 'cranium' in s:return 2600
    if 'horn sheath' in s:return 640
    if 'skirt' in s or 'hanging central' in s:return 430
    if 'boot' in s and 'wrap' not in s:return 410
    if any(k in s for k in ['stitch','peg','rivet','pin','tongue','glint','keeper','mount pin','binding','thong']):return min(84,max(16,int(n*.40)))
    if PART=='helm':return min(490,max(22,int(n*.46)))
    if PART=='trophy_belt':return min(325,max(24,int(n*.26)))
    return min(440,max(45,int(n*.25)))

def group_fallback(world):
    if PART=='helm':return [('bip01 head',1.)]
    if PART=='trophy_belt':
        side='l' if world.x<0 else 'r'
        w=.47*max(0,min(1,(72-world.z)/14))
        return [('bip01 pelvis',1-w),('bip01 '+side+' thigh',w)]
    side='l' if world.x<0 else 'r'
    return [('bip01 '+side+(' forearm' if PART.startswith('bracer') else ' calf'),1.)]

def support_skin():
    # Surface-deformed guard banks belong to the same leg as the hide beneath them.
    points=[];weights=[]
    for ob in sources:
        if not ob.name.startswith(('Buckskin ·','Smoked leather ·')):continue
        ev=ob.evaluated_get(deps)
        for v in ev.data.vertices:
            row=[(ob.vertex_groups[g.group].name,g.weight) for g in v.groups if g.group<len(ob.vertex_groups) and ob.vertex_groups[g.group].name.lower().startswith('bip01') and g.weight>.001]
            if row:points.append(ev.matrix_world@v.co);weights.append(row)
    if not points:return None
    tree=KDTree(len(points))
    for i,p in enumerate(points):tree.insert(p,i)
    tree.balance()
    return lambda p:weights[tree.find(p)[1]]

originals=list(bpy.data.objects)
fitted_limb_materials={m for ob in originals if ob.type=='MESH' and not ob.hide_render and
                       not any(c.hide_render for c in ob.users_collection) and
                       (part_of(ob) or '').startswith(('bracer','pauldron','boots')) for m in ob.data.materials if m}
sources=[ob for ob in originals if ob.type in ('MESH','CURVE') and part_of(ob)==PART and not ob.hide_render and not any(c.hide_render for c in ob.users_collection)]
if not sources:raise ValueError('empty part '+PART)
deps=bpy.context.evaluated_depsgraph_get()
panel_skin=support_skin() if PART=='trophy_belt' else None
copies=[]; stats=Counter()
for ob in sources:
    ev=ob.evaluated_get(deps)
    mesh=bpy.data.meshes.new_from_object(ev,preserve_all_data_layers=True,depsgraph=deps)
    mesh.calc_loop_triangles();initial=len(mesh.loop_triangles);stats['sourceTriangles']+=initial
    target=budget(ob.name,initial)
    if not target or not initial:
        bpy.data.meshes.remove(mesh);continue
    tmp=bpy.data.objects.new('Export '+ob.name,mesh);sc.collection.objects.link(tmp)
    tmp.matrix_world=ev.matrix_world.copy()
    for group in ob.vertex_groups:tmp.vertex_groups.new(name=group.name)
    # Keep each shader's source UV and local coordinates before joining world-space objects.
    active=mesh.uv_layers.active
    if active:
        uv=np.empty(2*len(mesh.loops),'f');active.data.foreach_get('uv',uv)
        uv2=mesh.uv_layers.get('Painted UV') or mesh.uv_layers.new(name='Painted UV');uv2.data.foreach_set('uv',uv)
    pos=mesh_coords(mesh)
    for label,values in [('Paint object',pos),('Paint generated',(pos-pos.min(0))/np.maximum(1.e-7,pos.max(0)-pos.min(0)))]:
        attr=mesh.attributes.new(label,'FLOAT_VECTOR','POINT');attr.data.foreach_set('vector',np.ascontiguousarray(values).ravel())
    if target<initial:
        mod=tmp.modifiers.new('Game silhouette budget','DECIMATE');mod.ratio=target/initial
        set_active(tmp);bpy.ops.object.modifier_apply(modifier=mod.name)
    elif ' · Forge ' in ob.name and initial>=160:
        # These authored strips have closely spaced duplicate profile samples.
        # Dissolve near-coplanar faces only within their original material band.
        mod=tmp.modifiers.new('Keep stepped plate edges','DECIMATE')
        mod.decimate_type='DISSOLVE';mod.angle_limit=math.radians(6)
        mod.delimit={'MATERIAL','SEAM','SHARP'}
        set_active(tmp);bpy.ops.object.modifier_apply(modifier=mod.name)
    mesh=tmp.data
    for v in mesh.vertices:
        if any(tmp.vertex_groups[g.group].name.lower().startswith('bip01') and g.weight>.001 for g in v.groups):continue
        world=tmp.matrix_world@v.co
        transferred=panel_skin(world) if panel_skin and ob.name.startswith(('Guard banks','Overlapping hip hide','Broken underfur')) else group_fallback(world)
        for bone,w in transferred:
            if w>0:(tmp.vertex_groups.get(bone) or tmp.vertex_groups.new(name=bone)).add([v.index],w,'REPLACE')
    copies.append(tmp)
for ob in originals:
    ob.hide_render=True
# An identity active object keeps the joined asset in mannequin world space.
holder=bpy.data.objects.new('Game '+PART,bpy.data.meshes.new('Joined '+PART))
sc.collection.objects.link(holder);set_active(holder)
for ob in copies:ob.select_set(True)
bpy.ops.object.join()
mesh=holder.data
# Zero-area triangles or isolated construction vertices need no texels.
uv=mesh.uv_layers.new(name='Game atlas')
mesh.uv_layers.active=uv
set_active(holder);bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66),island_margin=.003,area_weight=.52,correct_aspect=True)
bpy.ops.object.mode_set(mode='OBJECT')
res=2048 if PART=='trophy_belt' else 1024
unique={m for m in mesh.materials if m}
materials={}
def guardhair_source(mat):
    """Match the artist's shared RGBA map and optional constant linear tint. Other graphs keep their bake."""
    if not mat.node_tree:return None
    shader=next((n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED'),None)
    if not shader or not shader.inputs['Alpha'].is_linked:return None
    alpha=shader.inputs['Alpha'].links[0].from_socket
    image=alpha.node
    if image.type!='TEX_IMAGE' or not image.image or image.image.name!='guardhair.png' or alpha.name!='Alpha':return None
    if not shader.inputs['Base Color'].is_linked or image.inputs['Vector'].is_linked:return None
    color=shader.inputs['Base Color'].links[0].from_socket
    if color.node==image:return (image.image,(1.,1.,1.))
    mix=color.node
    if mix.type!='MIX_RGB' or mix.blend_type!='MULTIPLY' or mix.inputs[0].is_linked or mix.inputs[0].default_value!=1:return None
    if not mix.inputs[1].is_linked or mix.inputs[1].links[0].from_node!=image or mix.inputs[2].is_linked:return None
    return image.image,tuple(round(v,5) for v in mix.inputs[2].default_value[:3])

fur_source={}
fur_tints=[]
if PART.startswith(('bracer','pauldron')) or PART=='boots':
    # Every item must address the same tint cells, including one exported by itself.
    for m in fitted_limb_materials:
        source=guardhair_source(m)
        if source:fur_source[m]=source
    fur_tints=sorted({tint for _,tint in fur_source.values()})
fur_columns=math.ceil(math.sqrt(len(fur_tints))) if fur_tints else 0
def category(mat):
    if 'keratin' in mat.name:return 'horn'
    bs=next((node for node in mat.node_tree.nodes if node.type=='BSDF_PRINCIPLED'),None)
    if bs and bs.inputs['Metallic'].default_value>=.36:return 'metal'
    return 'hide'
for mat in unique:
    nt=mat.node_tree
    if not nt:continue
    old_nodes=list(nt.nodes)
    shader=next((n for n in old_nodes if n.type=='BSDF_PRINCIPLED'),None)
    output=next((n for n in old_nodes if n.type=='OUTPUT_MATERIAL' and n.is_active_output),None)
    if not shader or not output:raise ValueError('Unsupported surface '+mat.name)
    uvnode=nt.nodes.new('ShaderNodeUVMap');uvnode.uv_map='Painted UV'
    for n in old_nodes:
        if n.type=='TEX_IMAGE' and not n.inputs['Vector'].is_linked:nt.links.new(uvnode.outputs['UV'],n.inputs['Vector'])
        if n.type=='TEX_COORD':
            for socket,attr in [('Generated','Paint generated'),('Object','Paint object'),('UV',None)]:
                links=list(n.outputs[socket].links)
                if not links:continue
                if attr:
                    source=nt.nodes.new('ShaderNodeAttribute');source.attribute_name=attr
                    src=source.outputs['Vector']
                else:src=uvnode.outputs['UV']
                for l in links:nt.links.new(src,l.to_socket)
    emit=nt.nodes.new('ShaderNodeEmission')
    nt.links.new(emit.outputs[0],output.inputs['Surface'])
    dest=nt.nodes.new('ShaderNodeTexImage');nt.nodes.active=dest
    cut=shader.inputs['Alpha'].is_linked or shader.inputs['Alpha'].default_value<1
    materials[mat]=(shader,emit,dest,'fur' if cut else category(mat))
def emission(channel):
    img=bpy.data.images.new('Bake '+channel,width=res,height=res,alpha=False,float_buffer=True)
    for mat,(shader,emit,dest,_) in materials.items():
        nt=mat.node_tree;src=shader.inputs[channel];pin=emit.inputs['Color']
        for link in list(pin.links):nt.links.remove(link)
        if src.is_linked:nt.links.new(src.links[0].from_socket,pin)
        else:
            col=src.default_value;pin.default_value=tuple(col) if channel=='Base Color' else (col,col,col,1)
        dest.image=img;nt.nodes.active=dest
    bpy.ops.object.bake(type='EMIT',uv_layer='Game atlas',margin=5)
    values=np.empty(res*res*4,'f');img.pixels.foreach_get(values)
    return values.reshape(res,res,4).copy()
pixels=emission('Base Color')
has_alpha=any(row[3]=='fur' for row in materials.values())
if has_alpha:pixels[:,:,3]=emission('Alpha')[:,:,0]
else:pixels[:,:,3]=1
rgb=np.clip(pixels[:,:,:3],0,1)
pixels[:,:,:3]=np.where(rgb<=.0031308,12.92*rgb,1.055*rgb**(1/2.4)-.055)
rgba=np.rint(255*np.clip(pixels[::-1],0,1)).astype('uint8')
def chunk(tag,body):
    return struct.pack('>I',len(body))+tag+body+struct.pack('>I',zlib.crc32(tag+body))
raw=b''.join(b'\0'+row.tobytes() for row in rgba)
(OUT/('barbarian_'+PART+'.png')).write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',res,res,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw,7))+chunk(b'IEND',b''))
if set(fur_source).intersection(unique):
    # Keep the eight tuft islands at authored resolution. Per-card smart-project islands
    # otherwise spend only a handful of pixels on each lock's transparent outline.
    im=next(iter(fur_source.values()))[0]
    w,h=im.size
    pixels=np.empty(w*h*4,'f');im.pixels.foreach_get(pixels)
    source=pixels.reshape(h,w,4)
    rgb=source[:,:,:3]
    linear_source=np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
    sheet=np.zeros((h*fur_columns,w*fur_columns,4),'uint8')
    for cell,tint in enumerate(fur_tints):
        y,x=divmod(cell,fur_columns)
        tile=sheet[y*h:(y+1)*h,x*w:(x+1)*w]
        linear=np.clip(linear_source*tint,0,1)
        tile[:,:,:3]=np.rint(255*np.where(linear<=.0031308,12.92*linear,1.055*linear**(1/2.4)-.055))
        tile[:,:,3]=np.rint(255*np.clip(source[:,:,3],0,1))
    raw=b''.join(b'\0'+row.tobytes() for row in sheet[::-1])
    path=OUT/('barbarian_guardhair.'+PART+'.tmp')
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w*fur_columns,h*fur_columns,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw,5))+chunk(b'IEND',b''))
    os.replace(path,OUT/'barbarian_guardhair.png')

mesh.calc_loop_triangles();co=mesh_coords(mesh)
atlas=mesh.uv_layers['Game atlas']
weights=[]
for v in mesh.vertices:
    ws=sorted([(holder.vertex_groups[g.group].name.lower(),g.weight) for g in v.groups if holder.vertex_groups[g.group].name.lower().startswith('bip01') and g.weight>.001],key=lambda gw:-gw[1])[:4]
    sm=sum(w for _,w in ws)
    ws=[(name,round(w/sm,6)) for name,w in ws] if ws else group_fallback(v.co)
    weights.append(ws)
# Undo the mannequin's relaxed shoulder for worn forearms.
if PART.startswith(('bracer', 'pauldron')):
    sg=-1 if PART.endswith('left') else 1;pivot=np.array((sg*10.8,1.3,109))
    angle=sg*.105;rot=np.array(Matrix.Rotation(angle,3,'Y'))
    co=(co-pivot)@rot.T+pivot
elif PART=='helm':
    # The fitting scene mounts this Breton face upright. The retail head socket
    # pitches it 7.5 degrees. Registered on the matching 290 face vertices from
    # base_anim.nif; this is the rigid transform between those two face frames.
    rot=np.array(Matrix.Rotation(math.radians(-7.5),3,'X'))
    co=co@rot.T+np.array((.0469997,-14.7145472,.5346269))
else:rot=np.identity(3)
groups={}
for face in mesh.loop_triangles:
    mat=mesh.materials[face.material_index]
    cls=materials[mat][3]
    direct=mat in fur_source
    group_key=(cls,direct)
    if group_key not in groups:
        group=dict(kind=cls,positions=[],normals=[],uvs=[],indices=[],weights=[])
        if direct:group['sourceTexture']='barbarian_guardhair.dds'
        groups[group_key]=({},group)
    table,group=groups[group_key]
    if direct:cell_y,cell_x=divmod(fur_tints.index(fur_source[mat][1]),fur_columns)
    for li in face.loops:
        vi=mesh.loops[li].vertex_index
        n=tuple(round(float(x),4) for x in rot@np.array(mesh.corner_normals[li].vector))
        if direct:
            u,v=mesh.uv_layers['Painted UV'].data[li].uv
            uv=(round((u+cell_x)/fur_columns,6),round((v+cell_y)/fur_columns,6))
        else:uv=tuple(round(x,6) for x in atlas.data[li].uv)
        key=(vi,n,uv)
        if key not in table:
            table[key]=len(table)
            group['positions'].extend(round(float(x),5) for x in co[vi]);group['normals'].extend(n)
            group['uvs'].extend(uv);group['weights'].append(weights[vi])
        group['indices'].append(table[key])
result=[g for _,g in groups.values()]
stats['triangles']=sum(len(g['indices'])//3 for g in result)
stats['vertices']=sum(len(g['weights']) for g in result)
stats['draws']=len(result)
with gzip.open(OUT/(PART+'.json.gz'),'wt',encoding='utf-8') as f:json.dump(result,f,separators=(',',':'))
(OUT/(PART+'.stats.json')).write_text(json.dumps(dict(stats)))
print('BARBARIAN',PART,dict(stats),flush=True)

