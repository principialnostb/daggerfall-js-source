"""Build a packed artist scene and a second scene showing the exported wardrobe NIFs.

Run on Art revision after barbarianFitting.mjs, with -- <sample directory> <output directory>.
"""
import gzip
import json
import math
import runpy
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

samples, output = map(Path, sys.argv[sys.argv.index('--') + 1:])
output.mkdir(exist_ok=True, parents=True)
tools = Path(__file__).resolve().parents[1]
sc = bpy.context.scene
race = json.loads((samples / 'actor.json').read_text())
head_in_artist_space = runpy.run_path(str(tools / 'blender/barbarianHelm.py'),
                                      init_globals={'fitting_actor': race})['head_in_artist_space']
for script in ['skyrim/sculptBarbarianLimbs.py', 'skyrim/barbarianWaist.py']:
    runpy.run_path(str(tools / script))
with gzip.open(samples / 'fitting.json.gz', 'rt') as handle:
    shapes = json.load(handle)

def artist_space(shape, points):
    slot, name = shape['slot'], shape['name'].lower()
    p = points.copy()
    if slot in ('head', 'helm'):
        return head_in_artist_space(p)
    if slot.startswith(('bracer', 'pauldron')) or (slot == 'betterBodies' and any(
            word in name for word in ('arm', 'wrist', 'hand'))):
        sign = -1 if 'left' in (slot + name) else 1
        pivot = [sign*10.8, 1.3, 109]
        angle = -sign*.105
        if slot == 'betterBodies':
            angle = angle * np.clip((111-p[:,2])/10, 0, 1)
        q = p - pivot
        p[:,0] = q[:,0]*np.cos(angle) + q[:,2]*np.sin(angle) + pivot[0]
        p[:,2] = -q[:,0]*np.sin(angle) + q[:,2]*np.cos(angle) + pivot[2]
    return p

material_cache = {}
def game_material(shape):
    key = (shape['png'], shape['alpha'], shape['gloss'])
    if key in material_cache:
        return material_cache[key]
    mat = bpy.data.materials.new(Path(shape['png']).stem + ' ' + shape['name'].split(' ')[-1])
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = .53 if shape['gloss'] > 12 else .8
    texture = tree.nodes.new('ShaderNodeTexImage')
    texture.image = bpy.data.images.load(shape['png'], check_existing=True)
    texture.image.alpha_mode = 'CHANNEL_PACKED'
    tree.links.new(texture.outputs['Color'], shader.inputs['Base Color'])
    if shape['alpha']:
        cut = tree.nodes.new('ShaderNodeMath')
        cut.operation = 'GREATER_THAN'
        cut.inputs[1].default_value = .5
        tree.links.new(texture.outputs['Alpha'], cut.inputs[0])
        tree.links.new(cut.outputs[0], shader.inputs['Alpha'])
    material_cache[key] = mat
    return mat

def posed_object(shape, collection, artist=False):
    points = np.array(shape['positions'] if artist else shape['idle']).reshape(-1,3)
    name = shape['name']
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(artist_space(shape, points) if artist else points, [], np.array(shape['indices']).reshape(-1,3))
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    collection.objects.link(ob)
    mesh.materials.append(game_material(shape))
    for poly in mesh.polygons:
        poly.use_smooth = True
    normals = np.array(shape['normals'] if artist else shape['idleNormals']).reshape(-1,3)
    if len(normals) == len(points):
        if artist:
            normals = artist_space(shape, points + normals) - artist_space(shape, points)
            normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1.e-9)
        mesh.normals_split_custom_set_from_vertices(normals)
    if shape['uvs']:
        uv = np.array(shape['uvs'], 'f').reshape(-1,2)
        uv[:,1] = 1 - uv[:,1]
        layer = mesh.uv_layers.new(name='NIF UV')
        corners = np.empty(len(mesh.loops), 'i')
        mesh.loops.foreach_get('vertex_index', corners)
        layer.data.foreach_set('uv', uv[corners].ravel())
    return ob

# Replace the entire figure, retaining the articulated controls for the kit.
figure = bpy.data.collections['Fitting • male Breton']
rig = bpy.data.objects['Pose · male fitting']
for ob in list(figure.objects):
    if ob.type == 'MESH':
        bpy.data.objects.remove(ob, do_unlink=True)
figure.name = 'Better Bodies · Nord male · Athletic'
figure['source NIF'] = race['bodyModel']
rig.name = 'Pose · Nord fitting'
bind_parent = {j['name']: j['parent'] for j in race['joints']}
original_sections = {s['name']: s for s in race['skin']}
for shape in shapes:
    if shape['slot'] not in ('head', 'betterBodies'):
        continue
    ob = posed_object(shape, figure, True)
    original = original_sections[shape['name']]
    ob['source NIF'] = original['file']
    ob.name = Path(original['file']).stem + ' · ' + shape['name']
    if original['bones']:
        for row in original['bones']:
            bone = row['name']
            while bone and not rig.data.bones.get(bone.lower()):
                bone = bind_parent.get(bone)
            bone = bone.lower() if bone else 'bip01 spine'
            group = ob.vertex_groups.get(bone) or ob.vertex_groups.new(name=bone)
            for i, weight in zip(row['indices'],row['weights']):
                group.add([i],weight,'ADD')
    else:
        group = ob.vertex_groups.new(name='bip01 spine')
        group.add(list(range(len(ob.data.vertices))), 1, 'REPLACE')
    ob.modifiers.new('Fitting pose', 'ARMATURE').object = rig

