"Build from the game root: blender -b --python tools/blender/prepareImp.py -- path/to/model.glb."
import sys
from pathlib import Path
from math import sin, cos, pi, radians
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, Euler
from mathutils import Quaternion

root = Path.cwd()
out = root / 'src/assets/imp'
out.mkdir(parents=True,exist_ok=True)
source = sys.argv[sys.argv.index('--')+1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
mesh = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
world = mesh.matrix_world.copy()
mesh.parent = None
mesh.matrix_world = Matrix.Identity(4)
mesh.data.transform(world)
mesh.name = 'Imp'
bpy.context.view_layer.objects.active = mesh
reference=mesh.copy()
reference.data=mesh.data.copy()
bpy.context.collection.objects.link(reference)
# The scan fused the bridge into the upper lip. Restore their profile on
# both the working surface and its bake donor, using the same rest space.
coords=np.empty(len(mesh.data.vertices)*3,np.float32)
mesh.data.vertices.foreach_get('co',coords)
coords=coords.reshape(-1,3)
x,y,z=coords.T
front=np.clip((y-.036)/.023,0,1)
ridge=np.exp(-(x/.009)**2-((z-.190)/.010)**2)
lip=np.exp(-(x/.013)**2-((z-.177)/.006)**2)
socket=np.exp(-((abs(x)-.018)/.011)**2-((z-.201)/.006)**2)
cheek=np.exp(-((abs(x)-.027)/.012)**2-((z-.186)/.013)**2)
coords[:,1]+=front*(.005*ridge-.004*lip-.004*socket-.003*cheek)
for surface in (mesh,reference):
    surface.data.vertices.foreach_set('co',coords.ravel())
    surface.data.update()
for p in mesh.data.polygons:
    p.use_smooth = True
weld = mesh.modifiers.new('Coincident seams', 'WELD')
weld.merge_threshold = 0.0000018
bpy.ops.object.modifier_apply(modifier=weld.name)
# Keep the intermediate muzzle, eye sockets and lip silhouette through the
# final reduction. They occupy very few pixels in the dungeon view.
coarse=mesh.modifiers.new('Intermediate surface','DECIMATE')
coarse.ratio=min(1,72000/len(mesh.data.polygons))
bpy.ops.object.modifier_apply(modifier=coarse.name)
reduce = mesh.modifiers.new('Surface simplification', 'DECIMATE')
detail=mesh.vertex_groups.new(name='Simplification weights')
for v in mesh.data.vertices:
    x,y,z=v.co
    influence=max(0,min(1,(.13-abs(x))/.06,(z-.025)/.05,(y+.065)/.04))
    if not (abs(x)<.045 and y>.018 and .13<z<.235):
        detail.add([v.index],1-.7*influence,'REPLACE')
reduce.vertex_group=detail.name
reduce.vertex_group_factor=.013
reduce.ratio = 22000 / len(mesh.data.polygons)
bpy.ops.object.modifier_apply(modifier=reduce.name)
mesh.vertex_groups.remove(mesh.vertex_groups['Simplification weights'])
# Remove loose scanning debris. Keep disconnected horns, claws and wing ribs.
mesh.data.validate(clean_customdata=False)
bm=bmesh.new()
bm.from_mesh(mesh.data)
remaining=set(bm.verts)
debris=[]
while remaining:
    start=remaining.pop()
    component=[start]
    for v in component:
        for edge in v.link_edges:
            other=edge.other_vert(v)
            if other in remaining:
                remaining.remove(other)
                component.append(other)
    lo=np.min([v.co[:] for v in component],axis=0)
    hi=np.max([v.co[:] for v in component],axis=0)
    # Loose slivers behind the wing and the isolated scan fragments in
    # the mouth; neither the attached wing fingers nor the eyes qualify.
    wing_sliver=len(component)<=5 and lo[1]<-.04 and abs(start.co.x)>.12
    mouth_fragment=(lo[0]>-.011 and hi[0]<.011 and lo[1]>.028
                    and hi[1]<.059 and lo[2]>.147 and hi[2]<.18)
    if wing_sliver or mouth_fragment or (len(component)<8 and np.linalg.norm(hi-lo)<.009):
        debris.extend(component)
print('Debris vertices removed',len(debris))
bmesh.ops.delete(bm,geom=debris,context='VERTS')
bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
bm.to_mesh(mesh.data)
bm.free()
mesh.data.validate(clean_customdata=False)
assert len(mesh.data.polygons)<=22000, 'Imp exceeds its runtime triangle budget'
# Sample the high-resolution surface after topology changes. Interpolating
# corner normals preserves the curved highlights across the larger triangles.
normals=mesh.modifiers.new('Original surface normals','DATA_TRANSFER')
normals.object=reference
normals.use_loop_data=True
normals.data_types_loops={'CUSTOM_NORMAL'}
normals.loop_mapping='POLYINTERP_NEAREST'
bpy.ops.object.modifier_apply(modifier=normals.name)
# Edge collapse distorts the high-poly UV atlas. Bake the original color
# onto islands belonging to the simplified mesh before adjusting its palette.
mesh.data.materials[0]=reference.data.materials[0].copy()
material = mesh.data.materials[0]
nodes = material.node_tree.nodes
shader = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
albedo = shader.inputs['Base Color'].links[0].from_node
bpy.ops.object.select_all(action='DESELECT')
mesh.select_set(True)
bpy.context.view_layer.objects.active=mesh
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=radians(66),island_margin=.003)
bpy.ops.object.mode_set(mode='OBJECT')
from bpy_extras.mesh_utils import mesh_linked_uv_islands
uvs=mesh.data.uv_layers.active.data
for island in mesh_linked_uv_islands(mesh.data):
    faces=[mesh.data.polygons[i] for i in island]
    cx,cy,cz=sum((f.center for f in faces),Vector())/len(faces)
    if abs(cx)<.056 and cy>.014 and .125<cz<.25:
        for f in faces:
            for i in f.loop_indices: uvs[i].uv*=1.8
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.pack_islands(margin=.003)
bpy.ops.object.mode_set(mode='OBJECT')
for loop in mesh.data.uv_layers.active.data:
    loop.uv.y*=.99  # reserve a strip for the teeth
