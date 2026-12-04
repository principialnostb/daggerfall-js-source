"""Refit the Art revision breeches and trophy harness to the four-view Nord design.

Run in Blender on the packed Art revision scene before exportBarbarian.py.
The original leg weights and the individual fasteners' animation groups carry
through the fitting. The woven and embossed designs are packed into the scene.
"""
import math
import bpy
import numpy as np

TAU = 2 * math.pi


def points(ob):
    coordinates = np.empty(3 * len(ob.data.vertices), dtype='f')
    ob.data.vertices.foreach_get('co', coordinates)
    return coordinates.reshape(-1, 3)


def set_points(ob, coordinates):
    ob.data.vertices.foreach_set('co', np.ascontiguousarray(coordinates, dtype='f').ravel())
    ob.data.update()


def smooth(low, high, values):
    unit = np.clip((values - low) / (high - low), 0, 1)
    return unit * unit * (3 - 2 * unit)


def folded_breeches():
    ob = bpy.data.objects['Wool breeches • tailored legs and yoke']
    p = points(ob)
    x, y, z = p.T.copy()
    # The fitted model stands on an offset right foot. Size each fold around
    # its own calf, and end it above the fur mouth of the boot.
    right = x > 1.55
    sign = np.where(right, 1, -1)
    cx = np.where(right, np.interp(z, [31, 44, 55, 66], [9.25, 9.25, 8.25, 6.65]), -5.7)
    cy = np.where(right, np.interp(z, [31, 44, 55, 66], [6.5, 7.5, 6.15, 3.7]),
                         np.interp(z, [31, 44, 55, 66], [1.1, 2, 2.8, 1.7]))
    dx, dy = x - cx, y - cy
    radius = np.maximum(1., np.hypot(dx, dy))
    angle = np.arctan2(dx * sign, dy)
    envelope = smooth(31, 34.8, z) * (1 - smooth(47, 54, z))
    relief = np.zeros_like(z)
    # Relax the existing circumferential folds on each cutting panel before
    # pinching the knee into its asymmetrical drape.
    for hand in (-1,1):
        ids=np.flatnonzero((sign==hand)&(z>28)&(z<61))
        ang,high=angle[ids],z[ids]
        az=np.rint((ang+math.pi)*64/TAU).astype(int)%64
        iz=np.clip(np.rint((high-27)*2).astype(int),0,69)
        den=np.zeros((64,70)); num=np.zeros_like(den)
        np.add.at(den,(az,iz),1);np.add.at(num,(az,iz),radius[ids])
        kernel=np.exp(-.5*(np.arange(-16,17)/6.2)**2)
        def vertical(grid):
            weights=grid+.6*(np.roll(grid,1,axis=0)+np.roll(grid,-1,axis=0))
            return np.array([np.convolve(row,kernel,'same') for row in weights])
        smooth_radius=vertical(num)[az,iz]/np.maximum(.001,vertical(den)[az,iz])
        relief[ids]=.88*np.clip(smooth_radius-radius[ids],-1.74,1.65)
        if hand==1:
            folds=[(38.1,2.8,.98,1.02,.73),(42.6,-2.1,.53,.84,-.52),
                   (47.0,3.4,.51,1.13,1.37),(39.5,2.2,.52,1.24,-2.56)]
        else:
            folds=[(37.0,-2.0,.63,1.25,-.46),(41.0,3.8,1.09,1.18,.50),
                   (46.1,-2.6,.57,1.22,-.84),(39.2,-2.8,.70,1.08,2.39)]
        for level,slope,depth,width,center in folds:
            gap=np.angle(np.exp(1j*(ang-center)))
            along=high-level-slope*np.sin(gap)-.65*(1-np.cos(gap))
            local=np.exp(-(gap/1.2)**4)
            relief[ids]+=local*depth*(np.exp(-(along/width)**2)-.63*np.exp(-((along+.95*width)/(.74*width))**2))
    relief *= envelope
    p[:, 0] += relief * dx / radius
    p[:, 1] += relief * dy / radius
    set_points(ob, p)
    crease = .97 + .115 * relief + .055 * envelope * np.cos(2 * angle - .6)
    material = ob.data.materials[0].copy()
    material.name = 'Breeches | rubbed smoked buckskin'
    ob.data.materials[0] = material
    color_attribute(ob, np.c_[crease * 1.20, crease * 1.11, crease * 1.025], 'Nap wear')
    multiply_attribute(material, 'Nap wear')


def color_attribute(ob, rgb, name):
    field = ob.data.color_attributes.get(name) or ob.data.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
    field.data.foreach_set('color', np.asarray(np.c_[rgb, np.ones(len(rgb))], 'f').ravel())


