"""Generate the Spider_Final game mesh and authored actions. Pass the scan GLB after --."""
import json
import sys
import math
from pathlib import Path
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, Quaternion

source, = sys.argv[sys.argv.index('--') + 1:]
out = Path.cwd() / 'src/assets/spider'
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

def select(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()))
high = next(o for o in bpy.context.selected_objects if o.type == 'MESH')
world = high.matrix_world.copy()
high.parent = None
high.matrix_world = Matrix.Identity(4)
world = Matrix.Rotation(math.pi / 2, 4, 'X') @ world
high.data.transform(world)
high.data.update()
low = high.copy()
low.data = high.data.copy()
scene.collection.objects.link(low)
bm = bmesh.new()
bm.from_mesh(low.data)
bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.000004)
bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context='VERTS')
bm.to_mesh(low.data)
bm.free()
select(low)
mod = low.modifiers.new('Game silhouette','DECIMATE')
mod.ratio = min(1,14500/max(1,len(low.data.polygons)))
bpy.ops.object.modifier_apply(modifier=mod.name)
nodes = high.data.materials[0].node_tree
bs = next(n for n in nodes.nodes if n.type=='BSDF_PRINCIPLED')
color = bs.inputs['Base Color'].links[0].from_socket
emission = nodes.nodes.new('ShaderNodeEmission')
nodes.links.new(color,emission.inputs[0])
nodes.links.new(emission.outputs[0],next(n for n in nodes.nodes if n.type=='OUTPUT_MATERIAL').inputs[0])
mesh=low
select(mesh)
mesh.name = 'Giant Spider'
mesh.data.materials.clear()
mat = bpy.data.materials.new('Painted carapace')
mat.use_nodes=True
mesh.data.materials.append(mat)
for face in mesh.data.polygons:
    face.material_index=0
    face.use_smooth=True
while mesh.data.uv_layers:
    mesh.data.uv_layers.remove(mesh.data.uv_layers[0])
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(island_margin=.004)
bpy.ops.object.mode_set(mode='OBJECT')
tex=mat.node_tree.nodes.new('ShaderNodeTexImage')
tex.image=bpy.data.images.new('Spider atlas',2048,2048,alpha=False)
mat.node_tree.nodes.active=tex
high.select_set(True)
scene.render.engine='CYCLES'
scene.cycles.samples=1
bpy.ops.object.bake(type='EMIT',use_selected_to_active=True,cage_extrusion=.003,max_ray_distance=.009,margin=8)
bpy.data.objects.remove(high,do_unlink=True)
shader=mat.node_tree.nodes.get('Principled BSDF')
mat.node_tree.links.new(tex.outputs[0],shader.inputs['Base Color'])
shader.inputs['Roughness'].default_value=.9
tex.image.pack()

# Dorsal landmarks on the scan's 1.10-unit-wide orthographic projection.
# Sample depth on each limb independently; the scan is asymmetric.
mesh.data.validate(clean_customdata=False)
p=np.array([v.co[:] for v in mesh.data.vertices])
def landmark(u,v):
    x,y=(u-250)*.0022,(250-v)*.0022
    distance=(p[:,0]-x)**2+(p[:,1]-y)**2
    near=np.argpartition(distance,12)[:12]
    return np.array([x,y,np.median(p[near,2])])

# The hind limbs of the scan contain doubled spurs and ventral folds.
# Reconstruct all eight from the clean front pair of walking legs. Retain the painted surface and UV corners of each donor.
axis=-.026
x,y,z=p.T
rad=np.interp(y,[-.50,-.477,-.44,-.37,-.29,-.20,-.13,-.08,-.035,.04,.10,.155,.19,.265],
              [0,.015,.083,.138,.162,.159,.133,.105,.113,.108,.103,.086,.068,.058])
