"""Generate the Tiger_Final game mesh and authored actions. Pass the scan GLB after --."""
import json
import sys
import math
from pathlib import Path
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, Quaternion

source, = sys.argv[sys.argv.index('--') + 1:]
out = Path.cwd() / 'src/assets/tiger'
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
# Give the scan one continuous exterior before simplifying. Overlapping
# sheets inside the legs can emerge through the coat when an elbow bends.
low.data.remesh_voxel_size=.004
bpy.ops.object.voxel_remesh()
mod = low.modifiers.new('Game silhouette','DECIMATE')
mod.ratio = min(1,19200/max(1,sum(len(face.vertices)-2 for face in low.data.polygons)))
bpy.ops.object.modifier_apply(modifier=mod.name)
nodes = high.data.materials[0].node_tree
bs = next(n for n in nodes.nodes if n.type=='BSDF_PRINCIPLED')
color = bs.inputs['Base Color'].links[0].from_socket
emission = nodes.nodes.new('ShaderNodeEmission')
nodes.links.new(color,emission.inputs[0])
nodes.links.new(emission.outputs[0],next(n for n in nodes.nodes if n.type=='OUTPUT_MATERIAL').inputs[0])
mesh=low
select(mesh)
mesh.name = 'Sabertooth Tiger'
mesh.data.materials.clear()
mat = bpy.data.materials.new('Striped coat')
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
for loop in mesh.data.uv_layers.active.data:
    loop.uv.y=.015+.985*loop.uv.y
tex=mat.node_tree.nodes.new('ShaderNodeTexImage')
tex.image=bpy.data.images.new('Tiger atlas',2048,2048,alpha=False)
mat.node_tree.nodes.active=tex
high.select_set(True)
scene.render.engine='CYCLES'
scene.cycles.samples=1
bpy.ops.object.bake(type='EMIT',use_selected_to_active=True,cage_extrusion=.003,max_ray_distance=.009,margin=8)
bpy.data.objects.remove(high,do_unlink=True)
shader=mat.node_tree.nodes.get('Principled BSDF')
mat.node_tree.links.new(tex.outputs[0],shader.inputs['Base Color'])
shader.inputs['Roughness'].default_value=.9
# The scan merges the original upper teeth into a narrow bridge. Replace
# its exposed span with two swept sabres emerging from the painted upper lip.
bm=bmesh.new()
bm.from_mesh(mesh.data)
bad=[v for v in bm.verts if .048<v.co.z<.087 and v.co.y>.427 and abs(v.co.x)<.034]
bmesh.ops.delete(bm,geom=bad,context='VERTS')
uvlayer=bm.loops.layers.uv.active
for sign in (-1,1):
    previous=None
    for ring in range(13):
        t=ring/12
        radius=.010*(1-t)**.70+.00035
        row=[]
        for j in range(12):
            a=2*math.pi*j/12
            row.append(bm.verts.new((sign*(.025+.006*t)+radius*.71*math.cos(a),
                                    .450-.028*t*t+radius*math.sin(a),
                                    .098-.092*t)))
        if previous:
            for j in range(12):
                h=(j+1)%12
                face=bm.faces.new((previous[j],row[j],row[h],previous[h]))
                face.smooth=True
                for loop in face.loops: loop[uvlayer].uv=(.12+.75*t,.006)
        previous=row
    tip=bm.faces.new(row[::-1])
    for loop in tip.loops: loop[uvlayer].uv=(.87,.006)
bm.to_mesh(mesh.data);bm.free()
mesh.data.validate(clean_customdata=False);mesh.data.update()
im=tex.image
rgba=np.empty(len(im.pixels),np.float32)
im.pixels.foreach_get(rgba)
strip=rgba.reshape(im.size[1],im.size[0],4)[:23]
strip[:,:,:3]=np.linspace([.63,.47,.29],[.98,.91,.72],im.size[0])[None,:,:]
strip[:,:,3]=1
im.pixels.foreach_set(rgba)
im.pack()