source_nodes=reference.data.materials[0].node_tree
source_color=source_nodes.nodes[albedo.name]
emission=source_nodes.nodes.new('ShaderNodeEmission')
output=next(n for n in source_nodes.nodes if n.type=='OUTPUT_MATERIAL')
source_nodes.links.new(source_color.outputs['Color'],emission.inputs['Color'])
front_view=Path(source).parent/'references'/'front.png'
if front_view.is_file():
    # Register the original painted eyes and nose to the scan's landmarks.
    # Fade out across the temples and cheeks, away from the frontal surface.
    picture=bpy.data.images.load(str(front_view))
    width,height=picture.size
    pixels=np.empty(width*height*4,np.float32)
    picture.pixels.foreach_get(pixels)
    pixels=pixels.reshape(height,width,4)
    # Byte-backed Image.pixels exposes encoded sRGB. FLOAT_COLOR feeds
    # the bake in linear light; writing sRGB here washes out the sockets.
    color=pixels[:,:,:3]
    color[:]=np.where(color<=.04045,color/12.92,((color+.055)/1.055)**2.4)
    x,y,z=coords.T
    u=np.clip((514-835*x)*width/1024,0,width-2)
    face_row=np.interp(z,[.138,.152,.164,.174,.19,.201,.24],[377,365,353,341,331,321,284])
    v=np.clip(height-1-face_row*height/1024,0,height-2)
    i=u.astype(int);j=v.astype(int)
    fu=(u-i)[:,None];fv=(v-j)[:,None]
    samples=(1-fv)*(pixels[j,i]*(1-fu)+pixels[j,i+1]*fu)+fv*(pixels[j+1,i]*(1-fu)+pixels[j+1,i+1]*fu)
    samples[:,3]=(.92*np.clip((.036-abs(x))/.012,0,1)*np.clip((y-.030)/.018,0,1)
                  *np.clip((z-.138)/.009,0,1)*np.clip((.239-z)/.016,0,1))
    paint=reference.data.color_attributes.new(name='Facial reference',type='FLOAT_COLOR',domain='POINT')
    paint.data.foreach_set('color',samples.astype(np.float32).ravel())
    tint=source_nodes.nodes.new('ShaderNodeVertexColor')
    tint.layer_name=paint.name
    mix=source_nodes.nodes.new('ShaderNodeMixRGB')
    for socket,output_socket in zip(mix.inputs,(tint.outputs['Alpha'],source_color.outputs['Color'],tint.outputs['Color'])):
        source_nodes.links.new(output_socket,socket)
    source_nodes.links.new(mix.outputs[0],emission.inputs['Color'])
source_nodes.links.new(emission.outputs[0],output.inputs['Surface'])
albedo.image=bpy.data.images.new('Imp projected albedo',2048,2048,alpha=False)
material.node_tree.links.remove(shader.inputs['Base Color'].links[0])
nodes.active=albedo
reference.select_set(True)
bpy.context.scene.render.engine='CYCLES'
bpy.context.scene.cycles.samples=1
bpy.ops.object.bake(type='EMIT',use_selected_to_active=True,cage_extrusion=.0025,
                    max_ray_distance=.008,margin=8)
material.node_tree.links.new(albedo.outputs['Color'],shader.inputs['Base Color'])
bpy.data.objects.remove(reference,do_unlink=True)
for key, value in [('Metallic',0),('Roughness',0.9)]:
    socket = shader.inputs[key]
    for link in list(socket.links):
        material.node_tree.links.remove(link)
    socket.default_value = value
for node in list(nodes):
    if node not in (albedo,shader) and node.type != 'OUTPUT_MATERIAL':
        nodes.remove(node)
