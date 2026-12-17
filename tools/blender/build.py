"""Build in an empty background instance with blender -b --factory-startup --python-exit-code 1 -P tools/blender/build.py (writes assets/models/*.glb and tools/blender/Open_Run.blend)"""
import bpy, math
from pathlib import Path
from mathutils import Vector
root=Path(__file__).resolve().parents[2]
out=root/'assets'/'models'
out.mkdir(parents=True,exist_ok=True)
if not bpy.app.background: raise RuntimeError("Use a new background instance to protect your open scene")
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.fps=60
sc.frame_start=0
sc.frame_end=36
def mat(name,c,m=0.2,r=0.33,a=1):
    o=bpy.data.materials.new(name)
    o.use_nodes=True
    p=o.node_tree.nodes.get("Principled BSDF")
    color=tuple((int(c[i:i+2],16)/255.)**2.2 for i in (0,2,4))+(1.,)
    for k,v in [('Base Color',color),('Metallic',m),('Roughness',r),('Alpha',a)]: p.inputs[k].default_value=v
    o.diffuse_color=color[:3]+(a,)
    if a<1:
        if hasattr(o,'surface_render_method'):o.surface_render_method='BLENDED'
        else:o.blend_method='BLEND'
        o.use_backface_culling=True
    return o
ink=mat('Cobalt','14345E',.37)
rim=mat('Pearl','D7F6FF',.45,.2)
coral=mat('Accent','FF775B',.25)
base=mat('Glacier','88B6D5',.4,.26)
glass=mat('Breakable','38DBE9',.09,.12,.4)
aqua=mat('Edge','72F5FF',.26,.17)
pool=mat('Facet','15A8D1',.48,.19)
bright=mat('Spark','FFBE51',.52,.21)
teal=mat('Refill','12C7B2',.38,.18)
def deselect():bpy.ops.object.select_all(action='DESELECT')
def group(n):
    global col
    col=bpy.data.collections.new(n)
    sc.collection.children.link(col)
def register(o,name,m=None,parent=None):
    o.name=name
    for c in list(o.users_collection):c.objects.unlink(o)
    col.objects.link(o)
    if m:o.data.materials.append(m)
    if parent:o.parent=parent
    return o
def empty(n):
    o=bpy.data.objects.new(n,None)
    return register(o,n)
def box(n,p,d,m,b=.02,parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1,location=p)
    o=register(bpy.context.object,n,m,parent)
    o.dimensions=d
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if b:
        bev=o.modifiers.new("Edge","BEVEL")
        bev.width=min(b,min(d)*.38)
        bev.segments=2 if b>.028 else 1
        bpy.ops.object.modifier_apply(modifier=bev.name)
    return o
def mesh(n,verts,faces,m,parent=None):
    data=bpy.data.meshes.new(n)
    data.from_pydata(verts,[],faces)
    data.update()
    return register(bpy.data.objects.new(n,data),n,m,parent)
def batch(parent,n):
    objects=[o for o in col.objects if o.type=='MESH' and o.parent==parent]
    if len(objects)>1:
        deselect()
        for o in objects:o.select_set(True)
        bpy.context.view_layer.objects.active=objects[0]
        bpy.ops.object.join()
        objects[0].name=n
def export(name,animated=False):
    sc.frame_set(0)
    deselect()
    for o in col.objects:o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(out/(name+'.glb')),export_format='GLB',use_selection=True,export_animations=animated,export_animation_mode='SCENE',export_nla_strips_merged_animation_name='Open',export_force_sampling=True,export_yup=True,export_cameras=False,export_lights=False,export_frame_range=True,export_extras=True)
