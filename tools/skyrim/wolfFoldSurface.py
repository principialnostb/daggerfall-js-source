"""Broad folds of the dorsal wolf hide, traced in the concept's rear elevation."""
from math import ceil, cos, exp, pi, sin, tanh
from typing import NamedTuple

from wolfMantlePattern import RUFF


class Fold(NamedTuple):
    tier: int
    root: tuple        # three points across the hidden root
    edge: tuple        # the irregular free border, left to right
    ridge: float       # crest across the surface, in [0, 1]
    lip: float         # depth of its turned end in bind space
    bow: float         # lateral sweep before the free end
    swatch: int


# Give each major fall its own broad root and free border. In particular the
# long right shoulder blade passes across the middle, while the lower left
# sweep emerges from under it. Their skins can overlap in both X and Z.
BACK_FOLDS = (
    Fold(0,((196,418),(281,394),(341,397)),
         ((196,515),(221,552),(245,565),(269,599),(285,569),(305,584),
          (326,538),(338,546),(356,499),(372,527),(383,493)), .64,2.6,8,1),
    Fold(0,((100,384),(165,406),(245,435)),
         ((93,520),(118,515),(131,599),(149,570),(161,620),
          (182,581),(199,610),(216,551),(241,551),(261,497)), .44,3.0,-10,2),
    Fold(0,((108,419),(184,422),(298,423)),
         ((122,538),(144,583),(162,574),(183,627),(199,611),
          (209,663),(221,651),(228,744),(243,659),(254,677),
          (270,607),(286,611),(303,540)), .54,4.1,8,4),
    Fold(1,((263,254),(324,271),(380,263)),
         ((263,396),(290,434),(315,455),(337,507),(350,479),
          (369,527),(381,472),(407,511),(410,477)), .64,3.8,9,1),
    Fold(1,((88,264),(157,289),(260,267)),
         ((35,509),(57,474),(71,486),(87,527),(105,495),(116,509),
          (132,469),(145,479),(165,444),(181,452),(208,415)), .29,5.1,-18,4),
    Fold(1,((120,287),(214,294),(318,304)),
         ((129,422),(151,447),(171,486),(188,464),(205,515),(223,503),
          (243,550),(256,531),(277,590),(292,545),(302,557),
          (314,516),(328,529),(344,476),(357,485),(369,438)), .64,5.4,10,4),
    Fold(2,((273,89),(330,103),(385,119)),
         ((273,251),(300,284),(323,310),(344,295),(365,327),
          (378,305),(396,327),(399,292)), .65,4.1,10,2),
    Fold(2,((60,102),(125,110),(220,137)),
         ((44,305),(64,278),(78,315),(89,297),(98,332),
          (122,302),(135,306),(151,275),(177,282),(205,239)), .30,5.1,-15,4),
    Fold(2,((100,101),(176,122),(268,116)),
         ((75,255),(108,274),(138,296),(157,328),(171,318),(181,376),
          (199,346),(208,354),(222,326),(234,337),(249,290),(270,268)), .54,5.8,-9,4),
    Fold(2,((164,109),(251,122),(350,115)),
         ((177,286),(205,301),(228,327),(241,320),(254,385),(269,369),
          (284,404),(307,459),(323,399),(336,416),(345,355),
          (360,365),(373,313),(389,307)), .64,7.1,14,4),
)


def interpolate(curve, x):
    for (left,a),(right,b) in zip(curve,curve[1:]):
        if x<=right:
            return a+(b-a)*max(0,(x-left)/(right-left))
    return curve[-1][1]


def guide(fold, u, t):
    root_x=fold.root[0][0]+(fold.root[-1][0]-fold.root[0][0])*u
    end_x=fold.edge[0][0]+(fold.edge[-1][0]-fold.edge[0][0])*u
    root_y=interpolate(fold.root,root_x)
    end_y=interpolate(fold.edge,end_x)
    # A little fan across the crest keeps the fur grain of adjoining faces
    # moving in one direction even when their ends cross in projection.
    bend=sin(pi*t)*(fold.bow-14*(u-fold.ridge))
    x=root_x+(end_x-root_x)*t+bend
    y=root_y+(end_y-root_y)*t
    return x,y,root_y,end_y


