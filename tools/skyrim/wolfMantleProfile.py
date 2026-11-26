"""Guard hairs turning from the shoulder saddle towards the upper arm."""
from math import cos, pi, sin


def append_shoulders(p,uv,tris,motion,collar_surface,tile_uv,strip_faces):
    for side in (-1,1):
        for level in range(2):
            for j in range(7):
                heading=.72+.21*j+.06*level
                seed=2.399*j+.81*side+.93*level
                start=len(p)
                for row in range(7):
                    t=row/6
                    for col in range(5):
                        u=col/4
                        # As the hair rolls over the saddle it combs towards
                        # the back. Its root and tip share the pauldron curve.
                        angle=side*(heading+(.39+.07*t)*(u-.5)-(.26+.07*cos(seed))*t)
                        run=.10+.27*level+(.80+.045*sin(seed))*t
                        x,y,z=collar_surface(angle,run)
                        arch=sin(pi*t)
                        x+=side*(.70+.70*sin(pi*u))*arch
                        y-=(1.2+.7*level)*t*t
                        z+=1.5*arch-(3.0+2.2*level+1.3*sin(seed)+1.45*sin(pi*u))*t*t
                        p.append((x,y,z))
                        uv.append(tile_uv(3+j%3,j%3,u,.035+.955*t))
                        motion.append(0)
                strip_faces(tris,start)
