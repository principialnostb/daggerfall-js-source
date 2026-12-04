"""Refit the Art revision helmet in its original fitted Blender scene."""
import json
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree


def head_in_artist_space(points):
    rotation = np.array(Matrix.Rotation(math.radians(-7.5), 3, 'X'))
    return (points - [.0469997, -14.7145472, .5346269]) @ rotation


def sampled_face(actor):
    vertices, triangles = [], []
    for section in actor['skin']:
        if section['slot'] != 'head':
            continue
        offset = len(vertices)
        vertices.extend(head_in_artist_space(np.asarray(section['positions']).reshape(-1, 3)))
        triangles.extend(np.asarray(section['indices']).reshape(-1, 3) + offset)
    if not triangles:
        raise ValueError('No head triangles in the Nord fitting sample')
    return BVHTree.FromPolygons(vertices, triangles, all_triangles=True)


def round_loop(points, samples=5):
    """Round the forged blank's corners while retaining its straight runs."""
    result = []
    points = np.array(points)
    for i, point in enumerate(points):
        before = point * .67 + points[i - 1] * .33
        after = point * .67 + points[(i + 1) % len(points)] * .33
        for t in np.linspace(0, 1, samples):
            result.append(before * (1 - t)**2 + point * 2 * (1 - t) * t + after * t**2)
    return np.array(result)


def mask_depth(x, z):
    curve = 7.58 * math.sqrt(max(.012, 1 - (x / 6.56)**2))
    bridge = .77 * max(0, 1 - abs(x) / 1.6) * math.exp(-((z - 123.35) / 2.1)**2)
    return 4.10 + curve + .18 * np.clip((z - 125) / 3, 0, 1) + bridge - .34 * math.exp(-((z - 126.15) / 1.29)**2)


def form_eye(old, liner, sign, face):
    # Align the high inner corner to the nose, then let the bottom outside edge
    # rise under the temple. Separate front, rolled edge and leather return.
    inner = round_loop([(.92, 126.91), (1.39, 127.17), (3.30, 127.40),
                        (4.35, 127.32), (4.62, 126.93), (4.57, 125.63),
                        (4.19, 125.02), (3.44, 124.84), (1.62, 125.03), (.94, 125.36)])
    outer = round_loop([(.14, 127.85), (1.38, 128.02), (3.30, 128.04),
                        (4.91, 128.14), (5.57, 127.62), (5.74, 125.39),
                        (5.34, 123.58), (3.47, 123.85), (1.42, 124.15), (.29, 123.04)])
    rows = []
    for t, outset in [(0, -.26), (0, .02), (.06, .12), (.17, .20),
                       (.28, .17), (.39, .06), (.68, .02), (1, -.02), (1, -.29)]:
        row = []
        for x, z in inner * (1-t) + outer * t:
            y = mask_depth(x, z) + outset + .13 * (1-t) * np.clip((z-125)/2, 0, 1)
            row.append((sign*x, y, z))
        rows.append(row)
    def replace(obj, rows, bands, closed):
        n = len(inner)
        polygons, ids = [], []
        k = len(rows) if closed else len(rows)-1
        for row in range(k):
            nxt = (row+1) % len(rows)
            for i in range(n):
                j = (i+1) % n
                face_vertices = [row*n+i, row*n+j, nxt*n+j, nxt*n+i]
                polygons.append(face_vertices if sign < 0 else face_vertices[::-1])
                ids.append(bands[row])
        mesh = bpy.data.meshes.new(obj.name)
        mesh.from_pydata([p for ring in rows for p in ring], [], polygons)
        for m in obj.data.materials:
            mesh.materials.append(m)
        for p, index in zip(mesh.polygons, ids):
            p.material_index = index
            p.use_smooth = True
        mesh.update()
        obj.data = mesh

    replace(old, rows, [5, 2, 3, 4, 3, 2, 0, 1, 5], True)
    lining = []
    for depth in [0, .15, .45, 1]:
        row = []
        for x, z in inner:
            x += (x-2.9)*.045*depth
            z += (z-126.10)*.077*depth
            y = mask_depth(x, z)-.205
            hit = face.ray_cast((sign*x, 18, z), (0, -1, 0), 24)[0]
            stop = min(y-.02, max(y-1.57, hit.y+.37 if hit is not None else y-1.38))
            row.append((sign*x, (1-depth)*y+depth*stop, z))
        lining.append(row)
    replace(liner, lining, [2, 1, 6], False)