coremask=(abs(x-axis)<rad+.009)&(z>-.081)&(y<.273)
uv=mesh.data.uv_layers.active.data
faces=[tuple(f.vertices) for f in mesh.data.polygons]
uvfaces=[tuple(tuple(uv[j].uv) for j in f.loop_indices) for f in mesh.data.polygons]
coords=[]
polys=[]
corners=[]
owners=[]
def add_surface(mask,points,owner):
    lookup={}
    for face,uvface in zip(faces,uvfaces):
        if not all(mask[j] for j in face): continue
        indices=[]
        for j in face:
            if j not in lookup:
                lookup[j]=len(coords)
                coords.append(points[j])
                owners.append(owner)
            indices.append(lookup[j])
        polys.append(indices)
        corners.extend(uvface)

add_surface(coremask,p,'core')
chains={}
# Target centrelines in bind space. Each socket sits inside the original
# coxa. The four knees fan out, with the tarsi resting on a common plane.
shape=[
    [( .083,.060,.110),(.228,.186,.230),(.310,.277,.106),(.344,.373,-.179)],
    [( .091,.015,.106),(.282,.099,.203),(.382,.129,.071),(.459,.176,-.179)],
    [( .094,-.050,.110),(.290,-.126,.200),(.402,-.174,.062),(.455,-.215,-.179)],
    [( .083,-.097,.098),(.210,-.247,.182),(.277,-.331,.055),(.311,-.415,-.179)]]
for sign,side in ((-1,'L'),(1,'R')):
    pixels=([(194,231),(158,211),(114,157),(119,31)] if sign<0 else
            [(281,231),(323,210),(363,157),(364,27)])
    template=np.array([landmark(*v) for v in pixels])
    distances=[]
    factors=[]
    for a,b in zip(template,template[1:]):
        v=b-a
        u=np.clip((p-a)@v/(v@v),0,1)
        distances.append(np.linalg.norm(p-a-u[:,None]*v,axis=1))
        factors.append(u)
    distances=np.array(distances).T
    segment=distances.argmin(1)
    amount=np.array(factors).T[np.arange(len(p)),segment]
    mask=(distances.min(1)<.064)&(sign*(x-axis)>.083)&(y>.038)
    for idx,points in enumerate(shape):
        family=f'Leg{idx+1}.{side}'
        target=np.array(points)
        target[:,0]=axis+sign*target[:,0]
        chains[family]=target
        placed=p.copy()
        tangents=np.diff(template,axis=0)
        newdirs=np.diff(target,axis=0)
        turns=[Vector(v).rotation_difference(Vector(d)) for v,d in zip(tangents,newdirs)]
        # Smooth the transported cross section across each joint.
        for j in np.flatnonzero(mask):
            k=segment[j];u=amount[j]
            ring=p[j]-(template[k]+tangents[k]*u)
            twist=turns[k]
            if u<.24 and k>0: twist=turns[k-1].slerp(twist,.5+.5*u/.24)
            if u>.76 and k<2: twist=twist.slerp(turns[k+1],.5*(u-.76)/.24)
            placed[j]=target[k]+newdirs[k]*u+np.array(twist@Vector(ring))*(1-.055*idx)
        add_surface(mask,placed,family)
    fang=[(224,195),(217,163),(229,137)] if sign<0 else [(250,195),(255,163),(244,136)]
    chains[f'Fang.{side}']=np.array([landmark(*v) for v in fang])
new=bpy.data.meshes.new('Restored spider')
new.from_pydata(coords,[],polys)
new.materials.append(mat)
uvmap=new.uv_layers.new()
uvmap.data.foreach_set('uv',np.asarray(corners,np.float32).ravel())
for face in new.polygons: face.use_smooth=True
mesh.data=new
p=np.array(coords)
owners=np.array(owners)
arm=bpy.data.armatures.new('Spider skeleton')
rig=bpy.data.objects.new('Spider rig',arm)
scene.collection.objects.link(rig)
select(rig)
bpy.ops.object.mode_set(mode='EDIT')
def bone(name,a,b,parent=None):
    e=arm.edit_bones.new(name)
    e.head=a
    e.tail=b
    if parent: e.parent=arm.edit_bones[parent]
    return name