im = albedo.image
# Compress the baked highlights to leave room for torch lighting.
rgba=np.empty(len(im.pixels),np.float32)
im.pixels.foreach_get(rgba)
rgb=rgba.reshape(-1,4)[:,:3]
rgb[:]=rgb/(1+.24*rgb)
rgb*=np.array([1.02,.92,.89])
np.clip(rgb,0,1,out=rgb)
# Two small arches share the head skin and the existing draw material.
# Taper each tooth along the jaw; seat the roots inside the scanned lips.
bm=bmesh.new()
bm.from_mesh(mesh.data)
uv_layer=bm.loops.layers.uv.active
tooth_start=len(bm.verts)
for upper in (True,False):
    for sign in (-1,1):
        for index in range(3):
            x=sign*(.0024+.0043*index)
            root_z=.174 if upper else .153
            root_y=(.069 if upper else .061)-.004*(index/2)**2
            length=(.006,.007,.013)[index] if upper else (.004,.005,.007)[index]
            ring=[bm.verts.new((x+.0025*cos(a*pi/3),root_y+.002*sin(a*pi/3),root_z)) for a in range(6)]
            tip=bm.verts.new((x*.92,root_y-.002,root_z+(-length if upper else length)))
            for a in range(6):
                verts=(ring[a],tip,ring[(a+1)%6])
                face=bm.faces.new(verts if upper else verts[::-1])
                face.smooth=True
                for loop in face.loops:
                    loop[uv_layer].uv=(.5,.998 if loop.vert==tip else .993)
bm.to_mesh(mesh.data)
bm.free()
atlas=rgba.reshape(im.size[1],im.size[0],4)
for row in range(int(.991*im.size[1]),im.size[1]):
    t=np.clip((row/im.size[1]-.992)/.006,0,1)
    atlas[row,:,:3]=np.array([.31,.21,.115])+t*np.array([.44,.40,.32])
    atlas[row,:,3]=1
im.pixels.foreach_set(rgba)
im.filepath_raw = str(Path(bpy.app.tempdir) / 'imp-albedo.png')
im.file_format = 'PNG'
im.save()
im.pack()
nodes.active = albedo
for o in list(bpy.context.scene.objects):
    if o != mesh: bpy.data.objects.remove(o,do_unlink=True)
bpy.ops.outliner.orphans_purge(do_recursive=True)

# Landmarks in the prepared mesh: the hands pass in front of the wing membrane.
arm=bpy.data.armatures.new('Imp skeleton')
rig=bpy.data.objects.new('Imp rig',arm)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active=rig
bpy.ops.object.mode_set(mode='EDIT')
segments={}
def joint(name,a,b,parent=None):
    bone=arm.edit_bones.new(name);bone.head=a;bone.tail=b
    if parent: bone.parent=arm.edit_bones[parent]
    segments[name]=(np.array(a),np.array(b))
joint('Chest',(0,0,.0),(0,0,.12))
joint('Head',(0,0,.12),(0,.035,.23),'Chest')
joint('Tail',(0,-.035,.005),(0,-.043,-.077),'Chest')
joint('TailMid',(0,-.043,-.077),(0,-.048,-.153),'Tail')
joint('TailCurl',(0,-.048,-.153),(0,-.051,-.23),'TailMid')
joint('TailTip',(0,-.051,-.23),(0,-.049,-.302),'TailCurl')
for side,k in [('.L',1),('.R',-1)]:
    def limb(n,a,b,parent):
        joint(n+side,(k*a[0],*a[1:]),(k*b[0],*b[1:]),parent if parent=='Chest' else parent+side)
    limb('Arm',(.041,0,.13),(.145,-.009,.136),'Chest')
    limb('Forearm',(.145,-.009,.136),(.211,-.009,.13),'Arm')
    limb('Hand',(.211,-.009,.13),(.266,-.012,.12),'Forearm')
    limb('Thigh',(.026,-.005,.016),(.033,-.006,-.079),'Chest')
    limb('Shin',(.033,-.006,-.079),(.045,.000,-.152),'Thigh')
    limb('Foot',(.045,.000,-.152),(.055,.042,-.184),'Shin')
    limb('Wing',(.04,-.048,.13),(.147,-.046,.215),'Chest')
    limb('Spar',(.147,-.046,.215),(.425,-.082,.139),'Wing')
    limb('Fan',(.15,-.057,.20),(.196,-.097,-.015),'Wing')
bpy.ops.object.mode_set(mode='OBJECT')
points=np.array([v.co[:] for v in mesh.data.vertices]); scores=[]
from heapq import heappop, heappush
from mathutils.kdtree import KDTree
# Skin along the surface. The hands nearly touch the wing in the rest pose.
adjacent=[[] for _ in points]
for edge in mesh.data.edges:
    i,j=edge.vertices
    distance=float(np.linalg.norm(points[i]-points[j]))
    adjacent[i].append((j,distance))
    adjacent[j].append((i,distance))
# With the shoulder excluded, the two long arms are distinct mesh islands
# in front of the membranes. Classify them by extent, independent of depth.
branch=np.zeros(len(points),dtype=int)
for sign in [1,-1]:
    remaining=set(np.flatnonzero(sign*points[:,0]>.072))
    while remaining:
        part=[remaining.pop()]
        for i in part:
            for j,_ in adjacent[i]:
                if j in remaining:
                    remaining.remove(j)
                    part.append(j)
        extent=sign*points[part,0]
        if extent.min()<.08 and extent.max()>.22:
            branch[part]=1 if extent.max()<.30 and points[part,2].min()>.10 else 2
tree=KDTree(int(np.count_nonzero(branch)))
for i in np.flatnonzero(branch):tree.insert(points[i],int(i))
tree.balance()
for i in np.flatnonzero((branch==0)&(abs(points[:,0])>.11)):
    _,nearest,_=tree.find(points[i])
    branch[i]=branch[nearest]
