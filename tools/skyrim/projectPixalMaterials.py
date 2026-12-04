"""Project the original metallic channel into the eight existing DFO atlas tiles."""
import bpy
import math
import numpy as np
import sys
from pathlib import Path
from mathutils import Vector

source, work = map(Path, sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
obj, = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.context.view_layer.objects.active = obj
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
tree=obj.active_material.node_tree
shader=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
emit=tree.nodes.new('ShaderNodeEmission')
channels=tree.nodes.new('ShaderNodeCombineColor')
for target,key in [('Red','Metallic'),('Green','Roughness'),('Blue','Base Color')]:
    src=shader.inputs[key]
    tree.links.new(src.links[0].from_socket,channels.inputs[target])
tree.links.new(channels.outputs[0],emit.inputs[0])
tree.links.new(emit.outputs[0],next(n for n in tree.nodes if n.type=='OUTPUT_MATERIAL').inputs['Surface'])
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=1
scene.render.film_transparent=True
scene.view_settings.view_transform='Raw'
cam=bpy.data.cameras.new('Atlas projection')
cam.type='ORTHO'
cam.ortho_scale=1.065
camera=bpy.data.objects.new('Camera',cam)
scene.collection.objects.link(camera)
scene.camera=camera
w,h=512,1024
scene.render.resolution_x=w
scene.render.resolution_y=h
scene.render.resolution_percentage=100
center=sum((Vector(v) for v in obj.bound_box),Vector())/8
sheet=np.zeros((h*2,w*4,4),'f')
for n in range(8):
    az=math.radians(45*n)
    facing=Vector((math.sin(az),math.cos(az),0))
    camera.location=center+2.5*facing
    camera.rotation_euler=(-facing).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath=str(work/'metal-pass.png')
    bpy.ops.render.render(write_still=True)
    im=bpy.data.images.load(scene.render.filepath)
    im.colorspace_settings.name='Non-Color'
    values=np.empty(w*h*4,'f')
    im.pixels.foreach_get(values)
    row,col=divmod(n,4)
    sheet[row*h:(row+1)*h,col*w:(col+1)*w]=values.reshape(h,w,4)
    bpy.data.images.remove(im)
image=bpy.data.images.new('Source metal channels',4*w,2*h,alpha=True)
image.colorspace_settings.name='Non-Color'
image.pixels.foreach_set(sheet.ravel())
image.filepath_raw=str(work/'barbarian-materials.png')
image.file_format='PNG'
image.save()