def finish_horn(material):
    # Paint in sRGB first. The Blender image buffer takes linear values.
    width, height = 1024, 384
    v, u = np.mgrid[:height, :width]
    u, v = u/(width-1), v/height
    phase = (u + .0045*np.sin(6*np.pi*v+4.1*u) + .002*np.sin(10*np.pi*v-10*u))*7.25+.37
    phase %= 1
    distance = np.minimum(phase, 1-phase)
    groove = .37*np.exp(-(distance/.06)**2)
    polished = .13*np.exp(-((phase-.105)/.075)**2)
    fibres = .031*np.sin(np.pi*128*v+5*np.sin(2*np.pi*v+9*u)+34*u)
    fibres += .026*np.sin(np.pi*196*v+2*np.sin(6*np.pi*v-14*u))
    rng = np.random.default_rng(66304)
    # Uneven resin spreading through the length of each growth interval.
    flecks = rng.normal(0, .022, u.shape)
    resin = .034*np.sin(2*np.pi*(3*v+.34*np.sin(np.pi*2*u)))+.015*np.cos(2*np.pi*(5*v+4*u))
    # The outer, sun-exposed side is honey-coloured. Keep a dark inner curve.
    side = .5+.5*np.cos(2*np.pi*(v-.08+.026*np.sin(4*u)))
    values = (.91 + .24*side + .20*side**9 + polished - groove + fibres + flecks + resin)[..., None]
    stops = [0, .15, .32, .55, .76, .92, 1]
    colors = [(63,39,28), (88,57,39), (132,92,67), (167,126,97),
              (194,154,118), (200,163,130), (220,188,155)]
    rgb = np.stack([np.interp(u, stops, np.array(colors)[:,i]) for i in range(3)], axis=-1)
    rgb = np.clip(rgb*values/255, 0, 1)
    rgba = np.ones((height, width, 4), np.float32)
    rgba[:,:,:3] = np.where(rgb <= .04045, rgb/12.92, ((rgb+.055)/1.055)**2.4)
    # Float images preserve linear colour through the bake and through .blend packing.
    image = bpy.data.images.new("Barbarian horn • amber and smoked root", width, height, alpha=False, float_buffer=True)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    for node in material.node_tree.nodes:
        if node.type == "TEX_IMAGE":
            node.image = image
        elif node.type == "BSDF_PRINCIPLED":
            node.inputs["Coat Weight"].default_value = .27
            node.inputs["Coat Roughness"].default_value = .24


