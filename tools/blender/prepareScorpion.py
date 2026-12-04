"""Build from two Pixal GLBs: blender -b -P tools/blender/prepareScorpion.py -- first.glb second.glb"""
import json
import sys
import math
from pathlib import Path
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, Quaternion

first, second = sys.argv[sys.argv.index('--') + 1:]
out = Path.cwd() / 'src/assets/scorpion'
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

def select(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

def surface(path, donor):
    bpy.ops.import_scene.gltf(filepath=str(Path(path).resolve()))
    high = next(o for o in bpy.context.selected_objects if o.type == 'MESH')
    world = high.matrix_world.copy()
    high.parent = None
    high.matrix_world = Matrix.Identity(4)
    if not donor:
        world = Matrix.Rotation(math.pi / 2, 4, 'X') @ world
    high.data.transform(world)
    high.data.update()
    low = high.copy()
    low.data = high.data.copy()
    scene.collection.objects.link(low)
    bm = bmesh.new()
    bm.from_mesh(low.data)
    # Keep a short overlap inside the wrist. The outer, low branch beside
    # the wrist on scan two is the front walking leg.
    def discard(v):
        x,y,z = v.co
        if donor:
            return y < .126 or abs(x) < .102
        return z < -.108 or (y > .147 and abs(x) > .052 and (abs(x) < .218 or y > .212) and z > .002)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if discard(v)],context='VERTS')
    bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.000004)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context='VERTS')
    bm.to_mesh(low.data)
    bm.free()
    select(low)
    mod = low.modifiers.new('Game silhouette','DECIMATE')
    mod.ratio = min(1,(5500 if donor else 12500)/max(1,len(low.data.polygons)))
    bpy.ops.object.modifier_apply(modifier=mod.name)
    # Separate the projection cages during baking; transform the claws after projection.
    if donor:
        shift = Matrix.Translation(Vector((3,0,0)))
        high.data.transform(shift)
        low.data.transform(shift)
    nodes = high.data.materials[0].node_tree
    bs = next(n for n in nodes.nodes if n.type=='BSDF_PRINCIPLED')
    color = bs.inputs['Base Color'].links[0].from_socket
    emission = nodes.nodes.new('ShaderNodeEmission')
    nodes.links.new(color,emission.inputs[0])
    nodes.links.new(emission.outputs[0],next(n for n in nodes.nodes if n.type=='OUTPUT_MATERIAL').inputs[0])
    return low,high

base, ref = surface(second,False)
claws, donor = surface(first,True)
select(base)
claws.select_set(True)
bpy.ops.object.join()
mesh = base
mesh.name = 'Giant Scorpion'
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
tex.image=bpy.data.images.new('Scorpion atlas',2048,2048,alpha=False)
mat.node_tree.nodes.active=tex
ref.select_set(True)
donor.select_set(True)
scene.render.engine='CYCLES'
scene.cycles.samples=1
bpy.ops.object.bake(type='EMIT',use_selected_to_active=True,cage_extrusion=.003,max_ray_distance=.009,margin=8)
for o in (ref,donor):
    bpy.data.objects.remove(o,do_unlink=True)
shader=mat.node_tree.nodes.get('Principled BSDF')
mat.node_tree.links.new(tex.outputs[0],shader.inputs['Base Color'])
shader.inputs['Roughness'].default_value=.9
tex.image.pack()
donor_indices=set()
for v in mesh.data.vertices:
    if v.co.x < 2: continue
    x,y,z=v.co
    x-=3
    sign=1 if x>0 else -1
    # Rotate the down-sloping donor hand into the original second scan's socket.
    v.co=Vector((.124*sign,.105,.043)) + Matrix.Rotation(.52,3,'X') @ Vector((x-sign*.156,y-.126,z+.119))*.83
    donor_indices.add(v.index)
mesh.data.validate(clean_customdata=False)
mesh.data.update()
p=np.array([v.co[:] for v in mesh.data.vertices])
donated=np.array([v.index in donor_indices for v in mesh.data.vertices])
chains={}
def chain(name, points, parent='Body'):
    chains[name]=(np.array(points,float),parent)

def mid_z(x,y,mask):
    d=(p[:,0]-x)**2+(p[:,1]-y)**2
    nearest=np.argsort(np.where(mask,d,np.inf))[:10]
    return np.median(p[nearest,2])