group('Split gate')
for s,label in [(-1,'Left'),(1,'Right')]:
    door=empty('Door'+label)
    x=1.76*s
    box('Panel',(x,0,1.7),(3.505,.25,3.4),ink,.065,door)
    box('Spine',(s*3.48,0,1.7),(.105,.31,3.36),coral,.025,door)
    box('Seam',(s*.039,-.132,1.7),(.018,.018,3.24),base,.003,door)
    for z in [.07,3.33]:
        box('Band',(x,-.13,z),(3.33,.024,.025),rim,.005,door)
    for z in [.19,3.21]:
        box('Stop',(s*3.34,-.146,z),(.08,.03,.105),rim,.009,door)
    batch(door,label+'Body')
    # Split emblem can be hidden independently under the gate diagram.
    mesh('Mark'+label,[(s*.088,-.148,1.20),(s*.60,-.148,1.70),(s*.088,-.148,2.20)],[(0,1,2) if s==1 else (2,1,0)],rim,door)
    for f in (0,36):
        door.location=(s*3.64*f/36.,0,0)
        door.keyframe_insert(data_path='location',frame=f)
    for fc in door.animation_data.action.fcurves:
        for point in fc.keyframe_points:point.interpolation='BEZIER'
    sc.frame_set(0)
export('gate',True)
group('Track')
box('Deck',(0,0,-.096),(7,8,.19),base,.016)
for s in (-1,1):
    box('Edge',(s*3.44,0,0),(.082,8,.012),rim,0)
    box('Side',(s*3.498,0,-.082),(.017,8,.035),ink,0)
box('Thread',(0,0,0),(.026,8,.011),coral,0)
batch(None,'Track')
export('track')
group('Pane')
pane=empty('Pane')
box('Sheet',(0,0,1.41),(4.22,.082,2.56),glass,.029,pane)
for s in (-1,1):
    box('Rim',(2.1*s,0,1.41),(.036,.10,2.55),aqua,.01,pane)
    box('Rim',(0,0,1.41+1.27*s),(4.2,.1,.031),aqua,.009,pane)
    box('Clamp',(s*1.97,0,.112),(.39,.39,.224),rim,.052)
    box('Grip',(s*1.97,0,.035),(.41,.40,.066),ink,.018)
    box('Stripe',(s*1.97,-.199,.10),(.31,.012,.022),coral,.002)
batch(None,'Feet')
export('pane')
group('Rotor arm')
blade=empty('Arm')
box('Blade',(1.715,0,0),(3.07,.14,.37),glass,.042,blade)
for s in [-1,1]:box('Trim',(1.715,0,.177*s),(3.07,.16,.021),aqua,.007,blade)
box('Tip',(3.24,0,0),(.062,.17,.37),aqua,.029,blade)
export('arm')
for label,N,r,h,m in [('kite',4,.34,.52,teal),('twin',6,.35,.46,pool),('star',12,.52,.31,bright),('reward',8,.73,.89,pool)]:
    group(label)
    ring=[]
    for k in range(N):
        rr=r*(.51 if k%2 and label=='star' else 1)
        t=math.tau*k/N+math.pi/4
        ring.append((rr*math.cos(t),rr*math.sin(t),.07 if label=='kite' else 0))
    verts=ring+[(0,0,h),(0,0,-h)]
    faces=[(k,(k+1)%N,N) for k in range(N)]+[((k+1)%N,k,N+1) for k in range(N)]
    item=mesh(label.capitalize(),verts,faces,m)
    item.data.materials.append(rim if label=='star' else aqua)
    for poly in item.data.polygons:poly.material_index=int(poly.index%3==1)
    if label=='star':item.rotation_euler.x=math.pi/2
    if label=='twin':
        for z in (-.22,.22):
            bpy.ops.mesh.primitive_torus_add(major_radius=.24,minor_radius=.022,major_segments=12,minor_segments=4,location=(0,0,z))
            register(bpy.context.object,'Ring',rim,item)
    if label=='reward':
        bpy.ops.mesh.primitive_torus_add(major_radius=.92,minor_radius=.033,major_segments=32,minor_segments=6,rotation=(1.10,.2,0))
        register(bpy.context.object,'Orbit',bright,item)
        for k in range(8):
            a=math.tau*k/8
            o=box('Shard%02d'%(k+1),(1.21*math.cos(a),0,1.21*math.sin(a)),(.152,.115,.152),bright,.018,item)
            o.rotation_euler.y=math.pi/4
    export(label)
# Keep editable objects separated in the source. Each game export uses its own origin.
for i,c in enumerate(sc.collection.children):
    for o in c.objects:
        if o.parent is None:o.location.y+=i*9
sc.frame_set(0)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(Path(__file__).resolve().parent/'Open_Run.blend'),compress=True)
