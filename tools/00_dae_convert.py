# 00_dae_convert.py — 기관 KSPO DOME DAE(inch, Z-up) → 계산용 dome_m.npz + 웹용 원본 GLB + 지오메트리 목록
# 사용: py -3.10 tools/00_dae_convert.py <temp_export.dae> <출력폴더>
# 출력: dome_m.npz(V 미터, F) · kspodome_raw.glb(inch 그대로) · parts.npz(지오메트리별 중심·크기·색, 미터)
# 웹용 경량화: npx @gltf-transform/cli@4.1.1 optimize kspodome_raw.glb site/model/kspodome.glb --compress meshopt
import sys, time, numpy as np, trimesh, pathlib
t0 = time.time()
src, out = sys.argv[1], pathlib.Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
sc = trimesh.load(src, force='scene')
print('loaded', len(sc.geometry), 'geoms', round(time.time() - t0), 's', flush=True)
sc.export(str(out / 'kspodome_raw.glb'))
print('glb', round(time.time() - t0), 's', flush=True)
K = 0.0254
Vs, Fs, cen, ext, col = [], [], [], [], []
off = 0
for node in sc.graph.nodes_geometry:
    T, gname = sc.graph[node]
    g = sc.geometry[gname]
    if not hasattr(g, 'faces') or len(g.faces) == 0:
        continue
    v = trimesh.transform_points(g.vertices, T) * K
    Vs.append(v.astype(np.float32)); Fs.append((g.faces + off).astype(np.int32)); off += len(v)
    lo, hi = v.min(0), v.max(0); cen.append((lo + hi) / 2); ext.append(hi - lo)
    c = [128, 128, 128]
    try:
        m = g.visual.material
        bc = getattr(m, 'baseColorFactor', None)
        if bc is None and hasattr(m, 'diffuse'): bc = m.diffuse
        if bc is not None: c = list(np.asarray(bc)[:3])
    except Exception:
        pass
    col.append(c)
V = np.concatenate(Vs); F = np.concatenate(Fs)
np.savez(out / 'dome_m.npz', V=V, F=F)
np.savez(out / 'parts.npz', cen=np.array(cen), ext=np.array(ext), col=np.array(col, dtype=np.float32))
print('V', V.shape, 'F', F.shape, 'bounds', V.min(0).round(1), V.max(0).round(1), round(time.time() - t0), 's')
