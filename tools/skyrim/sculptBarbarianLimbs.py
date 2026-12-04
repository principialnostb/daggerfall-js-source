"""Rework the fitted barbarian limb armour and build its independent shoulder plates.

Run in Blender on Barbarian - art revision.blend before exportBarbarian.py.
Coordinates are the outfitter's relaxed Bip01 frame, in Morrowind model units.
"""
import math
import random

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

TAU = math.tau
rig = bpy.data.objects['Pose · male fitting']
sc = bpy.context.scene
sc.frame_set(1)


def material(name):
    return bpy.data.materials['Tannery · ' + name]


def tinted(base, name, tint, roughness, metallic=None):
    mat = material(base).copy()
    mat.name = 'Highland · ' + name
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    pin = shader.inputs['Base Color']
    src = pin.links[0].from_socket
    mix = tree.nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1
    mix.inputs[2].default_value = (*tint, 1)
    tree.links.new(src, mix.inputs[1])
    tree.links.new(mix.outputs[0], pin)
    shader.inputs['Roughness'].default_value = roughness
    if metallic is not None:
        shader.inputs['Metallic'].default_value = metallic
    return mat


def bind_geometry(name, points, faces, materials, indices, uv, collection, bone):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    collection.objects.link(ob)
    for mat in materials:
        mesh.materials.append(mat)
    layer = mesh.uv_layers.new(name='Surface')
    for face, slot in zip(mesh.polygons, indices):
        face.material_index = slot
        face.use_smooth = True
        for loop in face.loop_indices:
            layer.data[loop].uv = uv[mesh.loops[loop].vertex_index]
    group = ob.vertex_groups.new(name=bone)
    group.add(list(range(len(points))), 1., 'REPLACE')
    ob.modifiers.new('Follow fitted limb', 'ARMATURE').object = rig
    return ob