# Sample the game's exact per-slot displacement into a display lattice. The authored
# bind remains underneath so the game can apply the player's own sliders once.
controls = bpy.data.collections.new('Athletic fitting controls')
sc.collection.children.link(controls)
def lattice(slot, objects):
    rows = [s for s in shapes if s['slot'] == slot]
    before = np.concatenate([artist_space(s, np.array(s['rest']).reshape(-1,3)) for s in rows])
    after = np.concatenate([artist_space(s, np.array(s['positions']).reshape(-1,3)) for s in rows])
    delta = after-before
    if np.abs(delta).max() < .0001:
        return
    low, high = before.min(0)-2, before.max(0)+2
    tree = KDTree(len(before))
    for i, p in enumerate(before):
        tree.insert(p, i)
    tree.balance()
    data = bpy.data.lattices.new(slot)
    data.points_u, data.points_v, data.points_w = 10, 9, 16
    data.interpolation_type_u = data.interpolation_type_v = data.interpolation_type_w = 'KEY_LINEAR'
    control = bpy.data.objects.new('Athletic · ' + slot, data)
    controls.objects.link(control)
    bounds = np.array([list(pt.co) for pt in data.points])
    scale = (high-low)/np.ptp(bounds,axis=0)
    control.scale = scale
    control.location = low - scale*bounds.min(0)
    for pt in data.points:
        source = np.array(pt.co)
        world = source*scale + control.location
        hits = tree.find_n(world, 5)
        ds = np.array([delta[h[1]] for h in hits])
        pt.co_deform = source + np.average(ds,axis=0,weights=[1/(.01+h[2]**2) for h in hits])/scale
    control.hide_set(True)
    for ob in objects:
        if ob.type not in ('MESH','CURVE'):
            continue
        mod = ob.modifiers.new('Editor athletic proportions', 'LATTICE')
        mod.object = control
        ob.modifiers.move(len(ob.modifiers)-1, 0)

for collection in list(bpy.data.collections):
    name = collection.name
    objects = list(collection.objects)
    if name.startswith(('Shoulders •','Arms •')):
        base = 'pauldron' if name.startswith('Shoulders') else 'bracer'
        for side, word in [('L','left'),('R','right')]:
            lattice(base+'_'+word, [ob for ob in objects if ob.name.startswith(side+' ')])
    if name.startswith('Legs •'):
        pants = [ob for ob in objects if 'breech' in ob.name.lower() or 'knee fold' in ob.name.lower()]
        lattice('breeches', pants)
        lattice('boots', [ob for ob in objects if ob not in pants])
    if name.startswith('Waist ·'):
        lattice('trophy_belt', objects)

mantle = bpy.data.collections.get('Reference | approved wolf mantle')
if mantle:
    mantle.hide_viewport = mantle.hide_render = True
sc.name = 'Nord · Atelier'
runtime = bpy.data.scenes.new('Nord · Game NIF')
runtime.world = sc.world
studio = bpy.data.collections['Studio']
runtime.collection.children.link(studio)
runtime.camera = sc.camera
for shape in shapes:
    ob = posed_object(shape, runtime.collection)
    if shape['slot'] in ('head', 'betterBodies'):
        ob['source NIF'] = original_sections[shape['name']]['file']
    else:
        ob['source NIF'] = 'src/assets/mw/meshes/barbarian_' + shape['slot'] + '.nif'

# A complete, independently inspectable Better Bodies actor. Each vertex retains
# its NIF skin weights. The editor's preset is the second shape key on the body.
anatomy = bpy.data.scenes.new('Nord · Better Bodies')
anatomy.world = sc.world
anatomy.collection.children.link(studio)
bpy.context.window.scene = anatomy
skeleton = bpy.data.armatures.new('Bip01 · Morrowind')
actor_rig = bpy.data.objects.new('Nord · Bip01', skeleton)
anatomy.collection.objects.link(actor_rig)
bpy.context.view_layer.objects.active = actor_rig
actor_rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for joint in race['joints']:
    bone = skeleton.edit_bones.new(joint['name'])
    bone.head = joint['point']
    children = [Vector(c['point']) for c in race['joints'] if c['parent'] == joint['name']
                and (Vector(c['point'])-bone.head).length > .1]
    bone.tail = children[0] if children else bone.head + Vector((0,0,.75))
for joint in race['joints']:
    parent = skeleton.edit_bones.get(joint['parent'] or '')
    if parent:
        skeleton.edit_bones[joint['name']].parent = parent