for n,(a,b) in segments.items():
    d=b-a;t=np.clip(((points-a)@d)/(d@d),0,1)
    delta=points-(a+t[:,None]*d);delta[:,1]*=1.6
    w=(np.sum(delta*delta,axis=1)+.00013)**-2.6
    if n.startswith('Head'): w[abs(points[:,0])>.108]=0
    if n.startswith(('Arm','Forearm','Hand')): w[(points[:,1]<-.048)|(abs(points[:,0])>.285)]=0
    if n.startswith(('Wing','Spar','Fan')):w[(points[:,1]>-.03)&(abs(points[:,0])<.27)]*=.015
    if n.startswith('Tail'):w[((abs(points[:,0])>.025) & (points[:,2]>-.205))|(points[:,2]>.025)]=0
    if n.endswith(('.L','.R')):w[points[:,0]*(1 if n.endswith('.L') else -1)<-.002]=0
    # Below the pelvis the segmented tail runs behind the dangling legs.
    # Do not let a toe follow a nearby tail joint, or vice versa.
    distal=points[:,2]<-.09
    tail=distal & (points[:,1]<-.033) & ((abs(points[:,0])<.025)|(points[:,2]<-.205))
    if n.startswith('Tail'):w[distal & ~tail]=0
    else:w[tail]=0
    allowed=w>0
    if n.startswith(('Arm','Forearm','Hand')):allowed &= branch!=2
    if n.startswith(('Wing','Spar','Fan')):allowed &= branch!=1
    distances=np.full(len(points),np.inf)
    queue=[]
    for u in np.linspace(.12,.95,12):
        delta=points-(a+u*d)
        cost=np.linalg.norm(delta,axis=1)
        cost[~allowed]=np.inf
        index=int(np.argmin(cost))
        if cost[index]<distances[index]:
            distances[index]=cost[index]
            heappush(queue,(cost[index],index))
    while queue:
        value,i=heappop(queue)
        if value>distances[i]:continue
        for j,length in adjacent[i]:
            trial=value+length
            if trial<distances[j]:
                distances[j]=trial
                heappush(queue,(trial,j))
    scores.append((distances**2+.00022)**-2.8)
weights=np.array(scores).T
valid=weights.sum(axis=1)>0
tree=KDTree(int(valid.sum()))
for i in np.flatnonzero(valid):tree.insert(points[i],int(i))
tree.balance()
# Small disconnected shells (claws, horn tips) belong to one neighbour.
# Per-vertex nearest lookup can split a single shell between hand and wing.
unbound=set(np.flatnonzero(~valid))
while unbound:
    part=[unbound.pop()]
    for i in part:
        for j,_ in adjacent[i]:
            if j in unbound:
                unbound.remove(j)
                part.append(j)
    _,nearest,_=tree.find(points[part].mean(axis=0))
    weights[part]=weights[nearest]
root_blend=np.clip((abs(points[:,0])-.072)/.026,0,1)
for k,n in enumerate(segments):
    arm_bone=n.startswith(('Arm','Forearm','Hand'))
    wing_bone=n.startswith(('Wing','Spar','Fan'))
    if not arm_bone:weights[branch==1,k]*=1-root_blend[branch==1]
    if not wing_bone:weights[branch==2,k]*=1-root_blend[branch==2]
# Keep the rear of the ribcage attached to the chest. Surface paths around
# separate shells can otherwise let a tucked knee pull the back down.
torso=np.clip((points[:,2]-.014)/.05,0,1)*np.clip((.07-abs(points[:,0]))/.026,0,1)
for k,n in enumerate(segments):
    if n.startswith(('Thigh','Shin','Foot','Tail')):
        transferred=weights[:,k]*torso
        weights[:,k]-=transferred
        weights[:,0]+=transferred
# Keep the sternum moving with the ribcage. Taper into the throat,
# shoulders and back so their joints can still move at the insertion.
def smooth_band(start,end,coord):
    t=np.clip((coord-start)/(end-start),0,1)
    return t*t*(3-2*t)
x,y,z=points.T
# The long finger and the membrane are separate surfaces in the scan.
# Use the same continuous bend across both sides of their contact line.
span=abs(x)
elbow=smooth_band(.112,.177,span)
wrist=smooth_band(.19,.231,span)
for sign,side in [(1,'.L'),(-1,'.R')]:
    blend=smooth_band(.073,.104,span)*(branch==1)*(x*sign>0)
    mass=weights.sum(axis=1)*blend
    weights*=1-blend[:,None]
    for bone,share in [('Arm',1-elbow),('Forearm',elbow-wrist),('Hand',wrist)]:
        weights[:,list(segments).index(bone+side)]+=mass*share
outer=smooth_band(.12,.23,span)
trailing=smooth_band(.01,.12,.215-z-.25*(span-.147))*(1-smooth_band(.32,.43,span))
for sign,side in [(1,'.L'),(-1,'.R')]:
    blend=smooth_band(.075,.135,span)*(x*sign>0)*((branch==2)|(span>.29))
    mass=weights.sum(axis=1)*blend
    weights*=1-blend[:,None]
    for bone,share in [('Wing',1-outer),('Spar',outer*(1-trailing)),('Fan',outer*trailing)]:
        weights[:,list(segments).index(bone+side)]+=mass*share