core=np.array([[-.026,-.10,.085],[-.026,.155,.096]])
abd=np.array([core[0],[-.026,-.40,.074]])
parts=[(bone('Body',*core),*core),(bone('Abdomen',*abd,'Body'),*abd)]
for family,path in chains.items():
    parent='Body'
    for k,(a,b) in enumerate(zip(path,path[1:])):
        parent=bone(f'{family}.{k}',a,b,parent)
        parts.append((parent,a,b))
bpy.ops.object.mode_set(mode='OBJECT')
# Treat the wide abdomen as an ellipsoid; its skin is close to the rear
# thigh in the dorsal view but should remain attached to its own plate.
x,y,z=p.T
dist=[]
for name,a,b in parts:
    direction=b-a
    t=np.clip((p-a)@direction/(direction@direction),0,1)
    d=np.linalg.norm(p-a-t[:,None]*direction,axis=1)
    if name in ('Body','Abdomen'):
        radius=.075 if name=='Body' else .143
        d=np.maximum(.001,d-radius*np.sin(np.pi*(.10+.80*t))**.45)
        if name=='Body': d[y>.162]+=(y[y>.162]-.162)*2
    if name.startswith('Leg'):
        family=name.rsplit('.',1)[0]
        d[owners!=family]=5
    else:
        d[owners!='core']=5
    dist.append(d)
dist=np.array(dist).T
order=np.argsort(dist,axis=1)[:,:4]
weights=np.exp(-((np.take_along_axis(dist,order,axis=1)-dist.min(1)[:,None])/.016)**2)
weights/=weights.sum(1)[:,None]
groups=[mesh.vertex_groups.new(name=n) for n,_,_ in parts]
for i in range(len(p)):
    for j,w in zip(order[i],weights[i]):
        if w>.00001: groups[j].add([i],float(w),'REPLACE')
mesh.parent=rig
mesh.modifiers.new('Skin','ARMATURE').object=rig

def ease(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)
def curve(t,keys):
    for (a,va),(b,vb) in zip(keys,keys[1:]):
        if t<=b: return va+(vb-va)*ease((t-a)/(b-a))
    return keys[-1][1]
def rot(axis,angle):
    return Quaternion(Vector(axis),math.radians(angle))

def solve(chain,start,goal,pole):
    # Three-link FABRIK, seeded from the knee on the outward side on every
    # sample. Links keep their scanned lengths and the foot tracks the goal.
    q=[Vector(v) for v in chain]
    lengths=[(b-a).length for a,b in zip(q,q[1:])]
    q=[start+(v-q[0]) for v in q]
    q[2]+=pole
    for _ in range(12):
        q[-1]=goal.copy()
        for k in (2,1,0):
            q[k]=q[k+1]+(q[k]-q[k+1]).normalized()*lengths[k]
        q[0]=start.copy()
        for k in range(3):
            q[k+1]=q[k]+(q[k+1]-q[k]).normalized()*lengths[k]
    return q

