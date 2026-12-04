"""Re-author the actions on the existing Giant Bat rig, then export its game GLB."""
from pathlib import Path
from math import sin, cos, pi, radians
import bpy
from mathutils import Vector, Euler, Quaternion

folder = Path.cwd() / 'src/assets/giant-bat'
scene_path = folder / 'Giant Bat.blend'
bpy.ops.wm.open_mainfile(filepath=str(scene_path))
rig = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
rig.animation_data_clear()
for old in list(bpy.data.actions):
    bpy.data.actions.remove(old)
scene = bpy.context.scene
# Add a distal joint to each hind limb. Transfer only the original leg's
# influence, fading across the hinge so the membrane stays attached.
for side in ('.L','.R'):
    name='Foot'+side
    if name in rig.data.bones:
        continue
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    leg=rig.data.edit_bones['Leg'+side]
    foot=rig.data.edit_bones.new(name)
    foot.head=leg.head.lerp(leg.tail,.60)
    foot.tail=leg.tail.copy()
    foot.parent=leg
    bpy.ops.object.mode_set(mode='OBJECT')
    foot_group=mesh.vertex_groups.new(name=name)
    leg_group=mesh.vertex_groups['Leg'+side]
    bone=rig.data.bones['Leg'+side]
    axis=bone.tail_local-bone.head_local
    for v in mesh.data.vertices:
        weight=next((g.weight for g in v.groups if g.group==leg_group.index),0)
        if not weight:
            continue
        along=(v.co-bone.head_local).dot(axis)/axis.length_squared
        k=max(0,min(1,(along-.44)/.33))
        if k:
            k=k*k*(3-2*k)
            foot_group.add([v.index],weight*k,'REPLACE')
            leg_group.add([v.index],weight*(1-k),'REPLACE')
# The lower torso and the inner edge of the wing should follow the hips.
# Keep the rest coordinates of both legs when introducing their common parent.
if 'Pelvis' not in rig.data.bones:
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones=rig.data.edit_bones
    hip=(bones['Leg.L'].head+bones['Leg.R'].head)*.5
    pelvis=bones.new('Pelvis')
    pelvis.head=hip+Vector((0,0,.065))
    pelvis.tail=hip
    pelvis.parent=bones['Body']
    for side in ('.L','.R'):
        bones['Leg'+side].parent=pelvis
    bpy.ops.object.mode_set(mode='OBJECT')
    skin=mesh.vertex_groups.new(name='Pelvis')
    for v in mesh.data.vertices:
        x,z=abs(v.co.x),v.co.z
        axial=max(0,min(1,(-z-.045)/.075))
        medial=max(0,min(1,(.16-x)/.09))
        envelope=axial*axial*(3-2*axial)*medial*medial*(3-2*medial)
        if not envelope:
            continue
        moved=0
        for index,w in [(g.group,g.weight) for g in v.groups]:
            source=mesh.vertex_groups[index]
            share=1 if source.name=='Body' else .28 if source.name.startswith(('Digit','Forearm')) else 0
            transfer=w*share*envelope
            if transfer:
                source.add([v.index],w-transfer,'REPLACE')
                moved+=transfer
        if moved:
            skin.add([v.index],moved,'REPLACE')
# Lower lip and mandible share the head skin in the imported sculpt.
# Fade at the cheek hinge; the nose, upper jaw and ears follow Head.
if 'Jaw' not in rig.data.bones:
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    jaw=rig.data.edit_bones.new('Jaw')
    jaw.head=(0,.053,.122)
    jaw.tail=(0,.102,.100)
    jaw.parent=rig.data.edit_bones['Head']
    bpy.ops.object.mode_set(mode='OBJECT')
    jaw_group=mesh.vertex_groups.new(name='Jaw')
    head_group=mesh.vertex_groups['Head']
    for v in mesh.data.vertices:
        x,y,z=v.co
        def ramp(u):
            u=max(0,min(1,u))
            return u*u*(3-2*u)
        share=ramp((y-.042)/.028)*ramp((.138-z)/.019)*ramp((z-.075)/.017)*ramp((.052-abs(x))/.018)
        head_weight=next((g.weight for g in v.groups if g.group==head_group.index),0)
        if share*head_weight>0:
            jaw_group.add([v.index],head_weight*share,'REPLACE')
            head_group.add([v.index],head_weight*(1-share),'REPLACE')
for b in rig.pose.bones:
    b.matrix_basis=Euler((0,0,0)).to_matrix().to_4x4()