sternum=(smooth_band(.015,.048,z)*(1-smooth_band(.158,.19,z))
         *(1-smooth_band(.032,.077,abs(x)))*smooth_band(-.055,-.015,y))
chest_index=list(segments).index('Chest')
anchored=weights.sum(axis=1)*sternum
weights*=1-sternum[:,None]
# The chin lies in front of the throat at the same height. Let that
# surface follow the head while the sternum below it follows the chest.
neck=smooth_band(.115,.157,z+.38*np.maximum(y-.032,0))
weights[:,chest_index]+=anchored*(1-neck)
weights[:,list(segments).index('Head')]+=anchored*neck
# On the back of the shoulder the scan folds onto itself just inside the
# wing socket. Adjacent folds must share the support of the ribcage.
shoulder=(1-smooth_band(.004,.020,abs(abs(x)-.036)))*(1-smooth_band(.005,.022,abs(y+.034)))*(1-smooth_band(.007,.028,abs(z-.120)))
anchor=weights.sum(axis=1)*shoulder
weights*=1-shoulder[:,None]
weights[:,chest_index]+=anchor
# Horns and ears project over the wing roots in front view. Above the
# shoulders the entire cranial shell follows the head, including its rear.
skull=(1-smooth_band(.015,.038,span))*smooth_band(.148,.181,z)*smooth_band(-.023,-.004,y)
above_neck=set(np.flatnonzero(z>.159))
while above_neck:
    shell=[above_neck.pop()]
    for i in shell:
        for j,_ in adjacent[i]:
            if j in above_neck:
                above_neck.remove(j)
                shell.append(j)
    if span[shell].max()<.082 and y[shell].max()>-.045:
        skull[shell]=np.maximum(skull[shell],smooth_band(.159,.18,z[shell]))
anchor=weights.sum(axis=1)*skull
weights*=1-skull[:,None]
weights[:,list(segments).index('Head')]+=anchor
spine=(1-smooth_band(.010,.037,span))*smooth_band(.010,.052,z)*(1-smooth_band(.109,.153,z))
upper_back=(1-smooth_band(.013,.034,span))*smooth_band(.09,.12,z)*(1-smooth_band(.15,.17,z))*(1-smooth_band(-.032,-.005,y))
spine=np.maximum(spine,upper_back)
# The upper, central pelvis follows the trunk while the thigh pivots
# outboard. A knee must not drag the strip between the two leg sockets.
pelvis=(1-smooth_band(.009,.028,span))*smooth_band(-.015,.010,z)*smooth_band(-.042,-.022,y)
spine=np.maximum(spine,pelvis*(1-smooth_band(.028,.052,z)))
anchor=weights.sum(axis=1)*spine
weights*=1-spine[:,None]
weights[:,chest_index]+=anchor
weights[tooth_start:]=0
weights[tooth_start:,list(segments).index('Head')]=1
# Short edges in the scanned joint folds need similar weights at both
# ends. Diffuse along mesh edges so neighbouring fingers or overlapping
# wing membranes cannot exchange influences through empty space.
weights/=weights.sum(axis=1,keepdims=True)
# Blend along the right ankle towards the toes. Opposite sides of the
# same short skin fold should rotate together as the foot meets the floor.
shin=list(segments).index('Shin.R')
foot=list(segments).index('Foot.R')
ankle_mass=weights[:,shin]+weights[:,foot]
ankle_mix=smooth_band(.085,.106,-z)*smooth_band(.78,.98,ankle_mass)
foot_share=smooth_band(.102,.198,-z+.35*y)
shift=ankle_mix*(ankle_mass*foot_share-weights[:,foot])
weights[:,foot]+=shift
weights[:,shin]-=shift
edges=np.array([edge.vertices[:] for edge in mesh.data.edges])
src,dst=np.concatenate((edges,edges[:,::-1])).T
conductance=1/np.maximum(np.linalg.norm(points[src]-points[dst],axis=1),.00002)
degree=np.bincount(dst,weights=conductance,minlength=len(points))
linked=(degree>0)&(z>.065)&((branch==1)|((span<.082)&(y>-.043)))
for _ in range(5):
    neighbours=np.zeros_like(weights)
    np.add.at(neighbours,dst,weights[src]*conductance[:,None])
    weights[linked]=.5*(weights[linked]+neighbours[linked]/degree[linked,None])
top=np.argsort(weights,axis=1)[:,-4:]
values=np.take_along_axis(weights,top,axis=1)
assert np.all(values.sum(axis=1)>0), 'Unweighted imp vertices'
values/=values.sum(axis=1,keepdims=True)
groups=[mesh.vertex_groups.new(name=n) for n in segments]
for i,(idx,row) in enumerate(zip(top,values)):
    for n,w in zip(idx,row):
        if w>0:groups[n].add([i],float(w),'REPLACE')
mesh.parent=rig;mesh.modifiers.new('Skin','ARMATURE').object=rig
basis={b.name:b.bone.matrix_local.to_quaternion() for b in rig.pose.bones}
def turn(n,x=0,y=0,z=0):
    rig.pose.bones[n].rotation_quaternion=basis[n].inverted() @ Euler(tuple(map(radians,(x,y,z)))).to_quaternion() @ basis[n]
scene=bpy.context.scene;scene.render.fps=30
def ease(start,end,t):
    u=max(0,min(1,(t-start)/(end-start)))
    return u*u*(3-2*u)

