import math
from pathlib import Path
import random

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(117)
TAU = math.tau
layers = {}


def face(layer, color, points, top=None):
    vertices, faces, colors = layers.setdefault(layer, ([], [], []))
    start = len(vertices)
    vertices.extend(points)
    faces.append(tuple(range(start, len(vertices))))
    for i in range(len(points)):
        rgb = top if top and i >= 2 else color
        colors.append(tuple(int(rgb[k:k+2], 16)/255 for k in (0, 2, 4)) + (1,))


def panel(layer, color, x, y, z, width, height):
    face(layer, color, [(x-width/2,y,z),(x+width/2,y,z),
                        (x+width/2,y,z+height),(x-width/2,y,z+height)])


def box(layer, color, x, y, z, w, d, h):
    pts = [(x+i*w/2,y+j*d/2,z+k*h) for k in (0,1) for j in (-1,1) for i in (-1,1)]
    for ids in [(0,1,5,4),(4,5,7,6),(1,3,7,5),(2,0,4,6),(3,2,6,7),(0,2,3,1)]:
        face(layer,color,[pts[i] for i in ids])


def line(layer,color,a,b,width):
    side = (Vector(b)-Vector(a)).cross(Vector((0,1,0))).normalized() * width/2
    a,b = Vector(a),Vector(b)
    face(layer,color,[a-side,b-side,b+side,a+side])


def disk(layer,color,x,y,z,rx,rz):
    face(layer,color,[(x+rx*math.cos(i*TAU/48),y,z+rz*math.sin(i*TAU/48)) for i in range(48)])


R = rng.uniform
C = rng.choice
F, M = "far", "mid"

# Morning light behind the ridge.
def band(layer,y,a,b,c,d):
    face(layer,c,[(-110,y,a),(110,y,a),(110,y,b),(-110,y,b)],d)


for a,b,c,d in [(-40,3,"93bfd0","ffe3c2"),(3,12,"ffe3c2","ffbca9"),
                (12,23,"ffbca9","779fc6"),(23,65,"779fc6","274777")]:
    band(F,60,a,b,c,d)
disk(F,"fff7d6",9,53,10,3,3)
for i in range(72):
    x,z,w=R(-50,50),R(5,20),R(.6,7)
    face(F,"ffe2c4",[(x,50,z),(x+w,50,z),(x+w*.68,50,z+R(.03,.23))])

# Radial snow gullies, split into sunlit and shadow facets.
for cx,y,h,w in [(-23,39,8,18),(19,36,7,16),(-4,33,10.2,17)]:
    def slope(u,v):
        return (cx+w*u*(.081+.919*v),y,-2+(h+2)*(1-v)+(.14*math.sin(11*u)+.06*math.sin(37*u))*(1-v))
    snow=[R(.23,.43)+.07*math.sin(j*.6) for j in range(73)]
    for i in range(72):
        u=i/36-1
        v=u+1/36
        a,b=snow[i:i+2]
        light=u+.24*math.sin(i*.61)+R(-.16,.16)>0
        top="fff3da" if light else "c5d3eb"
        rock=C(["8596bd","748ab3"] if not light else ["bdacbd","d2b5b6"])
        p,q=slope(u,a),slope(v,b)
        face(F,"fff6e6" if light else "dce4ef",[slope(u,0),p,q,slope(v,0)],top)
        face(F,rock,[p,q,slope(v,1),slope(u,1)],"f9d3c0")

for y,h,c,d in [(25,3,"879ab3","f5d4c9"),(18,2,"608799","c4d4d6"),(12,1,"41697c","9bb9c3")]:
    for i in range(350):
        x=(i-175)*.25
        z=h+1.1*math.sin(x*.4+y)+.41*math.sin(x*1.16)+R(-.18,.18)
        if i:
            face(F,d,[(x-.25,y,-4),(x,y,-4),(x,y,z),(x-.25,y,last)],c)
        last=z
    for i in range(80):
        x,z,w=R(-27,27),R(-1,h),R(.3,4)
        face(F,d,[(x,y-.3,z),(x+w,y-.3,z),(x+w*.55,y-.3,z+.08)])

# Lacquered five-storey tower and gilt finial.
def tower(x,y,z,s):
    panel(M,"354458",x,y,z-6,1.45*s,6)
    for k in range(5):
        w=(2.15-.19*k)*s
        panel(M,"723f45",x,y,z,w*1.12,.81*s)
        for j in range(-4,5):
            panel(M,"ffc182",x+j*w*.113,y-.03,z+.17*s,w*.072,.37*s)
        for i in range(32):
            def eave(u,t):
                return (x+w*u,y-.08,z+s*(.68+.38*u**4+t))
            a,b=i/16-1,(i+1)/16-1
            face(M,"25394b",[eave(a,0),eave(b,0),eave(b,.12),eave(a,.12)])
            face(M,"405469",[eave(a,.12),eave(b,.12),(x,y-.08,z+1.43*s)],"273749")
            line(M,"f5ae75",eave(a,0),eave(b,0),.033*s)
        z+=1.11*s
    panel(M,"374356",x,y,z,.065*s,1.6*s)
    for i in range(8):
        panel(M,"ad7052",x,y-.1,z+s*(.36+i*.125),s*(.42-i*.038),.067*s)


