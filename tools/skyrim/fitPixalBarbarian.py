"""Fit the original Pixal GLB to DFO's Morrowind rest skeleton for NIF export."""
import gzip
import json
import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector

source, work = [Path(arg).resolve() for arg in sys.argv[sys.argv.index('--') + 1:]]
work.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
obj, = [o for o in bpy.context.scene.objects if o.type == 'MESH']
material, = obj.data.materials
shader = next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
atlas = shader.inputs['Base Color'].links[0].from_node.image
print('Source atlas', tuple(atlas.size), flush=True)

bpy.context.view_layer.objects.active = obj
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
# Reconstruct a continuous outer shell before simplifying. The source carries many
# disconnected UV islands; collapsing their cut edges pulls triangles off the surface.
original = obj
obj = original.copy()
obj.data = original.data.copy()
bpy.context.scene.collection.objects.link(obj)
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
source_points = np.empty(len(original.data.vertices)*3,'f')
original.data.vertices.foreach_get('co',source_points)
source_points=source_points.reshape(-1,3)
obj.data.remesh_voxel_size=.0017
bpy.ops.object.voxel_remesh()
decimate=obj.modifiers.new('Game triangle budget','DECIMATE')
decimate.ratio=min(1.,84000/(2*len(obj.data.polygons)))
bpy.ops.object.modifier_apply(modifier=decimate.name)
# Project studio views of the untouched source onto its game surface. NIF has
# one colour map; the GLB's metallic highlights and relief survive in this map.
from mathutils.bvhtree import BVHTree
obj.hide_render = True
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=12
scene.cycles.use_denoising=True
scene.render.film_transparent=True
scene.view_settings.view_transform='AgX'
scene.world=bpy.data.worlds.new('Studio fill')
scene.world.use_nodes=True
scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.42,.42,.42,1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value=.38
cam=bpy.data.cameras.new('Orthographic sampler')
cam.type='ORTHO'
cam.ortho_scale=1.065
camera=bpy.data.objects.new('Sampler',cam)
scene.collection.objects.link(camera)
scene.camera=camera
lamps=[]
for name,power,size,offset in [('Key',275,1.1,(-1,1.6,1.5)),('Fill',95,1.35,(1.3,.8,.45)),('Rim',130,.9,(.5,-1,1.1))]:
    data=bpy.data.lights.new(name,'AREA')
    data.energy=power
    data.size=size
    light=bpy.data.objects.new(name,data)
    scene.collection.objects.link(light)
    lamps.append((light,offset))
w,h=512,1024
scene.render.resolution_x=w
scene.render.resolution_y=h
scene.render.resolution_percentage=100
center3=Vector((source_points.max(axis=0)+source_points.min(axis=0))/2)
sheet=np.zeros((2*h,4*w,4),'f')
sheet[:,:,3]=1
axes=[]
for n in range(8):
    az=math.radians(45*n)
    facing=Vector((math.sin(az),math.cos(az),0))
    right=Vector((-math.cos(az),math.sin(az),0))
    camera.location=center3+2.5*facing
    camera.rotation_euler=(-facing).to_track_quat('-Z','Y').to_euler()
    for lamp,(x,y,z) in lamps:
        lamp.location=center3+x*right+y*facing+Vector((0,0,z))
        lamp.rotation_euler=(center3-lamp.location).to_track_quat('-Z','Y').to_euler()
    frame=work/f'source-view-{n}.png'
    scene.render.filepath=str(frame)
    bpy.ops.render.render(write_still=True)
    im=bpy.data.images.load(str(frame))
    rgba=np.empty(w*h*4,'f')
    im.pixels.foreach_get(rgba)
    row,col=divmod(n,4)
    sheet[row*h:(row+1)*h,col*w:(col+1)*w,:]=rgba.reshape(h,w,4)
    axes.append((facing,right))
obj.hide_render=False
mesh=obj.data
mesh.calc_loop_triangles()
tree=BVHTree.FromObject(original,bpy.context.evaluated_depsgraph_get())
def project(co,n):
    _,right=axes[n]
    q=co-center3
    row,col=divmod(n,4)
    return ((col+.5+q.dot(right)*2/1.065)/4,(row+.5+q.z/1.065)/2)
def camera_for(co,normal):
    scores=[]
    for n,(facing,_) in enumerate(axes):
        hit=tree.ray_cast(co+facing*1.2,-facing)[0]
        depth=abs((hit-co).dot(facing)) if hit is not None else 1.
        scores.append(normal.dot(facing)-min(3,depth*160))
    return max(range(8),key=scores.__getitem__)