# Match the lowest surface of each anatomical region to the chest support.
# A weighted vertex moves by the weighted sum of its bones' world offsets.
names=list(segments)
dominant=top[np.arange(len(points)),values.argmax(axis=1)]
contact_chain=[bone+side for side in ('.L','.R') for bone in ('Arm','Forearm','Hand')]
contact_chain+=['Shin.R','Foot.R']
joint_support={}
for name in contact_chain:
    a,b=segments[name]
    ids=np.flatnonzero(dominant==names.index(name))
    along=(points[ids]-a)@(b-a)
    joint_support[name]=ids if name.startswith(('Hand','Foot')) else ids[along>=np.median(along)]

def rotate_to_floor(floor,amount,chain=contact_chain):
    # Rotate each segment about its actual joint. The next segment sees
    # its parent's corrected pose; no joint slides away from its socket.
    for name in chain:
        bpy.context.view_layer.update()
        posed=mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
        ids=joint_support[name]
        contact=min((posed.data.vertices[i].co.copy() for i in ids),key=lambda p:p.z)
        bone=rig.pose.bones[name]
        lever=contact-bone.head
        axis=Vector((lever.y,-lever.x,0))
        if axis.length<.0001:continue
        elevation=np.arctan2(lever.z,axis.length)
        desired=np.arcsin(np.clip((floor-bone.head.z)/lever.length,-1,1))
        parent_space=bone.parent.matrix @ bone.parent.bone.matrix_local.inverted() @ bone.bone.matrix_local
        local_axis=parent_space.to_quaternion().inverted() @ axis.normalized()
        bone.rotation_quaternion=Quaternion(local_axis,float((desired-elevation)*amount)) @ bone.rotation_quaternion
def settle_on_floor(amount):
    bpy.context.view_layer.update()
    posed=mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    coords=np.empty(points.size,dtype=np.float32)
    posed.data.vertices.foreach_get('co',coords)
    z=coords[2::3]
    floor=z[dominant==names.index('Chest')].min()
    rows=[]; targets=[]
    for index,name in enumerate(names):
        if name in joint_support:continue
        ids=np.flatnonzero(dominant==index)
        if not len(ids):continue
        point=ids[z[ids].argmin()]
        row=np.zeros(len(names))
        row[top[point]]=values[point]
        rows.append(row)
        targets.append(floor-z[point])
    offsets=np.linalg.lstsq(rows,targets,rcond=.025)[0]*amount
    for index,name in enumerate(names):
        if name in joint_support:continue
        bone=rig.pose.bones[name]
        parent=bone.parent
        dz=offsets[index]-(offsets[names.index(parent.name)] if parent else 0)
        axes=(parent.matrix @ parent.bone.matrix_local.inverted() if parent else Matrix.Identity(4)) @ bone.bone.matrix_local
        bone.location+=axes.to_3x3().inverted() @ Vector((0,0,dz))
    rotate_to_floor(floor+offsets[names.index('Chest')],amount)

