
"""AF1 Mid GORE-TEX (black) - clean layered build + exploded-view rig.
Rebuilds everything in collection AF1_exploded of scene AF1. Re-run safely."""
import bpy, bmesh, math, numpy as np
from mathutils import Vector, Matrix

SCN = bpy.data.scenes['AF1']
L, ZS, LAT = 0.300, 0.040, 1.0          # length, upper/sole joint height, lateral side = +Y
CTL_NAME = 'AF1_Explode_Control'

# ---------------------------------------------------------------- shape (traced from the side photo)
def sm(e0, e1, x):
    t = np.clip((np.asarray(x, float) - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)
HX = [0.0, 0.012, 0.035, 0.060, 0.090, 0.105, 0.123, 0.145, 0.180, 0.216, 0.252, 0.284, 0.2946, 0.2995]
HZ = [0.128, 0.132, 0.146, 0.155, 0.160, 0.150, 0.120, 0.105, 0.089, 0.077, 0.068, 0.063, 0.056, 0.043]
def Htop(x): return np.interp(x, HX, HZ)
def envW(x): return np.interp(x, [0, 0.06, 0.15, 0.21, 0.27, 0.30], [0.041, 0.045, 0.050, 0.054, 0.052, 0.050])
def foot(u):
    phi = 2 * np.pi * np.asarray(u, float); x = L * (1 - np.cos(phi)) / 2; s = np.sin(phi)
    return x, LAT * envW(x) * np.sign(s) * np.abs(s) ** 0.55
def kclose(x): return 0.45 + 0.42 * sm(0.098, 0.114, x) + 0.13 * sm(0.203, 0.236, x)
def S(u, v):
    u = np.asarray(u, float); v = np.clip(np.asarray(v, float), 0, 1)
    x, y = foot(u); th = v * np.pi / 2
    hf = np.clip(np.cos(th * kclose(x)), 0, 1) ** 0.7
    vf = np.sin(th) ** 0.8
    lean = 1 - 0.05 * v * (1 - sm(0.2, 0.24, x))
    xl = x + 0.009 * vf * (1 - sm(0.0, 0.07, x))
    return np.stack([xl, y * hf * lean, ZS + (Htop(x) - ZS) * vf], -1)
NSIGN = 1.0
def Sn(u, v, e=1e-4):
    u = np.asarray(u, float); v = np.asarray(v, float)
    du = S(u + e, v) - S(u - e, v); dv = S(u, np.clip(v + e, 0, 1)) - S(u, np.clip(v - e, 0, 1))
    n = np.cross(du, dv); l = np.linalg.norm(n, axis=-1, keepdims=True)
    return NSIGN * n / np.maximum(l, 1e-12)
if Sn(0.25, 0.3)[1] * LAT < 0: NSIGN = -1.0
def u_lat(x): return np.arccos(np.clip(1 - 2 * np.asarray(x, float) / L, -1, 1)) / (2 * np.pi)
def u_med(x): return 1 - u_lat(x)
def v_of_z(x, z):
    r = np.clip((np.asarray(z, float) - ZS) / np.maximum(Htop(x) - ZS, 1e-6), 0, 1)
    return (2 / np.pi) * np.arcsin(r ** (1 / 0.8))

# ---------------------------------------------------------------- helpers
def get_coll():
    c = bpy.data.collections.get('AF1_exploded')
    if c is None:
        c = bpy.data.collections.new('AF1_exploded'); SCN.collection.children.link(c)
    return c
def wipe_coll(c):
    datas = [o.data for o in c.objects if o.data is not None]
    for o in list(c.objects): bpy.data.objects.remove(o, do_unlink=True)
    for d in datas:
        try:
            if d.users == 0:
                (bpy.data.meshes if isinstance(d, bpy.types.Mesh) else bpy.data.curves if isinstance(d, bpy.types.Curve) else bpy.data.lights).remove(d)
        except (ReferenceError, TypeError): pass

def mat(name, base, rough, metal=0.0, spec=0.35, sheen=0.0, bump=0.0, bscale=1500.0, emit=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (400, 0)
    b = nt.nodes.new('ShaderNodeBsdfPrincipled')
    b.inputs['Base Color'].default_value = (*base, 1); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal; b.inputs['Specular IOR Level'].default_value = spec
    if sheen:
        b.inputs['Sheen Weight'].default_value = sheen; b.inputs['Sheen Roughness'].default_value = 0.45
        b.inputs['Sheen Tint'].default_value = (0.22, 0.22, 0.22, 1)
    nt.links.new(b.outputs[0], out.inputs['Surface'])
    if bump:
        tc = nt.nodes.new('ShaderNodeTexCoord'); tc.location = (-800, -200)
        nz = nt.nodes.new('ShaderNodeTexNoise'); nz.location = (-600, -200)
        nz.inputs['Scale'].default_value = bscale; nz.inputs['Detail'].default_value = 4
        bp = nt.nodes.new('ShaderNodeBump'); bp.location = (-300, -200)
        bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = 0.0002
        nt.links.new(tc.outputs['Object'], nz.inputs['Vector']); nt.links.new(nz.outputs['Fac'], bp.inputs['Height'])
        nt.links.new(bp.outputs['Normal'], b.inputs['Normal'])
    return m

def finish(ob, thick=0.0, bevel=0.0, segs=2, m=None):
    if m: ob.data.materials.append(m)
    if thick:
        s = ob.modifiers.new('Solidify', 'SOLIDIFY'); s.thickness = thick; s.offset = 1.0
        s.use_even_offset = False; s.use_quality_normals = True; s.thickness_clamp = 1.5
    if bevel:
        bv = ob.modifiers.new('Bevel', 'BEVEL'); bv.width = bevel; bv.segments = segs
        bv.limit_method = 'ANGLE'; bv.angle_limit = math.radians(35)
    return ob

def mesh_obj(name, V, F, coll, smooth=True, merge=2e-5):
    me = bpy.data.meshes.new(name); me.from_pydata(np.asarray(V).tolist(), [], [tuple(int(i) for i in f) for f in F])
    if merge:
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-7)
        bm.to_mesh(me); bm.free()
    if smooth: me.shade_smooth()
    ob = bpy.data.objects.new(name, me); coll.objects.link(ob); return ob

def grid(name, P, N, wrap, off, coll):
    na, nb = P.shape[:2]
    Q = (P + N * off).reshape(-1, 3)
    I, J = np.meshgrid(np.arange(na if wrap else na - 1), np.arange(nb - 1), indexing='ij')
    i1 = (I + 1) % na
    F = np.stack([I * nb + J, i1 * nb + J, i1 * nb + J + 1, I * nb + J + 1], -1).reshape(-1, 4)
    ci, cj = na // 2, nb // 2
    a = P[ci, cj]; b = P[(ci + 1) % na, cj]; d = P[ci, cj + 1]
    if np.dot(np.cross(b - a, d - a), N[ci, cj]) < 0: F = F[:, ::-1]
    return mesh_obj(name, Q, F, coll)

def band(ua, ub, lo, hi, na, nb, closed=False):
    A = np.linspace(0, 1, na, endpoint=not closed); B = np.linspace(0, 1, nb)
    span = 1.0 if closed else (ub - ua) % 1.0
    U = (ua + A * span) % 1.0; x, _ = foot(U)
    v0, v1 = lo(x) * np.ones_like(x), hi(x) * np.ones_like(x)
    UU = np.repeat(U[:, None], nb, 1); VV = v0[:, None] + (v1 - v0)[:, None] * B[None, :]
    return UU, VV

def surf_part(name, UV, off, coll, closed=False):
    U, V = UV; return grid(name, S(U, V), Sn(U, V), closed, off, coll)

def outline(n=480):
    u = np.linspace(0, 1, n, endpoint=False); x, y = foot(u); P = np.stack([x, y], -1)
    d = np.roll(P, -1, 0) - np.roll(P, 1, 0); N2 = np.stack([d[:, 1], -d[:, 0]], -1)
    N2 /= np.linalg.norm(N2, axis=1, keepdims=True) + 1e-12
    if N2[n // 4, 1] * P[n // 4, 1] < 0: N2 = -N2
    return P, N2

def sweep(name, prof, coll, n=480):
    P, N2 = outline(n); V = []
    for z, o in prof:
        R = P + N2 * o; V += [(x, y, z) for x, y in R]
    m = len(prof); F = []
    for k in range(m - 1):
        for i in range(n):
            a = k * n + i; b = k * n + (i + 1) % n; c = (k + 1) * n + (i + 1) % n; d = (k + 1) * n + i
            F.append((a, d, c, b))
    F.append(tuple(range(n))); F.append(tuple(range((m - 1) * n, m * n))[::-1])
    ob = mesh_obj(name, V, F, coll, merge=0)
    ob.data.polygons[-1].use_smooth = False; ob.data.polygons[-2].use_smooth = False
    return ob

def frame(n, hint=(1, 0, 0)):
    z = Vector(n).normalized(); x = Vector(hint); x = (x - z * x.dot(z)).normalized(); y = z.cross(x)
    return Matrix((x, y, z)).transposed()

def torus(R, r, n1=24, n2=8):
    a = np.linspace(0, 2 * np.pi, n1, endpoint=False); b = np.linspace(0, 2 * np.pi, n2, endpoint=False)
    A, B = np.meshgrid(a, b, indexing='ij')
    V = np.stack([(R + r * np.cos(B)) * np.cos(A), (R + r * np.cos(B)) * np.sin(A), r * np.sin(B)], -1).reshape(-1, 3)
    F = [(i * n2 + j, ((i + 1) % n1) * n2 + j, ((i + 1) % n1) * n2 + (j + 1) % n2, i * n2 + (j + 1) % n2)
         for i in range(n1) for j in range(n2)]
    return V, F

def text_obj(name, body, size, coll, m, extrude=0.00015):
    cu = bpy.data.curves.new(name, 'FONT'); cu.body = body; cu.size = size; cu.extrude = extrude
    cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    ob = bpy.data.objects.new(name, cu); coll.objects.link(ob); cu.materials.append(m); return ob

def parent(child, par):
    child.parent = par; child.matrix_parent_inverse = Matrix()

# ---------------------------------------------------------------- build
def build():
    coll = get_coll(); wipe_coll(coll)
    old = bpy.data.objects.get(CTL_NAME)
    if old: bpy.data.objects.remove(old, do_unlink=True)
    M = dict(
        nub=mat('AF1X_Nubuck', (0.018, 0.018, 0.019), 0.86, spec=0.25, sheen=0.25, bump=0.12),
        nub2=mat('AF1X_Nubuck_Overlay', (0.015, 0.015, 0.016), 0.80, spec=0.28, sheen=0.2, bump=0.10, bscale=1100),
        lin=mat('AF1X_Lining', (0.028, 0.028, 0.030), 0.95, spec=0.2, sheen=0.3, bump=0.25, bscale=2600),
        mid=mat('AF1X_Midsole_Rubber', (0.018, 0.018, 0.019), 0.55, spec=0.4),
        out=mat('AF1X_Vibram_Rubber', (0.012, 0.012, 0.013), 0.78, spec=0.25, bump=0.04, bscale=900),
        lace=mat('AF1X_Lace', (0.012, 0.012, 0.012), 0.85, spec=0.25, sheen=0.3),
        metal=mat('AF1X_Gunmetal', (0.30, 0.30, 0.31), 0.32, metal=1.0, spec=0.5),
        yel=mat('AF1X_Vibram_Yellow', (0.80, 0.42, 0.01), 0.5),
        tag=mat('AF1X_Tag_Black', (0.008, 0.008, 0.008), 0.55),
        tagtxt=mat('AF1X_Tag_Text', (0.55, 0.55, 0.55), 0.5),
    )
    P = {}
    # base upper + lining
    P['Upper_Base'] = finish(surf_part('AF1_Upper_Base', band(0, 0, lambda x: 0, lambda x: 1, 360, 96, True), 0.0, coll, True), 0.0018, 0.0005, m=M['nub'])
    P['Lining'] = finish(surf_part('AF1_Lining', band(0, 0, lambda x: 0, lambda x: 1, 300, 80, True), -0.0028, coll, True), 0.0012, 0.0004, m=M['lin'])
    # mudguard (wraps the whole shoe)
    zm = lambda x: np.interp(x, [0, 0.10, 0.20, 0.26, 0.30], [0.057, 0.054, 0.054, 0.058, 0.064])
    P['Mudguard'] = finish(surf_part('AF1_Mudguard', band(0, 0, lambda x: 0, lambda x: v_of_z(x, zm(x)), 420, 28, True), 0.0019, coll, True), 0.0013, 0.0005, m=M['nub2'])
    # heel counter (rows by height, front edge curves back)
    nb, na = 40, 140
    Zr = np.linspace(0.0405, 0.111, nb); xb = np.interp(Zr, [0.0405, 0.06, 0.08, 0.10, 0.111], [0.098, 0.094, 0.082, 0.058, 0.034])
    ua = u_med(xb); ub = u_lat(xb); span = (ub - ua) % 1.0
    A = np.linspace(0, 1, na)
    U = (ua[None, :] + A[:, None] * span[None, :]) % 1.0
    xx, _ = foot(U); V = v_of_z(xx, np.broadcast_to(Zr[None, :], U.shape))
    P['Heel_Counter'] = finish(grid('AF1_Heel_Counter', S(U, V), Sn(U, V), False, 0.0034, coll), 0.0013, 0.0005, m=M['nub2'])
    # eyestays (with the AF1 forefoot tab running down to the mudguard)
    def zlo_eye(x): return np.where(x < 0.19, Htop(x) - 0.021, (Htop(0.19) - 0.021) * (1 - sm(0.19, 0.216, x)) + 0.056 * sm(0.19, 0.216, x))
    lo_e = lambda x: v_of_z(x, zlo_eye(x))
    P['Eyestay_Lateral'] = finish(surf_part('AF1_Eyestay_Lateral', band(u_lat(0.110), u_lat(0.218), lo_e, lambda x: 1, 120, 24), 0.0034, coll), 0.0013, 0.0005, m=M['nub2'])
    P['Eyestay_Medial'] = finish(surf_part('AF1_Eyestay_Medial', band(u_med(0.218), u_med(0.110), lo_e, lambda x: 1, 120, 24), 0.0034, coll), 0.0013, 0.0005, m=M['nub2'])
    # swooshes (hook at the front, tail rising to the heel)
    def swoosh(name, side):
        na, nb = 120, 14
        A = np.linspace(0, 1, na); B = np.linspace(0, 1, nb)
        xs = 0.214 - A * 0.165; zc = 0.059 + 0.050 * A ** 1.3
        w = 0.021 * sm(0, 0.22, A) ** 0.5 * (1 - A) ** 1.15 + 0.0005
        z0 = zc - 0.35 * w; z1 = zc + 0.65 * w
        uu = u_lat(xs) if side > 0 else u_med(xs)
        U = np.repeat(uu[:, None], nb, 1); V = v_of_z(xs[:, None], z0[:, None] + (z1 - z0)[:, None] * B[None, :])
        return finish(grid(name, S(U, V), Sn(U, V), False, 0.0049, coll), 0.0009, 0.0003, m=M['nub2'])
    P['Swoosh_Lateral'] = swoosh('AF1_Swoosh_Lateral', 1); P['Swoosh_Medial'] = swoosh('AF1_Swoosh_Medial', -1)
    # padded collar round the back
    P['Collar'] = finish(surf_part('AF1_Collar', band(u_med(0.112), u_lat(0.112), lambda x: v_of_z(x, Htop(x) - 0.022), lambda x: 1, 200, 20), 0.0036, coll), 0.0026, 0.0010, 3, m=M['nub'])
    # tongue
    tx = [0.234, 0.200, 0.160, 0.130, 0.112, 0.100, 0.093]; tz = [0.072, 0.085, 0.100, 0.115, 0.134, 0.152, 0.164]
    na, nb = 80, 24; s = np.linspace(0, 1, na); B = np.linspace(-1, 1, nb)
    xs = np.interp(s, np.linspace(0, 1, len(tx)), tx); zs = np.interp(s, np.linspace(0, 1, len(tz)), tz)
    hw = 0.025 + 0.006 * s
    Pt = np.stack([np.repeat(xs[:, None], nb, 1), hw[:, None] * B[None, :], zs[:, None] - 0.007 * B[None, :] ** 2], -1)
    Nt = np.zeros_like(Pt); Nt[..., 2] = 1
    P['Tongue'] = finish(grid('AF1_Tongue', Pt, Nt, False, 0.0, coll), -0.0038, 0.0012, 3, m=M['nub'])
    # ---- soles
    mid = sweep('AF1_Midsole', [(0.0215, 0.0030), (0.0298, 0.0033), (0.0304, 0.0020), (0.0316, 0.0020), (0.0322, 0.0034),
                                (0.0400, 0.0032), (0.0416, 0.0022), (0.0426, 0.0008), (0.0430, -0.0012)], coll)
    P['Midsole'] = finish(mid, 0, 0.0004, m=M['mid'])
    outs = sweep('AF1_Outsole', [(0.0, 0.0010), (0.0014, 0.0026), (0.0130, 0.0028), (0.0140, 0.0040), (0.0212, 0.0042), (0.0220, 0.0028), (0.0224, 0.0010)], coll)
    bm = bmesh.new(); bm.from_mesh(outs.data)
    Po, N2 = outline(1200); Pg = Po + N2 * 0.0030
    seg = np.linalg.norm(np.roll(Pg, -1, 0) - Pg, axis=1); cum = np.concatenate([[0], np.cumsum(seg)])[:-1]
    for sk in np.arange(0.004, cum[-1] + seg[-1] - 0.004, 0.0088):
        i = int(np.searchsorted(cum, sk)) % len(Pg)
        t = np.append(Pg[(i + 1) % len(Pg)] - Pg[i - 1], 0); t /= np.linalg.norm(t); n3 = np.append(N2[i], 0)
        c = np.append(Pg[i] + N2[i] * 0.0012, 0.0066)
        Mx = Matrix(((t[0], n3[0], 0, c[0]), (t[1], n3[1], 0, c[1]), (0, 0, 1, c[2]), (0, 0, 0, 1))) @ Matrix.Diagonal((0.0056, 0.0046, 0.0124, 1))
        bmesh.ops.create_cube(bm, size=1.0, matrix=Mx)
    bm.to_mesh(outs.data); bm.free()
    P['Outsole'] = finish(outs, 0, 0.0006, m=M['out'])
    # ---- strap (around the ankle, over the tongue) + buckle
    C = np.array([0.068, 0.0])
    UU, VV = np.meshgrid(np.linspace(0, 1, 500), np.linspace(0.4, 1, 80), indexing='ij')
    pts = np.concatenate([S(UU, VV).reshape(-1, 3), Pt.reshape(-1, 3)])
    pts = pts[(pts[:, 2] > 0.115) & (pts[:, 2] < 0.16)]
    ang = np.arctan2(pts[:, 1], pts[:, 0] - C[0]); rad = np.hypot(pts[:, 0] - C[0], pts[:, 1])
    bins = np.radians(np.arange(-180, 181, 3)); rb = np.zeros(len(bins))
    idx = np.clip(np.digitize(ang, bins) - 1, 0, len(bins) - 1); np.maximum.at(rb, idx, rad)
    rb = np.convolve(np.pad(rb, 3, mode='wrap'), np.ones(7) / 7, 'same')[3:-3]
    al = np.radians(np.linspace(-115, 105, 160)); R = np.interp(al, bins, rb) + 0.0092
    zc = 0.123 + 0.022 * np.cos(al); B = np.linspace(-0.5, 0.5, 8)
    Ps = np.stack([np.repeat((C[0] + R * np.cos(al))[:, None], 8, 1), np.repeat((R * np.sin(al))[:, None], 8, 1), zc[:, None] + 0.026 * B[None, :]], -1)
    Ns = np.stack([np.repeat(np.cos(al)[:, None], 8, 1), np.repeat(np.sin(al)[:, None], 8, 1), np.zeros((160, 8))], -1)
    P['Strap'] = finish(grid('AF1_Strap', Ps, Ns, False, 0.0, coll), 0.0028, 0.0008, 3, m=M['nub2'])
    a0 = math.radians(62); r0 = float(np.interp(a0, al, R)) + 0.0042
    bc = Vector((C[0] + r0 * math.cos(a0), r0 * math.sin(a0), 0.123 + 0.022 * math.cos(a0)))
    tdir = Vector((-math.sin(a0), math.cos(a0), 0)); up = Vector((0, 0, 1))
    cu = bpy.data.curves.new('AF1_Buckle', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.0015; cu.bevel_resolution = 3
    sp = cu.splines.new('POLY'); th = np.linspace(0, 2 * np.pi, 64, endpoint=False); sp.points.add(63); sp.use_cyclic_u = True
    for p, t_ in zip(sp.points, th):
        c_, s_ = math.cos(t_), math.sin(t_)
        q = bc + tdir * (0.0105 * math.copysign(abs(c_) ** 0.35, c_)) + up * (0.0185 * math.copysign(abs(s_) ** 0.35, s_))
        p.co = (*q, 1)
    sp2 = cu.splines.new('POLY'); sp2.points.add(1)
    sp2.points[0].co = (*(bc - up * 0.0175), 1); sp2.points[1].co = (*(bc + up * 0.0175), 1)
    bk = bpy.data.objects.new('AF1_Buckle', cu); coll.objects.link(bk); cu.materials.append(M['metal']); P['Buckle'] = bk
    # ---- eyelets + laces
    xs_e = np.linspace(0.124, 0.212, 6)
    def eyepts(side):
        uu = u_lat(xs_e) if side > 0 else u_med(xs_e); vv = np.full_like(uu, 0.955)
        return S(uu, vv) + Sn(uu, vv) * 0.0050, Sn(uu, vv)
    for side, key in ((1, 'Eyestay_Lateral'), (-1, 'Eyestay_Medial')):
        E, En = eyepts(side); V = []; F = []
        for k, (p, n) in enumerate(zip(E, En)):
            tv, tf = torus(0.0040 if k == 0 else 0.0026, 0.0011 if k == 0 else 0.0008)
            Mt = frame(n); tv = (np.array(Mt) @ tv.T).T + p - n * 0.0004
            F += [tuple(i + len(V) for i in f) for f in tf]; V += tv.tolist()
        ob = mesh_obj('AF1_Eyelets_' + ('Lateral' if side > 0 else 'Medial'), V, F, coll, merge=0)
        ob.data.materials.append(M['metal']); parent(ob, P[key])
    EL, ELn = eyepts(1); EM, EMn = eyepts(-1)
    lc = bpy.data.curves.new('AF1_Laces', 'CURVE'); lc.dimensions = '3D'; lc.bevel_depth = 0.0019; lc.bevel_resolution = 2; lc.use_fill_caps = True
    def addq(p0, p1, lift):
        mid = (p0 + p1) / 2 + np.array([0, 0, lift]); t = np.linspace(0, 1, 14)[:, None]
        pts = (1 - t) ** 2 * p0 + 2 * (1 - t) * t * mid + t ** 2 * p1
        sp = lc.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for q, pp in zip(sp.points, pts): q.co = (*pp, 1)
    addq(EL[-1], EM[-1], 0.006)
    for i in range(5, 0, -1):
        addq(EL[i], EM[i - 1], 0.009); addq(EM[i], EL[i - 1], 0.010)
    for E0, n0 in ((EL[0], ELn[0]), (EM[0], EMn[0])):
        pts = [E0, E0 + n0 * 0.006 + np.array([0.004, 0, 0.004]), E0 + n0 * 0.012 + np.array([0.006, 0, -0.012]), E0 + n0 * 0.013 + np.array([0.004, 0, -0.034])]
        sp = lc.splines.new('NURBS'); sp.points.add(len(pts) - 1); sp.order_u = 3; sp.use_endpoint_u = True
        for q, pp in zip(sp.points, pts): q.co = (*pp, 1)
    la = bpy.data.objects.new('AF1_Laces', lc); coll.objects.link(la); lc.materials.append(M['lace']); P['Laces'] = la
    # ---- Vibram logo + GORE-TEX tag
    vx = 0.052; vy = float(np.max(np.abs(foot(u_lat(np.linspace(vx - 0.012, vx + 0.012, 9)))[1]))) * LAT + LAT * 0.0047
    vt = text_obj('AF1_Vibram_Logo', 'vibram', 0.0072, coll, M['yel'], 0.0004); vt.location = (vx, vy, 0.0176)
    vt.rotation_euler = (math.pi / 2, 0, math.pi); vt.data.shear = 0.15; vt.data.font = bpy.data.fonts.get('Bfont Bold') or vt.data.font
    parent(vt, P['Outsole'])
    gu, gv = u_lat(0.058), v_of_z(0.058, 0.066); gp = S(gu, gv); gn = Sn(gu, gv)
    Mt = frame(gn, (-1, 0, 0)); base = Vector(gp + gn * 0.0049)
    tv = np.array([[-0.0095, -0.0038, 0], [0.0095, -0.0038, 0], [0.0095, 0.0038, 0], [-0.0095, 0.0038, 0]])
    tv = (np.array(Mt) @ tv.T).T + np.array(base)
    tg = mesh_obj('AF1_GoreTex_Tag', tv, [(0, 1, 2, 3)], coll, merge=0); finish(tg, 0.0005, 0, m=M['tag']); parent(tg, P['Heel_Counter'])
    tt = text_obj('AF1_GoreTex_Text', 'GORE-TEX', 0.0026, coll, M['tagtxt'], 0.00005)
    tt.matrix_world = Matrix.Translation(base + Vector(gn) * 0.0006) @ Mt.to_4x4(); parent(tt, P['Heel_Counter'])
    return P

# ---------------------------------------------------------------- exploded-view rig
OFFS = {
    'Outsole': (0, 0, 0), 'Midsole': (0, 0, 0.055), 'Lining': (0, 0, 0.125), 'Upper_Base': (0, 0, 0.205),
    'Mudguard': (0, 0, 0.27), 'Heel_Counter': (-0.095, 0, 0.25), 'Swoosh_Lateral': (0, 0.09 * LAT, 0.215),
    'Swoosh_Medial': (0, -0.09 * LAT, 0.215), 'Eyestay_Lateral': (0.005, 0.07 * LAT, 0.30), 'Eyestay_Medial': (0.005, -0.07 * LAT, 0.30),
    'Collar': (-0.04, 0, 0.33), 'Tongue': (0.045, 0, 0.385), 'Laces': (0.025, 0, 0.445), 'Strap': (-0.005, 0, 0.50),
    'Buckle': (0.0, 0.035 * LAT, 0.515),
}
def drive(ob, path, idx, expr, ctl, extra=()):
    fc = ob.driver_add(path, idx); d = fc.driver; d.type = 'SCRIPTED'
    for v in list(d.variables): d.variables.remove(v)
    v = d.variables.new(); v.name = 'e'; v.targets[0].id = ctl; v.targets[0].data_path = '["explode"]'
    for nm, idp in extra:
        v = d.variables.new(); v.name = nm; v.targets[0].id = ob; v.targets[0].data_path = idp
    d.expression = expr

def rig(P):
    ctl = bpy.data.objects.new(CTL_NAME, None); ctl.empty_display_size = 0.05; get_coll().objects.link(ctl)
    ctl['explode'] = 0.0
    ctl.id_properties_ui('explode').update(min=0.0, max=1.0, soft_min=0.0, soft_max=1.0, description='0 = assembled, 1 = fully exploded')
    for f, val in [(1, 0), (20, 0), (70, 1), (95, 1), (145, 0)]:
        ctl['explode'] = float(val); ctl.keyframe_insert('["explode"]', frame=f)
    ctl['explode'] = 0.0
    for k, ob in P.items():
        ob['explode_offset'] = list(OFFS[k])
        for i in range(3): drive(ob, 'location', i, 'e*o', ctl, [('o', f'["explode_offset"][{i}]')])
    return ctl

# ---------------------------------------------------------------- studio like the product photo
def studio(ctl):
    coll = get_coll()
    for n in ('AF1_key', 'AF1_fill', 'AF1_rim', 'AF1_top', 'AF1_Backdrop', 'AF1_studio_target'):
        o = bpy.data.objects.get(n)
        if o: bpy.data.objects.remove(o, do_unlink=True)
    tgt = bpy.data.objects.new('AF1_studio_target', None); coll.objects.link(tgt); tgt.location = (0.15, 0, 0.09)
    tgt.hide_viewport = tgt.hide_render = True
    # cyclorama: floor sweeping up into a wall behind the shoe (camera sits on +Y)
    prof = [(3.0, 0.0)] + [(-0.9 - 0.6 * math.sin(a), 0.6 - 0.6 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 16)] + [(-1.5, 3.0)]
    V = []; F = []
    for xx in (-3.0, 3.3):
        V += [(xx, y, z) for y, z in prof]
    n = len(prof); F = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]
    bd = mesh_obj('AF1_Backdrop', V, F, coll, merge=0)
    bm_ = mat('AF1X_Backdrop', (0.80, 0.80, 0.80), 0.95, spec=0.1); pb = bm_.node_tree.nodes['Principled BSDF']
    pb.inputs['Emission Color'].default_value = (1, 1, 1, 1); pb.inputs['Emission Strength'].default_value = 0.78
    bd.data.materials.append(bm_)
    def area(name, loc, energy, size):
        ld = bpy.data.lights.get(name) or bpy.data.lights.new(name, 'AREA'); ld.energy, ld.size = energy, size
        ob = bpy.data.objects.new(name, ld); coll.objects.link(ob); ob.location = loc
        c = ob.constraints.new('TRACK_TO'); c.target = tgt; c.track_axis, c.up_axis = 'TRACK_NEGATIVE_Z', 'UP_Y'
    area('AF1_key', (0.55, 0.95, 1.1), 28, 1.2)
    area('AF1_fill', (-0.6, 1.0, 0.35), 8, 1.2)
    area('AF1_rim', (-0.2, -0.9, 0.9), 35, 0.8)
    area('AF1_top', (0.15, 0.0, 1.4), 14, 1.0)
    w = SCN.world or bpy.data.worlds.new('World'); SCN.world = w
    bg = w.node_tree.nodes.get('Background')
    if bg: bg.inputs['Color'].default_value = (0.9, 0.9, 0.9, 1); bg.inputs['Strength'].default_value = 0.12
    # camera: side profile like the photo (toe left), swinging to a raised front 3/4 as it explodes
    cam = bpy.data.objects.get('AF1_camera')
    if cam is None:
        cam = bpy.data.objects.new('AF1_camera', bpy.data.cameras.new('AF1_camera')); SCN.collection.objects.link(cam)
    if cam.animation_data:
        for fc in list(cam.animation_data.drivers): cam.animation_data.drivers.remove(fc)
    for c in list(cam.constraints): cam.constraints.remove(c)
    cam.data.lens = 85; cam.data.sensor_fit = 'AUTO'; cam.data.sensor_width = 36
    ct = bpy.data.objects.get('AF1_cam_target')
    if ct is None: ct = bpy.data.objects.new('AF1_cam_target', None); SCN.collection.objects.link(ct)
    if ct.animation_data:
        for fc in list(ct.animation_data.drivers): ct.animation_data.drivers.remove(fc)
    ct.hide_viewport = ct.hide_render = True
    drive(ct, 'location', 0, '0.150 + e*0.005', ctl); drive(ct, 'location', 1, '0.0', ctl); drive(ct, 'location', 2, '0.078 + e*0.27', ctl)
    d, p, yw = '(1.02 + e*0.98)', '(0.035 + e*0.30)', '(1.5708 - e*0.55)'
    drive(cam, 'location', 0, f'0.150 + {d}*cos({p})*cos({yw})', ctl)
    drive(cam, 'location', 1, f'{d}*cos({p})*sin({yw})', ctl)
    drive(cam, 'location', 2, f'0.078 + e*0.27 + {d}*sin({p})', ctl)
    c = cam.constraints.new('TRACK_TO'); c.target = ct; c.track_axis, c.up_axis = 'TRACK_NEGATIVE_Z', 'UP_Y'
    SCN.camera = cam
    r = SCN.render; r.resolution_x, r.resolution_y, r.resolution_percentage = 1080, 1350, 100
    r.engine = 'BLENDER_EEVEE'
    try: SCN.eevee.use_raytracing = True
    except Exception: pass
    SCN.view_settings.view_transform = 'AgX'
    for lk in ('AgX - Medium High Contrast', 'Medium High Contrast'):
        try: SCN.view_settings.look = lk; break
        except Exception: pass
    SCN.frame_start, SCN.frame_end = 1, 150

def main():
    bpy.context.window.scene = SCN
    # retire the earlier scan-split attempt
    for cname in ('AF1_parts',):
        c = bpy.data.collections.get(cname)
        if c:
            wipe_coll(c); bpy.data.collections.remove(c)
    for n in ('AF1_key', 'AF1_fill', 'AF1_rim'):
        o = SCN.objects.get(n)
        if o: bpy.data.objects.remove(o, do_unlink=True)
    for n in ('AF1_mesh', 'AF1_splat'):
        o = bpy.data.objects.get(n)
        if o: o.hide_viewport = o.hide_render = True
    SCN.frame_set(1)
    P = build(); ctl = rig(P); studio(ctl)
    SCN.frame_set(1)
    return {k: (len(o.data.vertices) if o.type == 'MESH' else o.type) for k, o in P.items()}

if __name__ == '__main__':
    RESULT = main()