# The scan already faces +Y with Z up. Fit the joints in the sagittal
# plane; use the actual lateral centres of the paws for each leg.
p=np.array([v.co[:] for v in mesh.data.vertices])
x,y,z=p.T
bones={}
def add(name,start,end,parent=None):
    bones[name]=(Vector(start),Vector(end),parent)

add('Pelvis',(0,-.165,.080),(0,-.053,.091))
add('Spine',(0,-.053,.091),(0,.100,.103),'Pelvis')
add('Chest',(0,.100,.103),(0,.252,.130),'Spine')
add('Neck',(0,.252,.130),(0,.334,.148),'Chest')
add('Skull',(0,.334,.148),(0,.456,.114),'Neck')
add('Jaw',(0,.367,.096),(0,.425,.026),'Skull')
legs={}
for sign,side in [(-1,'L'),(1,'R')]:
    add('Ear.'+side,(sign*.058,.347,.177),(sign*.076,.345,.207),'Skull')
    for front,family in [(True,'Fore'),(False,'Hind')]:
        mask=(x*sign>0)&(z<-.211)&((y>0) if front else (y<0))
        mid=float(np.median(x[mask]))
        if front:
            path=[(sign*.064,.177,.150),(sign*.071,.213,.020),(mid,.184,-.074),
                  (mid,.216,-.193),(mid,.246,-.228),(mid,.290,-.229)]
            names=['Scapula','UpperArm','Forearm','Wrist','ForePaw']
            parent='Chest'
        else:
            path=[(sign*.060,-.145,.093),(sign*.072,-.105,-.010),(mid,-.192,-.111),
                  (mid,-.190,-.200),(mid,-.159,-.228),(mid,-.102,-.229)]
            names=['Thigh','Shin','Hock','Ankle','HindPaw']
            parent='Pelvis'
        chain=[]
        for n,a,b in zip(names,path,path[1:]):
            n=n+'.'+side
            add(n,a,b,parent)
            chain.append(n)
            parent=n
        legs[family+'.'+side]=chain
tail=[(0,-.180,.115),(-.009,-.237,.076),(-.023,-.280,-.002),
      (-.037,-.331,-.066),(-.047,-.388,-.110),(-.054,-.444,-.117),(-.054,-.478,-.102)]
parent='Pelvis'
for k,(a,b) in enumerate(zip(tail,tail[1:])):
    add(f'Tail{k}',a,b,parent)
    parent=f'Tail{k}'
add('Digits.L',(-.070,.253,-.228),(-.070,.280,-.231),'ForePaw.L')
add('Claws.L',(-.070,.265,-.228),(-.070,.281,-.230),'Digits.L')

arm=bpy.data.armatures.new('Sabertooth skeleton')
rig=bpy.data.objects.new('Sabertooth rig',arm)
scene.collection.objects.link(rig)
select(rig)
bpy.ops.object.mode_set(mode='EDIT')
for name,(a,b,parent) in bones.items():
    eb=arm.edit_bones.new(name);eb.head=a;eb.tail=b
    if parent: eb.parent=arm.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

# Smooth broad rib and hip volumes into the shoulders. Below the elbow
# the paw can only follow its own side. Protect upper canines from jaw weights.
names=list(bones)
dist=[]
for name,(a,b,parent) in bones.items():
    a,b=np.array(a),np.array(b)
    v=b-a
    u=np.clip((p-a)@v/(v@v),0,1)
    d=np.linalg.norm(p-a-u[:,None]*v,axis=1)
    if name in ('Digits.L','Claws.L'):
        d=np.full_like(d,5)
    elif name in ('Pelvis','Spine','Chest','Neck','Skull'):
        d-=dict(Pelvis=.042,Spine=.062,Chest=.052,Neck=.029,Skull=.044)[name]
        d+=np.clip((-.008-z)*1.9,0,.8)
        if name=='Skull':
            d-=np.clip((y-.372)*1.7,0,.13)
    elif name.startswith('Tail'):
        d+=np.maximum(0,(y+.20)*1.25)
    elif name=='Jaw':
        # The lower muzzle occupies the lower lip behind the separate sabres.
        lower=(y>.365)&(y<.429)&(z<.047+(y-.39)*.26)
        d=np.where(lower,d-.115,d+.095)
    elif name.startswith('Ear'):
        d=np.where((z>.178)&(y>.310)&(y<.374),d-.045,d+.15)
    else:
        side=-1 if name.endswith('.L') else 1
        d+=np.clip(-side*x*5,0,.5)
        d+=np.clip((.025-abs(x))*.8,0,.025)
        d+=np.maximum(0,(z-.14)*1.9)
    dist.append(d)
