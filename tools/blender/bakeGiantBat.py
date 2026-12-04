"""Run from the build root with Blender -b --python tools/blender/bakeGiantBat.py."""
import json
import struct
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix

import sys
asset = sys.argv[sys.argv.index('--')+1] if '--' in sys.argv else 'giant-bat'
folder = Path.cwd() / 'src/assets' / asset
model = folder / (asset+'.glb')
data = model.read_bytes()
length, = struct.unpack_from('<I', data, 12)
doc = json.loads(data[20:20+length])
names = [doc['nodes'][joint]['name'] for joint in doc['skins'][0]['joints']]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath=str(model))
rig = next(o for o in scene.objects if o.type == 'ARMATURE')
for track in rig.animation_data.nla_tracks:
    track.mute = True
basis = Matrix.Rotation(-1.5707963267948966, 4, 'X')
mesh = next(o for o in scene.objects if o.type == 'MESH')
supports = {'Fatal': [], 'Fall': [], 'Death': []}
palettes = []
clips = {}
for action in bpy.data.actions:
    if asset == 'imp':
        # glTF may omit constant zero channels. Start each action at the
        # authored local offsets, independent of the previous baked clip.
        for bone in rig.pose.bones:
            bone.location = (0, 0, 0)
    rig.animation_data.action = action
    rig.animation_data.action_slot = action.slots[0]
    start, end = map(round, action.frame_range)
    clips[action.name] = [len(palettes), end-start+1]
    for frame in range(start, end+1):
        scene.frame_set(frame)
        if action.name in supports:
            posed = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
            coords = np.empty(len(posed.data.vertices)*3, dtype=np.float32)
            posed.data.vertices.foreach_get('co', coords)
            supports[action.name].append(round(float(-coords[2::3].min()), 6))
            if asset == 'giant-bat' and frame == end and action.name == 'Death':
                for side in ['.L','.R']:
                    tips = [rig.pose.bones['Digit'+str(i)+side].tail.z + supports['Death'][-1] for i in range(1,5)]
                    print('Final finger clearance (model units)',side,tips)
        palette = [np.eye(4)[:3]]
        for name in names:
            bone = rig.pose.bones[name]
            transform = basis @ bone.matrix @ bone.bone.matrix_local.inverted() @ basis.inverted()
            palette.append(np.array(transform)[:3])
        palettes.append(palette)
clips['deathSupport'] = supports['Death']
clips['fatalSupport'] = supports['Fatal']
clips['fallSupport'] = supports['Fall']
(folder/'poses.bin').write_bytes(np.array(palettes,dtype='<f4').tobytes())
(folder/'clips.json').write_text(json.dumps(clips,indent=2)+'\n')