def multiply_attribute(material, name):
    nt = material.node_tree
    base = nt.nodes.get('Principled BSDF').inputs['Base Color']
    color = base.links[0].from_socket
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = name
    mul = nt.nodes.new('ShaderNodeMixRGB')
    mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 1
    nt.links.new(color, mul.inputs[1])
    nt.links.new(attr.outputs[0], mul.inputs[2])
    nt.links.new(mul.outputs[0], base)


def weave_mask(size, cloth):
    """Alpha-height relief for a woven tablet band or concentric tooled knot."""
    yy, xx = np.mgrid[:size, :size].astype('f') / (size - 1)
    image = np.zeros_like(xx)

    def stroke(coords, width):
        # Only evaluate the part of the mask covered by this carved stroke.
        for a, b in zip(coords, coords[1:]):
            x0, y0 = a
            x1, y1 = b
            xlo, ylo = np.floor((np.minimum(a,b) - width * 2) * size).astype(int).clip(0,size)
            xhi, yhi = np.ceil((np.maximum(a,b) + width * 2) * size).astype(int).clip(0,size)
            if xlo == xhi or ylo == yhi: continue
            box = np.s_[ylo:yhi, xlo:xhi]
            x, y = xx[box], yy[box]
            dx, dy = x1-x0, y1-y0
            along = np.clip(((x-x0)*dx + (y-y0)*dy) / max(dx*dx+dy*dy, 1e-8), 0, 1)
            distance = np.hypot(x-x0-along*dx, y-y0-along*dy)
            image[box] = np.maximum(image[box], 1-smooth(width*.48, width, distance))
    if cloth:
        for base in (.115,.228):
            for edge in (base-.016, base+.019):
                stroke([(0,edge),(1,edge)],.003)
            for i in range(-1,7):
                x=i/5.
                stroke([(x,base+.01),(x+.051,base-.009),(x+.106,base+.010),
                        (x+.152,base-.010),(x+.20,base+.010)],.0045)
            for x in np.arange(.02,1,.10):
                stroke([(x,base+.023),(x+.024,base+.033)],.0025)
        for x in (.028,.968):
            stroke([(x, .05),(x, .94)],.003)
    else:
        for offset in (0,.014):
            for sign in (-1,1):
                def side(path):
                    return [(.50+sign*(x+offset),y) for x,y in path]
                stroke(side([(0,.25),(.174,.44),(.123,.50),(.069,.43),(.122,.366)]),.0036)
                stroke(side([(0,.73),(.174,.54),(.125,.486),(.067,.557),(.120,.620)]),.0036)
                stroke(side([(.012,.36),(.107,.47),(.012,.59),(.072,.66)]),.003)
        for height in (.23,.75):
            stroke([(.478,height),(.5,height+.02),(.523,height),(.5,height-.02),(.478,height)],.0035)
    rng = np.random.default_rng(7293 if cloth else 1129)
    return np.clip(image*(.71+.29*rng.random(image.shape)),0,1)