atlas=bpy.data.images.new('Game studio atlas',w*4,h*2,alpha=False)
height,width=sheet.shape[:2]
colors=sheet
bounds = np.array([tuple(c) for c in obj.bound_box])
center = (bounds.min(axis=0) + bounds.max(axis=0)) / 2
pixels = 760 / ((bounds[:, 2].max() - bounds[:, 2].min()) * 1.10)
joints = {row['name'].lower(): Vector(row['point']) for row in json.loads((work / 'actor.json').read_text())['joints']}

def screen(co):
    return (co.x - center[0]) * pixels, 380 - (co.z - center[2]) * pixels

def section(co, uv):
    x, p = screen(co)
    x = abs(x)
    side = 'left' if co.x < center[0] else 'right'
    r, g, b, _ = colors[int(uv.y * height) % height, int(uv.x * width) % width]
    skin = r > g * 1.16 and g > b * 1.08
    if p < 153 and (p < 88 or x < 50):
        return 'helm'
    if p < 238 and x > max(43, (p - 130) * .28 + 34):
        return None if skin and p > 203 and co.y > center[1] - .08 else 'pauldron_' + side
    if 225 <= p < 266 and x > 61:
        return None
    if 266 <= p < 391 and x > (62 if p < 320 else 78):
        return None if p > 374 and skin else 'bracer_' + side
    if 388 <= p < 425 and x > 84:
        return None
    if p >= 550:
        return 'boots'
    if p >= 298:
        return 'breeches'
    if p >= 153:
        if p < 173 and x < 30 and skin:
            return None
        return 'cuirass'
    return 'helm'

# Match belt, elbow, wrist, shoulder and collar heights independently of Pixal's proportions.
PIXEL_Y = [33, 88, 151, 172, 232, 269, 299, 387, 451, 494, 553, 725]
REST_Z = [139, 130, 114, 111, 100, 91, 85, 73.8, 56, 49, 33, 0]
def smooth(value, start, end):
    t = max(0, min(1, (value - start) / (end - start)))
    return t * t * (3 - 2 * t)

def blend(a, b, t):
    return [(bone, weight) for bone, weight in [(a, 1 - t), (b, t)] if weight > .0001]

# Source and target joint centres share the same bind pose coordinate frame.
actor=json.loads((work/'actor.json').read_text())
head=np.array(next(row for row in actor['skin'] if row['slot']=='head')['rest']).reshape(-1,3)
eye_z=head[:,2].max()-.405*np.ptp(head[:,2])
eye_y=np.percentile(head[abs(head[:,2]-eye_z)<1.4,1],95)
cloud=(source_points-center)*pixels
chains={}
for side,sign in [('l',-1),('r',1)]:
    for region,marks,names in [('arm',[(70,200),(86,116),(105,-3)],['upperarm','forearm','hand']),
                                ('leg',[(39,66),(43,-149),(47,-287)],['thigh','calf','foot'])]:
        src=[]
        for x,z in marks:
            band=cloud[(abs(cloud[:,0]-sign*x)<15)&(abs(cloud[:,2]-z)<4)]
            src.append(np.array([sign*x,np.mean(np.percentile(band[:,1],[4,96])),z]))
        bones=['bip01 '+side+' '+n for n in names]
        chains[side,region]=(src,[np.array(joints[n]) for n in bones],bones)
def limb(q,side,region):
    src,dst,bones=chains[side,region]
    i=int(q[2]<src[1][2])
    u=max(0,min(1,(q[2]-src[i][2])/(src[i+1][2]-src[i][2])))
    offset=q-(src[i]*(1-u)+src[i+1]*u)
    scaled=offset*np.array([.172,.177,.178])
    if region=='leg' and q[2]<src[-1][2]:
        scaled[2]=offset[2]*dst[-1][2]/(345+src[-1][2])
    return dst[i]*(1-u)+dst[i+1]*u+scaled,blend(bones[i],bones[i+1],smooth(u,.65,1))
def fitted(co,part):
    q=(np.array(co)-center)*pixels
    p=380-q[2]
    side='l' if q[0]<0 else 'r'
    if part=='helm':
        return [(q[0]+7.3)*.158,eye_y+1.8+(q[1]-35)*.17,eye_z+(99.5-p)*.196],[('bip01 head',1)]
    if part.startswith(('bracer','pauldron')):
        return limb(q,side,'arm')
    if part=='boots':
        return limb(q,side,'leg')
    z=float(np.interp(p,[133,168,232,298,332,455,550],[118,113,101,86,80,55,34]))
    torso=np.array([q[0]*.173,q[1]*.176+3,z])
    if part=='cuirass':
        return torso,blend('bip01 spine','bip01 spine2',smooth(z,86,111))
    leg,weights=limb(q,side,'leg')
    t=smooth(p,337,520)
    return torso*(1-t)+leg*t,([('bip01 pelvis',1-t)] if t<.9999 else [])+[(k,w*t) for k,w in weights if w*t>.0001]
