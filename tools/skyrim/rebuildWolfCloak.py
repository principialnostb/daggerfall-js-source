"""Rebuild the reference cloak topology in Blender; no source pelt shell is reused.
Run by importWolfCloak.mjs. Outputs a local .blend and JSON for the existing NIF writer.
Materials are packed into the Blender file for further hand editing.
"""
import bpy, bmesh, json, math, os, sys

out = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
shapes = []

materials = {}
for kind in ('clumps', 'hide'):
    material = bpy.data.materials.new('Wolf fur - ' + kind)
    material.use_nodes = True
    shader = material.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = .95
    texture = material.node_tree.nodes.new('ShaderNodeTexImage')
    texture.image = bpy.data.images.load(os.path.join(os.path.dirname(out), kind + '.png'))
    texture.image.pack()
    material.node_tree.links.new(texture.outputs['Color'], shader.inputs['Base Color'])
    if kind == 'clumps':
        attribute=material.node_tree.nodes.new('ShaderNodeVertexColor')
        attribute.layer_name='Coat pigment'
        multiply=material.node_tree.nodes.new('ShaderNodeMixRGB')
        multiply.blend_type='MULTIPLY'
        multiply.inputs[0].default_value=1
        material.node_tree.links.new(texture.outputs['Color'],multiply.inputs[1])
        material.node_tree.links.new(attribute.outputs['Color'],multiply.inputs[2])
        material.node_tree.links.new(multiply.outputs[0],shader.inputs['Base Color'])
        cut = material.node_tree.nodes.new('ShaderNodeMath')
        cut.operation = 'GREATER_THAN'
        cut.inputs[1].default_value = 128/255
        material.node_tree.links.new(texture.outputs['Alpha'],cut.inputs[0])
        material.node_tree.links.new(cut.outputs[0],shader.inputs['Alpha'])
    materials[kind] = material