def patterned_panel(ob, cloth):
    material = ob.data.materials[0].copy()
    material.name = 'Tabard | tablet-woven ochre edging' if cloth else 'Back skirt | stamped deerskin'
    ob.data.materials[0] = material
    nt = material.node_tree
    shader = nt.nodes.get('Principled BSDF')
    base = shader.inputs['Base Color']
    source = base.links[0].from_socket
    relief = weave_mask(1024, cloth)
    height, width = relief.shape
    image = bpy.data.images.new(material.name + ' relief', width=width, height=height, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    channels = np.stack([relief,relief,relief,np.ones_like(relief)],axis=-1)
    image.pixels.foreach_set(np.ascontiguousarray(channels, dtype='f').ravel())
    image.pack()
    sample = nt.nodes.new('ShaderNodeTexImage')
    sample.image = image
    uv = nt.nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'Hide grain'
    nt.links.new(uv.outputs[0],sample.inputs[0])
    mix = nt.nodes.new('ShaderNodeMixRGB')
    nt.links.new(sample.outputs['Color'],mix.inputs[0])
    nt.links.new(source,mix.inputs[1])
    if cloth:
        mix.inputs[2].default_value = (.30,.143,.065,1)
    else:
        mix.blend_type = 'MULTIPLY'
        mix.inputs[2].default_value = (.47,.43,.38,1)
    nt.links.new(mix.outputs[0],base)
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = .39
    bump.inputs['Distance'].default_value = .072
    bump.invert = not cloth
    if shader.inputs['Normal'].is_linked:
        nt.links.new(shader.inputs['Normal'].links[0].from_socket,bump.inputs['Normal'])
    nt.links.new(sample.outputs['Color'],bump.inputs['Height'])
    nt.links.new(bump.outputs[0],shader.inputs['Normal'])


def tip_and_skirt():
    cloth = bpy.data.objects['Madder · hanging central cloth']
    p = points(cloth)
    grid = p.reshape(37,49,3)
    u = np.linspace(0,1,49)
    fall = np.linspace(1,0,37)[:,None]
    # An off-centre long point, a split, and a shorter, turned-under outer tip.
    grid[:,:,2] -= fall**2.1*np.interp(u,[0,.17,.30,.47,.55,.65,.74,.87,1],
                                          [-1,-.7,1,3.1,-1.5,-.4,1.3,-.2,-1.2])
    grid[:,:,0] += .72 * fall**1.5 * np.cos(2*math.pi*u)[None,:]
    grid[:,:,1] += .63 * fall * np.sin(2*math.pi*u[None,:]+2*fall)
    set_points(cloth, p)
    patterned_panel(cloth, True)
    patterned_panel(bpy.data.objects['Smoked leather · Rear overlap'], False)


def harness():
    group = bpy.data.collections['Waist · harness and trophies']
    # Roll the hip pouch towards the outside of the thigh. Rotate its flap,
    # edge, hanger and closure about the same point as the pouch.
    pivot = np.array([.1,2.35])
    angle = math.radians(11)
    rot = np.array([[math.cos(angle),-math.sin(angle)],[math.sin(angle),math.cos(angle)]])
    for ob in group.objects:
        if ob.hide_render or ob.type != 'MESH':continue
        p = points(ob)
        name = ob.name
        if name.startswith('Belt pouch ·'):
            p[:,:2] = (p[:,:2]-pivot)@rot.T+pivot
        elif name.startswith('Trophy · horned cranium'):
            p[:,0] = -3.50 + (p[:,0]+3.50)*.85
            p[:,1] = 15.20 + (p[:,1]-15.20)*.91
            p[:,2] = 75.5 + (p[:,2]-75.5)*.92
        elif name.startswith('Trophy · keratin horn'):
            inside = -3.50
            root = inside + (2.58 if p[:,0].mean()>inside else -2.58)
            depth = np.clip(np.abs(p[:,0]-root)/3.35,0,1)
            p[:,0] = inside + (p[:,0]-inside)*.85
            p[:,2] += .67 * depth**1.4
        elif name.startswith('Rear trophy · antler tine'):
            p[:,2] -= .95 * smooth(0,1,(78-p[:,2])/6)
        elif name.startswith('Harness · upper saddle tab'):
            broad = smooth(0,1,(p[:,2]-min(p[:,2]))/max(np.ptp(p[:,2]),.01))
            p[:,2] += 1.3 * broad
            p[:,:2] = pivot + (p[:,:2]-pivot)*(1+.033*broad[:,None])
        elif name.startswith('Harness · saddle pin'):
            p[:,2] += .75
            p[:,:2] = pivot + (p[:,:2]-pivot)*1.034
        elif name.startswith('Harness · peened rivet'):
            p[:,2] += .4
            p[:,:2] = pivot + (p[:,:2]-pivot)*1.027
        else:continue
        set_points(ob,p)

    # The ten separately cut saddle tabs project above the old girdle. A
    # continuous rolled leather backing supports their rear faces between pins.
    girdle = bpy.data.objects['Girdle · main bridle leather']
    lining = girdle.copy()
    lining.data = girdle.data.copy()
    lining.name = 'Girdle · padded upper welt'
    group.objects.link(lining)
    grid = points(lining).reshape(13,144,3)
    edge = grid[-1].copy()
    root = grid[8].copy()
    for j,row in enumerate(grid):
        v = j / (len(grid)-1)
        row[:] = root * (1-v) + edge * v
        row[:,:2] = pivot + (row[:,:2]-pivot) * (.990 + .031*np.sin(.80*math.pi*v))
        row[:,2] += 1.29 * v
    set_points(lining,grid.reshape(-1,3))


if not bpy.context.scene.get('Nord four-view waist'):
    folded_breeches()
    tip_and_skirt()
    harness()
    bpy.context.scene['Nord four-view waist'] = True
    bpy.context.view_layer.update()

def wash(material, scale, dark, light, axis=(1, 1, 1)):
    """Mottle the tanned surface in its rest space, so it travels with the skin."""
    nt = material.node_tree
    bs = nt.nodes.get('Principled BSDF')
    color = bs.inputs['Base Color']
    previous = color.links[0].from_socket
    coords = nt.nodes.new('ShaderNodeTexCoord')
    stretch = nt.nodes.new('ShaderNodeVectorMath')
    stretch.operation = 'MULTIPLY'
    stretch.inputs[1].default_value = axis
    nt.links.new(coords.outputs['Object'], stretch.inputs[0])
    grain = nt.nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = scale
    grain.inputs['Detail'].default_value = 3.5
    grain.inputs['Roughness'].default_value = .69
    nt.links.new(stretch.outputs[0], grain.inputs['Vector'])
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    for stop, loc, rgb in zip(ramp.color_ramp.elements, (.28,.72), (dark,light)):
        stop.position = loc
        stop.color = (*rgb,1.)
    nt.links.new(grain.outputs['Fac'],ramp.inputs[0])
    mul = nt.nodes.new('ShaderNodeMixRGB')
    mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 1.
    nt.links.new(previous,mul.inputs[1])
    nt.links.new(ramp.outputs[0],mul.inputs[2])
    nt.links.new(mul.outputs[0],color)


def seam_atlas(skull):
    # The face uses a forward projection for the cranial sutures. The same
    # mask reaches the rear skull table; the two nasal foramina stay open.
    p = points(skull)
    cx = -3.5
    x0,x1,z0,z1 = -4.2,4.2,62.1,76.3
    width,height = 512,864
    zz,xx = np.meshgrid(np.linspace(z0,z1,height),np.linspace(x0,x1,width),indexing='ij')
    ax = abs(xx)
    line = .065*np.sin(8*zz)+.045*np.sin(15*zz+.8)+.020*np.sin(26*zz)
    center = np.exp(-((xx-line)/.078)**2) * smooth(70.9,72.5,zz)
    transverse = 73.51 + .34*ax - .31*ax**1.48 + .08*np.sin(11*xx+.7) + .042*np.sin(21*xx)
    crown = np.exp(-((zz-transverse)/.087)**2) * smooth(.05,.56,ax) * (1-smooth(2.20,3.08,ax))
    # Two long sutures follow the maxillae down past the bridge to the split muzzle.
    maxilla = .57 + .156*(zz-67.1) + .07*np.sin(2.1*zz)
    join = np.exp(-((ax-maxilla)/.090)**2) * smooth(64.8,66.95,zz)*(1-smooth(70.2,71.9,zz))
    rim = np.exp(-((ax-2.28)/.8)**2-((zz-72.12-.17*ax)/.41)**2)
    bridge = np.exp(-((ax-.34)/.18)**2-((zz-69.3)/2.9)**2)
    c = np.maximum.reduce([.72*center,.66*crown,.56*join])
    shade = 1-.82*c-.15*rim+.13*bridge
    aged = np.exp(-((zz-64.1)/1.9)**2)*.30 + np.exp(-((zz-71.3)/1.06)**2-((ax-2.4)/.83)**2)*.19
    rng = np.random.default_rng(1434)
    shade *= 1.+.025*np.sin(7*xx+zz)*np.sin(5*zz-2*xx) + rng.normal(0,.035,xx.shape)
    # Minute surface pores are concentrated around the nasal plate.
    for i in range(118):
        a = rng.uniform(-2.70,2.70); b = rng.uniform(64.9,75.6)
        radius = rng.uniform(.021,.060)
        ix = int((a-x0)/(x1-x0)*width); iz=int((b-z0)/(z1-z0)*height)
        box = np.s_[max(0,iz-10):iz+11, max(0,ix-10):ix+11]
        shade[box] -= .26*np.exp(-((xx[box]-a)/radius)**2-((zz[box]-b)/(radius*1.48))**2)
    rgb = np.stack([shade*(1-.48*aged),shade*(1-.77*aged),shade*(1-1.01*aged)],axis=-1)
    image = bpy.data.images.new('Trophy | weathered frontal and nasal sutures',width=width,height=height,alpha=False)
    image.colorspace_settings.name='Non-Color'
    image.pixels.foreach_set(np.ascontiguousarray(np.dstack([rgb,np.ones(xx.shape)]),dtype='f').ravel())
    image.pack()
    ids=np.array([l.vertex_index for l in skull.data.loops])
    coords=np.c_[(p[:,0]-cx-x0)/(x1-x0),(p[:,2]-z0)/(z1-z0)]
    uv=skull.data.uv_layers.new(name='Bone table')
    uv.data.foreach_set('uv',np.ascontiguousarray(coords[ids],dtype='f').ravel())
    m=skull.data.materials[0].copy()
    m.name='Trophy | aged ox bone'
    skull.data.materials[0]=m
    nt=m.node_tree
    base=nt.nodes.get('Principled BSDF').inputs['Base Color']
    old=base.links[0].from_socket
    texture=nt.nodes.new('ShaderNodeTexImage')
    texture.image=image
    uvnode=nt.nodes.new('ShaderNodeUVMap');uvnode.uv_map=uv.name
    nt.links.new(uvnode.outputs[0],texture.inputs[0])
    mix=nt.nodes.new('ShaderNodeMixRGB');mix.blend_type='MULTIPLY';mix.inputs[0].default_value=1
    nt.links.new(old,mix.inputs[1]);nt.links.new(texture.outputs['Color'],mix.inputs[2]);nt.links.new(mix.outputs[0],base)
    x,y,z=p.T.copy(); x-=cx
    front=smooth(16.9,19.1,y)
    orbital=np.exp(-((abs(x)-2.22)/.76)**2-((z-71.70)/.88)**2)
    socket=orbital*(1-smooth(16.4,18.76,y))
    nasal=np.exp(-((x-.02)/.31)**2-((z-69.82)/3.24)**2)
    p[:,1]+=front*(.38*nasal+.20*np.exp(-((abs(x)-2.0)/1.1)**2-((z-72.94)/.39)**2)-.27*orbital)
    set_points(skull,p)
    rgb=1.-socket[:,None]*np.array([.70,.78,.83])
    color_attribute(skull,rgb,'Orbital patina')
    multiply_attribute(m,'Orbital patina')


def finish_tusks():
    for ob in list(bpy.data.collections['Waist · harness and trophies'].objects):
        if not ob.name.startswith(('Trophy · lashed canine','Rear trophy · antler tine')):continue
        p=points(ob)
        x,y,z=p.T
        tip=(z.max()-z)/max(np.ptp(z),.01)
        crescent=np.cos(1.50*y+.82*x-.28*z)*.076+.035*np.sin(4.9*y+2.1*x-.94*z)
        root=(1-smooth(.03,.48,tip))*.58
        ot=1.-.19*smooth(.86,1,tip)+crescent
        tint=np.c_[ot*(1-.48*root),ot*(1-.86*root),ot*(1-1.22*root)]
        color_attribute(ob,tint,'Dentine')
        mat=ob.data.materials[0].copy()
        mat.name='Trophy | banded dentine'
        ob.data.materials[0]=mat
        multiply_attribute(mat,'Dentine')
        wash(mat,2.5,(.73,.64,.52),(1,1,1),(1.8,1.8,.32))


def smooth_tube(name, paths, radius, material, host):
    verts=[]; faces=[]; sides=7
    for path in paths:
        coords=np.asarray(path)
        if len(coords)<2:continue
        t=np.gradient(coords,axis=0)
        t/=np.maximum(.00001,np.linalg.norm(t,axis=1)[:,None])
        # The runs lie on the outer face of each flap.
        n=np.cross(t, np.tile([1.,0,0],(len(t),1)))
        n/=np.maximum(.00001,np.linalg.norm(n,axis=1)[:,None])
        b=np.cross(t,n);off=len(verts)
        for j,pt in enumerate(coords):
            for a in np.arange(sides)*TAU/sides:
                verts.append(pt+radius*(np.cos(a)*n[j]+np.sin(a)*b[j]))
            if j:
                for i in range(sides):
                    k=off+(j-1)*sides
                    faces.append([k+i,k+(i+1)%sides,k+sides+(i+1)%sides,k+sides+i])
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces);mesh.update()
    ob=bpy.data.objects.new(name,mesh)
    host.users_collection[0].objects.link(ob)
    mesh.materials.append(material)
    for f in mesh.polygons:f.use_smooth=True
    group=ob.vertex_groups.new(name=host.vertex_groups[0].name)
    group.add(list(range(len(verts))),1,'REPLACE')
    ob.modifiers.new('Travel with pouch flap','ARMATURE').object=host.modifiers[0].object