def shoulder(side, collection, surfaces):
    sign = -1 if side == 'L' else 1
    bone = 'bip01 ' + side.lower() + ' upperarm'
    pivot = rig.data.bones[bone].head_local
    prefix = side + ' · Highland '
    iron, patina, bevel, latigo, brass, underwool, guardhair = surfaces

    def surface(u, a, lift=0):
        # The cap wraps around the front and rear of the deltoid. Its inner lip recedes at the neck.
        outer = math.cos(a)
        front = math.sin(a)
        radial = .31 + .69 * math.sin(min(1.25,u)*1.30)
        x = sign * (9.05 + (9.80*outer+1.68*u)*radial)
        y = pivot.y + (7.45+1.15*u)*front*radial
        z = 114.35 - 1.60*u - (6.70+1.55*outer)*u*u - 1.20*outer*u
        z += (.45*math.cos(3*a)-.26*math.cos(5*a))*u*u
        normal = Vector((sign*outer*(.19+u),front*(.21+u),max(.21,1.16-u*.69))).normalized()
        return Vector((x, y, z)) + lift * normal, normal

    def bind(name, points, faces, mats, slots, uv, reverse=False):
        faces = [tuple(reversed(face)) for face in faces] if reverse else faces
        return bind_geometry(prefix + name, points, faces, mats, slots, uv, collection, bone)

    def band(name, start, end, breadth, relief, mats, wool=False):
        points, faces, slots, uvs = [], [], [], []
        across = 29
        levels = (0, .06, .25, .55, .79, .90, .97, 1)
        for inner in (False, True):
            for t in levels:
                for i in range(across):
                    v = 2*i/(across-1)-1
                    u = start + (end-start)*t - .10*v*v
                    a = breadth*v*(.89 + .11*math.sin(math.pi*t))
                    amt = relief + .24*math.sin(t*math.pi) + .19*math.exp(-((t-.94)/.057)**2)
                    pos, _ = surface(u, a, amt - (.36 if inner else 0))
                    points.append(pos)
                    uvs.append(((v+1)*.60, t*.83))
        stride = len(levels)*across
        for j in range(len(levels)-1):
            for i in range(across-1):
                n = j*across+i
                quad = (n,n+across,n+across+1,n+1)
                faces.extend((quad, tuple(k+stride for k in reversed(quad))))
                edge = j == len(levels)-2 or i in (0, across-2)
                slots.extend((0 if wool else (2 if edge else 1 if j == len(levels)-3 else 0), len(mats)-1))
        perimeter = [j*across for j in range(len(levels))] + list(range(stride-across+1, stride)) + [j*across+across-1 for j in range(len(levels)-2,-1,-1)] + list(range(across-2,0,-1))
        for k, idx in enumerate(perimeter):
            nxt = perimeter[(k+1)%len(perimeter)]
            faces.append((idx, idx+stride, nxt+stride, nxt))
            slots.append(len(mats)-1)
        return bind(name, points, faces, mats, slots, uvs, reverse=sign<0)

    def stud(name, center, normal, radius, height):
        normal = normal.normalized()
        up = Vector((0,0,1)) if abs(normal.z)<.9 else Vector((0,1,0))
        x_axis = up.cross(normal).normalized()
        y_axis = normal.cross(x_axis)
        points, faces, uvs = [], [], []
        count = 10
        for width, z in ((1,-.15),(1,.12),(.74,.76),(.23,1)):
            for i in range(count):
                t = TAU*i/count
                points.append(center+radius*width*(x_axis*math.cos(t)+y_axis*math.sin(t))+height*z*normal)
                uvs.append((.5+.45*width*math.cos(t),.5+.45*width*math.sin(t)))
        for j in range(3):
            for i in range(count):
                a=j*count+i
                b=j*count+(i+1)%count
                faces.append((a,b,b+count,a+count))
        faces.append(tuple(range(3*count,4*count)))
        bind(name,points,faces,[brass],[0]*len(faces),uvs)

    # Each tier extends under the one above. The rolled edge and lower leather return are visible in profile.
    band('leather foundation', .10, 1.16, 2.30, .02, [latigo]*4)
    for k in range(11):
        az=-2.17+.435*k
        rows=(0,.08,.46,.76,.91,1)
        pts,faces,uvs,slots=[],[],[],[]
        for j,v in enumerate(rows):
            for i,q in enumerate((-1,-.86,-.44,0,.44,.86,1)):
                a=az+.276*q*(1-.24*v)+.036*v
                run=.94+.256*v-.043*q*q*v+.018*math.sin(2.4*k)*v
                p,n=surface(run,a,.20+.15*math.sin(v*math.pi)+.08*(1-q*q))
                pts.append(p)
                uvs.append(((q+1)*.45,v*.75))
                if i and j:
                    ix=j*7+i
                    faces.append((ix-8,ix-1,ix,ix-7))
                    slots.append(1 if j==5 or i in (1,6) else 0)
        tab=bind('scalloped leather lame '+str(k),pts,faces,[latigo,material('worn-cut')],slots,uvs,reverse=sign<0)
        thickness=tab.modifiers.new('Folded leather backing','SOLIDIFY')
        thickness.thickness=.20
        pos,n=surface(1.138,az+.018,.37)
        stud('lame end stud '+str(k),pos,n,.235,.14)
    for row, (start,end,angle,lift) in enumerate(((.54,1.11,2.20,.34),(.12,.92,2.32,.87))):
        band('plate ' + str(row+1), start, end, angle, lift, [iron,patina,bevel,latigo])
        for idx, v in enumerate((-.87,-.53,0,.53,.87)):
            pos, norm = surface(end-.062-.10*v*v, angle*v*.93, lift+.23)
            stud('plate %d peen %d' % (row+1,idx+1),pos,norm,.27,.16)
    band('sheepskin mantle', -.19,.72,2.42,1.26,[underwool],True)
    # Rounded, overlapping locks flow away from the collarbone. The last ring parts at the front and rear.
    rng = random.Random(6681 + sign)
    pts, faces, tex = [], [], []
    for row, (start, stop, count) in enumerate(((.46,.80,18),(.27,.69,17),(.085,.50,14),(-.17,.34,12))):
        for k in range(count):
            az = -2.47 + 4.94*(k+.5+rng.uniform(-.23,.23))/count
            swing = rng.uniform(-.24,.24) + .10*math.sin(az)
            length = (stop-start)*rng.uniform(.77,1.25)
            spread = rng.uniform(.21,.37)
            cell = rng.randrange(8)
            off = len(pts)
            for j,v in enumerate((0,.24,.54,.76,1)):
                for i,q in enumerate((-1,-.50,0,.50,1)):
                    angle = az+v*swing+q*spread*(1-.48*v**2)
                    u = start+v*length+.045*(1-q*q)*v
                    h = 1.46+.10*row+.68*math.sin(math.pi*v)+.32*(1-q*q)
                    pos, _ = surface(u,angle,h)
                    pos.z -= max(0,v-.45)**1.5*(1.8+.95*abs(math.sin(az)))
                    pts.append(pos)
                    tex.append(((cell%4+.006+.988*(q+1)/2)/4,1-(cell//4+.006+.988*v)/2))
                    if j and i:
                        idx=off+j*5+i
                        faces.append((idx-6,idx-1,idx,idx-5))
    bind('combed shoulder locks',pts,faces,[guardhair],[0]*len(faces),tex,reverse=sign<0)

    # The brooch is fixed through the front corner of the shoulder hide.
    # A chased rim surrounds a three-loop knot with alternating raised crossings.
    anchor, normal = surface(.65,1.64,2.44)
    normal = (normal + Vector((0,2.1,0))).normalized()
    across = Vector((0,0,1)).cross(normal).normalized()
    upright = normal.cross(across)
    def on_clasp(x,y,z):
        return anchor + across*(x*1.49) + upright*(y*1.49) + normal*z
    count = 42
    points,faces,slots,uvs = [],[],[],[]
    for radius,height in ((.01,-.28),(2.17,-.28),(2.29,-.06),(2.24,.19),(2.14,.32),(2.04,.19),(1.92,.16),(.84,.27),(.01,.29)):
        for i in range(count):
            t=TAU*i/count
            x,y=radius*math.cos(t),radius*math.sin(t)
            points.append(on_clasp(x,y,height))
            uvs.append((.5+x/5,.5+y/5))
    for row in range(8):
        for i in range(count):
            a=row*count+i
            b=row*count+(i+1)%count
            faces.append((a,b,b+count,a+count))
            slots.append(1 if row in (2,3,4) else 0)
    niello=tinted('iron','niello field '+side,(.22,.20,.18),.45,.63)
    bind('brooch and turned rim',points,faces,[niello,brass],slots,uvs)
    bezel=[]
    for j in range(65):
        t=TAU*j/64
        bezel.append(on_clasp(1.94*math.cos(t),1.94*math.sin(t),.23))
    cord(prefix+'brooch inner bezel',bezel,.069,brass,collection,bone)
    points,faces,uvs=[],[],[]
    wire=[(0,1.82),(.26,1.38),(.79,.89),(.93,.60),(.64,.30),(.08,-.53),(-.24,-.69),(-.53,-.37),(-.68,.11),(-.78,.66),(-.29,1.15)]
    for _ in range(2):
        rounded=[]
        for i,(x,y) in enumerate(wire):
            xx,yy=wire[(i+1)%len(wire)]
            rounded.extend(((x*.86+xx*.14,y*.86+yy*.14),(x*.14+xx*.86,y*.14+yy*.86)))
        wire=rounded
    for lobe in range(4):
        phase=TAU*lobe/4
        centerline=[]
        for i,(x,y) in enumerate(wire):
            ang=TAU*i/len(wire)
            centerline.append(on_clasp(x*math.cos(phase)-y*math.sin(phase),x*math.sin(phase)+y*math.cos(phase),.37+.11*math.sin(2*ang)))
        off=len(points)
        for i,p in enumerate(centerline):
            tangent=(centerline[(i+1)%len(wire)]-centerline[(i-1)%len(wire)]).normalized()
            lateral=normal.cross(tangent).normalized()
            for j in range(6):
                t=TAU*j/6
                points.append(p+.148*math.cos(t)*lateral+.110*math.sin(t)*normal)
                uvs.append((i/len(wire),j/6))
                idx=off+i*6+j
                faces.append((idx,off+i*6+(j+1)%6,off+((i+1)%len(wire))*6+(j+1)%6,off+((i+1)%len(wire))*6+j))
    bind('brooch wire knot',points,faces,[brass],[0]*len(faces),uvs)


def harness_eyelets(ob, side, latigo):
    # The pressed lip and dark floor are separate faces retained at game scale.
    # Sample the constructed middle course of the belt so the lip follows its oblique lay.
    verts=ob.data.vertices
    sign=-1 if side=='L' else 1
    center=sum((v.co for v in verts[240:300]),Vector())/60
    points,faces,slots,uvs=[],[],[],[]
    for station in (-.40,-.06,.24,1.60,1.87):
        index=round(sign*station/TAU*60)%60
        p=verts[240+index].co
        tangent=(verts[240+(index+1)%60].co-verts[240+(index-1)%60].co).normalized()
        rise=(verts[300+index].co-verts[180+index].co).normalized()
        normal=tangent.cross(rise).normalized()
        if normal.dot(p-center)<0:
            normal=-normal
        upright=normal.cross(tangent)
        off=len(points)
        for radius,height in ((.178,.015),(.154,.057),(.104,.059),(.090,.025),(.008,.023)):
            for k in range(8):
                t=TAU*k/8
                points.append(p+height*normal+radius*(math.cos(t)*tangent+math.sin(t)*upright))
                uvs.append((.44+.11*math.cos(t),.56+.11*math.sin(t)))
        for j in range(4):
            for k in range(8):
                a=off+j*8+k
                b=off+j*8+(k+1)%8
                face=(a,b,b+8,a+8)
                if (points[b]-points[a]).cross(points[b+8]-points[a]).dot(normal)<0:face=tuple(reversed(face))
                faces.append(face)
                slots.append(0 if j<2 else 1)
    group='bip01 '+side.lower()+(' calf' if 'calf' in ob.name else ' forearm')
    bind_geometry(ob.name+' saddler punchwork',points,faces,[material('worn-cut'),latigo],slots,uvs,ob.users_collection[0],group)


def cord(name, path, radius, mat, collection, bone):
    pts, faces, uvs=[],[],[]
    for i,p in enumerate(path):
        tangent=(path[min(len(path)-1,i+1)]-path[max(0,i-1)]).normalized()
        lateral=tangent.cross(Vector((0,0,1))).normalized()
        if lateral.length<.2:
            lateral=tangent.cross(Vector((0,1,0))).normalized()
        rise=tangent.cross(lateral)
        for k in range(6):
            a=TAU*k/6
            pts.append(p+radius*(lateral*math.cos(a)+rise*math.sin(a)))
            uvs.append((i/5,k/6))
            if i:
                j=i*6+k
                t=i*6+(k+1)%6
                faces.append((j-6,t-6,t,j))
    return bind_geometry(name,pts,faces,[mat],[0]*len(faces),uvs,collection,bone)


def shoemaker(side,surfaces):
    sign=-1 if side=='L' else 1
    bone='bip01 '+side.lower()+' foot'
    ankle=rig.data.bones[bone]
    fw=ankle.tail_local-ankle.head_local
    fw.z=0
    fw.normalize()
    lateral=Vector((sign*fw.y,-sign*fw.x,0))
    origin=ankle.head_local.copy()
    origin.z=0
    up=Vector((0,0,1))
    key=side+' · '
    shaft=bpy.data.objects[key+'Supple boot shaft']
    sole=bpy.data.objects[key+'Tannery cut tread and welt']
    col=shaft.users_collection[0]
    def smoothstep(x):
        t=min(1,max(0,x))
        return t*t*(3-2*t)
    # Stations are spaced along the foot's own axis. At the tip both sidewalls
    # converge to a single rounded crown above the welt.
    stations=(-4.50,-3.8,-2.2,0,3.5,6.3,9,11.7,14,16.2,17.7,19.0,20.0,20.58)
    widths=(0,2.17,3.19,3.54,3.66,4.01,4.56,4.94,5.03,4.81,4.28,3.16,1.89,0)
    roofs=(4.4,5.9,6.4,7.45,9.1,10.5,9.48,8.15,7.0,6.35,5.70,4.95,3.57,1.62)
    def station(y,values):
        if y>=16.2:
            # Ellipsoidal forepart: the center of the toe has a vertical tangent
            # where it meets the welt, with no seam along the front meridian.
            r=math.sqrt(max(0,1-((y-14)/6.58)**2))/.94245
            return 4.81*r if values is widths else 1.62+4.73*r
        for i in range(len(stations)-1):
            if y<=stations[i+1]:
                t=max(0,(y-stations[i])/(stations[i+1]-stations[i]))
                m=(values[i+1]-values[max(0,i-1)])/(stations[i+1]-stations[max(0,i-1)])
                n=(values[min(i+2,len(values)-1)]-values[i])/(stations[min(i+2,len(values)-1)]-stations[i])
                dy=stations[i+1]-stations[i]
                return (1-t)*(1-t)*((1+2*t)*values[i]+t*dy*m)+t*t*((3-2*t)*values[i+1]+(t-1)*dy*n)
        return values[-1]
    def ctr(y):
        return .28+.81*math.sin(math.pi*max(0,min(1,(y+3)/23)))-.38*smoothstep((y-15)/5)
    def shell(y,a,h=0):
        w=station(y,widths)
        z0=1.51+.12*smoothstep((y-16)/4)
        crown=max(0,math.cos(a))
        nx=math.sin(a)
        dz=max(0,station(y,roofs)-z0)*crown**.95
        return origin+fw*y+lateral*(ctr(y)+nx*w)+up*(z0+dz)+h*(lateral*nx+up*crown)
    for v in shaft.data.vertices:
        p=v.co
        local=p-origin
        y=local.dot(fw)
        z=p.z
        cover=smoothstep((y-3.3)/3.6)*(1-smoothstep((z-10.7)/2.15))
        if cover:
            x=local.dot(lateral)
            p+=lateral*((ctr(y)-x)*.53*cover)-fw*(1.25*cover)-up*(min(2.6,max(0,z-.40))*.83*cover)
        tuck=(1-smoothstep((z-2)/5.5))*(1-smoothstep((y-4)/4))
        if tuck:
            p+=lateral*(ctr(y)-(p-origin).dot(lateral))*.39*tuck
    shaft.data.update()
    for ob in list(col.objects):
        if ob==sole or ob.name in (key+'Forge winged counter',key+'Heel counter',key+'Forge molded toe shield') or ob.name.startswith(key+'Tannery instep binding') or ob.name.startswith(key+'Tannery vamp stud'):
            ob.hide_render=True
            ob.hide_viewport=True
    front=tinted('oxhide','waxed oxblood toe '+side,(.85,.79,.74),.54)
    wing=tinted('harness','burnished gusset '+side,(.64,.58,.54),.51)
    edge=tinted('worn-cut','oiled skived edge '+side,(.63,.52,.43),.50)
    pts,faces,uvs=[],[],[]
    for j in range(49):
        y=-4.50+(20.58+4.50)*j/48
        for i in range(33):
            a=math.pi*(i/32-.5)
            pts.append(shell(y,a))
            uvs.append((a/2.8+.5,y/19))
            if i and j:
                k=j*33+i
                q=(k-34,k-1,k,k-33)
                if sign>0:q=tuple(reversed(q))
                faces.append(q)
    bind_geometry(key+'saddler rounded boot last',pts,faces,[front],[0]*len(faces),uvs,col,bone)
    def patch(name,fn,leather,w=17):
        pts,faces,slots,uvs=[],[],[],[]
        levels=(0,.035,.14,.38,.67,.88,.97,1)
        for j,v in enumerate(levels):
            for i in range(w):
                q=2*i/(w-1)-1
                y,a=fn(v,q)
                pts.append(shell(y,a,.17+.12*math.sin(math.pi*v)+.11*math.exp(-((v-.94)/.045)**2)))
                uvs.append(((q+1)*.47,v*.93))
                if i and j:
                    ix=j*w+i
                    quad=(ix-w-1,ix-1,ix,ix-w)
                    radial=pts[ix]-(origin+lateral*.65+fw*y+up*1.55)
                    if (pts[ix-1]-pts[ix-w-1]).cross(pts[ix]-pts[ix-1]).dot(radial)<0:quad=tuple(reversed(quad))
                    faces.append(quad)
                    slots.append(1 if j==7 or i in (1,w-1) else 0)
        ob=bind_geometry(key+'saddler '+name,pts,faces,[leather,edge],slots,uvs,col,bone)
        mod=ob.modifiers.new('Turned leather return','SOLIDIFY')
        mod.thickness=.16
    # A narrow seam defines the cap in the same hide as the entire convex toe.
    # The side quarters taper to zero before the toe; the tongue is the boot leather underneath.
    seam=[]
    for i in range(49):
        a=math.pi*(i/48-.5)
        seam.append(shell(14.58-1.72*math.sin(a)**2+.27*math.sin(a),a,.13))
    cord(key+'saddler inset toe seam',seam,.105,edge,col,bone)
    for s in (-1,1):
        def quarters(v,q):
            return (6.43+6.17*v-.79*q+.21*math.sin(v*math.pi),s*(.52+(q+1)*.44+.21*v-.13*math.sin(v*math.pi)))
        patch('lacing quarter '+str(s),quarters,wing)
        # Hammered brass rims around the entries to the three crossed rawhide laces.
        for j,y in enumerate((7.55,9.78,12.0)):
            a=s*(.49+.02*j)
            ring=[shell(y+.26*math.sin(TAU*k/12),a+.063*math.cos(TAU*k/12),.45) for k in range(13)]
            cord(key+'saddler eyelet '+str((s,j)),ring,.072, surfaces[4],col,bone)
        for j in range(2):
            y0=7.55+j*2.23
            path=[shell(y0+2.23*k/12,s*(.49+.02*j)*(1-2*k/12),.39+.17*math.sin(math.pi*k/12)+(s+1)*.057) for k in range(13)]
            cord(key+'saddler rawhide lace '+str((s,j)),path,.142,edge,col,bone)
        # Individual stitches follow the curved apron seam around the toe.
        for i in range(8):
            a=s*(.08+.163*i)
            q=a/1.56
            y=14.77-1.72*math.sin(a)**2+.27*math.sin(a)
            path=[shell(y-.02*k,a+s*.024*k,.29) for k in range(3)]
            cord(key+'saddler apron stitch '+str((s,i)),path,.065,edge,col,bone)
    # The welt, stacked sole and tread form a single watertight shell. Grooves
    # are cut into its lower lip, without any floating tread-block islands.
    outline=[]
    for k in range(160):
        angle=TAU*k/160
        yy=7.91+12.91*math.cos(angle)
        sample=max(stations[0]+.0001,min(stations[-1]-.0001,7.99+12.55*math.cos(angle)))
        w=station(sample,widths)+.74*abs(math.sin(angle))**.40
        xoff=w*math.copysign(1,math.sin(angle)) if k not in (0,80) else 0
        outline.append((ctr(yy)+xoff,yy))
    pts,faces,uvs,slots=[],[],[],[]
    for row in range(8):
        for i,(x,y) in enumerate(outline):
            angle=TAU*i/160
            # Narrow toe and heel incisions, evenly spaced down both outside edges.
            cut=max(0,1-abs(((i+2)%10)-5)/1.35)
            arch=.42*math.exp(-((y-4.0)/3.0)**2)
            levels=((-1.27+arch+.68*cut,-.17-.30*cut),(-1.08+arch+.62*cut,-.025-.20*cut),(-.15,.04),(.98,.06),(1.23,.14),(1.46,.19),(1.64,.12),(1.68,-.20))
            zz,off=levels[row]
            nx=x-ctr(y)
            d=math.hypot(nx,(y-7.9)*.38)
            pts.append(origin+lateral*(x+off*nx/max(.01,d))+fw*(y+off*(y-7.9)*.38/max(.01,d))+up*zz)
            uvs.append((i/160*6,zz/3))
            if row:
                a=(row-1)*160+i
                b=(row-1)*160+(i+1)%160
                f=(a,b,b+160,a+160)
                faces.append(tuple(reversed(f)) if sign>0 else f)
                slots.append(1 if row in (5,6) else 2 if row in (4,7) else 0)
    lower=tuple(range(160))
    upper=tuple(range(7*160,8*160))
    faces.extend((lower if sign>0 else lower[::-1],upper[::-1] if sign>0 else upper))
    slots.extend((0,0))
    tread=tinted('oxhide','compressed dark tread '+side,(.23,.24,.25),.78)
    bind_geometry(key+'saddler stacked tread and welt',pts,faces,[tread,edge,wing],slots,uvs,col,bone)
    # Let the leather panels flex with the exact weights of the shaft below them.
    # The welt and outsole stay rigid on the foot.
    neighbors=KDTree(len(shaft.data.vertices))
    for v in shaft.data.vertices:
        neighbors.insert(v.co,v.index)
    neighbors.balance()
    for ob in col.objects:
        if not ob.name.startswith(key+'saddler ') or 'tread' in ob.name:continue
        groups={g.name:ob.vertex_groups.get(g.name) or ob.vertex_groups.new(name=g.name) for g in shaft.vertex_groups}
        for v in ob.data.vertices:
            _,idx,_=neighbors.find(v.co)
            row={shaft.vertex_groups[g.group].name:g.weight for g in shaft.data.vertices[idx].groups}
            for name,group in groups.items():
                group.add([v.index],row.get(name,0.),'REPLACE')


def remake_limb(side, surfaces):
    iron, patina, bevel, latigo, brass, _, guardhair = surfaces
    prefix = side+' · '
    # Stamp and punch the real harness in its own surface frame. All fittings inherit its bone weights.
    for ob in list(sc.objects):
        if not ob.name.startswith(prefix) or ob.hide_render or ob.type != 'MESH':
            continue
        name = ob.name[len(prefix):]
        if name.startswith('Tannery plate ') and 'rivet' not in name:
            ob.data.materials[0] = iron
            ob.data.materials[2] = bevel
            for v in ob.data.vertices:
                u = (v.index%19)/18
                t = ((v.index//19)%8)/7
                # Hammered center ridge and a raised turned lip; rise tapers into the lateral returns.
                bump=(.34*(1-abs(2*u-.90))**2+.16*math.exp(-((u-.49)/.13)**2))*math.sin(t*math.pi)
                v.co.x += (-1 if side=='L' else 1)*bump
                v.co.y += .6*bump
        if 'Tannery asymmetric harness' in name or 'Tannery diagonal calf harness' in name or 'Tannery instep binding' in name:
            ob.data.materials[0] = latigo
            if 'instep' not in name:
                harness_eyelets(ob,side,material('oxhide underwool'))
        if name in ('Forge molded toe shield','Forge winged counter'):
            ob.data.materials[0] = patina
            ob.data.materials[2] = bevel
        if 'rivet' in name or 'stud' in name or ('buckle' in name and 'prong' in name):
            ob.data.materials[0] = brass
        if 'overlapping guard coat' in name:
            ob.data.materials[0] = guardhair
            # Each curled lock descends from a cuff in two offset rings; taper and part the exposed tips.
            for i in range(0,len(ob.data.vertices),42):
                vs = ob.data.vertices
                for j in range(2,6):
                    center = vs[i+j*7+3].co.copy()
                    for k in range(7):
                        p = vs[i+j*7+k].co
                        influence=(j/5)**2
                        p.x += .24*influence*(center.x-p.x)
                        p.y += .24*influence*(center.y-p.y)
                        p.z -= (.61 if 'calf' in name or 'forearm' in name else .31)*influence*(1-abs((k-3)/3))
        if name.startswith('Tannery ankle ') and ('coat' in name):
            vs=ob.data.vertices
            center=sum((v.co for v in vs),Vector((0,0,0)))/len(vs)
            for v in vs:
                p=v.co
                depth=min(1,max(0,(11.8-p.z)/4.5))
                p.x+=(p.x-center.x)*.074*depth
                p.y+=(p.y-center.y)*.09*depth+.54*depth
                p.z-=1.32*depth
        if name.endswith('overlapping guard coat'):
            add_winter_fringe(ob,side,name.split()[1])
        ob.data.update()


def add_winter_fringe(guide,side,zone):
    """Solid, tapered outer locks keep a distinct silhouette at distance and across atlas mips."""
    rng=random.Random(917+sum(map(ord,zone))+(7 if side=='L' else 0))
    count=len(guide.data.vertices)//42
    roots=[guide.data.vertices[k*42+3].co.copy() for k in range(count)]
    center=sum(roots,Vector((0,0,0)))/count
    extent={'wrist':1.10,'forearm':1.68,'ankle':1.78,'calf':2.14}[zone]
    width={'wrist':.67,'forearm':.89,'ankle':1.13,'calf':1.36}[zone]
    pts,faces,uvs,slots=[],[],[],[]
    bone='bip01 '+side.lower()+' '+{'wrist':'hand','forearm':'forearm','calf':'calf','ankle':'foot'}[zone]
    mats=[tinted('guardhair','guard locks '+zone+side+str(i),t,.90) for i,t in enumerate(((1.58,1.41,1.30),(1.34,1.22,1.12),(1.12,1.01,.94)))]
    for k,root in enumerate(roots):
        idx=k*42
        tip=guide.data.vertices[idx+38].co.copy()
        forward=root-center
        forward.z=0
        forward.normalize()
        across=Vector((-forward.y,forward.x,0))
        middle=guide.data.vertices[idx+24].co.copy()
        start=root.lerp(middle,.20)
        # Longer underlocks emerge from the visible rim, and break up its bottom in irregular groups.
        for layer in range(2):
            factor=rng.uniform(.69,1.22)
            lean=rng.uniform(-1,1)*width
            end=tip+forward*extent*factor*.70+across*lean
            end.z-=extent*rng.uniform(.77,1.31)
            if layer:
                start=root.lerp(middle,.36)+across*width*.37
                end=start.lerp(end,.79)+across*width*.68+forward*(.54*extent)
            off=len(pts)
            variation=rng.uniform(.81,1.21)
            material_id=rng.choice((0,0,1,1,2))
            cell=rng.randrange(8)
            for j,(t,hw) in enumerate(((0,.63),(.23,1),(.53,.82),(.80,.39),(1,.025))):
                hub=start.lerp(end,t)+forward*(.53*extent*math.sin(math.pi*t)+.18)
                hub+=across*(.30*math.sin(t*math.pi)*lean)
                for i,q in enumerate((-1,-.44,0,.54,1)):
                    p=hub+across*(q*hw*width*variation)
                    p+=forward*((1-q*q)*hw*.48*width)
                    pts.append(p)
                    uvs.append(((cell%4+.008+.984*(q+1)/2)/4,1-(cell//4+.008+.984*t)/2))
                    if i and j:
                        a=off+j*5+i
                        quad=(a-6,a-1,a,a-5)
                        if (pts[a-1]-pts[a-6]).cross(pts[a]-pts[a-1]).dot(forward)<0:
                            quad=tuple(reversed(quad))
                        faces.append(quad)
                        slots.append(material_id)
    bind_geometry(side+' · saddler '+zone+' guard locks',pts,faces,mats,slots,uvs,guide.users_collection[0],bone)


if not sc.get('highland limb armour'):
    surfaces = (
        tinted('iron','blackened plate',(.67,.71,.75),.42,.71),
        tinted('iron','smoked toe and counter steel',(.59,.51,.47),.51,.60),
        tinted('edgeiron','burnished rolled bevel',(1,.88,.77),.40,.74),
        tinted('harness','oiled chestnut binding',(.90,.67,.51),.52),
        tinted('brass','hammered rivets',(1.13,.96,.78),.38,.67),
        tinted('underwool underwool','wolf undercoat',(1.02,.88,.76),.93),
        tinted('guardhair','tawny winter coat',(1.22,1.04,.89),.93),
    )
    collection = bpy.data.collections.new('Shoulders • Barbarian')
    sc.collection.children.link(collection)
    for side in 'LR':
        shoulder(side,collection,surfaces)
        remake_limb(side,surfaces)
        shoemaker(side,surfaces)
    sc['highland limb armour'] = True
    bpy.context.view_layer.update()
