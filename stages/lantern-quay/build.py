"""Build the moonlit Lantern Quay as four static glTF layers (Blender 4.5)."""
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


def lantern(x,y,z,s):
    line("mid","87684b",(x,y,z+s*.93),(x,y,z+s*1.4),.022)
    rings = [(-.72,.28,"813b30"),(-.54,.54,"cf633d"),(0,.66,"ffae62"),
             (.5,.55,"ffd18a"),(.72,.28,"d8844e")]
    def pt(row,t):
        h,r,_ = row
        return (x+s*r*math.cos(t),y+s*r*math.sin(t),z+s*h)
    for lo,hi in zip(rings,rings[1:]):
        for i in range(12):
            a,b=i*TAU/12,(i+1)*TAU/12
            face("mid",lo[2],[pt(lo,a),pt(lo,b),pt(hi,b),pt(hi,a)],hi[2])
            if i%2==0:
                face("mid","a95435",[pt(lo,a),pt(lo,a+.055),pt(hi,a+.055),pt(hi,a)])
    for h in (-.80,.72):
        box("mid","936641",x,y,z+s*h,.55*s,.50*s,.12*s)
    panel("mid","d18051",x,y,z-s*1.28,.07*s,.5*s)


def roof(x,y,z,w,depth):
    # Tiles follow a sagging roof surface, sweeping up at the four corners.
    def pt(u,v):
        return (x+u*w/2,y+v*depth,
                z+1.1*(1-abs(v))**1.7+.48*abs(u)**4*(.3+.7*abs(v)))
    for i in range(24):
        u,v=-1+i/12,-1+(i+1)/12
        for j in range(8):
            a,b=-1+j/4,-1+(j+1)/4
            face("mid",rng.choice(["263f50","2a4858","304f60","345365"]),
                 [pt(u,a),pt(v,a),pt(v,b),pt(u,b)])
        line("mid","668185",pt(u,-1),pt(v,-1),.065)
        line("mid","758586",pt(u,0),pt(v,0),.075)


face("far","af827e",[(-125,62,-12),(125,62,-12),(125,62,23),(-125,62,23)],"243552")
face("far","243552",[(-125,62,23),(125,62,23),(125,62,65),(-125,62,65)],"15243c")
disk("far","ffdda9",4.3,46,11.2,2.0,2.0)
for _ in range(100):
    x,z=rng.uniform(-53,53),rng.uniform(6,23)
    if math.hypot(x-4.3,z-11.2)>2.4:
        disk("far","c0adad",x,48,z,.024,.033)
for y,z,color in [(37,4.5,"696e81"),(28,3.1,"535f75"),(19,1.8,"435669")]:
    last=None
    for i in range(121):
        x=(i-60)*.85
        h=z+1.25*math.sin(x*.28+y)+.6*math.sin(x*.83)+rng.uniform(-.20,.20)
        if last:
            face("far",color,[(last[0],y,-3),(x,y,-3),(x,y,h),(last[0],y,last[1])])
        last=(x,h)

# Opposite bank: timber shops with warm paper windows, mullions and tiled eaves.
for i in range(-6,7):
    x=i*5.35
    y=12+rng.uniform(-.7,.7)
    h=rng.uniform(2.0,3.15)
    box("mid","655457",x,y,0,4.5,2.2,h)
    box("mid","50606a",x,y,-.59,4.9,2.5,.62)
    for pillar in (-2.16,-.74,.74,2.16):
        box("mid","53454b",x+pillar,y-1.14,.03,.085,.14,h-.04)
    box("mid","846859",x,y-1.14,h-.19,4.8,.16,.092)
    for k in (-1,0,1):
        wx=x+k*1.32
        panel("mid",rng.choice(["c68d6e","dca77d","a47c6c"]),wx,y-1.12,h-.97,1.08,.64)
        for off in (-.32,0,.32):
            panel("mid","69504c",wx+off,y-1.14,h-.97,.043,.65)
        panel("mid","72554d",wx,y-1.15,h-.59,1.08,.044)
        panel("mid","554950",wx,y-1.13,.08,1.09,h-1.15)
        panel("mid","70605d",wx,y-1.15,.18,.94,h-1.4)
        panel("mid","554950",wx,y-1.16,.16,.038,h-1.34)
        for k in range(3):
            panel("mid","645555",wx,y-1.17,.28+k*.20,.87,.025)
    for offset in (-1.92,1.92):
        lantern(x+offset,y-1.55,h-.53,.26)
    roof(x,y,h,5.05,1.65)