def saddler_pouches():
    brass=bpy.data.materials['Bronze · rubbed high points']
    hide=bpy.data.materials['Sliced and burnished leather']
    thread=bpy.data.materials['Waxed flax']
    for prefix in ('Belt pouch','Belt purse'):
        flap=bpy.data.objects[prefix+' · overlapping flap']
        previous=bpy.data.objects[prefix+' · buckle loop']
        previous.hide_render=True
        previous.hide_viewport=True
        grid=points(flap).reshape(11,25,3)
        across=grid[2,-1]-grid[2,0];across[2]=0;across/=np.linalg.norm(across)
        out=np.cross(across,[0.,0.,1.])
        if np.dot(out[:2],grid[-1,12,:2]-[.1,2.35])<0:out=-out
        up=np.array([0.,0.,1.])
        # Pick up the actual cut edge of the flap, allowing the rolled welt
        # to turn around both gussets without separating in an oblique view.
        border=np.vstack([grid[3:,0],grid[-1,1:],grid[-2:2:-1,-1]])
        smooth_tube(prefix+' · saddler rolled welt',[border+out*.13],.145,hide,flap)
        inset=np.vstack([grid[4:10,1],grid[9,2:24],grid[8:3:-1,-2]])+out*.185
        stitch=[]
        for k in range(0,len(inset)-1,2):
            a,b=inset[k:k+2];stitch.append([a,a*.52+b*.48+out*.035,b])
        smooth_tube(prefix+' · saddler waxed saddle stitch',stitch,.070,thread,flap)
        # Raise a squared brass frame and its tongue clear of the leather flap.
        anchor=grid[-1,12]+out*.37+up*.17
        frame=[(-.65,.63),(.64,.63),(.75,.50),(.75,-.58),(.62,-.73),
               (-.62,-.73),(-.75,-.56),(-.75,.50),(-.65,.63)]
        frame=np.array([anchor+across*a+up*h for a,h in frame])
        smooth_tube(prefix+' · saddler brass clasp',[frame,[anchor+up*.57+out*.075,
                       anchor-up*.35+out*.12,anchor-up*.68+out*.06]],.137,brass,flap)
        # Domed lid and a small opening crease keep the pouch from reading as a box.
        for j in range(11):
            t=j/10
            for i in range(25):
                u=2*i/24-1
                grid[j,i]+=out*(np.sin(np.pi*t)*(.29*(1-u*u)+.13*np.cos(8*u+2*t)))
        set_points(flap,grid.reshape(-1,3))