# Coordinates are dorsal landmarks on the aligned scan. Depth is sampled
# separately on each side so the joints follow the actual carapace plates.
legs=[[(.074,.039),(.185,.050),(.250,.108),(.274,.196)],
      [(.077,-.018),(.208,-.039),(.298,.010),(.337,.086)],
      [(.080,-.080),(.186,-.142),(.288,-.132),(.337,-.082)],
      [(.064,-.145),(.115,-.210),(.207,-.250),(.161,-.303)]]
for sign,side in ((-1,'L'),(1,'R')):
    for j,path in enumerate(legs):
        chain(f'Leg{j+1}.{side}',[(sign*x,y,mid_z(sign*x,y,~donated)) for x,y in path])
    path=[(.076,.070,.034),(.124,.114,.044),(.182,.208,.052),(.196,.291,.065)]
    chain('Claw.'+side,[(sign*x,y,z) for x,y,z in path])
    region=donated & (p[:,0]*sign>0)
    front=p[region,1].max()
    palm=p[region & (abs(p[:,1]-(front-.12))<.025)]
    hinge=np.median(palm,axis=0)
    hinge[0]=sign*(abs(hinge[0])-.029)
    tip=p[region & (p[:,1]>front-.095)]
    inner=tip[np.argmin(tip[:,0]*sign)]
    chain('Finger.'+side,[hinge,inner],f'Claw.{side}.2')
tail=[(0,-.209,-.024),(0,-.300,-.045),(0,-.384,-.022),(0,-.418,.043),
      (0,-.410,.121),(0,-.365,.197),(0,-.288,.257),(0,-.225,.285),(0,-.186,.248)]
chain('Tail',tail)
arm=bpy.data.armatures.new('Scorpion skeleton')
rig=bpy.data.objects.new('Scorpion rig',arm)
scene.collection.objects.link(rig)
select(rig)
bpy.ops.object.mode_set(mode='EDIT')
body=arm.edit_bones.new('Body')
body.head=(0,-.17,0)
body.tail=(0,.10,.018)
parts=[]
for name,(path,parent) in chains.items():
    for k,(a,b) in enumerate(zip(path,path[1:])):
        bone=arm.edit_bones.new(f'{name}.{k}')
        bone.head=a
        bone.tail=b
        bone.parent=arm.edit_bones[parent if k==0 else f'{name}.{k-1}']
        parts.append((bone.name,name,k,a,b))
bpy.ops.object.mode_set(mode='OBJECT')
# Assign by distance to the anatomical centerlines, with separate donor and
# central-body masks so opposing claws and the raised sting cannot share skin.
names=['Body']+[v[0] for v in parts]
dist=[]
x,y,z=p.T
for name,family,k,a,b in [('Body','Body',0,np.array([0,-.205,-.015]),np.array([0,.148,.043]))]+parts:
    delta=b-a
    t=np.clip((p-a)@delta/(delta@delta),0,1)
    d=np.linalg.norm(p-a-t[:,None]*delta,axis=1)
    if family=='Body': d=np.maximum(.001,d-.048)
    if family.startswith('Claw') or family.startswith('Finger'):
        d[donated & ((x<0) != ('.L' in name))]=5
        if family.startswith('Finger'):
            # Mobile inner digit starts beyond the split in the pincer.
            d[(~donated)|(y<a[1]-.008)|(x*np.sign(a[0])>abs(a[0])+.008)] = 5
    else: d[donated]=5
    dist.append(d)
dist=np.array(dist).T
order=np.argsort(dist,axis=1)[:,:4]
weights=np.exp(-((np.take_along_axis(dist,order,axis=1)-dist.min(1)[:,None])/.018)**2)
weights/=weights.sum(1)[:,None]
groups=[mesh.vertex_groups.new(name=n) for n in names]
for i in range(len(p)):
    for j,w in zip(order[i],weights[i]):
        if w>.00001: groups[j].add([i],float(w),'REPLACE')
mesh.parent=rig
mod=mesh.modifiers.new('Scorpion skin','ARMATURE')
mod.object=rig


def ease(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)

def curve(t,keys):
    for (a,va),(b,vb) in zip(keys,keys[1:]):
        if t<=b: return va+(vb-va)*ease((t-a)/(b-a))
    return keys[-1][1]

def rotation(axis,deg):
    return Quaternion(Vector(axis),math.radians(deg))