bpy.ops.object.mode_set(mode='OBJECT')
actor_rig.show_in_front = False
actor_rig.data.display_type = 'STICK'
for shape in race['skin']:
    shape['idle'] = shape['rest']
    shape['idleNormals'] = shape['normals']
    ob = posed_object(shape, anatomy.collection)
    ob['source NIF'] = shape['file']
    ob['source SHA-256'] = race['headSha256'] if shape['slot']=='head' else race['bodySha256']
    if shape['slot'] == 'betterBodies':
        ob.shape_key_add(name='Better Bodies')
        athletic = ob.shape_key_add(name='Атлетичный · male-athletic')
        athletic.data.foreach_set('co', np.asarray(shape['positions'], dtype='f'))
        athletic.value = 1
    if shape['bones']:
        for row in shape['bones']:
            if not row['indices']: continue
            group = ob.vertex_groups.new(name=row['name'])
            for i, w in zip(row['indices'], row['weights']):
                group.add([i], w, 'REPLACE')
    else:
        group = ob.vertex_groups.new(name='Bip01 Head')
        group.add(list(range(len(ob.data.vertices))), 1, 'REPLACE')
    ob.parent = actor_rig
    ob.modifiers.new('NIF skin', 'ARMATURE').object = actor_rig
bpy.context.window.scene = sc
def actor_scale(scene):
    excluded = {ob for col in [studio, bpy.data.collections['Armor fitting | cameras']] for ob in col.objects}
    roots = [ob for ob in scene.objects if ob not in excluded and not ob.parent and ob.type not in ('CAMERA','LIGHT')]
    actor = bpy.data.objects.new('Nord · racial scale', None)
    scene.collection.objects.link(actor)
    actor['fittingActorScale'] = True
    for ob in roots:
        ob.parent = actor
    actor.scale = (race['weight'],race['weight'],race['height'])
    actor.empty_display_size = .1

actor_scale(sc)
actor_scale(runtime)
actor_scale(anatomy)
def set_floor(scene, z):
    # Large enough to receive the contact shadow at every azimuth.
    mesh = bpy.data.meshes.new('Studio floor')
    mesh.from_pydata([(-20000,-20000,z), (20000,-20000,z), (20000,20000,z), (-20000,20000,z)], [], [(0,1,2,3)])
    plane = bpy.data.objects.new('Studio floor', mesh)
    scene.collection.objects.link(plane)
    material = bpy.data.materials.get('Warm slate floor') or bpy.data.materials.new('Warm slate floor')
    material.use_nodes = True
    shader = material.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (.036,.031,.028,1)
    shader.inputs['Roughness'].default_value = .88
    shader.inputs['Emission Color'].default_value = (.030,.025,.023,1)
    shader.inputs['Emission Strength'].default_value = .9
    mesh.materials.append(material)

boot_shapes = [s for s in shapes if s['slot'] == 'boots']
set_floor(sc, race['height']*min(min(s['positions'][2::3]) for s in boot_shapes)-.04)
set_floor(runtime, race['height']*min(min(s['idle'][2::3]) for s in boot_shapes)-.04)
set_floor(anatomy, race['height']*min(min(s['positions'][2::3]) for s in race['skin'])-.04)
background = sc.world.node_tree.nodes['Background']
background.inputs[0].default_value = (.098,.085,.081,1)
background.inputs[1].default_value = .65
fill = bpy.data.lights.new('Low leather fill','AREA')
fill.energy, fill.size = 53000, 65
fill_ob = bpy.data.objects.new(fill.name,fill)
studio.objects.link(fill_ob)
fill_ob.location = (40,95,57)
fill_ob.rotation_euler = (Vector((0,2,32))-fill_ob.location).to_track_quat('-Z','Y').to_euler()

for scene in (sc, runtime, anatomy):
    scene['race'] = 'Nord'
    scene['sex'] = 'male'
    scene['body'] = 'Better Bodies / bb_skinm_no'
    scene['head record'] = 'B_N_Nord_M_Head_12'
    scene['head mesh'] = race['headModel']
    scene['race weight'] = race['weight']
    scene['race height'] = race['height']
    scene['editorPreset'] = 'male-athletic'
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.transparent_max_bounces = 32
    scene.render.resolution_percentage = 100
    scene.render.resolution_x, scene.render.resolution_y = 495, 990
    scene.camera = bpy.data.objects['Armor fitting | turn']
    if scene.camera.name not in scene.objects:
        scene.collection.objects.link(scene.camera)
    scene.camera.data.ortho_scale = 156
    scene.camera.data.clip_end = 16000
    scene.camera.location = (-108,235,86)
    scene.camera.rotation_euler = (Vector((0,3,72))-scene.camera.location).to_track_quat('-Z','Y').to_euler()
bpy.context.window.scene = sc
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        area.spaces.active.region_3d.view_perspective = 'CAMERA'
        area.spaces.active.overlay.show_overlays = False
        area.spaces.active.shading.type = 'MATERIAL'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(output / 'Barbarian - Nord Athletic.blend'), compress=True)