def suede():
    ob=bpy.data.objects['Wool breeches • tailored legs and yoke']
    p=points(ob);x,y,z=p.T
    sign=np.where(x>1.55,1,-1)
    cx=np.where(sign>0,np.interp(z,[31,44,55,66],[9.25,9.25,8.25,6.65]),-5.7)
    cy=np.where(sign>0,np.interp(z,[31,44,55],[6.5,7.5,6.15]),np.interp(z,[31,44,55],[1.1,2.,2.8]))
    a=np.arctan2(sign*(x-cx),y-cy)
    wear=.28+.61*np.exp(-((z-43)/7.7)**2)*(.36+.64*np.cos(a/2)**2)
    stripe=.045*np.sin(5*a+.19*z)+.041*np.sin(4.2*a-.31*z)
    # The knees polish lighter than the rear seat. Broad old grease marks sit
    # below both knees; contrast in the suede survives mip filtering.
    lift=1.23+.43*wear+stripe-.20*np.exp(-((z-34)/2.3)**2)*np.maximum(0,np.cos(a))
    # The smoked front panels receive less abrasion than the seat and the
    # outside seam. Per-channel dyes retain the warm undertone in the nap.
    front=smooth(-.62,.63,np.cos(a))
    rub=.94+.10*np.sin(.5*sign+.72*a)
    pigment=(1-front[:,None])*[1.69,2.02,2.27]+front[:,None]*rub[:,None]*[.35,.32,.34]
    rgb=lift[:,None]*pigment
    color_attribute(ob,rgb,'Brushed suede')
    mat=ob.data.materials[0]
    multiply_attribute(mat,'Brushed suede')
    wash(mat,.37,(.47,.43,.40),(1.38,1.32,1.25),(1.05,1.04,.75))
    wash(mat,3.9,(.72,.66,.61),(1.29,1.26,1.23),(1.15,1.35,.53))
    # Dark welt, one raised fold on the outer seam, and a row of fat stitches.
    me=ob.data
    coords=np.array([q.uv[:] for q in me.uv_layers['Outseam'].data])
    ids=np.array([l.vertex_index for l in me.loops])
    seam=np.zeros(len(p));seam[ids]=coords[:,0]
    delta=.30*np.exp(-((seam+.22)/.32)**2)-.15*np.exp(-((seam-.22)/.29)**2)
    ray=np.c_[x-cx,y-cy];ray/=np.maximum(.1,np.linalg.norm(ray,axis=1)[:,None])
    p[:,:2]+=ray*(delta*smooth(30,35,z)*(1-smooth(65,73,z)))[:,None]
    set_points(ob,p)
    nt=mat.node_tree;bs=nt.nodes.get('Principled BSDF')
    base=bs.inputs['Base Color'];prior=base.links[0].from_socket
    uv=nt.nodes.new('ShaderNodeUVMap');uv.uv_map='Outseam'
    xyz=nt.nodes.new('ShaderNodeSeparateXYZ');nt.links.new(uv.outputs[0],xyz.inputs[0])
    def op(name,a,b=0):
        node=nt.nodes.new('ShaderNodeMath');node.operation=name
        for n,value in enumerate([a,b]):
            if isinstance(value,(int,float)):node.inputs[n].default_value=value
            else:nt.links.new(value,node.inputs[n])
        return node.outputs[0]
    sx,sz=xyz.outputs[0],xyz.outputs[1]
    line=op('LESS_THAN',op('ABSOLUTE',sx),.19)
    phase=op('PINGPONG',op('ADD',sz,op('MULTIPLY',sx,.72)),.55)
    for shift in (-.40,.40):
        foot=op('LESS_THAN',op('ABSOLUTE',op('SUBTRACT',sx,shift)),.104)
        stitch=op('MULTIPLY',foot,op('LESS_THAN',phase,.32))
        for mask,color in [(line,(.045,.020,.011,1)),(stitch,(.215,.112,.056,1))]:
            mix=nt.nodes.new('ShaderNodeMixRGB')
            nt.links.new(mask,mix.inputs[0]);nt.links.new(prior,mix.inputs[1]);mix.inputs[2].default_value=color
            prior=mix.outputs[0]
    nt.links.new(prior,base)