def make_shape(name, positions, uvs, triangles, kind, motion, colors=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(positions, [], triangles)
    mesh.update()
    mesh.materials.append(materials[kind])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    layer = mesh.uv_layers.new(name='FurAtlas')
    for face in mesh.polygons:
        for loop in face.loop_indices:
            u, v = uvs[mesh.loops[loop].vertex_index]
            layer.data[loop].uv = (u, 1 - v)
        face.use_smooth = True
    # A stored lower-panel group records the intended future dynamic region.
    group = obj.vertex_groups.new(name='Future_Cloak_Motion')
    for i, weight in enumerate(motion):
        if weight > 0:
            group.add([i], weight, 'REPLACE')
    bm = bmesh.new(); bm.from_mesh(mesh); bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces)); bm.to_mesh(mesh); bm.free()
    if kind=='clumps':
        if colors is None:
            colors=[coat_tint(.16+.84*((i%35)//5)/6) for i in range(len(positions))]
        assert len(colors)==len(positions)
        attr=mesh.color_attributes.new(name='Coat pigment',type='FLOAT_COLOR',domain='POINT')
        for datum,color in zip(attr.data,colors):
            datum.color=color
    shapes.append(dict(name=name, kind=kind, positions=[list(v.co) for v in mesh.vertices], uvs=uvs,
                       indices=[i for f in mesh.polygons for i in f.vertices], motion=motion, colors=colors))


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wolfMantlePattern import RUFF, CROWN
from wolfFoldSurface import append_back_folds, overlap_pigment
from wolfMantleProfile import append_shoulders
from fitWolfCloak import cage_surfaces
from wolfMantleFit import seat_mantle, add_clasp, add_fitting_figure

cage_file = sys.argv[sys.argv.index('--') + 2]
body_surface, helmet_surface = cage_surfaces(cage_file)


def sample(points, x):
    for (xa, ya), (xb, yb) in zip(points, points[1:]):
        if x <= xb:
            return ya + (yb-ya)*max(0, (x-xa)/(xb-xa))
    return points[-1][1]


def back_surface(x, z):
    # Profile at the spine and the turned-in lateral edge of the hide. The
    # weight sits directly behind the pauldron, then falls over the iron skirt.
    spine = sample(((6,-8.4),(27,-9.4),(49,-11.2),(68,-12.1),(85,-13.1),
                    (99,-14.2),(107,-13.9),(114,-11.7),(121,-6.0)), z)
    span = sample(((6,12),(44,18),(80,18.5),(103,21),(120,22)), z)
    turn = min(1,abs(x)/span)
    calf = max(0,min(1,(39-z)/26))
    return spine + 3.5*calf*(1-.45*turn) + (7.9-3.5*calf)*turn**2.6


def posterior_clearance(x, z, y):
    # The edges between vertices must clear the skirt lip as well. Sample
    # its footprint on either side of the centre ray before skinning.
    for dx,dz in ((0,0),(-1,0),(1,0),(0,-1.3),(0,1.3)):
        hit=body_surface.ray_cast((x+dx,-50,z+dz),(0,1,0),72)[0]
        if hit is not None:
            y=min(y,hit.y-1.8)
    return y


def strip_faces(tris, start):
    for row in range(6):
        for col in range(4):
            a = start + row*5 + col
            tris.extend(((a,a+5,a+1),(a+1,a+5,a+6)))


# The continuous solver hide stops inside the fringe and follows the same
# profile as the guard coat, including the return behind each hip.
p, uv, tris, motion = [], [], [], []
NX, NZ = 16, 22
for row in range(NZ+1):
    t = row/NZ
    for col in range(NX+1):
        u = col/NX
        side = 2*u-1
        hem = 32+21*abs(side)**1.25+2*math.sin(14*u)
        z = 113*(1-t)+hem*t
        width = sample(((14,5),(32,10),(45,15.0),(60,19.7),(80,20.6),(98,20.2),(116,19)),z)
        x = side*width
        y = posterior_clearance(x,z,back_surface(x,z)+.35)
        p.append((x,y,z))
        uv.append((.80*u,t))
        motion.append(max(0,min(1,(100-z)/65)))
        if row<NZ and col<NX:
            a = row*(NX+1)+col
            tris.extend(((a,a+NX+1,a+1),(a+1,a+NX+1,a+NX+2)))
make_shape('Wolf_Back_Panel',p,uv,tris,'hide',motion)


def tile_uv(column,row,u,t):
    return ((column*256+.5+u*255)/2048, (row*256+.5+t*255)/1024)


OVERLAP = {RUFF: CROWN}


def exposure(course, station, t):
    # Pigment follows the exposed length, measured from the ragged edge of
    # the pelt above. A long shoulder-blade plume can hide half of the next
    # course. Its first visible fibres should still be deep underfur there.
    parent=OVERLAP.get(course)
    if parent is None:
        return t
    z0=sample(course.top,station)
    z1=sample(course.hem,station)
    edge=sum(sample(parent.hem,station+d)*w for d,w in ((-12,.25),(0,.50),(12,.25)))
    covered=max(.04,min(.70,(edge-z0)/(z1-z0)))
    return max(.025,min(1,(t-covered)/(1-covered)))


def spread_at_height(z):
    # The shoulder ruff fans out as its free edge passes over the upper back.
    return sample(((7,1.22),(34,1.34),(52,1.34),(68,1.22),(77,1.12),
                   (86,1.20),(104,1.17),(114,1.12),(121,1.0)),z)


def pale_ridge(course, station):
    ridges={RUFF:((152,36),(226,55),(355,33)),
            CROWN:((105,48),(226,42),(355,46))}
    return max(math.exp(-((station-c)/width)**2) for c,width in ridges[course])


def fall_point(course, station, t):
    # Work in the rear elevation first. Each broad ridge has its own guide and
    # distance from the spine; neighbouring strips share a common fold surface.
    a = course.top
    hem = sample(course.hem,station)
    root = sample(a,station)
    lateral = (station-226)*.118
    spread = course.spread + (1-course.spread)*math.sin(.5*math.pi*t)
    x = lateral*spread
    z = 119.4 - .155*(root + (hem-root)*t-22)
    x *= spread_at_height(z)
    ridge = max(h*math.exp(-((station-center)/width)**2) for center,width,h in course.ridges)
    arch = math.sin(math.pi*t)
    v=min(1,max(0,t))
    growth=v*v*(3-2*v)
    # A shingle retains its convex section at its lip. Letting the ridge fall
    # to zero here hides the free edge inside the belly of the course below.
    ridge_depth=ridge*growth*(.25+.75*math.sin(.68*math.pi*v))
    lip=course.crest*growth + ridge_depth
    y=back_surface(x,z)-(.35+lip)
    if course in OVERLAP:
        y+=2.1*(1-exposure(course,station,t))*(1-.44*growth)
    y += (2.5 if course==CROWN else .5)*(1-t)
    z += (3.8 if course==CROWN else 1.3)*arch
    y += 3.3*(abs(lateral)/24)**2*t
    if course==CROWN:
        z -= 3.9*math.exp(-((station-224)/58)**2)*v**1.5
        z += 1.8*(1-t) + .75*math.sin(station*.052)*(1-t)
    return x,posterior_clearance(x,z,y),z


def coat_tint(exposed):
    # Long, agouti guard hairs are paler at the exposed ends. Store the
    # broad dark-to-light marking on the entire physical fold so it survives
    # across UV islands and all texture mip levels in the game.
    v=min(1,max(0,(exposed-.045)/.73))
    v=v*v*(3-2*v)
    return (.64+.36*v,.59+.41*v,.55+.45*v,1)


def guard_coat(p,uv,tris,motion,colors,course):
    # The face of each broad fold carries several short shingled cuts. They
    # follow the same long ridge, but the visible fibres keep a consistent
    # length from the shoulder to the hem.
    bands = 2
    left,right = course.stations[0],course.stations[-1]
    count = round((right-left)/28)
    for level in range(bands):
        for j in range(count):
            seed = j*2.399 + level*1.74 + course.tone
            start = len(p)
            step = (right-left)/count
            center = left + step*(j+.5+.20*math.sin(seed))
            width = step*(1.55+.19*math.sin(2.1*seed))
            edge = (level+1)/bands
            along = (.95+.044*math.sin(seed))*edge
            root = max(0,along-(1.42+.14*math.sin(seed))/bands)
            lit=exposure(course,center,.24*root+.76*along)
            accent=pale_ridge(course,center)
            tone=min(3,max(0,round(3.5*lit**.72-.32+1.15*accent*lit+.27*math.sin(.68*j+level))))
            if course==CROWN: tone=min(3,tone+1)
            for row in range(7):
                t=row/6
                for col in range(5):
                    u=col/4
                    s = center + width*(u-.5) + 6*math.sin(seed*.63)*t
                    s = max(left-2,min(right+2,s))
                    v = root+(along-root)*t
                    x,y,z = fall_point(course,s,v)
                    # Splay away from the spine, crossing the longer grain of
                    # the foundation. Only the last few shafts leave the pile.
                    direction = math.tanh((s-226)/58)
                    if course in (CROWN,RUFF):
                        direction *= 1.7
                    x += (direction+ .7*math.sin(seed))*(t-.52)
                    y -= .58+.67*math.sin(t*math.pi)+.55*t+.72*(1-(2*u-1)**2)
                    p.append((x,y,z+.18*math.sin(math.pi*t)))
                    uv.append(tile_uv(6+(j+level)%2,tone,u,t))
                    colors.append(coat_tint(exposure(course,s,v)))
                    motion.append(0)
            strip_faces(tris,start)


def nape_courses():
    p,uv,tris,motion,colors = [],[],[],[],[]
    courses={}
    for course in (RUFF,CROWN):
        start_course=len(p)
        knots = course.stations
        for j,(lo,hi) in enumerate(zip(knots,knots[1:])):
            # Two staggered cuts across the same fold. Extra width overlaps the
            # transparent sides of adjacent swatches, including under motion.
            for part in range(2):
                start = len(p)
                center = (lo+hi)/2 + (part-.5)*.47*(hi-lo)
                width = (hi-lo)*.99
                seed = 1.37*j + .89*part + .83*course.tone
                for row in range(7):
                    t = row/6
                    for col in range(5):
                        u = col/4
                        station = center + (u-.5)*width + 2.2*math.sin(seed)*t
                        station = min(knots[-1]+1,max(knots[0]-1,station))
                        along = t*(1+.041*math.sin(seed+2.8*u)) + .022*(1-t)*part
                        x,y,z = fall_point(course,station,along)
                        y -= (.22+.22*part)*math.sin(math.pi*t) + .18*part
                        p.append((x,y,z))
                        colors.append(coat_tint(exposure(course,station,along)))
                        tone=course.tone
                        uv.append(tile_uv(tone,(j+part)%3,u,.10+.86*t))
                        motion.append(0)
                strip_faces(tris,start)
        guard_coat(p,uv,tris,motion,colors,course)
        courses[course]=slice(start_course,len(p))
    make_shape('Wolf_Nape_Locks',p,uv,tris,'clumps',motion,colors)
    return courses


def back_folds():
    p,uv,tris,motion,colors = [],[],[],[],[]
    tiers=append_back_folds(p,uv,tris,motion,colors,back_surface,posterior_clearance,
                            tile_uv,strip_faces,coat_tint)
    make_shape('Wolf_Back_Locks',p,uv,tris,'clumps',motion,colors)
    return tiers


def collar_surface(angle, run):
    # One padded saddle connects the nape, the pauldrons and the open throat.
    # Both the underfur and every rooted guard lock follow this same curvature.
    x = (8.8 + 15.3*run)*math.sin(angle)
    y = -(8.5 + 6.5*run)*math.cos(angle)
    z = 117.7 + 3.5*math.sin(math.pi*run) - 10.7*run*run
    z += 1.55*max(0,math.cos(angle))*math.exp(-((run-.27)/.35)**2)
    z -= 4.8*max(0,-math.cos(angle)) + 2.0*abs(math.sin(angle))*run**2
    x*=1+.095*run**1.5
    return x,y,z

def shoulder_falls():
    p, uv, tris, motion = [], [], [], []
    # Low breast tufts lie under the raised guard hairs. Their angle turns
    # progressively towards the front fastening and leaves the throat open.
    for side in (-1,1):
        for j in range(8):
            heading=1.08+j*.215
            seed=j*2.399+side*.45
            start=len(p)
            for row in range(7):
                t=row/6
                run=.23+.77*t+.09*t*math.sin(seed)
                for col in range(5):
                    u=col/4
                    angle=side*(heading+(u-.5)*.41+.07*t*math.sin(seed))
                    x,y,z=collar_surface(angle,run)
                    z-=4.8*t*t*math.sin(heading)**2*(1-.4*(2*u-1)**2)
                    y+=1.3*t
                    x+=side*2.3*math.sin(heading)*t*t
                    p.append((x,y,z))
                    uv.append(tile_uv(3+j%3,3,u,t))
                    motion.append(0)
                    if row<6 and col<4:
                        a=start+row*5+col
                        tris.extend([(a,a+5,a+1),(a+1,a+5,a+6)])
    # Offset courses like shingles. Each tuft starts in the padded skin,
    # flares with its neighbours and turns down as it clears the shoulder.
    for course, (count, start_run, reach) in enumerate(((29,.01,.57),(35,.20,.62),(39,.47,.64))):
        for j in range(count):
            seed = 2.399*j + 1.73*course
            heading = ((j+.5+.29*math.sin(seed))/count-.5)*5.69
            band = 0 if heading < -.24 else 2 if heading > .24 else 1
            # The two rear courses carry the nape. Only the lateral fan and
            # open breast use radial growth.
            if abs(heading) < (.93,1.14,1.32)[course]:
                continue
            start = len(p)
            for row in range(7):
                t = row/6
                rear = max(0,math.cos(heading))**1.5
                sweep = .09*math.sin(3*heading+.7) + .055*math.sin(seed)
                run = start_run + t*(reach + .11*math.sin(seed))*(1-.26*rear)
                for col in range(5):
                    u = col/4
                    spread = (.54+.56*math.sin(t*math.pi*.85))*1.85*5.69/count
                    angle = heading + (u-.5)*spread + sweep*t*t
                    x,y,z = collar_surface(angle,run)
                    lift = (1.1+.45*math.cos(seed))*math.sin(math.pi*t)
                    lift += (1.5+1.7*math.sin(seed))*t - .36*(2*u-1)**2
                    lift += 1.35*math.sin(math.pi*t)*max(0,math.cos(heading*.75))
                    lift -= 1.9*rear*t*t
                    # Rear shoulder hair combs over the rim and then down the
                    # shoulder blade, with staggered ends hiding the nape join.
                    rear = max(0,math.cos(angle))**.72
                    over = rear*t*t*(.18,.55,1)[course]
                    z -= over*(5.3+2.8*math.sin(seed))
                    y += over*(back_surface(x,z)-3.9-y)
                    if course==0 and abs(heading)<1.7:
                        # The crown starts inside the short coat. Comb it out
                        # over the nape, then let individual tips clear the rim.
                        crown_angle = angle + .23*math.sin(heading*1.8)*t
                        crown_run = .08 + (.68+.16*math.cos(3*heading)+.10*math.sin(seed))*t
                        cx,cy,cz = collar_surface(crown_angle,crown_run)
                        crest = (2+.9*math.sin(seed))*math.sin(math.pi*t) - 1.5*(1-t)
                        p.append((cx,cy-1.4*t,cz+crest-2.8*t*t))
                        uv.append(tile_uv((j//2)%5,j%3,u,t))
                    else:
                        p.append((x,y,z+lift)); uv.append(tile_uv(band+3*(course==2),3,u,t))
                    motion.append(0)
                    if row<6 and col<4:
                        a=start+row*5+col
                        tris.extend([(a,a+5,a+1),(a+1,a+5,a+6)])
    append_shoulders(p,uv,tris,motion,collar_surface,tile_uv,strip_faces)
    # Across the nape, short hairs emerge from the actual neck arc and sweep
    # left and right over the saddle. This also covers the back of the clasp.
    for j in range(19):
        start = len(p)
        heading = (j/18-.5)*2.82
        seed = 2.399*j
        for row in range(7):
            t = row/6
            for col in range(5):
                u=col/4
                angle=heading+(u-.5)*.42 + .39*math.tanh(heading*2.5)*t
                run=.02+(.66+.12*math.sin(seed))*t
                x,y,z=collar_surface(angle,run)
                x += 1.2*math.sin(angle)*t
                z += 1.0+2.2*math.sin(math.pi*t) + (.4+1.0*math.sin(seed))*t
                p.append((x,y-1.65*t,z))
                uv.append(tile_uv(6+j%2,1+(abs(heading)>.45),u,t))
                motion.append(0)
        strip_faces(tris,start)
    # Stray guard bunches are rooted among the crown hairs. Their spines
    # project out over the shoulder; their stepped tips break the top contour.
    for side in (-1,1):
        for j in range(10):
            seed = j*2.399+.73*side
            angle = .31+j*.13
            start=len(p)
            for row in range(7):
                t=row/6
                for col in range(5):
                    u=col/4
                    run=.14+(.66+.1*math.sin(seed))*t
                    a=side*(angle+.24*t+.32*(u-.5))
                    x,y,z=collar_surface(a,run)
                    x+=side*(3.5+1.65*math.sin(seed))*t*t
                    y-=(2.3+1.4*math.cos(seed))*t*t
                    z+=.28+2.0*math.sin(math.pi*t)+t*(4.5+2.0*math.sin(seed))
                    z+=t*(1.1*(2*u-1)*math.cos(seed)-1.3*(2*u-1)**2)
                    p.append((x,y,z))
                    uv.append(tile_uv(6+j%2,2+(j%3==0),u,t))
                    motion.append(0)
            strip_faces(tris,start)
    make_shape('Wolf_Shoulder_Locks',p,uv,tris,'clumps',motion)

back_tiers=back_folds()

# Continuous support mantle between the neck arc, shoulders and scapulae.
p, uv, tris, motion = [], [], [], []
ANG, RAD = 20, 6
for r in range(RAD+1):
    t=r/RAD
    for j in range(ANG+1):
        angle = (j/ANG-.5)*5.57
        x,y,z = collar_surface(angle,t*.93)
        inside = math.exp(-12*t)
        rear = max(0, math.cos(angle))
        inset = (.10-.06*rear)*inside
        p.append((x*(1-inset),y*(1-inset),z-.75-(2.8-2.65*rear)*inside))
        # Repeat the underfur across the wide yoke and mirror every adjacent tile.
        tile = (j/ANG*6) % 2
        uv.append((.02+.76*(1-abs(tile-1)),.06+.52*t)); motion.append(0)
        if r<RAD and j<ANG:
            a=r*(ANG+1)+j
            tris.extend([(a,a+ANG+1,a+1),(a+1,a+ANG+1,a+ANG+2)])
# Turn the rear rim down over the shoulder blades. The short coat continues
# beneath the longer nape fibres when viewed from behind or across a shoulder.
columns = range(4, 17)
last = [RAD*(ANG+1)+j for j in columns]
rim = [p[i] for i in last]
for row in range(1,6):
    t = row/5
    ring = []
    for k,j in enumerate(columns):
        x,y,z = rim[k]
        reach = .24 + .76*math.sin(math.pi*k/(len(rim)-1))**.6
        z -= t*reach*20
        x *= 1-.13*t
        y += (back_surface(x,z)+1.2-y)*math.sin(t*math.pi/2)
        ring.append(len(p))
        p.append((x,y,z)); uv.append((uv[last[k]][0],.58+.34*t)); motion.append(0)
        if k:
            tris.extend([(last[k-1],ring[k-1],last[k]),(last[k],ring[k-1],ring[k])])
    last = ring
add_clasp(p,uv,tris,motion,body_surface)
make_shape('Wolf_Upper_Drape',p,uv,tris,'hide',motion)


nape_ranges=nape_courses()
shoulder_falls()

fit = seat_mantle(shapes, body_surface, helmet_surface)
# Use the actual fitted curves. The broken shadows beneath the rough fur
# edges hold their shape at sprite scale, even when many hairs share a pixel.
def shade_overlaps():
    import numpy as np
    by_name={s['name']:s for s in shapes}
    collar=by_name['Wolf_Nape_Locks']
    falls=by_name['Wolf_Back_Locks']
    collar_points=np.asarray(collar['positions'])
    back_points=np.asarray(falls['positions'])
    collar_colors=np.asarray(collar['colors'])
    back_colors=np.asarray(falls['colors'])
    tiers=np.asarray(back_tiers)
    ruff=nape_ranges[RUFF]
    collar_colors[ruff]=overlap_pigment(collar_points[nape_ranges[CROWN]],collar_points[ruff],
                                       collar_colors[ruff],.55,3.3)
    parent=collar_points[ruff]
    for tier,strength,falloff in ((2,.45,4.6),(1,.50,4.4),(0,.44,3.8)):
        select=tiers==tier
        points=back_points[select]
        back_colors[select]=overlap_pigment(parent,points,back_colors[select],strength,falloff)
        parent=points
    for shape,colors in ((collar,collar_colors),(falls,back_colors)):
        shape['colors']=colors.tolist()
        attr=bpy.data.meshes[shape['name']].color_attributes['Coat pigment']
        attr.data.foreach_set('color',colors.astype(np.float32).ravel())

shade_overlaps()
with open(os.path.join(os.path.dirname(out),'mantle-fit-report.json'),'w') as report:
    json.dump(fit,report,indent=2)
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, 'w', encoding='utf-8') as f:
    json.dump(shapes, f)
# Open on the textured back at garment scale.
from mathutils import Vector
add_fitting_figure(cage_file)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            view = area.spaces.active
            view.shading.type = 'MATERIAL'
            view.overlay.show_overlays = False
            view.region_3d.view_distance = 163
            view.region_3d.view_perspective = 'ORTHO'
            view.region_3d.view_location = (0, -8, 71)
            view.region_3d.view_rotation = Vector((-.18, 1, -.08)).to_track_quat('-Z', 'Y')
bpy.ops.wm.save_as_mainfile(compress=True, filepath=os.path.abspath(os.path.splitext(out)[0] + '.blend'))
print('REBUILT_WOLF_TOPOLOGY', [(s['name'], len(s['positions']), len(s['indices']) // 3) for s in shapes])