timeline=json.loads(Path('src/characters/mobile/spiderAttacks.json').read_text())
durations={'Idle':60,'Walk':26,'Hurt':14,'Fatal':9,'Death':28}
durations.update({clip:keys[-1] for clip,keys in timeline.items()})
scene.frame_start=1
rig.animation_data_create()
basis={b.name:b.matrix_local.to_quaternion() for b in arm.bones}
floor=-.185
bodyhead=arm.bones['Body'].head_local
for clip,length in durations.items():
    action=bpy.data.actions.new(clip)
    action.use_fake_user=True
    rig.animation_data.action=action
    previous={}
    for frame in range(length+1):
        phase=2*math.pi*frame/length
        walking=clip=='Walk'
        breath=math.sin(phase) if clip=='Idle' else 0
        hurt=math.sin(phase/2)*(1-frame/length) if clip=='Hurt' else 0
        death=(frame+(9 if clip=='Death' else 0))/37 if clip in ('Death','Fatal') else 0
        sink=ease((death-.08)/.63)
        curl=ease((death-.15)/.80)
        fatal=curve(death,[(0,0),(.16,1),(.48,0),(1,0)])
        load=hit=grip=0
        hooked=clip=='HookBite'
        if clip in timeline:
            _,ready,contact,follow,retract,release,end=timeline[clip]
            load=curve(frame,[(0,0),(ready-3,.93),(ready,1),(contact+1,0)])
            hit=curve(frame,[(0,0),(ready-1,0),(contact,1),(follow,.94),(release,0)])
            grip=curve(frame,[(0,0),(ready,0),(contact,1),(retract,.88),(end,0)])
        twist=(19*load-14*hit) if hooked else 0
        root_q=rot((0,0,1),twist) @ rot((1,0,0),(17 if hooked else -7)*load+(0 if hooked else 6)*hit+9*hurt+4*fatal-6*sink)
        shift=Vector((.008*walking*math.sin(phase)+(.034*load-.026*hit if hooked else 0),
                      -.055*load+.088*hit-.032*hurt,
                      .004*breath+.005*walking*math.cos(2*phase)-.026*load+.015*hit-.112*sink))
        def moved(point):
            return bodyhead+shift+root_q@(Vector(point)-bodyhead)
        orientations={}
        def key(name,q):
            parent=arm.bones[name].parent
            parent_q=orientations[parent.name] if parent else Quaternion()
            local=basis[name].inverted() @ parent_q.inverted() @ q @ basis[name]
            if name in previous: local.make_compatible(previous[name])
            previous[name]=local.copy()
            pb=rig.pose.bones[name]
            pb.rotation_quaternion=local
            pb.keyframe_insert(data_path='rotation_quaternion',frame=frame+1,group=name)
            orientations[name]=q
        key('Body',root_q)
        root=rig.pose.bones['Body']
        root.location=basis['Body'].inverted()@shift
        root.keyframe_insert(data_path='location',frame=frame+1,group='Body')
        key('Abdomen',root_q @ rot((1,0,0),2*breath+2*walking*math.sin(phase)-6*load+5*hit+4*hurt+9*sink))
        for family,path in chains.items():
            sign=-1 if '.L' in family else 1
            if family.startswith('Fang'):
                for k in range(2):
                    q=root_q @ rot((0,0,1),sign*(-19*load+23*grip+4*hurt)) @ rot((1,0,0),-12*load+(9+5*k)*hit+6*sink)
                    key(f'{family}.{k}',q)
                continue
            idx=int(family[3])-1
            gait=phase+math.pi*((idx+(sign>0))%2)
            foot=Vector(path[-1])
            # Pull the feet slightly under their knees in the standing pose.
            foot.x-=sign*.006
            foot.z=floor+.006
            foot.y+=walking*.049*math.sin(gait)
            foot.z+=walking*.050*max(0,math.cos(gait))**2
            if idx==0:
                reach=1 if not hooked or sign<0 else .30
                foot.x+=sign*reach*(.023*load-.051*grip)
                foot.y+=reach*(-.048*load+.136*hit)
                foot.z+=reach*((.22 if hooked else .095)*load+.085*grip)
            elif idx==1 and hooked and sign<0:
                foot.z+=.052*load
                foot.y+=.040*hit
            # Fold distal segments underneath the belly as support fails.
            foot.x+=sign*(-(.13+.02*idx)*curl+.025*fatal)
            foot.y-=float(path[-1][1]-path[0][1])*.47*curl
            foot.z+=.007*curl+(.019 if idx<2 else 0)*fatal
            q=solve(path,moved(path[0]),foot,Vector((sign*.025,0,.050-.085*sink)))
            parent_q=root_q
            for k,(a,b) in enumerate(zip(path,path[1:])):
                aim=(parent_q@Vector(b-a)).rotation_difference(q[k+1]-q[k]) @ parent_q
                key(f'{family}.{k}',aim)
                parent_q=aim
    rig.animation_data.action=None
rig.animation_data.action=bpy.data.actions['Idle']
scene.frame_set(1)
select(mesh)
rig.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out/'spider.glb'),use_selection=True,
                          export_animation_mode='ACTIONS',export_def_bones=True,
                          export_image_format='JPEG',export_jpeg_quality=90)

