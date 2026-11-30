"""
Build the AF1 Mid splat in Blender.  Tested with Blender 5.0.

Reads the splat .ply made by make_af1.mjs and builds:
  AF1_splat  the splat as ~270k small coloured discs (Geometry Nodes instances), the closest
             look to the web viewer
  AF1_mesh   a solid, vertex-coloured mesh remeshed from those points (Points to Volume →
             Volume to Mesh), applied so it's an ordinary editable mesh
plus a studio light and a camera at the product photo's rear three-quarter angle.

Use the unlit export, so Blender does the lighting:
    UNLIT=1 node make_af1.mjs af1_unlit.ply

Run it:
  - Scripting workspace › Open blender_af1.py › Run Script (edit PLY_PATH below first), or
  - blender --python blender_af1.py -- ~/handheld/af1_unlit.ply
"""
import math
import os
import sys

import bpy
import numpy as np

# ------------------------------------------------------------------ settings
PLY_PATH = os.path.expanduser('~/handheld/af1_unlit.ply')
SHOE_LENGTH = 0.30      # metres; the splat is 1 unit long
DISC_SIZE = 1.3         # disc radius as a multiple of the splat's sigma
BUILD_MESH = True       # also remesh into a solid object
MESH_VOXEL = 0.0010     # metres; smaller = more detail, slower and heavier
MESH_SMOOTH = 4         # blur iterations that smooth out voxel terracing on the remesh
APPLY_MESH = True       # apply the remesh so AF1_mesh is a plain editable mesh
EMISSIVE = False        # True: show the colours exactly as stored (for a baked-light .ply)
ADD_STUDIO = True       # camera + lights framed like the product photo

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if argv:
    PLY_PATH = os.path.expanduser(argv[0])

SH0 = 0.28209479177387814


# ------------------------------------------------------------------ PLY reader (binary little-endian floats)
def read_splat_ply(path):
    with open(path, 'rb') as f:
        header = b''
        while not header.endswith(b'end_header\n'):
            line = f.readline()
            if not line:
                raise ValueError('not a PLY file: ' + path)
            header += line
        data = f.read()
    lines = header.decode('ascii').splitlines()
    if 'format binary_little_endian 1.0' not in lines:
        raise ValueError('expected a binary little-endian PLY')
    count, props = 0, []
    for ln in lines:
        parts = ln.split()
        if parts[:2] == ['element', 'vertex']:
            count = int(parts[2])
        elif parts[:1] == ['property']:
            if parts[1] not in ('float', 'float32'):
                raise ValueError('only float properties are supported, got ' + ln)
            props.append(parts[2])
    arr = np.frombuffer(data, dtype='<f4', count=count * len(props)).reshape(count, len(props))
    return {name: arr[:, i] for i, name in enumerate(props)}