floor=-.133
body_bottom=np.percentile(z[order[:,0]==0],.25)
scene.frame_start=1
rig.animation_data_create()
bind={b.name:b.matrix_local.to_quaternion() for b in arm.bones}
timeline=json.loads(Path('src/characters/mobile/scorpionAttacks.json').read_text())
durations={'Idle':60,'Walk':32,'Hurt':14,'Fatal':9,'Death':34}
durations.update({clip:keys[-1] for clip,keys in timeline.items()})
for clip,duration in durations.items():
    action=bpy.data.actions.new(clip)
    action.use_fake_user=True
    rig.animation_data.action=action
    previous={}
    for frame in range(duration+1):
        t=frame/duration
        cycle=2*math.pi*t
        death=(frame if clip=='Fatal' else frame+durations['Fatal'])/43 if clip in ('Death','Fatal') else 0
        sink=ease((death-.08)/.72)
        attacking=clip in timeline
        brace=strike=pull=0
        if attacking:
            _,ready,contact,follow,retract,release,end=timeline[clip]
            brace=curve(frame,[(0,0),(ready-3,.93),(ready,1),(contact+1,0)])
            strike=curve(frame,[(0,0),(ready-1,0),(contact,1),(follow,.91),(release,0)])
            pull=curve(frame,[(0,0),(contact,0),(retract,1),(end,0)])
        recoil=math.sin(math.pi*t)*(1-t) if clip=='Hurt' else 0
        breath=math.sin(cycle) if clip=='Idle' else 0
        step=1 if clip=='Walk' else 0
        side_hit=-1 if clip=='PinchLeft' else 1 if clip=='PinchRight' else 0
        flinch=curve(death,[(0,0),(.14,1),(.45,0),(1,0)])
        bodyrot=rotation((0,0,1),side_hit*(6*brace-8*strike)) @ rotation((1,0,0),2*breath+brace*5-strike*4+10*recoil+6*flinch)
        shift=Vector((.008*step*math.sin(cycle),-.019*brace+.028*strike,
                      .004*breath+.005*step*math.sin(2*cycle)+sink*(floor+.004-body_bottom)))
        if side_hit:
            # Load the opposite legs, carry the carapace over the striking side,
            # then draw the captured target back towards the mouth.
            bodyrot=rotation((0,0,1),side_hit*(10*brace-12*strike+5*pull)) @ rotation((1,0,0),3*brace-4*strike)
            shift=Vector((side_hit*(-.015*brace+.019*strike),-.032*brace+.055*strike-.011*pull,-.010*brace+.004*strike))
        bodyhead=arm.bones['Body'].head_local
        def body_pos(pt):
            return bodyhead+shift+bodyrot@(Vector(pt)-bodyhead)
        orientations={'Body':bodyrot}
        def put(name,q):
            parent=arm.bones[name].parent
            parent_q=orientations[parent.name] if parent else Quaternion()
            local=bind[name].inverted() @ parent_q.inverted() @ q @ bind[name]
            if name in previous: local.make_compatible(previous[name])
            previous[name]=local.copy()
            pb=rig.pose.bones[name]
            pb.rotation_quaternion=local
            pb.keyframe_insert(data_path='rotation_quaternion',frame=frame+1,group=name)
            orientations[name]=q
        put('Body',bodyrot)
        root=rig.pose.bones['Body']
        root.location=bind['Body'].inverted() @ shift
        root.keyframe_insert(data_path='location',frame=frame+1,group='Body')
        for family,(path,parent) in chains.items():
            sign=-1 if '.L' in family else 1
            rest=[Vector(v) for v in path]
            dirs=[b-a for a,b in zip(rest,rest[1:])]
            targets=[]
            if family.startswith('Leg'):
                idx=int(family[3])-1
                phase=cycle+math.pi*((idx+(sign<0))%2)
                spread=ease((death-.04*idx)/.85)
                start=body_pos(rest[0])
                knee=body_pos(rest[1])+Vector((sign*.025*spread,.013*step*math.sin(phase),.012*step*max(0,math.cos(phase))))
                knee=start+(knee-start).normalized()*dirs[0].length
                foot=rest[-1]+Vector((sign*.045*spread,.034*step*math.sin(phase),0))
                foot.z=floor+.006+.031*step*max(0,math.cos(phase))**2
                # Two-link IK keeps the planted tip fixed as the carapace settles.
                axis=(foot-knee).normalized()
                length=min(dirs[1].length+dirs[2].length-.00001,max(abs(dirs[1].length-dirs[2].length+.00001),(foot-knee).length))
                reach=knee+axis*length
                projection=(length**2+dirs[1].length**2-dirs[2].length**2)/(2*length)
                hint=rest[2]-rest[1]+Vector((0,0,.033))
                normal=(hint-axis*hint.dot(axis)).normalized()
                middle=knee+axis*projection+normal*math.sqrt(max(0,dirs[1].length**2-projection**2))
                targets=[knee-start,middle-knee,reach-middle]
            elif family.startswith('Claw'):
                active=sign==side_hit
                start=body_pos(rest[0])
                for k,v in enumerate(dirs):
                    wind=brace*(1 if active else .30)
                    lunge=strike*(1 if active else -.18)
                    q=bodyrot @ rotation((0,0,1),sign*(-35*wind+35*lunge)) @ rotation((1,0,0),23*wind-8*lunge+3*breath+7*flinch)
                    if active:
                        # Left reaches low from outside; right folds the wrist high
                        # and strikes down. The elbow leads the heavy palm on both.
                        high=side_hit>0
                        delay=k*.7
                        reach=curve(frame,[(0,0),(ready-2+delay,0),(contact+delay,1),(follow,.96),(release,0)])
                        open_yaw=([43,50,31] if high else [40,57,38])[k]
                        thrust_yaw=([40,31,20] if high else [48,37,23])[k]
                        yaw=sign*(-open_yaw*brace+thrust_yaw*reach+[16,32,28][k]*pull)
                        lift=([33,48,37] if high else [15,23,11])[k]
                        pitch=lift*brace+([0,-6,-2] if high else [4,8,7])[k]*reach+[6,1,-7][k]*pull
                        q=bodyrot @ rotation((0,0,1),yaw) @ rotation((1,0,0),pitch)
                    direction=q@v
                    target_z=floor+[.086,.092,.098][k]
                    flat=rotation((0,0,1),-sign*12)@v
                    flat.z=0
                    dz=np.clip(target_z-start.z,-v.length*.86,v.length*.86)
                    settled=flat.normalized()*math.sqrt(v.length**2-dz**2)+Vector((0,0,dz))
                    direction=direction.lerp(settled,ease((death-.10-.04*k)/.73)).normalized()*v.length
                    targets.append(direction)
                    start+=direction
            elif family.startswith('Finger'):
                active=sign==side_hit
                q=orientations[parent] @ rotation((0,0,1),sign*((13*brace-18*strike)*active+3*breath-9*sink))
                if active:
                    grip=curve(frame,[(0,0),(ready-2,19),(ready+2,19),(contact,-20),(follow,-20),(retract,-13),(release,5),(end,0)])
                    q=orientations[parent] @ rotation((0,0,1),sign*grip)
                targets=[q@dirs[0]]
            else:
                start=body_pos(rest[0])
                for k,v in enumerate(dirs):
                    q=bodyrot @ rotation((1,0,0),-6*brace+2*breath+3*step*math.sin(cycle-.35*k)+8*flinch)
                    d=q@v
                    if clip=='Sting':
                        # Lift the base first, then curl the tip off the centreline.
                        coil=curve(frame,[(0,0),(ready-6+.65*k,.96),(ready,1),(contact,0)])
                        pitch=[-29,-27,-16,8,21,24,17,-8][k]
                        d=rotation((0,1,0),16*coil) @ rotation((1,0,0),pitch*coil) @ d
                        angle=math.radians([83,61,40,22,3,-16,-43,-70][k])
                        aim=Vector((.035*math.sin(k*.5),math.cos(angle),math.sin(angle))).normalized()
                        d=d.normalized().slerp(aim,strike)*v.length
                    # The tail pitches outboard before it settles, clear of the legs.
                    amount=ease((death-.025*k)/(.82-.012*k))
                    heading=math.radians(120+5*k)
                    dz=np.clip(floor+[.052,.049,.043,.039,.045,.048,.041,.018][k]-start.z,-v.length*.8,v.length*.8)
                    flat=Vector((math.sin(heading),math.cos(heading),0))*math.sqrt(v.length**2-dz**2)+Vector((0,0,dz))
                    d=d.normalized().slerp(flat.normalized(),amount)*v.length
                    targets.append(d)
                    start+=d
            for k,(v,d) in enumerate(zip(dirs,targets)):
                # Transport the parent's twist before aiming the next segment.
                parent_q=orientations[parent if k==0 else f'{family}.{k-1}']
                q=(parent_q@v).rotation_difference(d) @ parent_q
                put(f'{family}.{k}',q)
    rig.animation_data.action=None
rig.animation_data.action=bpy.data.actions['Idle']
scene.frame_set(1)
select(mesh)
rig.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out/'scorpion.glb'),use_selection=True,
                          export_animation_mode='ACTIONS',export_def_bones=True,
                          export_image_format='JPEG',export_jpeg_quality=90)