dist=np.array(dist).T
sabre={loop.vertex_index for loop,corner in zip(mesh.data.loops,mesh.data.uv_layers.active.data) if corner.uv.y<.014}
dist[list(sabre),:]=5
dist[list(sabre),names.index('Skull')]=0
# Relax skin influences along mesh edges rather than across the gap between
# legs. This prevents a sharp weight border on the curved shoulder surface.
skin=np.exp(-((dist-dist.min(1)[:,None])/.046)**2)
skin/=skin.sum(1)[:,None]
edges=np.array([e.vertices[:] for e in mesh.data.edges])
src,dst=np.vstack([edges,edges[:,::-1]]).T
coeff=1/np.maximum(np.linalg.norm(p[src]-p[dst],axis=1),.003)
total=np.bincount(dst,weights=coeff,minlength=len(p))
for _ in range(10):
    neighbours=np.zeros_like(skin)
    np.add.at(neighbours,dst,coeff[:,None]*skin[src])
    valid=total>0
    skin[valid]=.43*skin[valid]+.57*neighbours[valid]/total[valid,None]
def band(value,low,high):
    t=np.clip((value-low)/(high-low),0,1)
    return t*t*(3-2*t)

# Below the rib cage each ring of a leg bends around the same joint.
# Distance to the nearest bone varies across a thick paw and can give
# opposite sides of its skin very different rotations at a tight bend.
for family,chain in legs.items():
    front=family.startswith('Fore')
    side=-1 if family.endswith('.L') else 1
    along=y if front else -y
    mask=band(along,.060,.128)*(1-band(along,.27 if front else .205,.322 if front else .251))
    mask*=band(side*x,.010,.038)*(1-band(z,-.040,.095))
    joint_heights=[bones[n][0].z for n in chain[1:]]
    widths=(.088,.071,.047,.030) if front else (.082,.069,.047,.030)
    below=np.stack([1-band(z,h-w,h+w) for h,w in zip(joint_heights,widths)],axis=1)
    toe_axis=(bones[chain[-1]][0]-bones[chain[-2]][0]).normalized()
    toe_distance=(p-np.array(bones[chain[-1]][0]))@np.array(toe_axis)
    below[:,-1]=np.minimum(below[:,-2],band(toe_distance,-.035,.030))
    axial=np.column_stack([1-below[:,0],below[:,:-1]-below[:,1:],below[:,-1]])
    skin*=1-mask[:,None]
    skin[:,[names.index(n) for n in chain]]+=mask[:,None]*axial
# Keep the underside of the rib cage with the spine between the legs.
belly=(1-band(abs(x),.008,.046))*band(y,-.16,-.04)*(1-band(y,.235,.284))*band(z,-.103,-.063)*(1-band(z,-.017,.041))
skin*=1-belly[:,None]
chest=band(y,.05,.19)
skin[:,names.index('Spine')]+=belly*(1-chest)
skin[:,names.index('Chest')]+=belly*chest
# The throat overlaps the shoulder in profile and must turn with the neck.
throat=band(y,.228,.295)*band(z,-.030,.022)
for side in ('L','R'):
    columns=[names.index(n) for n in legs['Fore.'+side]]
    transfer=skin[:,columns]*throat[:,None]
    skin[:,columns]-=transfer
    skin[:,names.index('Neck')]+=transfer.sum(1)