def srgb_to_linear(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


# ------------------------------------------------------------------ node helpers
def sock(sockets, name):
    for s in sockets:
        if s.name == name and getattr(s, 'enabled', True):
            return s
    raise KeyError(name)


def new_geo_group(name):
    old = bpy.data.node_groups.get(name)
    if old:
        bpy.data.node_groups.remove(old)
    ng = bpy.data.node_groups.new(name, 'GeometryNodeTree')
    ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    gi = ng.nodes.new('NodeGroupInput')
    go = ng.nodes.new('NodeGroupOutput')
    gi.location, go.location = (-900, 0), (900, 0)
    return ng, gi, go


def geo(sockets):
    """First geometry socket, whatever this Blender version calls it (Geometry / Mesh)."""
    return next(s for s in sockets if s.type == 'GEOMETRY' and getattr(s, 'enabled', True))


def set_resolution_mode(node, legacy_value, menu_value):
    """Blender ≤4.x: a node property. Blender 5.x: a 'Resolution Mode' menu input socket."""
    if hasattr(node, 'resolution_mode'):
        node.resolution_mode = legacy_value
    else:
        sock(node.inputs, 'Resolution Mode').default_value = menu_value


def named_attr(ng, name, data_type, loc):
    n = ng.nodes.new('GeometryNodeInputNamedAttribute')
    n.data_type = data_type
    sock(n.inputs, 'Name').default_value = name
    n.location = loc
    return n


def make_material(name, attribute_type):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    if not mat.node_tree:                                   # node trees are always on from Blender 5
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_type = attribute_type
    attr.attribute_name = 'Col'
    attr.location, out.location = (-500, 0), (300, 0)
    if EMISSIVE:
        em = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(attr.outputs['Color'], em.inputs['Color'])
        nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    else:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        bsdf.inputs['Roughness'].default_value = 0.8        # nubuck / matte leather
        for name in ('Specular IOR Level', 'Specular'):     # 4.x/5.x name, then 3.x
            if name in bsdf.inputs:
                bsdf.inputs[name].default_value = 0.25      # default 0.5 reads as grey sheen on black
                break
        nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
        nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


# ------------------------------------------------------------------ build
def clear_previous():
    # the untouched default cube from a new file would sit around the shoe like a wall
    cube = bpy.context.scene.objects.get('Cube')   # this scene only, not other scenes in the file
    if cube and cube.type == 'MESH' and len(cube.data.vertices) == 8 and cube.location.length < 1e-6 \
            and tuple(cube.scale) == (1.0, 1.0, 1.0):
        bpy.data.objects.remove(cube, do_unlink=True)
    # likewise the default 1000 W point light, which would wash a black shoe out to grey
    light = bpy.context.scene.objects.get('Light')
    if ADD_STUDIO and light and light.type == 'LIGHT' and light.data.type == 'POINT' and abs(light.data.energy - 1000) < 1e-3:
        bpy.data.objects.remove(light, do_unlink=True)
    for name in ('AF1_splat', 'AF1_mesh', 'AF1_camera', 'AF1_cam_target', 'AF1_key', 'AF1_fill', 'AF1_rim'):
        ob = bpy.data.objects.get(name)
        if ob:
            data = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            if data is not None and data.users == 0:
                if isinstance(data, bpy.types.Mesh):
                    bpy.data.meshes.remove(data)
                elif isinstance(data, bpy.types.Camera):
                    bpy.data.cameras.remove(data)
                elif isinstance(data, bpy.types.Light):
                    bpy.data.lights.remove(data)


def points_mesh(name, s):
    """Splat centres as a vertex-only mesh with Col / nrm / disc_r point attributes."""
    n = len(s['x'])
    # file space (x-0.5, -y, -z) of the model (x heel→toe, y up, z lateral) → Blender, Z up
    pos = np.stack([s['x'], s['z'], -s['y']], axis=1) * SHOE_LENGTH
    pos[:, 2] -= pos[:, 2].min()                           # sole on the floor
    nrm = np.stack([s['nx'], s['nz'], -s['ny']], axis=1)
    rgb = srgb_to_linear(0.5 + SH0 * np.stack([s['f_dc_0'], s['f_dc_1'], s['f_dc_2']], axis=1))
    rgba = np.concatenate([rgb, np.ones((n, 1))], axis=1)
    radius = np.exp(s['scale_0']) * DISC_SIZE * SHOE_LENGTH

    me = bpy.data.meshes.new(name)
    me.vertices.add(n)
    me.vertices.foreach_set('co', pos.astype(np.float32).ravel())
    me.attributes.new('Col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', rgba.astype(np.float32).ravel())
    me.attributes.new('nrm', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', nrm.astype(np.float32).ravel())
    me.attributes.new('disc_r', 'FLOAT', 'POINT').data.foreach_set('value', radius.astype(np.float32))
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def build_splat(s):
    ob = points_mesh('AF1_splat', s)
    ng, gi, go = new_geo_group('AF1 splat discs')
    to_pts = ng.nodes.new('GeometryNodeMeshToPoints'); to_pts.location = (-600, 0)
    disc = ng.nodes.new('GeometryNodeMeshCircle'); disc.location = (-600, -250)
    disc.fill_type = 'NGON'
    sock(disc.inputs, 'Vertices').default_value = 8
    sock(disc.inputs, 'Radius').default_value = 1.0
    nrm = named_attr(ng, 'nrm', 'FLOAT_VECTOR', (-600, -450))
    rad = named_attr(ng, 'disc_r', 'FLOAT', (-300, -600))   # not 'radius': Mesh to Points owns that name
    align = ng.nodes.new('FunctionNodeAlignRotationToVector'); align.location = (-300, -400)
    align.axis = 'Z'
    inst = ng.nodes.new('GeometryNodeInstanceOnPoints'); inst.location = (0, 0)
    setmat = ng.nodes.new('GeometryNodeSetMaterial'); setmat.location = (400, 0)
    sock(setmat.inputs, 'Material').default_value = make_material('AF1 splat', 'INSTANCER')

    L = ng.links.new
    L(gi.outputs[0], sock(to_pts.inputs, 'Mesh'))
    L(sock(to_pts.outputs, 'Points'), sock(inst.inputs, 'Points'))
    L(sock(disc.outputs, 'Mesh'), sock(inst.inputs, 'Instance'))
    L(sock(nrm.outputs, 'Attribute'), sock(align.inputs, 'Vector'))
    L(sock(align.outputs, 'Rotation'), sock(inst.inputs, 'Rotation'))
    L(sock(rad.outputs, 'Attribute'), sock(inst.inputs, 'Scale'))
    L(sock(inst.outputs, 'Instances'), sock(setmat.inputs, 'Geometry'))
    L(sock(setmat.outputs, 'Geometry'), go.inputs[0])
    ob.modifiers.new('Splat discs', 'NODES').node_group = ng
    return ob


def build_mesh(s):
    ob = points_mesh('AF1_mesh', s)
    ng, gi, go = new_geo_group('AF1 remesh')
    to_pts = ng.nodes.new('GeometryNodeMeshToPoints'); to_pts.location = (-700, 0)
    sock(to_pts.inputs, 'Radius').default_value = MESH_VOXEL * 1.6
    to_vol = ng.nodes.new('GeometryNodePointsToVolume'); to_vol.location = (-450, 0)
    set_resolution_mode(to_vol, 'VOXEL_SIZE', 'Size')
    sock(to_vol.inputs, 'Voxel Size').default_value = MESH_VOXEL
    sock(to_vol.inputs, 'Radius').default_value = MESH_VOXEL * 1.6
    to_mesh = ng.nodes.new('GeometryNodeVolumeToMesh'); to_mesh.location = (-200, 0)
    set_resolution_mode(to_mesh, 'GRID', 'Grid')            # mesh at the volume's own resolution
    # smooth out the voxel terracing: blur vertex positions a few times
    blur_pos = ng.nodes.new('GeometryNodeInputPosition'); blur_pos.location = (-200, 200)
    blur = ng.nodes.new('GeometryNodeBlurAttribute'); blur.location = (0, 200)
    blur.data_type = 'FLOAT_VECTOR'
    sock(blur.inputs, 'Iterations').default_value = MESH_SMOOTH
    set_pos = ng.nodes.new('GeometryNodeSetPosition'); set_pos.location = (100, 0)
    # carry the colour over: nearest original point → its Col
    pos = ng.nodes.new('GeometryNodeInputPosition'); pos.location = (-200, -300)
    nearest = ng.nodes.new('GeometryNodeSampleNearest'); nearest.location = (50, -250)
    col = named_attr(ng, 'Col', 'FLOAT_COLOR', (50, -450))
    sample = ng.nodes.new('GeometryNodeSampleIndex'); sample.location = (300, -300)
    sample.data_type = 'FLOAT_COLOR'
    sample.domain = 'POINT'
    store = ng.nodes.new('GeometryNodeStoreNamedAttribute'); store.location = (300, 0)
    store.data_type = 'FLOAT_COLOR'
    store.domain = 'POINT'
    sock(store.inputs, 'Name').default_value = 'Col'
    smooth = ng.nodes.new('GeometryNodeSetShadeSmooth'); smooth.location = (520, 0)
    setmat = ng.nodes.new('GeometryNodeSetMaterial'); setmat.location = (720, 0)
    mesh_mat = make_material('AF1 mesh', 'GEOMETRY')
    sock(setmat.inputs, 'Material').default_value = mesh_mat

    L = ng.links.new
    L(gi.outputs[0], sock(to_pts.inputs, 'Mesh'))
    L(sock(to_pts.outputs, 'Points'), sock(to_vol.inputs, 'Points'))
    L(sock(to_vol.outputs, 'Volume'), sock(to_mesh.inputs, 'Volume'))
    L(gi.outputs[0], sock(nearest.inputs, 'Geometry'))
    L(sock(pos.outputs, 'Position'), sock(nearest.inputs, 'Sample Position'))
    L(gi.outputs[0], sock(sample.inputs, 'Geometry'))
    L(sock(col.outputs, 'Attribute'), sock(sample.inputs, 'Value'))
    L(sock(nearest.outputs, 'Index'), sock(sample.inputs, 'Index'))
    L(sock(to_mesh.outputs, 'Mesh'), geo(set_pos.inputs))
    L(sock(blur_pos.outputs, 'Position'), sock(blur.inputs, 'Value'))
    L(sock(blur.outputs, 'Value'), sock(set_pos.inputs, 'Position'))
    L(geo(set_pos.outputs), sock(store.inputs, 'Geometry'))
    L(sock(sample.outputs, 'Value'), sock(store.inputs, 'Value'))
    L(sock(store.outputs, 'Geometry'), geo(smooth.inputs))
    L(geo(smooth.outputs), sock(setmat.inputs, 'Geometry'))
    L(sock(setmat.outputs, 'Geometry'), go.inputs[0])
    mod = ob.modifiers.new('Remesh from splat', 'NODES')
    mod.node_group = ng

    if APPLY_MESH:
        for o in list(bpy.context.view_layer.objects):
            if o is not None:
                o.select_set(False)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
            bpy.ops.object.modifier_apply(modifier=mod.name)
        for name in ('nrm', 'disc_r'):                      # point-cloud leftovers
            a = ob.data.attributes.get(name)
            if a:
                ob.data.attributes.remove(a)
    # applying can leave an empty first slot with faces pointing at it: one slot, every face on it
    if APPLY_MESH:
        ob.data.materials.clear()
        ob.data.materials.append(mesh_mat)
        ob.data.polygons.foreach_set('material_index', np.zeros(len(ob.data.polygons), dtype=np.int32))
        ob.data.update()
    return ob


def add_studio(target_height):
    scn = bpy.context.scene
    cam_data = bpy.data.cameras.new('AF1_camera')
    cam_data.lens = 70
    cam = bpy.data.objects.new('AF1_camera', cam_data)
    scn.collection.objects.link(cam)
    # rear three-quarter of the lateral side, slightly above, like the product photo
    yaw, pitch, dist = math.radians(-145), math.radians(9), SHOE_LENGTH * 2.7
    cam.location = (dist * math.cos(pitch) * math.cos(yaw), dist * math.cos(pitch) * math.sin(yaw), target_height + dist * math.sin(pitch))
    look = bpy.data.objects.new('AF1_cam_target', None)
    scn.collection.objects.link(look)
    look.location = (0, 0, target_height)
    look.hide_viewport = look.hide_render = True
    track = cam.constraints.new('TRACK_TO')
    track.target = look
    track.track_axis, track.up_axis = 'TRACK_NEGATIVE_Z', 'UP_Y'
    scn.camera = cam

    def area(name, loc, energy, size):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy, ld.size = energy, size
        ob = bpy.data.objects.new(name, ld)
        scn.collection.objects.link(ob)
        ob.location = loc
        c = ob.constraints.new('TRACK_TO')
        c.target = look
        c.track_axis, c.up_axis = 'TRACK_NEGATIVE_Z', 'UP_Y'
    # soft studio light sized for a 30 cm shoe (big, dim sources, like a lightbox)
    area('AF1_key', (-0.35, -0.55, 0.6), 18, 0.8)
    area('AF1_fill', (0.6, -0.3, 0.25), 6, 1.0)
    area('AF1_rim', (0.1, 0.6, 0.45), 10, 0.6)
    world = scn.world or bpy.data.worlds.new('World')
    scn.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.86, 0.86, 0.86, 1)    # light grey studio, like the photo
        bg.inputs['Strength'].default_value = 0.25


def main():
    if not os.path.exists(PLY_PATH):
        raise FileNotFoundError(PLY_PATH + '  (run: UNLIT=1 node make_af1.mjs af1_unlit.ply)')
    s = read_splat_ply(PLY_PATH)
    print(f'AF1: read {len(s["x"]):,} splats from {PLY_PATH}')
    clear_previous()
    splat = build_splat(s)
    height = float((-s['y']).max() - (-s['y']).min()) * SHOE_LENGTH
    if BUILD_MESH:
        mesh = build_mesh(s)
        splat.hide_viewport = splat.hide_render = True     # show the solid mesh; unhide AF1_splat to compare
        print(f'AF1: mesh has {len(mesh.data.vertices):,} vertices')
    if ADD_STUDIO:
        add_studio(height * 0.45)
    print('AF1: done')


main()