for clip,count in [('Hover',24),('Pursuit',24),('Approach',24),('Claw',24),('Backhand',24),('Cast',24),('Hurt',12),('Fatal',16),('Fall',20),('Death',18)]:
    for b in rig.pose.bones:b.location=(0,0,0)
    ad=rig.animation_data_create();action=bpy.data.actions.new(clip);ad.action=action;action.use_fake_user=True
    for i in range(count+1):
        t=i/count;phase=0 if clip=='Fatal' else t*2*pi;flap=sin(phase);lag=sin(phase-.65)
        melee=clip in ('Claw','Backhand')
        # Frames 0..8 load the shoulder, 8..11 hold the silhouette,
        # 11..18 drive through the target, 18..24 absorb and recover.
        claw=ease(0,8,i)*(1-ease(11,18,i)) if melee else 0
        strike=ease(11,18,i)*(1-ease(19,24,i)) if melee else 0
        cast=(1-t)**1.4 if clip=='Cast' else 0
        recoil=sin(pi*t)*(1-t) if clip=='Hurt' else 0
        drop=t if clip=='Fall' else 1 if clip=='Death' else 0
        settle=t if clip=='Death' else 0
        # +Y faces the target. Fold the arms forward at the elbow, lift the
        # knees forward and trail the ankles behind. All rotations accumulate
        # down the chain; distal motion follows the stroke with a phase lag.
        chase = clip == 'Pursuit'
        guard = clip == 'Approach'
        air = 1-drop
        lead = -1 if clip == 'Backhand' else 1
        turn('Chest',(-9-16*chase+4*guard+3*lag)*air-(68+22*ease(0,.57,settle))*drop+12*claw-18*strike+10*recoil,
             23*drop*(1-ease(0,.65,settle))+2*flap*air,lead*(28*claw-32*strike))
        turn('Head',5+8*chase-4*lag*air-7*strike-9*recoil,0,-lead*10*claw)
        for h,(bone,bend,sidebend) in enumerate([
                ('Tail',-32,9),('TailMid',-23,16),('TailCurl',-18,24),('TailTip',-11,28)]):
            wave=sin(phase-.42*h-.35)
            # Follow the pelvis through a loss of lift. The base releases
            # first; the hooked tip keeps travelling after the chest lands.
            release=ease(.10+.13*h,1.05+.18*h,drop+.75*settle)
            pitch=(bend+4*wave+5*chase)*(1-release)
            pitch+=release*(9,-4,-3,0)[h]+3*strike
            lateral=(sidebend+4*sin(phase-.5*h))*(1-release)
            lateral+=release*(29,26,17,8)[h]
            turn(bone,pitch,lateral)
            if h==0:
                # Sweep outboard at the pelvis before the knees fold back.
                sweep=Euler((radians(-20),radians(40),0)).to_quaternion()
                root_joint=rig.pose.bones[bone]
                root_joint.rotation_quaternion=basis[bone].inverted() @ sweep @ basis[bone] @ root_joint.rotation_quaternion
        for side,k in [('.L',1),('.R',-1)]:
            active=k==-lead
            sweep=sin(phase-.35*k)
            ready=guard or clip in ('Claw','Backhand')
            prep=claw if active else 0
            reach=strike if active else 0
            turn('Arm'+side,0,k*((64-16*ready+5*sweep-43*prep-38*reach-39*cast)*air+drop*(48-39*ease(.05,.72,settle))),
                 k*((8+13*ready-48*prep+58*reach+52*cast)*air+8*drop))
            turn('Forearm'+side,0,-k*((12+12*ready+12*prep)*air+7*drop),
                 k*((79+7*k+12*ready-64*reach-59*cast+7*lag)*air+drop*(35-24*ease(.15,.83,settle))))
            turn('Hand'+side,(-12+8*lag-18*reach)*air,k*(8+9*cast),k*(9+14*prep-16*reach))
            turn('Wing'+side,2*lag*air,-k*(27*flap*air+(30 if active else 12)*drop*(1-settle)),k*4*lag*air)
            turn('Spar'+side,0,-k*15*lag*air,-k*18*(1-cos(phase))*.5*air)
            turn('Fan'+side,0,-k*8*sin(phase-.9)*air,k*8*lag*air)
            tuck=(36+3*k+8*guard+7*sweep-13*chase)*air
            turn('Thigh'+side,tuck+12*drop,-k*(2+lag)*air,k*2*air)
            turn('Shin'+side,(-58-4*k-10*guard-8*sin(phase-.85*k)-9*chase)*air-20*drop)
            turn('Foot'+side,(26+5*k+8*sin(phase-1.3))*air+6*drop,0,k*2)
        if clip=='Fatal':
            hit=ease(0,.24,t)
            fold=ease(.17,.79,t)
            drag=ease(.37,.96,t)
            turn('Chest',-9+44*hit-63*fold,8*hit+20*drag,-25*hit+12*fold)
            turn('Head',-23*hit+52*drag,0,10*hit)
            for side,k in [('.L',1),('.R',-1)]:
                # The elbows fly out with the chest, then give way at
                # different times. Wrists trail the falling forearms.
                loose=ease(.30 if k==1 else .44,.89 if k==1 else 1,t)
                turn('Arm'+side,0,k*(62-64*hit+85*loose),k*(12+28*hit-47*loose))
                turn('Forearm'+side,0,-k*(12+15*hit-12*loose),k*(70+14*hit-76*loose))
                turn('Hand'+side,-14-30*drag,0,k*(12+21*drag))
                turn('Wing'+side,0,k*(-27*hit+(58 if k==1 else 35)*fold))
                turn('Spar'+side,0,k*19*drag,-k*24*drag)
                turn('Thigh'+side,36+18*hit-39*fold,-k*3)
                turn('Shin'+side,-58-12*hit+46*drag)
        for b in rig.pose.bones:b.location=(0,0,0)
        if clip=='Fatal':
            chest=rig.pose.bones['Chest']
            chest.location=basis['Chest'].inverted() @ Vector((.021*drag,-.055*hit,.004*hit-.072*fold))
            if i==count:
                fatal_end={b.name:b.rotation_quaternion.copy() for b in rig.pose.bones}
                fatal_root=chest.location.copy()
        if clip=='Fall':
            carry=ease(0,.73,t)
            for b in rig.pose.bones:
                b.rotation_quaternion=fatal_end[b.name].slerp(b.rotation_quaternion,carry)
            rig.pose.bones['Chest'].location=fatal_root*(1-carry)
        if clip in ('Fatal','Fall'):
            rig.pose.bones['Chest'].keyframe_insert(data_path='location',frame=i+1)
        if settle:
            # The lowest supporting vertex can change as a membrane settles.
            for iteration in range(5):
                settle_on_floor(ease(.04,.92,settle) if iteration==0 else ease(.48,.97,settle))
            # The forearm can settle slightly below the chest. Land the
            # ankle on the actual support plane at the end of the landing.
            contact=ease(.45,.95,settle)
            if contact:
                bpy.context.view_layer.update()
                posed=mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
                floor=min(v.co.z for v in posed.data.vertices)
                for _ in range(3):
                    rotate_to_floor(floor,contact,('Shin.R','Foot.R'))
        # A pose can follow Death in Blender or during export. Key the
        # initial translations so the corpse's ground offsets cannot leak
        # into the living mesh at the shoulders, chin or wing roots.
        if clip=='Death' or i==0:
            for b in rig.pose.bones:b.keyframe_insert(data_path='location',frame=i+1,group=b.name)
        for b in rig.pose.bones:b.keyframe_insert(data_path='rotation_quaternion',frame=i+1,group=b.name)
    if clip in ('Claw','Backhand'):action.pose_markers.new('hit').frame=19
    track=ad.nla_tracks.new();track.strips.new(clip,1,action);track.mute=True
