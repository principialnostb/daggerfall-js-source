"""Contact with the worn iron set and the hide thong at the open collar."""
import math
from mathutils import Vector


def add_fitting_figure(cage_file):
    import bpy, json
    from pathlib import Path
    from mathutils import Matrix
    path=Path(cage_file).resolve()
    cage=json.loads(path.read_text(encoding='utf-8'))
    inverse=Matrix(cage['matrix']).inverted()
    collection=bpy.data.collections.new('Fitting figure')
    bpy.context.scene.collection.children.link(collection)
    collection.hide_select=True
    materials={}
    for s in cage['surfaces']:
        indices=s['indices']
        if not indices:
            continue
        pos=s['positions']
        mesh=bpy.data.meshes.new(s['name'])
        mesh.from_pydata([inverse @ Vector(pos[i:i+3]) for i in range(0,len(pos),3)],[],
                         [indices[i:i+3] for i in range(0,len(indices),3)])
        mesh.update()
        obj=bpy.data.objects.new(s['name'],mesh)
        collection.objects.link(obj)
        texture=s['png']
        if texture not in materials:
            mat=bpy.data.materials.new(Path(texture).stem if texture else 'Fitting figure - body')
            mat.use_nodes=True
            shader=mat.node_tree.nodes.get('Principled BSDF')
            shader.inputs['Roughness'].default_value=.82
            if texture:
                node=mat.node_tree.nodes.new('ShaderNodeTexImage')
                node.image=bpy.data.images.load(str(path.parent/texture),check_existing=True)
                node.image.pack()
                mat.node_tree.links.new(node.outputs['Color'],shader.inputs['Base Color'])
            else:
                shader.inputs['Base Color'].default_value=(.24,.24,.29,1)
            materials[texture]=mat
        mesh.materials.append(materials[texture])
        uvs=s['uvs']
        layer=mesh.uv_layers.new() if texture and uvs else None
        for poly in mesh.polygons:
            poly.use_smooth=True
            if layer:
                for li in poly.loop_indices:
                    v=mesh.loops[li].vertex_index*2
                    layer.data[li].uv=(uvs[v],1-uvs[v+1])
        normals=s['normals']
        if len(normals)==len(pos):
            transform=inverse.to_3x3()
            mesh.normals_split_custom_set_from_vertices([(transform @ Vector(normals[i:i+3])).normalized()
                                                        for i in range(0,len(normals),3)])

def torso_height(tree, x, y):
    hit = tree.ray_cast((x,y,128), (0,0,-1), 40)[0]
    return hit.z if hit is not None else None

def collar_drop(tree, x, y):
    # Use a broad contact patch. A single pauldron ridge must not dent the fur.
    scale = max(1, math.hypot(x/15.0,y/8.2))
    ax, ay = x/scale, y/scale
    heights = [torso_height(tree, ax+dx, ay+dy)
               for dx,dy in ((0,0),(1,0),(-1,0),(0,1),(0,-1))]
    hits = [h for h in heights if h is not None]
    if not hits:
        return 0
    return max(-4.1,min(1.6,sum(hits)/len(hits) + 1.45 - 117.25))

def seat_mantle(shapes, body, helmet):
    import bpy
    report = {}
    for shape in shapes:
        if shape['name'] not in ('Wolf_Upper_Drape','Wolf_Shoulder_Locks','Wolf_Nape_Locks'):
            continue
        mesh = bpy.data.objects[shape['name']].data
        root_gaps = [[],[]]
        penetrations = [0,0]
        for i, pos in enumerate(shape['positions']):
            p = Vector(pos)
            q,n,_,d = body.find_nearest(p)
            root = shape['name'].endswith('Locks') and i%35==2
            if root: root_gaps[0].append(d)
            if (p-q).dot(n)<-.2 and d<3: penetrations[0]+=1
            influence=max(0,min(1,(p.z-103)/11))
            # The clasp already sits at measured cuirass depth.
            if shape['kind'] != 'hide' or shape['uvs'][i][0] <= .81:
                p.z += collar_drop(body,p.x,p.y)*influence
            # Local relief at actual contact only, on both the iron and helmet.
            for tree,gap in ((body,.46),(helmet,.40),(body,.35)):
                for _ in range(3):
                    q,n,_,d=tree.find_nearest(p)
                    signed=(p-q).dot(n)
                    if signed>=gap or d>3: break
                    p+=n*(gap-signed)
            if shape['name']=='Wolf_Shoulder_Locks':
                radius=math.hypot(p.x,p.y)
                if radius<8.3:
                    p.x*=8.3/radius
                    p.y*=8.3/radius
            # Shared pauldron/body edges have competing normals. A small lift
            # clears the remaining contact at the top without squeezing the neck.
            for _ in range(8):
                q,n,_,d=body.find_nearest(p)
                if d>=3 or (p-q).dot(n)>=-.05:
                    break
                p.z+=.22
            q,n,_,d = body.find_nearest(p)
            if root: root_gaps[1].append(d)
            if (p-q).dot(n)<-.2 and d<3: penetrations[1]+=1
            shape['positions'][i]=list(p)
            mesh.vertices[i].co=p
        mesh.update()
        report[shape['name']] = dict(near_surface_penetrations=penetrations)
        if root_gaps[0]:
            report[shape['name']]['median_root_gap']=[round(sorted(g)[len(g)//2],3) for g in root_gaps]
    return report

def add_clasp(p, uv, triangles, weights, body):
    # The hide map reserves its last columns for rawhide and polished bone.
    def tube(path, radii, island, sides=8):
        start=len(p)
        for i,center in enumerate(path):
            tangent=(path[min(i+1,len(path)-1)]-path[max(0,i-1)]).normalized()
            across=tangent.cross(Vector((0,1,0))).normalized()
            normal=tangent.cross(across)
            for j in range(sides+1):
                angle=j/sides*2*math.pi
                point=center+radii[i]*(across*math.cos(angle)+normal*math.sin(angle))
                p.append(tuple(point)); uv.append((island+.055*j/sides,.04+.92*i/(len(path)-1))); weights.append(0)
                if i<len(path)-1 and j<sides:
                    a=start+i*(sides+1)+j
                    triangles.extend([(a,a+1,a+sides+1),(a+1,a+sides+2,a+sides+1)])
    def chest(x,z):
        hit=body.ray_cast((x,30,z),(0,-1,0),37)[0]
        return hit.y if hit is not None else 12
    def tie_point(x):
        z=108.7+3.35*(abs(x)/10.5)**1.7
        return Vector((x,chest(x,z)+1.35,z))
    path=[tie_point(-10.5+21*i/28) for i in range(29)]
    tube(path,[.34]*len(path),.835)
    for x,length in ((-3.8,3.7),(-.6,5.4),(3.2,4.2)):
        root=tie_point(x)
        path=[]
        for k in range(8):
            t=k/7
            dx=math.copysign(.63*t*t,x)
            z=root.z-length*t
            y=max(root.y+.2+.42*math.sin(math.pi*t),chest(x+dx,z)+.58)
            path.append(Vector((x+dx,y,z)))
        tube(path,[.28,.70,.75,.66,.53,.35,.17,.025],.929,10)