toe_weight=skin[:,names.index('ForePaw.L')]*band(y,.250,.273)
skin[:,names.index('ForePaw.L')]-=toe_weight
skin[:,names.index('Digits.L')]=toe_weight
order=np.argsort(-skin,axis=1)[:,:4]
weights=np.take_along_axis(skin,order,axis=1)
weights/=weights.sum(1)[:,None]
groups=[mesh.vertex_groups.new(name=n) for n in names]
for i in range(len(p)):
    for j,w in zip(order[i],weights[i]):
        if w>.00001: groups[j].add([i],float(w),'REPLACE')
mesh.parent=rig
mesh.modifiers.new('Skin','ARMATURE').object=rig

# Seat four curved claw tips inside the scanned toes. They share the tooth
# atlas strip and emerge only during the rake, on one animated joint.
bm=bmesh.new()
bm.from_mesh(mesh.data)
deform=bm.verts.layers.deform.verify()
uvlayer=bm.loops.layers.uv.active
for lateral,front in [(-.094,.275),(-.076,.286),(-.060,.286),(-.040,.287)]:
    last=[]
    for ring in range(7):
        t=ring/6
        radius=.0039*(1-t)**.7+.00012
        row=[]
        for j in range(8):
            angle=2*math.pi*j/8
            v=bm.verts.new((lateral+radius*.8*math.cos(angle),
                            front-.029+.025*t,-.221-.010*t*t+radius*math.sin(angle)))
            v[deform][groups[names.index('Claws.L')].index]=1
            row.append(v)
        if last:
            for j in range(8):
                h=(j+1)%8
                face=bm.faces.new((last[j],row[j],row[h],last[h]))
                face.smooth=True
                for loop in face.loops:loop[uvlayer].uv=(.18+.61*t,.006)
        last=row
bm.to_mesh(mesh.data)
bm.free()
mesh.data.update()

def ease(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)
def curve(f,keys):
    for (a,v),(b,w) in zip(keys,keys[1:]):
        if f<=b:return v+(w-v)*ease((f-a)/(b-a))
    return keys[-1][1]
def rx(d): return Quaternion((1,0,0),math.radians(d))
def ry(d): return Quaternion((0,1,0),math.radians(d))
def rz(d): return Quaternion((0,0,1),math.radians(d))

def travel(frame,keys):
    """Monotone spline with continuous velocity through passing poses."""
    def slope(i):
        if i==0 or i==len(keys)-1:return 0
        a,b,c=keys[i-1:i+2]
        u=(b[1]-a[1])/(b[0]-a[0]);v=(c[1]-b[1])/(c[0]-b[0])
        return 2*u*v/(u+v) if u*v>0 else 0
    for i,((a,v),(b,w)) in enumerate(zip(keys,keys[1:])):
        if frame<=b:
            t=max(0,(frame-a)/(b-a))
            return v+(w-v)*ease(t)+(b-a)*t*(1-t)*((1-t)*slope(i)-t*slope(i+1))
    return keys[-1][1]

def strike_pad(pounce,front,sign,f):
    # Floor-space pad paths keep takeoff, contact and recovery steps separate.
    if pounce:
        f-=0 if (sign<0)==front else (2 if front else .8)
    def at(*keys):return travel(f,keys)
    if pounce and front:
        y=at((0,0),(13,0),(18,.038),(24,.276),(27,.302),(31,.190),(35,.190),(44,0))
        z=at((0,0),(13,0),(18,.062),(24,.192),(27,.164),(31,0),(35,0),(39,.040),(44,0))
        return Vector((0,y,z)),at((0,0),(14,0),(19,12),(24,17),(28,-8),(31,0),(35,0),(39,10),(44,0))
    if pounce:
        y=at((0,0),(20,0),(24,-.042),(26,-.039),(29,.068),(32,.178),(35,.202),(38,.202),(46,0))
        z=at((0,0),(20,0),(24,.084),(27,.137),(30,.110),(32,.060),(35,0),(38,0),(42,.046),(46,0))
        return Vector((0,y,z)),at((0,0),(17,0),(22,-35),(25,-39),(30,24),(35,0),(46,0))
    if front and sign<0:
        # Pick up beside the cheek, rake down in front of the chest, plant
        # forward under the falling shoulder, then take a separate reset step.
        x=at((0,0),(6,-.035),(14,-.127),(17.8,-.123),(20,-.055),(22.5,.065),(24,.081),(28,.054),(32,.054),(36,.008),(39,0))
        y=at((0,0),(6,.021),(14,.105),(18,.137),(20,.271),(21,.280),(23,.196),(25,.141),(28,.117),(32,.117),(39,0))
        z=at((0,0),(6,.081),(14,.289),(17.8,.310),(20,.221),(22.5,.078),(24,.063),(28,0),(32,0),(35,.042),(39,0))
        return Vector((x,y,z)),at((0,0),(7,21),(14,37),(18,28),(20,-4),(22.5,-33),(25,-13),(28,0),(35,12),(39,0))
    return Vector((0,0,0)),0