groups = {}
for tri in mesh.loop_triangles:
    co = sum((mesh.vertices[v].co for v in tri.vertices), Vector()) / 3
    camera_index = camera_for(co,tri.normal)
    uv = Vector(project(co,camera_index))
    part = section(co, uv)
    if not part:
        continue
    # Color separates the glossier plates from pale fur, leather and cloth in the shared atlas.
    r, g, b, _ = colors[int(uv.y * height) % height, int(uv.x * width) % width]
    kind = 'metal' if part != 'breeches' and r < .57 and (r - b) < .13 else 'hide'
    group, indexed = groups.setdefault((part, kind), ({k: [] for k in ('positions', 'normals', 'uvs', 'indices', 'weights')}, {}))
    for vertex, loop in zip(tri.vertices, tri.loops):
        uv = project(mesh.vertices[vertex].co,camera_index)
        key = (vertex, uv)
        if key not in indexed:
            indexed[key] = len(group['weights'])
            pos, weights = fitted(mesh.vertices[vertex].co, part)
            group['positions'].extend(pos)
            group['normals'].extend(mesh.vertices[vertex].normal)
            group['uvs'].extend(uv)
            group['weights'].append(weights)
        group['indices'].append(indexed[key])

def open_visor(group):
    # Cut the actual apertures through the solid scan. Carry the sampled UV and
    # normal across each new edge so the actor's eyes and jaw can show through.
    data=np.column_stack([np.array(group['positions']).reshape(-1,3),
                          np.array(group['normals']).reshape(-1,3),
                          np.array(group['uvs']).reshape(-1,2)])
    vertices=list(data)
    output=[]
    cuts=[(-4.25,-.50,eye_z-1.4,eye_z+1.55),(.50,4.25,eye_z-1.4,eye_z+1.55),
          (-3.55,3.55,105,eye_z-2.0)]
    def split(poly,axis,value,sign):
        inside,outside=[],[]
        for j,a in enumerate(poly):
            b=poly[(j+1)%len(poly)]
            da=(a[axis]-value)*sign
            db=(b[axis]-value)*sign
            (inside if da>=0 else outside).append(a)
            if (da>0 and db<0) or (da<0 and db>0):
                v=a+(b-a)*(da/(da-db))
                inside.append(v)
                outside.append(v)
        return inside,outside
    for ids in np.array(group['indices']).reshape(-1,3):
        points=data[ids]
        lo,hi=points.min(axis=0),points.max(axis=0)
        relevant=[c for c in cuts if hi[0]>c[0] and lo[0]<c[1] and hi[2]>c[2] and lo[2]<c[3] and hi[1]>eye_y-5]
        if not relevant:
            output.extend(ids.tolist())
            continue
        polygons=[list(points)]
        for left,right,bottom,top in relevant:
            kept=[]
            for polygon in polygons:
                for axis,value,sign in [(1,eye_y-5,1),(0,left,1),(0,right,-1),(2,bottom,1),(2,top,-1)]:
                    polygon,outside=split(polygon,axis,value,sign)
                    if len(outside)>=3: kept.append(outside)
                    if len(polygon)<3: break
            polygons=kept
        for polygon in polygons:
            start=len(vertices)
            vertices.extend(polygon)
            for i in range(1,len(polygon)-1):
                output.extend([start,start+i,start+i+1])
    packed=np.array(vertices)
    group.update(positions=packed[:,:3].ravel().tolist(),normals=packed[:,3:6].ravel().tolist(),
                 uvs=packed[:,6:].ravel().tolist(),indices=output,weights=[[('bip01 head',1.)]]*len(vertices))
for (part,kind),(group,_) in groups.items():
    if part=='helm':
        open_visor(group)
parts = {}
for (part, kind), (group, _) in groups.items():
    parts.setdefault(part, []).append({'kind': kind, **group})
for part, shapes in parts.items():
    with gzip.open(work / (part + '.json.gz'), 'wt', encoding='utf8') as f:
        json.dump(shapes, f, separators=(',', ':'))
    print(part, sum(len(g['indices']) // 3 for g in shapes), flush=True)


# The white pelt reads too brightly alongside DFO's warmer leather and dark metal.
sample = colors[:, :, :3]
light = np.minimum(1, np.maximum(0, (sample.mean(axis=2) - .33) / .42))
sample *= 1 - light[:, :, None] * np.array([.10, .17, .23])
atlas.pixels.foreach_set(colors.ravel())

atlas.filepath_raw = str(work / 'pixal_barbarian.png')
atlas.file_format = 'PNG'
atlas.save()