# Route the free tail around the posed silhouette offline. A horizontal
# rotation about its root preserves all baked floor heights.
from mathutils.bvhtree import BVHTree
tail_faces=[]
body_faces=[]
for face in mesh.data.polygons:
    ids=list(face.vertices)
    labels=[names[dominant[j]] for j in ids]
    if sum(n.startswith(('TailMid','TailCurl','TailTip')) for n in labels)>=2:
        tail_faces.append(ids)
    elif sum(not n.startswith('Tail') for n in labels)>=2:
        body_faces.append(ids)
def hits():
    verts=[v.co.copy() for v in mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices]
    tail=BVHTree.FromPolygons(verts,tail_faces,all_triangles=True,epsilon=.002)
    body=BVHTree.FromPolygons(verts,body_faces,all_triangles=True,epsilon=.002)
    return any(not set(tail_faces[i]).intersection(body_faces[j]) for i,j in tail.overlap(body))
for clip in ('Fall','Death','Pursuit'):
    a=bpy.data.actions[clip]
    rig.animation_data.action=a
    rig.animation_data.action_slot=a.slots[0]
    prev=fall_end if clip=='Death' else 0
    if clip=='Death':
        # Sweep to a single resting direction along a continuous arc; jumping
        # between collision-free sides can slice across a leg between poses.
        frames=int(a.frame_range[1])
        sweeps=((angle,duration) for duration in (6,10,3,14) for angle in sorted(range(-80,81,2),key=abs))
        for resting,sweep_frames in sweeps:
            for quarter in range((frames-1)*4+1):
                t=quarter/4
                scene.frame_set(1+int(t),subframe=t%1)
                bone=rig.pose.bones['Tail']
                axes=bone.parent.matrix @ bone.parent.bone.matrix_local.inverted() @ bone.bone.matrix_local
                axis=axes.to_quaternion().inverted() @ Vector((0,0,1))
                angle=prev+(resting-prev)*ease(0,sweep_frames,t)
                bone.rotation_quaternion=Quaternion(axis,radians(angle)) @ bone.rotation_quaternion
                bpy.context.view_layer.update()
                if hits():break
            else:break
        else: raise ValueError('No continuous tail sweep after landing')
    for frame in range(1,int(a.frame_range[1])+1):
        scene.frame_set(frame)
        bone=rig.pose.bones['Tail']
        base=bone.rotation_quaternion.copy()
        axes=bone.parent.matrix @ bone.parent.bone.matrix_local.inverted() @ bone.bone.matrix_local
        axis=axes.to_quaternion().inverted() @ Vector((0,0,1))
        if clip=='Death':
            angle=fall_end+(resting-fall_end)*ease(0,sweep_frames,frame-1)
            bone.rotation_quaternion=Quaternion(axis,radians(angle)) @ base
            bone.keyframe_insert(data_path='rotation_quaternion',frame=frame,group=bone.name)
            continue
        for angle in sorted(range(-80,81,2),key=lambda deg:abs(deg-prev)*1.1+abs(deg)*.2):
            for margin in ((0,) if clip=='Death' else (0,-5,5)):
                bone.rotation_quaternion=Quaternion(axis,radians(angle+margin)) @ base
                bpy.context.view_layer.update()
                if hits():break
            else:
                bone.rotation_quaternion=Quaternion(axis,radians(angle)) @ base
                break
        else: raise ValueError(f'Tail intersects at {clip} frame {frame}')
        prev=angle
        bone.keyframe_insert(data_path='rotation_quaternion',frame=frame,group=bone.name)
    if clip=='Fall':fall_end=prev
# The runtime integrates to this original root height at first impact.
# Re-anchor the whole pose after skin fitting so a different support
# vertex cannot advance or delay the impact. Carry it across the join.
impact_height=.137872
fall_action=bpy.data.actions['Fall']
rig.animation_data.action=fall_action
rig.animation_data.action_slot=fall_action.slots[0]
scene.frame_set(int(fall_action.frame_range[1]))
surface=mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
dz=-min(v.co.z for v in surface.data.vertices)-impact_height
lift=basis['Chest'].inverted() @ Vector((0,0,dz))
for clip in ('Fall','Death'):
    action=bpy.data.actions[clip]
    rig.animation_data.action=action
    rig.animation_data.action_slot=action.slots[0]
    end=int(action.frame_range[1])
    for frame in range(1,end+1):
        scene.frame_set(frame)
        root_bone=rig.pose.bones['Chest']
        root_bone.location+=lift*(ease(1,end,frame) if clip=='Fall' else 1)
        root_bone.keyframe_insert(data_path='location',frame=frame,group=root_bone.name)
rig.animation_data.action=bpy.data.actions['Hover'];scene.frame_set(1)
bpy.ops.object.select_all(action='DESELECT');mesh.select_set(True);rig.select_set(True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(out/'Imp.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=str(out/'imp.glb'),use_selection=True,export_animation_mode='ACTIONS',export_def_bones=True,export_image_format='JPEG',export_jpeg_quality=90)