def solve_limb(rest,root,target,hint):
    # Solve the upper chain towards the pad; preserve the carpal/tarsal bend.
    chain=[root+pt-rest[0] for pt in rest]
    lengths=[(b-a).length for a,b in zip(rest,rest[1:])]
    chain[1]+=hint*min(1,(target-chain[-1]).length/.08)
    for _ in range(14):
        chain[-1]=target.copy()
        for i in reversed(range(len(lengths))):
            chain[i]=chain[i+1]+(chain[i]-chain[i+1]).normalized()*lengths[i]
        chain[0]=root.copy()
        for i,l in enumerate(lengths):
            chain[i+1]=chain[i]+(chain[i+1]-chain[i]).normalized()*l
    return chain

def strike_joint(rest,root,target):
    # Two-link IK with an explicit elbow plane and soft reach limits.
    # Keep skin clearance at full flexion and retain a bend at extension.
    upper=(rest[1]-rest[0]).length
    lower=(rest[2]-rest[1]).length
    line=target-root
    axis=line.normalized()
    distance=min(upper+lower-.001,max(.100,line.length))
    bind_axis=(rest[2]-rest[0]).normalized()
    pole=rest[1]-rest[0]
    bend=bind_axis.rotation_difference(axis) @ (pole-bind_axis*bind_axis.dot(pole)).normalized()
    along=(upper**2-lower**2+distance**2)/(2*distance)
    elbow=root+axis*along+bend*math.sqrt(max(0,upper**2-along**2))
    return [root,elbow,root+axis*distance]

