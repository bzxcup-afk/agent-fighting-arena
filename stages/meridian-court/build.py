"""Build the Meridian Court stage with Blender 4.5 in background mode."""
import math
from pathlib import Path
import random

import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
groups = {}
rng = random.Random(4811)


def material(name, color, unlit=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = .9
    if unlit:
        emission = mat.node_tree.nodes.new("ShaderNodeBackground")
        emission.inputs["Color"].default_value = (*color, 1)
        mat.node_tree.links.new(emission.outputs[0], mat.node_tree.nodes.get("Material Output").inputs[0])
    return mat


def mesh(layer, mat, verts, faces):
    data = bpy.data.meshes.new(layer)
    data.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new(layer, data)
    bpy.context.collection.objects.link(obj)
    data.materials.append(mat)
    groups.setdefault(layer, []).append(obj)
    return obj


def block(layer, mat, x, y, z, w, d, h):
    verts = [(x + i*w/2, y + j*d/2, z + k*h/2)
             for k in (-1, 1) for j in (-1, 1) for i in (-1, 1)]
    return mesh(layer, mat, verts, [(0,2,3,1),(4,5,7,6),(0,1,5,4),(1,3,7,5),(3,2,6,7),(2,0,4,6)])


def ridge(y, base, amplitude, mat):
    verts = []
    for i in range(101):
        x = i*1.5 - 75
        top = base + amplitude*(.48*math.cos(x*.23+y) + .37*math.sin(x*.45) + rng.uniform(-.2,.2))
        verts.extend([(x,y,-5), (x,y,top)])
    mesh("far", mat, verts, [(2*i,2*i+2,2*i+3,2*i+1) for i in range(100)])


slate = material("Basalt", (.115,.15,.17))
edges = material("Slate edge", (.19,.225,.23))
bronze = material("Bronze", (.34,.19,.085))
inlay = material("Weathered brass", (.48,.32,.14))
stone = material("Arcade shadow", (.11,.16,.18))
cap = material("Arcade coping", (.19,.235,.24))
joint = material("Stone joints", (.096,.125,.14))
sky = material("Evening sky", (.29,.39,.48), True)
sun = material("Sun", (.96,.75,.46), True)

# A continuous vertex-colour sky fades from amber at the skyline to steel blue overhead.
back = mesh("far", sky, [(-110,62,-10),(110,62,-10),(110,62,4),(-110,62,4),
                          (110,62,31),(-110,62,31)], [(0,1,2,3),(3,2,4,5)])
colors = back.data.color_attributes.new(name="SkyGradient", type="FLOAT_COLOR", domain="POINT")
for i, col in enumerate(colors.data):
    col.color = (*((.62,.49,.355) if i < 4 else (.19,.30,.42)),1)
attr = sky.node_tree.nodes.new("ShaderNodeVertexColor")
attr.layer_name = "SkyGradient"
sky.node_tree.links.new(attr.outputs["Color"], sky.node_tree.nodes.get("Background").inputs["Color"])
disc = [(-15+2.1*math.cos(t*math.tau/64),48,8.4+2.1*math.sin(t*math.tau/64)) for t in range(64)]
mesh("far", sun, disc, [tuple(range(64))])
ridge(39,5.6,2.9,material("Distant peaks", (.39,.39,.385), True))
ridge(28,3.8,2.0,material("Blue peaks", (.255,.315,.335), True))
ridge(18,2.0,1.25,material("Near peaks", (.16,.225,.25), True))

# Stone arcade: separate wedge faces leave the openings genuinely open to the valley.
for i in range(-13,14):
    x = i*2.35
    block("mid",stone,x,9.8,-1.40,.55,.7,2.7)
    for j in range(9):
        a,b = j*math.pi/9,(j+1)*math.pi/9
        cx = x+1.175
        quad = [(cx+r*math.cos(t),9.42,-.05+r*math.sin(t))
                for r,t in [(.91,a),(1.25,a),(1.25,b),(.91,b)]]
        mesh("mid",cap if j==4 else stone,quad,[(0,1,2,3)])
        top = 1.21
        mesh("mid",stone,[(quad[1][0],9.43,quad[1][2]),(quad[2][0],9.43,quad[2][2]),
                           (quad[2][0],9.43,top),(quad[1][0],9.43,top)],[(0,1,2,3)])
block("mid",cap,0,9.8,1.28,64,.88,.22)

# Armillary sphere on the east terrace. The open rings preserve the mountain silhouette.
cx,cy,cz = 5.5,6.8,2.95
for z,w,h in [(.55,2.0,1.5),(1.36,2.25,.14),(1.61,.68,.38)]:
    block("mid",stone if w<2.2 else cap,cx,cy,z,w,1.32,h)
for tilt,spin,radius in [(0,0,1.28),(.83,.35,1.20),(-.6,1.22,1.12)]:
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=.042,
        major_segments=64, minor_segments=8, location=(cx,cy,cz), rotation=(math.pi/2+tilt,0,spin))
    obj = bpy.context.object
    obj.data.materials.append(bronze)
    groups["mid"].append(obj)
block("mid",inlay,cx,cy,cz,.12,.12,2.98)
for i in range(48):
    a = i*math.tau/48
    r = 1.29
    tick = block("mid",inlay,cx+r*math.cos(a),cy-.035,cz+r*math.sin(a),.022,.045,
                 .14 if i%4==0 else .07)
    # block geometry uses stage coordinates, rotate the corners about their own centre.
    for v in tick.data.vertices:
        dx,dz = v.co.x-(cx+r*math.cos(a)),v.co.z-(cz+r*math.sin(a))
        v.co.x = cx+r*math.cos(a) + dx*math.sin(a)+dz*math.cos(a)
        v.co.z = cz+r*math.sin(a) - dx*math.cos(a)+dz*math.sin(a)

# One flush fighting surface; all foreground relief lies below the foot plane.
block("floor",slate,0,0,-.18,26,4.8,.36)
for row in range(4):
    y = -1.8+1.2*row
    for i in range(-5,6):
        block("floor",joint,i*2.4+(row%2)*1.2,y,.0005,.012,1.2,.001)
    if row:
        block("floor",joint,0,y-.6,.0005,26,.012,.001)
for y in (-2.28,1.95):
    block("floor",inlay,0,y,.001,26,.028,.002)
for x in (-5,5):
    for y in (-1.85,1.55):
        block("floor",inlay,x,y,.002,.055,.67,.002)
for x in range(-12,13,2):
    block("foreground",edges,x,-2.43,-.32,1.96,.12,.36)
    block("foreground",bronze,x,-2.505,-.32,.22,.035,.10)
block("foreground",edges,0,-2.48,-.08,26,.19,.10)
for x in range(-13,14,2):
    block("mid",stone,x,2.55,.19,.19,.28,.38)
block("mid",cap,0,2.55,.39,27,.23,.09)

# Batch by depth and material. Named layer parents remain independently replaceable.
for layer, objects in groups.items():
    root = bpy.data.objects.new(layer, None)
    bpy.context.collection.objects.link(root)
    by_mat = {}
    for obj in objects:
        by_mat.setdefault(obj.data.materials[0].name, []).append(obj)
    for name, batch in by_mat.items():
        bpy.ops.object.select_all(action="DESELECT")
        for obj in batch:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = batch[0]
        if len(batch) > 1:
            bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.name = layer + "_" + name
        obj.parent = root
    root.name = layer

bpy.ops.export_scene.gltf(filepath=str(Path(__file__).with_name("stage.glb")),
                          export_format="GLB", export_yup=True, export_animations=False)