def fold_surface(fold, u, t):
    x,y,_,_=guide(fold,u,t)
    x=(x-226)*.139
    z=119.4-.155*(y-22)
    crest=max(0,1-abs(u-fold.ridge)/max(fold.ridge if u<fold.ridge else 1-fold.ridge,.01))
    # The crown runs obliquely across the fall, and the lip rolls under on
    # its outer face. The next layer is visible in the shadow of that edge.
    rounded=sin(.5*pi*crest)
    along=t*t*(3-2*t)
    relief=.45+fold.lip*(.17+.83*along)*(.45+.55*rounded)
    relief+=1.45*rounded*sin(pi*t)
    return x,z,relief


def visible_part(fold,u,t):
    x,y,root,end=guide(fold,u,t)
    if fold.tier==2:
        cover=interpolate(RUFF.hem,x)
    else:
        cover=max((interpolate(other.edge,x) for other in BACK_FOLDS
                   if other.tier==fold.tier+1 and other.edge[0][0]<=x<=other.edge[-1][0]),
                  default=root)
    cover=min(root+.72*(end-root),max(root,cover))
    return min(1,max(0,(y-cover)/max(1,end-cover)))


def append_back_folds(p, uv, tris, motion, colors, back_surface, posterior_clearance,
                      tile_uv, strip_faces, coat_tint):
    tiers=[]
    for index,fold in enumerate(BACK_FOLDS):
        first=len(p)
        # Only the outermost folds turn around the sides of the garment.
        side=(1,-1,0,1,-1,0,1,-1,0,0)[index]
        span=fold.edge[-1][0]-fold.edge[0][0]
        columns=max(3,ceil(span/48))

        def surface(across,t):
            x,z,relief=fold_surface(fold,across,t)
            y=back_surface(x,z)-relief
            if fold.tier==0:
                # Turn the free central tongue obliquely towards the calf.
                # Its width is still visible edge-on, down to the last tufts.
                bend=max(0,min(1,(51-z)/22))
                section=3.0*tanh((x-.45)/3.7) if index==2 else 0
                lower=-1.3-.27*z+.9*(x/17)**2+section
                y+=(lower-y)*bend
            return x,y,z

        def patch(left,right,top,bottom,guard,column,row):
            start=len(p)
            seed=2.399*column+1.77*row+.69*index
            for i in range(7):
                v=i/6
                t=top+(bottom-top)*v
                for j in range(5):
                    u=j/4
                    across=left+(right-left)*u
                    if guard:
                        across+=(.022*sin(seed)+.030*(fold.ridge-across))*(v-.4)
                    across=min(1,max(0,across))
                    x,y,z=surface(across,t)
                    lit=visible_part(fold,across,t)
                    if guard:
                        y-=.38+.60*sin(pi*v)+.34*(1-(2*u-1)**2)+.28*v
                        middle=.5*(left+right)
                        tone=round(3*visible_part(fold,middle,.26*top+.74*bottom)**.72)
                        tex=tile_uv(6+(column+row+index)%2,tone,u,v)
                    else:
                        # Continuous UVs on the foundation. The divisions
                        # exist for the spring solver and add no alpha seams.
                        ua=.18 if side<0 else .035
                        ub=.82 if side>0 else .965
                        tex=tile_uv(fold.swatch,index%3,ua+(ub-ua)*across,.18+.80*t)
                    p.append((x,posterior_clearance(x,z,y),z))
                    uv.append(tex)
                    colors.append(coat_tint(lit))
                    motion.append(min(1,max(0,(100-z)/65)))
            strip_faces(tris,start)

        for col in range(columns):
            patch(col/columns,(col+1)/columns,0,1,False,col,0)
        # Short, broad shingled guard groups describe the same underside
        # and face. The strongest point of the composition stays the rim
        # of the entire fold, independent of the number of guard strands.
        rows=3
        for row in range(rows):
            for col in range(columns):
                phase=2.399*col+1.49*row+.81*index
                center=(col+.5+.12*sin(phase))/columns
                half=.76/columns
                top=max(.01,(row-.48+.08*sin(phase))/rows)
                bottom=min(.99,(row+1+.12*cos(phase))/rows)
                patch(center-half,center+half,top,bottom,True,col,row)

        if side:
            # Continue the edge of the actual dorsal fold around the flank.
            # The U coordinates meet at the seam. The fur can be viewed in
            # profile without exposing a separate bank of intersecting cards.
            start=len(p)
            seam=0 if side<0 else 1
            seam_uv=.18 if side<0 else .82
            for row in range(7):
                t=row/6
                x,y,z=surface(seam,t)
                edge_y=posterior_clearance(x,z,y)
                lit=visible_part(fold,seam,t)
                for col in range(5):
                    turn=col/4
                    # Main shoulder-blade roots are seated behind the moving
                    # upper arm. Allow more depth below the pauldron.
                    depth=(2.1+2.4*sin(pi*t))*(1-.48*max(0,min(1,(z-88)/14)))
                    px=x+side*(.30*sin(pi*turn)-2.5*turn**1.55)
                    py=edge_y+depth*turn
                    pz=z+(1.0+.9*t)*turn-.65*sin(pi*turn)
                    wrist_limit=-2.6-2.6*exp(-((pz-95)/9)**2)
                    p.append((px,posterior_clearance(px,pz,min(wrist_limit,py)),pz))
                    uv.append(tile_uv(fold.swatch,index%3,seam_uv+side*.165*turn,.18+.80*t))
                    colors.append(coat_tint(lit))
                    motion.append(min(1,max(0,(100-pz)/65)))
            strip_faces(tris,start)

        if index==2:
            # The lining follows the same ragged lower border. A shallow
            # convex section meets the outer coat at its tip on both views.
            for column in range(3):
                start=len(p)
                for row in range(7):
                    v=row/6
                    t=.48+.52*v
                    for j in range(5):
                        u=(column+j/4)/3
                        x,y,z=surface(u,t)
                        rounding=sin(pi*u)*sin(pi*t)*(3.1+.6*sin(pi*u))
                        p.append((x,posterior_clearance(x,z,min(-1.5,y+rounding)),z))
                        uv.append(tile_uv(2,1,.035+.93*u,.19+.78*v))
                        colors.append(coat_tint(.26+.63*v))
                        motion.append(min(1,max(0,(100-z)/65)))
                strip_faces(tris,start)
        tiers.extend([fold.tier]*(len(p)-first))
    return tiers