tower(6.46,9,-.55,.81)
tower(-12,10,-.8,.66)

# Flowering boughs at different depths frame the fighting lane.
def blossom(x,y,z,r,c):
    face(M,c,[(x+r*math.cos(i*TAU/6),y,z+.68*r*math.sin(i*TAU/6)) for i in range(6)])


def branch(x,y,z,a,r,n):
    b=x+r*math.cos(a)
    h=z+r*math.sin(a)
    t=r*.092
    face(M,"392e40",[(x,y,z-t),(b,y,h-t*.65),(b,y,h+t*.65),(x,y,z+t)],"67404c")
    if n:
        for da in [-.62,.12,.69]:
            branch(b,y-R(.02,.08),h,a+da+R(-.3,.3),r*R(.56,.78),n-1)
    else:
        for i in range(12):
            dx,dz=R(-.48,.48),R(-.26,.26)
            color=C(["a74465","c65576","df6987"] if dz<0 else ["f5849c","ffa4ad","ffd3c5"])
            blossom(b+dx,y-.01*i,h+dz,R(.04,.23),color)


for sign in [-1,1]:
    for x in [6.7,12.5]:
        branch(sign*x,3.3,2.55, .42 if sign<0 else 2.7,1.57,3)
    branch(sign*10,6,1.1,.34 if sign<0 else 2.8,1.7,3)

# Low balustrade.
for z,h,c in [(-.8,.92,"293546"),(.12,.07,"ab5750"),(.19,.036,"f4b87e")]:
    box(M,c,0,2,z,32,.18,h)
for x in range(-15,16,2):
    box(M,"573641",x,2,-.3,.18,.24,.63)
    box(M,"ce8953",x,2,.33,.22,.27,.06)
    disk(M,"f6bd79",x,2,.44,.07,.08)

# Blue slate with a brass compass rose and double border.
box("floor","293448",0,0,-.35,32,4,.34)
for j in range(8):
    y=-2+j*.5
    for i in range(-12,12):
        x=i*1.35+j%2*.675
        face("floor",C(["516077","556278","505c71","576579"]),
             [(x,y,0),(x+1.34,y,0),(x+1.34,y+.49,0),(x,y+.49,0)])
for r in [.63,1.25,1.31]:
    def polar(i,r):
        return (r*math.cos(i*TAU/96),r*math.sin(i*TAU/96),.003)
    for i in range(96):
        face("floor","dca46c",[polar(i,r),polar(i+1,r),polar(i+1,r+.021),polar(i,r+.021)])
for i in range(0,96,6):
    for side in (-1,1):
        face("floor","e4ae74" if side>0 else "ad7352",
             [polar(i,.25),polar(i+side*2,.48),polar(i,1.18 if i%12==0 else .87)])
for s in [-1,1]:
    for y in [1.52,1.63]:
        box("floor","c38a59",0,y*s,.001,30,.03,.002)
    box("floor","efbd77",5*s,0,.001,.046,3,.002)
for x in range(-14,15):
    box("foreground","354057",x,-2,-.69,.99,.14,.67)
    box("foreground","c98956",x,-2.09,-.16,.96,.05,.05)
for i in range(260):
    x,y=R(-9,9),C([-1,1])*R(.85,1.95)
    face("floor",C(["ffc2bf","f690a4"]),[(x,y,.006),(x+.06,y+.02,.006),
                                        (x+.07,y+.06,.006),(x+.02,y+.045,.006)])

for layer,(verts,faces,colors) in layers.items():
    root=bpy.data.objects.new(layer,None)
    bpy.context.collection.objects.link(root)
    data=bpy.data.meshes.new(layer+"_geometry")
    data.from_pydata(verts,[],faces)
    obj=bpy.data.objects.new(data.name,data)
    bpy.context.collection.objects.link(obj)
    obj.parent=root
    attr=data.color_attributes.new(name="Pigment",type="BYTE_COLOR",domain="POINT")
    for entry,rgba in zip(attr.data,colors):
        entry.color_srgb=rgba
    mat=bpy.data.materials.new(layer+"_palette")
    mat.use_nodes=True
    nodes=mat.node_tree.nodes
    pigment=nodes.new("ShaderNodeVertexColor")
    pigment.layer_name="Pigment"
    shader=nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value=.91
    socket=shader.inputs["Base Color"]
    if layer in ("far","mid"):
        shader=nodes.new("ShaderNodeBackground")
        mat.node_tree.links.new(shader.outputs[0],nodes.get("Material Output").inputs[0])
        socket=shader.inputs["Color"]
    mat.node_tree.links.new(pigment.outputs["Color"],socket)
    data.materials.append(mat)

bpy.ops.export_scene.gltf(filepath=str(Path(__file__).with_name("stage.glb")),export_format="GLB",
                          export_yup=True,export_animations=False)