if not bpy.context.scene.get('Nord four-view tooling'):
    seam_atlas(bpy.data.objects['Trophy · horned cranium'])
    finish_tusks()
    saddler_pouches()
    suede()
    bpy.context.scene['Nord four-view tooling']=True
    bpy.context.view_layer.update()

def finishing_hardware():
    import bmesh

    group=bpy.data.collections['Waist · harness and trophies']
    rig=bpy.data.objects['Pose · male fitting']
    old=bpy.data.objects['Buckle · forged rectangular frame']
    ref=points(old);x,y,z=ref.T
    cx,cz=(x.max()+x.min())*.5,(z.max()+z.min())*.5
    basis=np.c_[np.ones(len(x)),x-cx,z-cz,(x-cx)**2]
    coeff=np.linalg.lstsq(basis,y,rcond=None)[0]
    def front(x,z,depth):
        return np.array([cx+x,coeff@[1,x,z,x*x]+depth,cz+z])

    for ob in list(group.objects):
        if ob.name.startswith('Buckle ·'):
            ob.hide_render=True;ob.hide_viewport=True
        if ob.name.startswith('Trophy · lashed canine'):
            p=points(ob);t=np.clip((p[:,2].max()-p[:,2])/max(.01,np.ptp(p[:,2])),0,1)
            i=int(ob.name[-1])-1
            # Leave the thick root within its ferrule and pull the distal
            # sweep away from the other teeth to retain visible gaps.
            p[:,2]-=[.92,1.15,1.33][i]*t
            p[:,0]+=[1.77,1.67,1.08][i]*t**1.65
            p[:,1]+=.35*np.sin(math.pi*t)
            set_points(ob,p)

    def grained(name,lo,hi,scale,metal,rough):
        m=bpy.data.materials.new(name);m.use_nodes=True
        nt=m.node_tree;shader=nt.nodes.get('Principled BSDF')
        shader.inputs['Metallic'].default_value=metal
        shader.inputs['Roughness'].default_value=rough
        coord=nt.nodes.new('ShaderNodeTexCoord')
        grain=nt.nodes.new('ShaderNodeTexNoise')
        grain.inputs['Scale'].default_value=scale;grain.inputs['Detail'].default_value=3
        nt.links.new(coord.outputs['Object'],grain.inputs['Vector'])
        ramp=nt.nodes.new('ShaderNodeValToRGB')
        for stop,loc,col in zip(ramp.color_ramp.elements,(.25,.75),(lo,hi)):
            stop.position=loc;stop.color=(*col,1)
        nt.links.new(grain.outputs[0],ramp.inputs[0]);nt.links.new(ramp.outputs[0],shader.inputs['Base Color'])
        return m

    alloy=grained('Buckle | brushed pale bronze',(.24,.139,.068),(.47,.32,.166),3,.60,.38)
    leather=grained('Buckle | chestnut pierced strap',(.042,.020,.010),(.128,.065,.032),4.,0.,.77)
    hole=grained('Buckle | punched edge shadow',(.009,.005,.002),(.026,.012,.006),3.,0.,.84)

    def mesh(name,vs,fs,materials,mi=None):
        me=bpy.data.meshes.new(name);me.from_pydata(vs,[],fs);me.update()
        for material in materials:me.materials.append(material)
        for face in me.polygons:
            face.use_smooth=True
            if mi is not None:face.material_index=mi[face.index]
        bm=bmesh.new();bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(me);bm.free()
        ob=bpy.data.objects.new(name,me);group.objects.link(ob)
        vg=ob.vertex_groups.new(name='bip01 pelvis');vg.add(list(range(len(vs))),1,'REPLACE')
        ob.modifiers.new('Belt attachment','ARMATURE').object=rig
        return ob

    def rounded_loop(w,h,r):
        loop=[]
        for sign_x,sign_z,theta in [(1,1,0),(-1,1,math.pi/2),(-1,-1,math.pi),(1,-1,1.5*math.pi)]:
            for a in np.linspace(theta,theta+math.pi/2,10):
                loop.append([sign_x*(w/2-r)+r*math.cos(a),sign_z*(h/2-r)+r*math.sin(a)])
        return np.array(loop)

    # Rolled, rounded section catches a continuous highlight over all four
    # radii. The two pins face one another across the pierced leather return.
    loop=rounded_loop(7.08,4.65,.66)
    normals=np.roll(loop,-1,axis=0)-np.roll(loop,1,axis=0)
    normals=normals[:,[1,0]]*[1,-1]
    normals/=np.linalg.norm(normals,axis=1)[:,None]
    vs=[];fs=[];rings=10
    for j,(xz,n) in enumerate(zip(loop,normals)):
        for i in range(rings):
            angle=TAU*i/rings
            a,b=xz+n*.34*np.cos(angle)
            vs.append(front(a,b,.44+.27*np.sin(angle)))
            off=j*rings;i1=(i+1)%rings;nxt=((j+1)%len(loop))*rings
            fs.append([off+i,off+i1,nxt+i1,nxt+i])
    mesh('Harness · saddler rolled double buckle',vs,fs,[alloy])
    for s in (-1,1):
        vs=[];fs=[]
        for j,(u,rad,dep) in enumerate([(3.68,.22,.47),(3.47,.27,.74),(3.16,.218,.78),
                                         (2.73,.19,.71),(2.14,.157,.66),(1.87,.104,.62),(1.81,.042,.60)]):
            for i in range(12):
                a=TAU*i/12
                vs.append(front(s*u,.04+rad*np.sin(a),dep+rad*np.cos(a)))
                if j:
                    k=12*(j-1);i1=(i+1)%12
                    fs.append([k+i,k+i1,k+12+i1,k+12+i])
        fs.append(list(range(len(vs)-12,len(vs))))
        mesh('Harness · saddler bronze inward tongue '+str(s),vs,fs,[alloy])
    # Fan a face round each adjustment hole. Its sloped wall exposes the dark
    # cut interior and remains visible after the atlas is mipmapped.
    vs=[];fs=[];mats=[]
    for side in (-1,1):
        center=side*.53
        low,high=(-5.45,0) if side<0 else (0,5.45)
        angles=sorted(set([TAU*i/32 for i in range(32)]+[
            math.atan2(h,edge-center)%TAU for edge in (low,high) for h in (-1.52,1.52)]))
        segments=len(angles)
        rings=[]
        for radius,dep in [(0.13,.00),(.20,.20),(.27,.30),(None,.22)]:
            for a in angles:
                ux,uz=math.cos(a),math.sin(a)
                r=radius
                if r is None:
                    tx=(high-center)/ux if ux>1e-6 else (low-center)/ux if ux< -1e-6 else 1e5
                    tz=1.52/max(abs(uz),1.e-6);r=min(tx,tz)
                vs.append(front(center+r*ux,r*uz,dep))
            rings.append(len(vs)-segments)
        for j in range(3):
            for i in range(segments):
                ni=(i+1)%segments;lo,hi=rings[j:j+2]
                fs.append([lo+i,lo+ni,hi+ni,hi+i]);mats.append(1 if j==0 else 0)
        fs.append(list(range(rings[0],rings[0]+segments)));mats.append(1)
    mesh('Harness · saddler double punched bridle leather',vs,fs,[leather,hole],mats)


if not bpy.context.scene.get('Nord reference buckle'):
    finishing_hardware()
    bpy.context.scene['Nord reference buckle']=True
    bpy.context.view_layer.update()