timeline=json.loads(Path('src/characters/mobile/tigerAttacks.json').read_text())
durations={'Idle':64,'Walk':28,'Hurt':15,'Fatal':10,'Death':31}
durations.update({clip:keys[-1] for clip,keys in timeline.items()})
basis={b.name:b.matrix_local.to_quaternion() for b in arm.bones}
rig.animation_data_create()
scene.frame_start=1
for clip,length in durations.items():
    action=bpy.data.actions.new(clip)
    action.use_fake_user=True
    rig.animation_data.action=action
    previous={}
    for f in range(length+1):
        scene.frame_set(f+1)
        cycle=2*math.pi*f/length
        gait=1 if clip=='Walk' else 0
        idle=math.sin(cycle) if clip=='Idle' else 0
        death=(f if clip=='Fatal' else f+10)/41 if clip in ('Death','Fatal') else 0
        collapse=ease((death-.09)/.47)
        settle=ease((death-.55)/.43)
        shock=curve(death,[(0,0),(.13,1),(.41,0),(1,0)])
        hurt=curve(f,[(0,0),(4,1),(8,.7),(15,0)]) if clip=='Hurt' else 0
        pounce=clip=='Pounce';swipe=clip=='PawSwipe'
        load=launch=0
        if pounce or swipe:
            _,gather,ready,contact,follow,recover,end=timeline[clip]
            load=curve(f,[(0,0),(gather,.73),(ready,1),(contact+1,0)])
            launch=curve(f,[(0,0),(ready-1,0),(contact,1),(follow,.87),(recover,0)])
        roll=curve(death,[(0,0),(.19,9),(.51,65),(.64,95),(.76,89),(1,93)])
        pelvis_q=ry(roll) @ rz(2*gait*math.sin(cycle)) @ rx(5*shock)
        # Floor relative to the rolling pelvis before the final skin support pass.
        roll_angle=math.radians(roll)
        plane=.080-.325*abs(math.cos(roll_angle))-.108*abs(math.sin(roll_angle))
        stride=.075
        rootshift=Vector((.008*gait*math.sin(cycle),-.031*hurt,.003*idle+.008*gait*math.sin(2*cycle)))
        if pounce or swipe:
            def at(*keys):return travel(f,keys)
            if pounce:
                rootshift=Vector((0,
                    at((0,0),(13,-.044),(18,-.052),(24,.090),(28,.153),(32,.140),(39,.060),(48,0)),
                    at((0,0),(14,-.042),(18,-.045),(22,.038),(25,.084),(27,.078),(31,-.008),(33,-.027),(37,-.018),(48,0))))
                pelvis_q=rx(at((0,0),(18,-4),(23,6),(28,-1),(33,-3),(40,2),(48,0)))
                back=at((0,0),(18,-4),(23,8),(27,4),(33,-2),(48,0))
                neck=at((0,0),(16,8),(21,3),(25,-11),(32,6),(48,0))
                gape=at((0,11),(12,4),(19,-23),(22,-28),(25,9),(29,6),(36,1),(48,11))
                twist=0
            else:
                rootshift=Vector((
                    at((0,0),(12,.042),(16,.049),(19,.044),(24,.016),(29,.009),(40,0)),
                    at((0,0),(14,-.049),(17,-.039),(21,.054),(26,.065),(30,.051),(40,0)),
                    at((0,0),(13,-.032),(17,-.027),(21,-.010),(27,-.024),(40,0))))
                pelvis_q=ry(at((0,0),(14,10),(18,11),(25,1),(40,0))) @ rz(at((0,0),(14,3),(24,-4),(40,0)))
                twist=at((0,0),(14,9),(17,10),(21,-8),(25,-13),(40,0))
                back=at((0,0),(14,5),(17,5),(21,1),(26,-1),(40,0))
                neck=at((0,0),(14,-4),(18,-5),(23,-9),(30,2),(40,0))
                gape=at((0,11),(15,-6),(20,-10),(26,6),(40,11))
        world={};heads={}
        def key(name,q):
            a,b,parent=bones[name]
            pq=world[parent] if parent else Quaternion()
            heads[name]=heads[parent]+pq@(a-bones[parent][0]) if parent else a+rootshift
            local=basis[name].inverted() @ pq.inverted() @ q @ basis[name]
            if name in previous: local.make_compatible(previous[name])
            previous[name]=local.copy()
            pb=rig.pose.bones[name];pb.rotation_quaternion=local
            pb.keyframe_insert(data_path='rotation_quaternion',frame=f+1,group=name)
            world[name]=q
        key('Pelvis',pelvis_q)
        root=rig.pose.bones['Pelvis'];root.location=basis['Pelvis'].inverted() @ rootshift
        root.keyframe_insert(data_path='location',frame=f+1,group='Pelvis')
        key('Spine',pelvis_q @ rx(back if pounce or swipe else 3*hurt-5*collapse))
        key('Chest',world['Spine'] @ rz(twist if swipe else 5*hurt) @ rx(back*.4 if pounce or swipe else 2*idle))
        key('Neck',world['Chest'] @ rz(-twist*.45 if swipe else 0) @ rx(neck if pounce or swipe else 6*shock-12*collapse))
        key('Skull',world['Neck'] @ rz(-twist*.36 if swipe else -9*hurt) @ rx(neck*.42 if pounce or swipe else 2*idle+8*settle))
        key('Jaw',world['Skull'] @ rx(gape if pounce or swipe else 11+2*idle-8*collapse))
        for sign,side in [(-1,'L'),(1,'R')]:
            key('Ear.'+side,world['Skull'] @ rx(3*idle-17*load-20*hurt-12*collapse) @ rz(sign*(-5*idle-11*load)))
        for family,chain in legs.items():
            front=family.startswith('Fore')
            sign=-1 if family.endswith('.L') else 1
            rest=[bones[n][0] for n in chain]+[bones[chain[-1]][1]]
            parent=bones[chain[0]][2]
            pq=world[parent]
            rootpos=heads[parent]+pq@(rest[0]-bones[parent][0])
            ph=cycle+math.pi*((sign>0)!=front)+(.27 if front else 0)
            pad=rest[-2].copy()
            pad.y+=gait*stride*math.sin(ph)
            pad.z+=gait*.043*max(0,math.cos(ph))**2
            pawpitch=gait*14*max(0,math.cos(ph))*math.sin(ph)
            if pounce or swipe:
                offset,pawpitch=strike_pad(pounce,front,sign,f)
                pad+=offset
            if death:
                # The legs fold under the chest and travel with the body's roll.
                folded=rest[-2]+Vector((-sign*.040*settle,(.072 if front else -.069)*collapse,
                                       .112*collapse+.045*settle))
                pad=bones['Pelvis'][0]+pelvis_q@(folded-bones['Pelvis'][0])+rootshift
                resting=ease((death-(.25 if sign>0 else .39))/.53)
                pad.z+=(plane+.021-pad.z)*resting
                pad.y+=resting*(.080 if front else -.065)*(.65 if sign>0 else 1)
                pad.x+=resting*(.022 if sign>0 else -.066)
            # Set the blade of the shoulder before solving elbow and wrist.
            if front:
                q=pq @ rx(9*gait*math.sin(ph)-12*load+20*pounce*launch+swipe*(18 if sign<0 else -5)*launch)
                if swipe and sign<0:
                    q=pq @ ry(at((0,0),(14,27),(17,30),(22,11),(28,0))) @ rx(at((0,0),(14,12),(17,20),(21,24),(26,9),(32,0)))
                if swipe and sign>0:
                    # The bearing shoulder glides around the rib cage while
                    # the opposite shoulder rotates into the swing.
                    blade=rest[1]-rest[0]
                    bearing=rest[1]+Vector((.008*load,.012*launch,-.012*load))
                    q=q.slerp(blade.rotation_difference(bearing-rootpos),.23)
                key(chain[0],q)
                rootpos=rootpos+q@(rest[1]-rest[0])
                pq=q
                rest=rest[1:];chain=chain[1:]
            hint=pelvis_q@Vector((sign*.008,(-.045 if front else .052),.017))
            # Work in body-roll space so the knee stays on its anatomical side.
            paw_q=pelvis_q@rx(pawpitch+collapse*(17 if front else -14))
            pastern_q=pelvis_q@rx(.45*pawpitch)
            if front and (pounce or swipe):
                reach=pad-rootpos
                extension=math.atan2(reach.y,-reach.z)-math.atan2(rest[-2].y-rest[0].y,rest[0].z-rest[-2].z)
                lifted=ease(offset.z/.06)
                pastern_q=rx(lifted*(.45*pawpitch+math.degrees(extension)*.70))
                paw_q=pelvis_q.slerp(Quaternion(),1-lifted) @ rx(pawpitch)
            elif pounce or swipe:
                # Roll off the rear toes on takeoff. Pivoting about the ankle
                # instead would drive the toe tips through the floor.
                paw_q=rx(pawpitch)
                if pawpitch<0:
                    toe=rest[-1]-rest[-2]
                    pad+=toe-paw_q@toe
            if death:
                paw_q=paw_q.slerp(rz(sign*13)@rx(2),resting)
                pastern_q=pastern_q.slerp(paw_q,.7*resting)
            ankle=pad-pastern_q@(rest[-2]-rest[-3])
            localtarget=rootpos+pelvis_q.inverted()@(ankle-rootpos)
            if pounce or swipe:
                if front:
                    solved=strike_joint(rest,rootpos,localtarget)
                else:
                    # The metatarsus carries the lifted hock forward as the
                    # stifle folds. Solve hip and knee against this lever.
                    hock_rotation=rx(.55*pawpitch+15*load-16*pounce*launch)
                    if pounce:
                        phase=f-(.8 if sign<0 else 0)
                        hock_rotation=rx(travel(phase,[(0,0),(16,21),(19,18),(24,-42),
                                                      (26,-49),(30,17),(33,24),(37,3),(42,12),(46,0)]))
                    lever=hock_rotation @ (rest[3]-rest[2])
                    solved=strike_joint(rest,rootpos,localtarget-lever)
                    solved.append(solved[-1]+lever)
            else:
                solved=solve_limb(rest[:-2],rootpos,localtarget,pelvis_q.inverted()@hint)
            for i,n in enumerate(chain[:-2]):
                direction=pelvis_q@(solved[i+1]-solved[i])
                q=(pq@(rest[i+1]-rest[i])).rotation_difference(direction) @ pq
                key(n,q);pq=q
            key(chain[-2],pastern_q)
            key(chain[-1],paw_q)
        curl=at((0,0),(13,8),(18,12),(20,2),(22,-30),(24,-34),(26,-5),(28,0)) if swipe else 0
        key('Digits.L',world['ForePaw.L'] @ rx(curl))
        key('Claws.L',world['Digits.L'])
        expose=at((0,0),(12,0),(17,.55),(19,1),(23,1),(26,0)) if swipe else 0
        claws=rig.pose.bones['Claws.L']
        claws.location=basis['Claws.L'].inverted() @ Vector((0,.026*expose,-.001*expose))
        claws.keyframe_insert(data_path='location',frame=f+1,group='Claws.L')
        for k in range(6):
            wag=(5+.9*k)*math.sin(cycle-.21*k)*bool(gait or clip=='Idle')
            name=f'Tail{k}'
            q=pelvis_q @ rz(wag+swipe*(8*load-14*launch)*(k+1)/6+8*hurt-21*settle) @ rx(-7*load+14*launch-8*shock-6*collapse)
            if pounce or swipe:
                # The scanned tail rests beside the left hock. Lift it from
                # the base before the hock extends; let the tip follow later.
                clear=travel(f-k*.35,[(0,0),(7,.68),(14,1),(24,1),(length-5,.30),(length,0)])
                clear*=1-ease((f-length+4)/4)
                q=pelvis_q @ rz(12*clear) @ rx(-(24+2*k)*clear)
            if death:
                a,b,parent=bones[name]
                start=heads[parent]+world[parent]@(a-bones[parent][0])
                v=q@(b-a)
                dz=np.clip(plane+.016-start.z,-.92*v.length,.92*v.length)
                resting=Vector((.32,-1,0)).normalized()*math.sqrt(v.length**2-dz**2)+Vector((0,0,dz))
                target=v.normalized().slerp(resting.normalized(),ease((death-.23-.035*k)/.53))
                q=v.rotation_difference(target)@q
            key(name,q)
        if death:
            # Position the rolling, deformed surface against the actual floor.
            # At the boundary the two actions evaluate precisely the same pose.
            bpy.context.view_layer.update()
            posed=mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
            coords=np.empty(len(posed.data.vertices)*3,np.float32)
            posed.data.vertices.foreach_get('co',coords)
            dz=-.245-float(coords[2::3].min())
            root.location+=basis['Pelvis'].inverted()@Vector((0,0,dz*ease(death/.12)))
            root.keyframe_insert(data_path='location',frame=f+1,group='Pelvis')
    rig.animation_data.action=None
rig.animation_data.action=bpy.data.actions['Idle']
scene.frame_set(1)
select(mesh);rig.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out/'tiger.glb'),use_selection=True,
                          export_animation_mode='ACTIONS',export_def_bones=True,
                          export_image_format='JPEG',export_jpeg_quality=90)