# Stone humpback bridge with a true arched opening and individual voussoirs.
for j in range(46):
    a,b=j*math.pi/46,(j+1)*math.pi/46
    def arch(t,r,y):
        return (-4.5+math.cos(t)*r,y,-.55+math.sin(t)*r*.68)
    face("mid",rng.choice(["6d7e82","657880","748288"]),[arch(a,3,7.4),arch(b,3,7.4),arch(b,3.72,7.4),arch(a,3.72,7.4)])
    if j%2==0:
        line("mid","536874",arch(a,3,7.38),arch(a,3.72,7.38),.022)
    face("mid","455c6a",[arch(a,3,7.4),arch(b,3,7.4),arch(b,3,8.2),arch(a,3,8.2)])
    line("mid","aaa49a",arch(a,3.73,7.4),arch(b,3.73,7.4),.065)
    line("mid","7e8e90",arch(a,4.08,7.48),arch(b,4.08,7.48),.065)
    if j%3==0:
        line("mid","879393",arch(a,3.72,7.48),arch(a,4.08,7.48),.09)

# Raised lantern pavilion at the right, open through the centre.
for x in (4.0,6.9):
    box("mid","624645",x,5.9,-.65,.23,.26,3.6)
    box("mid","a18169",x,5.9,-.1,.39,.38,.33)
box("mid","875d50",5.45,5.9,2.72,3.65,.4,.27)
for x in (4.0,6.9):
    for span,z in [(.50,2.57),(.79,2.72),(1.10,2.88)]:
        box("mid","ad795c",x,5.8,z,span,.50,.085)
    for sign in (-1,1):
        line("mid","9d7057",(x,5.66,2.36),(x+sign*.52,5.66,2.81),.095)
box("mid","d09c6e",5.45,5.66,2.93,4.15,.08,.05)
roof(5.45,6.1,2.99,4.85,1.25)
for x in (4.0,5.45,6.9):
    lantern(x,5.6,2.25,.38)
for i in range(19):
    x=-22+i*2.45
    z=3.45+.35*math.sin(i*.76)
    nx=x+2.45
    nz=3.45+.35*math.sin((i+1)*.76)
    line("mid","5e5359",(x,9,z),(nx,9,nz),.034)
    lantern(x,9,z-.33,.25)

# Horizontal reflected fragments across the river; larger, brighter streaks below lamps.
box("mid","385665",0,7,-.72,75,10,.1)
for _ in range(820):
    x,y=rng.uniform(-25,25),rng.uniform(2.2,11.8)
    reflected=abs(math.sin((x-4)*math.pi/2.45))<.22
    color=rng.choice(["ac8070","c99473","97756c"] if reflected else ["547180","456170","607783"])
    w=rng.uniform(.10,.9)
    face("mid",color,[(x,y,-.61),(x+w,y,-.61),(x+w*.86,y+.07,-.61),(x-.12*w,y+.05,-.61)])

# Slate quay with staggered slabs, chipped corners and brass boundary inlays.
box("floor","323e47",0,0,-.32,28,4.1,.31)
for row in range(5):
    y=-1.98+row*.8
    for i in range(-9,10):
        x=i*1.55+row%2*.775
        w,d,chip=1.53,.787,rng.uniform(.025,.095)
        face("floor",rng.choice(["59636a","59656b","566169","60696d"]),
             [(x+chip,y,0),(x+w,y,0),(x+w,y+d-chip,0),(x+w-chip,y+d,0),(x,y+d,0),(x,y+chip,0)])
for x in (-5,5):
    for y in (-1.8,1.4):
        box("floor","bc9567",x,y,.001,.075,.50,.003)
for x in range(-14,15):
    box("foreground","424f58",x,-2.06,-.54,.98,.13,.5)
    box("foreground","9d7858",x,-2.14,-.29,.15,.05,.12)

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