def seat_crest(ob):
    # Close the open side of the pressed ridge right down to the forged crown.
    # The taper at the brow and rear rivet strap slips under the surrounding plate.
    coordinates, faces = [], []
    for i in range(len(ob.data.vertices)//8):
        left = ob.data.vertices[i*8].co.copy()
        right = ob.data.vertices[i*8+7].co.copy()
        radial = Vector((0, (left.y-4.10)*.90, left.z-127.2)).normalized()
        for point in (left, right):
            coordinates.append(point - .035*radial)
        for point in (right, left):
            coordinates.append(point - .83*radial)
        if i:
            start = (i-1)*4
            for a, b in [(0,1),(1,2),(2,3),(3,0)]:
                faces.append((start+a, start+b, start+b+4, start+a+4))
    mesh = bpy.data.meshes.new("Sagittal band seat")
    mesh.from_pydata(coordinates, [], faces)
    mesh.materials.append(bpy.data.materials["North helm · smoked umber plate"])
    mesh.update()
    obj = bpy.data.objects.new("North · Forge Cranium crest backing", mesh)
    ob.users_collection[0].objects.link(obj)
    obj.parent = ob.parent
    obj.matrix_parent_inverse = ob.matrix_parent_inverse.copy()


def growth_lips(horn):
    """Thin overlapping keratin scales following the actual cross-sections of each horn."""
    rings = np.array([v.co[:] for v in horn.data.vertices]).reshape(43, 28, 3)
    points, faces, materials, outward = [], [], [], []
    for band in range(1, 8):
        center = (band-.37)/7.25
        radius_factor = 1-center*.75
        start = len(points)
        for offset, lift in [(-.010, -.015), (-.006,.021), (-.002,.067), (.001,.075), (.003,.016), (.007,-.025)]:
            for j in range(28):
                angle = math.tau*j/28
                t = np.clip(center+offset-.0045*math.sin(3*angle+4.1*center)
                            -.002*math.sin(5*angle-10*center), 0, 1)
                index = min(41, int(t*42))
                loop = rings[index]+(t*42-index)*(rings[index+1]-rings[index])
                normal = loop[j]-loop.mean(0)
                outward.append(normal)
                points.append(loop[j]+lift*radius_factor*normal/np.linalg.norm(normal))
        for k in range(5):
            for j in range(28):
                a, b = start+k*28+j, start+k*28+(j+1)%28
                ring_face = (a,b,b+28,a+28)
                cross = np.cross(points[b]-points[a], points[b+28]-points[a])
                faces.append(ring_face if np.dot(cross,outward[a]) >= 0 else ring_face[::-1])
                materials.append([0,0,1,2,2][k])
    mesh = bpy.data.meshes.new('Layered horn sheaths')
    mesh.from_pydata(points, [], faces)
    for title in ['warm keratin', 'polished keratin lip', 'recessed keratin seam']:
        mat = bpy.data.materials.get(title)
        if mat is None:
            mat = bpy.data.materials.new(title)
            mat.use_nodes = True
            shader = mat.node_tree.nodes.get('Principled BSDF')
            color = {'warm keratin':(.21,.118,.067), 'polished keratin lip':(.49,.31,.163),
                     'recessed keratin seam':(.067,.038,.025)}[title]
            shader.inputs['Base Color'].default_value = (*color,1)
            shader.inputs['Roughness'].default_value = .39
        mesh.materials.append(mat)
    for face, material in zip(mesh.polygons, materials):
        face.material_index = material
        face.use_smooth = True
    obj = bpy.data.objects.new(horn.name + ' • growth lips', mesh)
    horn.users_collection[0].objects.link(obj)
    obj.parent = horn.parent
    obj.matrix_parent_inverse = horn.matrix_parent_inverse.copy()


def apply(actor):
    root = bpy.data.objects["Helmet fit • select to adjust"]
    if root.get("Nord fitted helm"):
        return
    col = root.users_collection[0]
    parts = {ob.name.removeprefix("North · Forge "): ob for ob in col.objects
             if ob.name.startswith("North · Forge ") and ob.type == 'MESH' and not ob.hide_render}
    skin = sampled_face(actor)
    for side, sign in [("left", -1), ("right", 1)]:
        form_eye(parts[side+" rectangular eye return"], parts[f"Cranium {sign} inner eye lining"], sign, skin)
        horn = parts[side+" horn sheath with growth rings"]
        # Reprofile each actual section about its centre so the collar keeps its fit.
        for station in range(43):
            t = station/42
            vertices = [horn.data.vertices[station*28+i] for i in range(28)]
            center = sum((v.co for v in vertices), Vector()) / len(vertices)
            for vert in vertices:
                displacement = vert.co-center
                angle = math.pi*2*(7.25*t+.37)
                displacement *= 1 + .026*math.sin(angle) + .047*math.sin(math.pi*t)
                vert.co = center + displacement
                vert.co.x += sign * (.16*math.sin(math.pi*t) - .55*t**3)
                vert.co.y += .57*t*t
                vert.co.z += .76*t**1.65
                # The four elevations show a rising hook, narrowing back over its socket.
                # Leave the buried throat seated and shorten the outer lateral sweep.
                engagement = np.clip((abs(vert.co.x)-7.00)/1.8, 0., 1.)
                vert.co.x -= sign*.24*max(0.,abs(vert.co.x)-7.00)*engagement
                vert.co.z += 2.00*t**1.5
        growth_lips(horn)
    finish_horn(bpy.data.materials["North helm · stag keratin"])
    for name, ob in parts.items():
        if "horn" in name:
            continue
        if "fasteners" in name:
            for start in range(0,len(ob.data.vertices),32):
                group = list(ob.data.vertices)[start:start+32]
                center = sum((v.co for v in group), Vector()) / 32
                for v in group:
                    v.co = center + (v.co-center)*1.27
        for vert in ob.data.vertices:
            x, y, z = vert.co
            if z > 129.1:
                # The crown is peaked over the sagittal seam, with hammered shoulders.
                crest = .69 * np.clip((z-129.1)/5.5, 0, 1)**1.7
                vert.co.z += crest * (.50+.5*math.exp(-(x/2.1)**2))
            if "rear overlapping collar" in name:
                under = np.clip((127.25-z)/5.3, 0, 1)
                vert.co.z += under * (.72*math.exp(-(x/3.4)**2)-.67)
                vert.co.y -= under * .30 * max(0, (4-y)/8)
            if "forehead diamond" in name:
                vert.co.x *= 1.32
                vert.co.y += .16
                vert.co.z = 128.45+(vert.co.z-128.45)*1.09
            if "nasal" in name:
                vert.co.x *= 1.065
                vert.co.y += .075
            if "shaped cheek" in name:
                lower = np.clip((124.0-z)/6.2, 0, 1)
                vert.co.x *= 1-.027*lower
                vert.co.y += .10*lower
            if "fasteners" in name:
                # The rivet heads sit proud of the folded edges.
                radial = Vector((x, y-4.1, 0))
                if radial.length:
                    vert.co += radial.normalized()*.045
        ob.data.update()
    seat_crest(parts["Cranium longitudinal crested strap"])
    root["Nord fitted helm"] = 1
    bpy.context.view_layer.update()


if 'fitting_actor' not in globals():
    sample = Path(__file__).resolve().parents[2] / 'scratch/nord-fitting/actor.json'
    fitting_actor = json.loads(sample.read_text(encoding='utf-8'))
apply(fitting_actor)
