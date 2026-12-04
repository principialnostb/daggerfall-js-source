"""Fit the standalone Pixal helmet, baking its source material and preserving the open visor."""
import gzip
import json
import sys
from pathlib import Path

import bpy


source, work = map(Path, sys.argv[sys.argv.index('--') + 1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
obj, = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.context.view_layer.objects.active = obj
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
shader = next(n for n in obj.active_material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
source_obj = obj
material = obj.active_material
tree = material.node_tree
base = shader.inputs['Base Color'].links[0].from_socket
emission = tree.nodes.new('ShaderNodeEmission')
tree.links.new(base, emission.inputs['Color'])
tree.links.new(emission.outputs[0], next(n for n in tree.nodes if n.type=='OUTPUT_MATERIAL').inputs['Surface'])

# The source is divided into many disconnected texture islands. Simplify a welded
# volume and bake from the untouched high-poly source into a new continuous atlas.
obj = source_obj.copy()
obj.data = source_obj.data.copy()
bpy.context.scene.collection.objects.link(obj)
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active=obj
obj.data.remesh_voxel_size=.0025
bpy.ops.object.voxel_remesh()
budget=obj.modifiers.new('Helmet silhouette','DECIMATE')
budget.ratio=min(1,32000/(2*len(obj.data.polygons)))
bpy.ops.object.modifier_apply(modifier=budget.name)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(island_margin=.003)
bpy.ops.object.mode_set(mode='OBJECT')
target=bpy.data.materials.new('Baked helmet')
target.use_nodes=True
obj.data.materials.clear()
obj.data.materials.append(target)
atlas=bpy.data.images.new('Helmet diffuse',2048,2048, alpha=False)
node=target.node_tree.nodes.new('ShaderNodeTexImage')
node.image=atlas
target.node_tree.nodes.active=node
source_obj.select_set(True)
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=1
bpy.ops.object.bake(type='EMIT',use_selected_to_active=True,cage_extrusion=.007,max_ray_distance=.018,margin=8)
atlas.filepath_raw=str(work/'replacement-helm.png')
atlas.file_format='PNG'
atlas.save()
mesh = obj.data
mesh.calc_loop_triangles()
out = {k: [] for k in ['positions','normals','indices','uvs']}
seen = {}
for tri in mesh.loop_triangles:
    for v, loop in zip(tri.vertices,tri.loops):
        uv = tuple(mesh.uv_layers.active.data[loop].uv)
        key = (v,uv)
        if key not in seen:
            seen[key] = len(seen)
            x,y,z = mesh.vertices[v].co
            # Align the source's eye line and nose guard with the Nord head in bind space.
            out['positions'].extend(((x+.018)*26, 6.45+y*23.5, 125.45+z*24.5))
            normal = mesh.vertices[v].normal.copy()
            normal.x /= 26
            normal.y /= 23.5
            normal.z /= 24.5
            normal.normalize()
            out['normals'].extend(normal)
            out['uvs'].extend(uv)
        out['indices'].append(seen[key])
with gzip.open(work/'replacement-helm.json.gz','wt') as f:
    json.dump(out,f,separators=(',',':'))
print('Helmet',len(seen),'vertices,',len(out['indices'])//3,'triangles')