basis = {b.name:b.bone.matrix_local.to_quaternion() for b in rig.pose.bones}
def turn(name,x=0,y=0,z=0):
    rotation=Euler(tuple(map(radians,(x,y,z)))).to_quaternion()
    rig.pose.bones[name].rotation_quaternion=basis[name].inverted() @ rotation @ basis[name]

def ease(a,b,t):
    u=max(0,min(1,(t-a)/(b-a)))
    return u*u*(3-2*u)

def aim_down(name, height):
    bpy.context.view_layer.update()
    b=rig.pose.bones[name]
    # Keep the fan pointing outwards as the parent folds; inheriting the forearm
    # twist here makes the outer digits fold across the opposite wing.
    prone=Quaternion((1,0,0),radians(-88))
    direction=prone @ (b.bone.tail_local-b.bone.head_local)
    target=Vector((direction.x,direction.y,0))
    vertical=max(-.9,min(.9,(height-b.head.z)/direction.length))
    if name.endswith('.L'):
        target=Quaternion((0,0,1),radians(-18)) @ target
    target.normalize()
    target*= (1-vertical**2)**.5
    target.z=vertical
    rotation=direction.normalized().rotation_difference(target)
    current=b.matrix.to_quaternion()
    b.rotation_quaternion=(b.rotation_quaternion @ current.inverted() @ rotation @ prone @ basis[name]).normalized()

def death_rest():
    turn('Body',-88,0,0)
    turn('Head',16)
    for sign,side in [(1,'.L'),(-1,'.R')]:
        turn('Ear'+side,-12,sign*10)
        turn('Leg'+side,9,sign*5)
        turn('Arm'+side,0,sign*5,-sign*12)
        turn('Forearm'+side,0,0,sign*20)
        for i in range(1,5): turn('Digit'+str(i)+side,0,0,sign*(i-2)*3)
    bpy.context.view_layer.update()
    verts=mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices
    floor=min(v.co.z for v,r in zip(verts,mesh.data.vertices) if abs(r.co.x)<.045)
    for side in ['.L','.R']:
        aim_down('Arm'+side,floor+.021)
        aim_down('Forearm'+side,floor+.010)
        for i in range(1,5): aim_down('Digit'+str(i)+side,floor+.006)
    return {b.name:b.rotation_quaternion.copy() for b in rig.pose.bones}

# Periodic Catmull-Rom interpolation through eight authored silhouettes.
# Columns: shoulder elevation, wrist elevation, recovery fold, chest lift.
flight_keys=[
    (28, 12,  3,-.25), (22, 18,  0,.05), (2, 12,  0,.55),
    (-23,-1,  2,.95), (-32,-17, 9,.72), (-19,-27,27,.22),
    (6,-20,40,-.48), (24,-3,24,-.68),
]
def flight_sample(t):
    step=(t%1)*len(flight_keys)
    i=int(step)
    u=step-i
    rows=[flight_keys[(i+k)%len(flight_keys)] for k in (-1,0,1,2)]
    return [b+.5*u*((c-a)+u*((2*a-5*b+4*c-d)+u*(3*b-3*c+d-a)))
            for a,b,c,d in zip(*rows)]

rest=death_rest()
# Derive the first contact from the grounded pose so the two clips share
# exactly the same boundary. Raise the far wing and turn onto the near shoulder.
def offset_world(name,axis,degrees):
    bpy.context.view_layer.update()
    b=rig.pose.bones[name]
    q=b.matrix.to_quaternion()
    b.rotation_quaternion=(b.rotation_quaternion @ q.inverted() @
                           Quaternion(axis,radians(degrees)) @ q).normalized()

offset_world('Body',(0,1,0),24)
offset_world('Arm.L',(0,1,0),-45)
offset_world('Forearm.L',(0,0,1),-26)
offset_world('Arm.R',(0,1,0),36)
offset_world('Forearm.R',(0,1,0),12)
offset_world('Head',(1,0,0),12)
offset_world('Pelvis',(0,1,0),-10)
# Keep the folded fingers above the near upper arm at impact.
for name in ('Forearm.L','Digit1.L'):
    bpy.context.view_layer.update()
    posed=mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    group=mesh.vertex_groups[name].index
    indices=[v.index for v in mesh.data.vertices if any(g.group==group and g.weight>.5 for g in v.groups)]
    low=min((posed.data.vertices[i].co.copy() for i in indices),key=lambda p:p.z)
    pivot=rig.pose.bones[name].head
    axis=(low-pivot).cross(Vector((0,0,1))).normalized()
    offset_world(name,axis,24)