def overlap_pigment(parent, child, colors, strength, falloff):
    """Tint the exposed underfur along the projected lower rim of the fold above."""
    import numpy as np
    x=parent[:,0]
    stations=np.arange(np.floor(x.min())-2,np.ceil(x.max())+2,.45)
    # A few stray hairs hang below the dense lip. Estimate that lip from
    # nearby tips so individual shafts do not leave stripes on the next fold.
    edge=[]
    for station in stations:
        near=parent[np.abs(x-station)<1.18,2]
        edge.append(np.percentile(near,4) if near.size else np.nan)
    known=np.isfinite(edge)
    samples=stations[known]
    heights=np.interp(stations,samples,np.asarray(edge)[known])
    heights=np.convolve(np.pad(heights,(2,2),mode='edge'),np.array([1,2,3,2,1])/9,mode='valid')
    x=child[:,0]
    hem=np.interp(x,stations,heights)
    slope=np.interp(x,stations,np.gradient(heights,stations))
    distance=(hem-child[:,2])/np.sqrt(1+.48*np.minimum(slope*slope,4))
    shadow=np.exp(-.5*((distance-1.25)/falloff)**2)
    shadow*=np.clip((x-samples[0]+1.4)/2.6,0,1)*np.clip((samples[-1]-x+1.4)/2.6,0,1)
    result=colors.copy()
    result[:,:3]*=1-strength*shadow[:,None]*np.array([.90,1.0,1.09])
    return result