offset_world('Forearm.L',(0,1,0),-30)
offset_world('Forearm.L',(1,0,0),-30)
impact={b.name:b.rotation_quaternion.copy() for b in rig.pose.bones}
for name,frames in [('Hover',24),('Approach',24),('Pursuit',32),('Swoop',24),('Hurt',15),('Fatal',21),('Fall',20),('Death',10)]:
    ad=rig.animation_data_create()
    action=bpy.data.actions.new(name)
    ad.action=action
    action.use_fake_user=True
    for frame in range(frames+1):
        t=frame/frames
        phase=0 if name=='Fatal' else 2*pi*t
        # The powered downstroke leads the wrist; recovery folds the outer span.
        wing=sin(phase+.17*sin(phase))
        wrist=sin(phase-.58)
        fold=(1-cos(phase-.42))*.5
        flight=name in ('Hover','Pursuit')
        trailing=sin(phase-.9) if flight else 0
        pitch=(-44 if name=='Pursuit' else -28) + 3*trailing if flight else 0
        wingbeat=name in ('Hover','Pursuit','Approach')
        if wingbeat:
            shoulder,wrist_angle,recovery,lift=flight_sample(t)
            pitch+=3*lift
        coil=0
        reach=0
        impulse=0
        if name=='Swoop':
            coil=ease(0,.23,t)*(1-ease(.34,.625,t))
            reach=ease(.33,.625,t)*(1-ease(.625,1,t))
            pitch=17*coil-27*reach
            wing=wing*.55-.68*coil
        if name=='Hurt':
            impulse=ease(0,.20,t)*(1-ease(.20,.94,t))
        dying=name in ('Fall','Death')
        if dying:
            wing*=1-ease(0,.35,t)
            pitch-=36*ease(0,.48,t)
        turn('Body',pitch+2*wrist+10*impulse,9*impulse+(7*ease(0,.38,t) if dying else 0))
        airborne=name in ('Hover','Pursuit','Approach','Swoop')
        load=sin(phase-.58)
        roll=3.5*sin(phase-.34) if airborne else 0
        turn('Pelvis',6*load+5*coil-4*reach if airborne else 0,roll,0)
        turn('Head',-pitch*.26+7*coil-10*reach-13*impulse,3*impulse)
        gape=ease(.03,.31,t)*(1-ease(.49,.625,t)) if name=='Swoop' else 0
        clamp=ease(.50,.625,t)*(1-ease(.70,.92,t)) if name=='Swoop' else 0
        turn('Jaw',20-49*gape+35*clamp if not dying else 0)
        for s,side in [(1,'.L'),(-1,'.R')]:
            recoil=impulse*(1 if s==1 else -.4)
            turn('Arm'+side,2*wrist,-roll*.45-s*(19*wing+9*recoil),-s*(6*fold+13*reach-9*coil))
            turn('Forearm'+side,4*wrist,-s*(12*wrist+6*recoil-12*coil),-s*(9*fold+10*reach))
            if wingbeat:
                turn('Arm'+side,3*lift,-s*shoulder,-s*.27*recovery)
                turn('Forearm'+side,.14*recovery,-s*wrist_angle,-s*recovery)
            for i in range(1,5):
                lag=sin(phase-.54-i*.13)
                turn('Digit'+str(i)+side,4*lag,-s*(2+i*.9)*lag,s*(i-2.5)*3*fold)
                if wingbeat:
                    _,tip,fan,_=flight_sample(t-.035-i*.012)
                    turn('Digit'+str(i)+side,.16*fan,-s*.20*tip,s*(i-2.5)*fan*.16)
            if name in ('Hover','Pursuit','Approach','Swoop'):
                # Gather the hind limbs on the recovery stroke. The lower joint
                # folds later than the hip, with a small left/right phase offset.
                hip=sin(phase-.85+s*.22)
                ankle=sin(phase-1.6+s*.22)
                tuck={'Hover':23,'Pursuit':34,'Approach':19,'Swoop':19}[name]
                turn('Leg'+side,tuck+(5 if name=='Pursuit' else 12)*hip+10*coil-8*reach+s*roll*.9,
                     -s*(15+7*hip)-roll*.4,s*(5+2*hip))
                turn('Foot'+side,-38-(10 if name=='Pursuit' else 21)*ankle-14*coil+12*reach,
                     s*(6+4*ankle),s*3*ankle)
            else:
                turn('Leg'+side,-5*wrist+pitch*.26+5*impulse,0,s*3*impulse)
                turn('Foot'+side)
            turn('Ear'+side,-3*wrist-14*impulse)
        if name=='Fatal':
            hit=ease(0,.23,t)
            pitch_over=ease(.22,.96,t)
            catch=ease(.20,.49,t)*(1-ease(.53,.98,t))
            turn('Body',-16+31*hit-42*pitch_over,8*hit+39*pitch_over)
            turn('Head',-23*hit+38*pitch_over,0,9*hit)
            turn('Jaw',18-36*hit+14*pitch_over)
            for sign,side in [(1,'.L'),(-1,'.R')]:
                # One membrane buckles at impact. The opposite wing makes
                # a last, incomplete power stroke as the body rolls under it.
                struck=sign==1
                turn('Arm'+side,0,sign*((48 if struck else -19)*hit+(4 if struck else 50)*catch),-sign*(27 if struck else 8)*pitch_over)
                turn('Forearm'+side,0,sign*((28 if struck else -9)*hit+12*pitch_over),-sign*(34 if struck else 14)*pitch_over)
                for digit in range(1,5):
                    turn('Digit'+str(digit)+side,0,sign*10*pitch_over,-sign*(digit-1)*7*pitch_over)
                turn('Ear'+side,-25*hit+8*pitch_over)
                turn('Leg'+side,12*hit-24*pitch_over,sign*5*hit)
        if dying:
            for b in rig.pose.bones:
                limb=b.name
                if name=='Fall':
                    # The near wing folds first; the other finishes its stroke.
                    start=.23 if limb.endswith('.R') else 0
                    b.rotation_quaternion=b.rotation_quaternion.slerp(impact[limb],((max(0,t-start)/(1-start))**1.25))
                else:
                    start,end=0,2/frames
                    if limb in ('Head','Pelvis') or limb.startswith(('Foot','Leg','Ear')):
                        start,end=1/frames,5/frames
                    if limb.endswith('.R') and limb.startswith(('Arm','Forearm','Digit')):
                        start,end=(1/frames,5/frames) if limb.startswith('Arm') else (2/frames,7/frames) if limb.startswith('Forearm') else (3/frames,1)
                    u=max(0,min(1,(t-start)/(end-start)))
                    # The torso absorbs contact immediately. The far wing accelerates
                    # into the floor, then the baked support arrests it.
                    far_wing=limb.endswith('.R') and limb.startswith(('Arm','Forearm','Digit'))
                    fraction=u*u if far_wing else 1-(1-u)**2
                    b.rotation_quaternion=impact[limb].slerp(rest[limb],fraction)
        body=rig.pose.bones['Body']
        bob=(.018 if flight else .006)*wrist*(1-ease(0,.4,t) if dying else 1)
        if name=='Death': bob=0
        if wingbeat: bob=.018*lift
        body.location=basis['Body'].inverted() @ Vector((0,.038*reach-.048*coil-.019*impulse,bob+.018*coil))
        if name=='Fatal':
            body.location=basis['Body'].inverted() @ Vector((.045*pitch_over,-.052*hit,.023*hit-.077*pitch_over))
            if frame==frames:
                fatal_end={b.name:b.rotation_quaternion.copy() for b in rig.pose.bones}
                fatal_root=body.location.copy()
        if name=='Fall':
            carry=ease(0,.74,t)
            for b in rig.pose.bones:
                b.rotation_quaternion=fatal_end[b.name].slerp(b.rotation_quaternion,carry)
            body.location=fatal_root.lerp(body.location,carry)
        body.keyframe_insert(data_path='location',frame=frame+1)
        for b in rig.pose.bones: b.keyframe_insert(data_path='rotation_quaternion',frame=frame+1,group=b.name)
    if name=='Swoop': action.pose_markers.new('hit').frame=16
    track=ad.nla_tracks.new()
    track.strips.new(name,1,action)
    track.mute=True
rig.animation_data.action=bpy.data.actions['Hover']
scene.frame_end=25
scene.frame_set(1)
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
mesh.select_set(True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(scene_path),compress=True)
bpy.ops.export_scene.gltf(filepath=str(folder/'giant-bat.glb'),use_selection=True,export_animation_mode='ACTIONS',export_def_bones=True,export_skins=True,export_image_format='JPEG',export_jpeg_quality=92)

