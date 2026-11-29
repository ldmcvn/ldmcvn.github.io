#!/usr/bin/env python3
"""Convert 85636205977d44878fc729fde5b77cd3.gltf into a labeled, simplified, upright GLB + JS base64 bundle."""

import base64
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC_GLTF = ROOT / "85636205977d44878fc729fde5b77cd3" / "85636205977d44878fc729fde5b77cd3.gltf"
OUT_GLB = ROOT / "models" / "anatomy_labeled.glb"
OUT_JS = ROOT / "data" / "anatomy_model.js"
PREVIEW_IMG = Path(
    r"C:\Users\Giang\.gemini\antigravity\brain\b9d9789c-b2ff-4a75-b4c1-ca2c105cd19f\scratch\labeled_anatomy_check.png"
)

MUSCLE_IDS = [
    "chest",
    "shoulders",
    "traps",
    "triceps",
    "biceps",
    "forearms",
    "lats",
    "abs",
    "obliques",
    "lower_back",
    "neck",
    "glutes",
    "quads",
    "hamstrings",
    "calves",
]

PALETTE = {
    "chest": (248, 81, 73),
    "shoulders": (249, 115, 22),
    "traps": (210, 153, 34),
    "triceps": (220, 38, 38),
    "biceps": (68, 147, 248),
    "forearms": (57, 197, 207),
    "lats": (37, 99, 235),
    "abs": (227, 179, 65),
    "obliques": (217, 119, 6),
    "lower_back": (180, 83, 9),
    "neck": (219, 97, 162),
    "glutes": (63, 185, 80),
    "quads": (46, 160, 67),
    "hamstrings": (20, 184, 166),
    "calves": (86, 211, 100),
    "base_skeleton": (195, 190, 180),
    "base_tracts": (160, 155, 145),
    "base_other": (110, 95, 100),
}


def strip_to_tris(idx: np.ndarray) -> np.ndarray:
    a, b, c = idx[:-2], idx[1:-1], idx[2:]
    tris = np.stack([a, b, c], axis=1)
    tris[1::2] = tris[1::2][:, [0, 2, 1]]
    v = (tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 2])
    return tris[v]


def load_source_meshes():
    g = json.loads(SRC_GLTF.read_text(encoding="utf-8"))
    qx, qy, qz, qw = g["nodes"][15]["rotation"]
    tx, ty, tz = g["nodes"][15]["translation"]
    R = np.array(
        [
            [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
            [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
            [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
        ],
        dtype=np.float32,
    )
    T = np.array([tx, ty, tz], dtype=np.float32)

    buf_cache = {}

    def get_acc(acc_idx: int) -> np.ndarray:
        acc = g["accessors"][acc_idx]
        bv = g["bufferViews"][acc["bufferView"]]
        bi = bv["buffer"]
        if bi not in buf_cache:
            buf_cache[bi] = base64.b64decode(g["buffers"][bi]["uri"].split(",", 1)[1])
        raw = buf_cache[bi]
        off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        dt = {
            5120: np.int8,
            5121: np.uint8,
            5122: np.int16,
            5123: np.uint16,
            5125: np.uint32,
            5126: np.float32,
        }[acc["componentType"]]
        nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
        arr = np.frombuffer(raw, dtype=dt, count=acc["count"] * nc, offset=off)
        return arr.reshape((acc["count"], nc)) if nc > 1 else arr

    groups = {"Muscle": [], "Skeleton": [], "Tract": [], "Other": []}
    all_pts = []
    for mesh in g["meshes"]:
        for pr in mesh["primitives"]:
            mat = g["materials"][pr["material"]]["name"]
            pos = get_acc(pr["attributes"]["POSITION"]) @ R.T + T
            idx = get_acc(pr["indices"])
            tris = strip_to_tris(idx) if pr.get("mode", 4) == 5 else idx.reshape(-1, 3)
            all_pts.append(pos)
            if mat == "Muscle":
                groups["Muscle"].append((pos, tris.astype(np.int32)))
            elif mat in ("bone.001", "Material.016"):
                groups["Skeleton"].append((pos, tris.astype(np.int32)))
            elif mat == "Tract":
                groups["Tract"].append((pos, tris.astype(np.int32)))
            else:
                groups["Other"].append((pos, tris.astype(np.int32)))

    all_p = np.vstack(all_pts)
    gmin, gmax = all_p.min(axis=0), all_p.max(axis=0)
    scale = 1.85 / float(gmax[1] - gmin[1])
    cx = float((gmin[0] + gmax[0]) / 2.0)
    cz = float((gmin[2] + gmax[2]) / 2.0)
    by = float(gmin[1])

    def normalize(pos: np.ndarray) -> np.ndarray:
        return np.column_stack(
            [(pos[:, 0] - cx) * scale, (pos[:, 1] - by) * scale, (pos[:, 2] - cz) * scale]
        ).astype(np.float32)

    merged = {}
    for k, parts in groups.items():
        ps, ts = [], []
        vo = 0
        for p_arr, t_arr in parts:
            ps.append(normalize(p_arr))
            ts.append(t_arr + vo)
            vo += len(p_arr)
        merged[k] = (np.vstack(ps), np.vstack(ts))
    return merged


def classify_muscle_triangles(pos: np.ndarray, tris: np.ndarray) -> dict[str, np.ndarray]:
    v0, v1, v2 = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    cent = (v0 + v1 + v2) / 3.0
    fn = np.cross(v1 - v0, v2 - v0)
    fn_len = np.linalg.norm(fn, axis=1, keepdims=True)
    fn = fn / np.maximum(fn_len, 1e-8)

    x, y, z = cent[:, 0], cent[:, 1], cent[:, 2]
    ax = np.abs(x)
    nz = fn[:, 2]

    labels = np.full(len(tris), "base_other", dtype=object)

    # 1. Head & face (> 1.66) and feet (< 0.08) and hands
    # Arm line from shoulder (0.19, 1.48, 0.0) to wrist (0.47, 0.94, 0.04)
    arm_p0 = np.array([0.185, 1.485, 0.0], dtype=np.float32)
    arm_vec = np.array([0.285, -0.545, 0.04], dtype=np.float32)
    arm_len2 = float(np.dot(arm_vec, arm_vec))

    # Project |x|, y, z onto right-side A-pose arm axis
    rel = np.column_stack([ax, y, z]) - arm_p0
    t_arm = (rel @ arm_vec) / arm_len2
    proj = arm_p0 + t_arm[:, None] * arm_vec
    dist_arm = np.linalg.norm(np.column_stack([ax, y, z]) - proj, axis=1)

    # Upper & lower arm region: outside torso core
    in_arm = (ax > 0.175) & (y > 0.80) & (y < 1.56) & (t_arm >= -0.10) & (t_arm <= 1.22) & (dist_arm < 0.125)
    in_hand = in_arm & (t_arm > 0.96)
    in_forearm = in_arm & (t_arm > 0.56) & (t_arm <= 0.96)
    in_upper_arm = in_arm & (t_arm > 0.22) & (t_arm <= 0.56)
    in_shoulder = in_arm & (t_arm <= 0.22)

    labels[in_hand] = "base_other"
    labels[in_forearm] = "forearms"
    labels[in_upper_arm & ((z >= 0.005) | (nz > 0.20))] = "biceps"
    labels[in_upper_arm & ~((z >= 0.005) | (nz > 0.20))] = "triceps"
    labels[in_shoulder] = "shoulders"

    # 2. Neck & Traps (1.47 .. 1.66)
    in_neck_zone = (labels == "base_other") & (~in_arm) & (y >= 1.54) & (y <= 1.665) & (ax < 0.14)
    labels[in_neck_zone & (z >= -0.025)] = "neck"
    labels[in_neck_zone & (z < -0.025)] = "traps"

    # Upper traps collar band
    in_upper_trap = (labels == "base_other") & (~in_arm) & (y >= 1.47) & (y < 1.54) & (ax <= 0.175) & (z < -0.02)
    labels[in_upper_trap] = "traps"

    # 3. Torso (0.90 <= y < 1.54, not in arm)
    in_torso = (labels == "base_other") & (~in_arm) & (y >= 0.90) & (y < 1.54) & (ax <= 0.195)
    # Front torso
    front_torso = in_torso & ((z >= -0.005) | (nz > 0.25))
    labels[front_torso & (y >= 1.295)] = "chest"
    labels[front_torso & (y >= 0.98) & (y < 1.31) & (ax < 0.095)] = "abs"
    labels[front_torso & (y >= 0.98) & (y < 1.31) & (ax >= 0.095)] = "obliques"
    labels[front_torso & (y >= 0.90) & (y < 0.98) & (ax < 0.075)] = "abs"
    labels[front_torso & (y >= 0.90) & (y < 0.98) & (ax >= 0.075)] = "glutes"

    # Back torso
    back_torso = in_torso & ~front_torso
    labels[back_torso & (y >= 1.44)] = "traps"
    labels[back_torso & (y >= 1.21) & (y < 1.44)] = "lats"
    labels[back_torso & (y >= 1.03) & (y < 1.21)] = "lower_back"
    labels[back_torso & (y >= 0.90) & (y < 1.03)] = "glutes"

    # 4. Pelvis / Hip & Thighs & Calves (0.08 <= y < 0.90)
    in_hip_glute = (labels == "base_other") & (y >= 0.78) & (y < 0.90)
    labels[in_hip_glute & (z < 0.015)] = "glutes"
    labels[in_hip_glute & (z >= 0.015)] = "quads"

    in_thigh = (labels == "base_other") & (y >= 0.46) & (y < 0.78)
    labels[in_thigh & ((z >= -0.018) | (nz > 0.15))] = "quads"
    labels[in_thigh & ~((z >= -0.018) | (nz > 0.15))] = "hamstrings"

    in_calf = (labels == "base_other") & (y >= 0.08) & (y < 0.46)
    labels[in_calf] = "calves"

    # Extra catch: head/face above 1.665 & feet below 0.08 remain base_other
    out: dict[str, np.ndarray] = {}
    for k in MUSCLE_IDS + ["base_other"]:
        mask = labels == k
        if mask.any():
            out[k] = tris[mask]
    return out


def decimate_mesh(pos: np.ndarray, tris: np.ndarray, voxel_size: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Grid vertex clustering + smooth area-weighted vertex normals."""
    if len(tris) == 0:
        return np.zeros((0, 3), dtype=np.float32), np.zeros((0, 3), dtype=np.float32), np.zeros((0,), dtype=np.uint32)

    q = np.floor(pos / voxel_size).astype(np.int64)
    _, unique_idx, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)

    # Average positions inside each voxel cluster
    n_v = len(unique_idx)
    new_pos = np.zeros((n_v, 3), dtype=np.float64)
    counts = np.bincount(inv, minlength=n_v)
    np.add.at(new_pos, inv, pos)
    new_pos /= np.maximum(counts[:, None], 1)
    new_pos = new_pos.astype(np.float32)

    new_tris = inv[tris]
    valid = (new_tris[:, 0] != new_tris[:, 1]) & (new_tris[:, 1] != new_tris[:, 2]) & (new_tris[:, 0] != new_tris[:, 2])
    new_tris = new_tris[valid]
    if len(new_tris) == 0:
        return np.zeros((0, 3), dtype=np.float32), np.zeros((0, 3), dtype=np.float32), np.zeros((0,), dtype=np.uint32)

    # Re-compact only referenced vertices
    used_v, remapped = np.unique(new_tris.reshape(-1), return_inverse=True)
    new_pos = new_pos[used_v]
    new_tris = remapped.reshape(-1, 3).astype(np.uint32)

    # Smooth area-weighted normals
    v0, v1, v2 = new_pos[new_tris[:, 0]], new_pos[new_tris[:, 1]], new_pos[new_tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    norms = np.zeros_like(new_pos, dtype=np.float64)
    np.add.at(norms, new_tris[:, 0], fn)
    np.add.at(norms, new_tris[:, 1], fn)
    np.add.at(norms, new_tris[:, 2], fn)
    nlen = np.linalg.norm(norms, axis=1, keepdims=True)
    norms = (norms / np.maximum(nlen, 1e-8)).astype(np.float32)

    return new_pos, norms, new_tris.reshape(-1)


def render_preview(named_meshes: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]):
    PREVIEW_IMG.parent.mkdir(parents=True, exist_ok=True)
    W, H = 1280, 620
    img = Image.new("RGB", (W, H), (13, 17, 23))
    draw = ImageDraw.Draw(img)

    views = [
        ("FRONT (+Z)", 0, lambda p: (p[:, 0], p[:, 1], p[:, 2])),
        ("BACK (-Z)", 270, lambda p: (-p[:, 0], p[:, 1], -p[:, 2])),
        ("LEFT (-X)", 540, lambda p: (-p[:, 2], p[:, 1], -p[:, 0])),
        ("RIGHT (+X)", 810, lambda p: (p[:, 2], p[:, 1], p[:, 0])),
    ]
    scale = 540.0 / 1.85

    for title, ox, proj in views:
        draw.text((ox + 12, 8), title, fill=(230, 237, 243))
        zbuf = np.full((H, 265), -1e9, dtype=np.float32)
        pix = img.load()
        # Draw base first then muscles
        order = ["base_skeleton", "base_tracts", "base_other"] + MUSCLE_IDS
        for name in order:
            if name not in named_meshes:
                continue
            pos, _, idx = named_meshes[name]
            tris = idx.reshape(-1, 3)
            # Sample triangle centroids + vertices for dense crisp shading
            pts = np.vstack([pos, pos[tris].mean(axis=1)])
            ux, uy, uz = proj(pts)
            px = np.round(ux * scale + 132).astype(int)
            py = np.round(585 - uy * scale).astype(int)
            valid = (px >= 2) & (px < 263) & (py >= 26) & (py < H - 4)
            col = PALETTE[name]
            for x, y, z in zip(px[valid], py[valid], uz[valid]):
                if z > zbuf[y, x]:
                    zbuf[y, x] = z
                    pix[ox + int(x), int(y)] = col

    # Legend on the right (ox = 1090)
    lx, ly = 1095, 16
    draw.text((lx, ly), "MUSCLE LABELS", fill=(230, 237, 243))
    ly += 24
    for name in MUSCLE_IDS + ["base_skeleton", "base_tracts", "base_other"]:
        col = PALETTE[name]
        draw.rectangle([lx, ly + 2, lx + 16, ly + 14], fill=col)
        draw.text((lx + 24, ly), name, fill=(220, 226, 234))
        ly += 24

    img.save(PREVIEW_IMG)
    print("Saved 4-view inspection image:", PREVIEW_IMG)


def export_glb(named_meshes: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]):
    bin_chunks = bytearray()
    buffer_views = []
    accessors = []
    meshes = []
    nodes = []

    def append_bytes(b: bytes) -> tuple[int, int]:
        off = len(bin_chunks)
        bin_chunks.extend(b)
        while len(bin_chunks) % 4 != 0:
            bin_chunks.append(0)
        return off, len(b)

    order = ["base_skeleton", "base_tracts", "base_other"] + MUSCLE_IDS
    child_indices = []

    for name in order:
        if name not in named_meshes:
            continue
        pos, norm, idx = named_meshes[name]
        if len(pos) == 0 or len(idx) == 0:
            continue

        pos_off, pos_len = append_bytes(pos.astype(np.float32).tobytes())
        bv_pos = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": pos_off, "byteLength": pos_len, "target": 34962})

        norm_off, norm_len = append_bytes(norm.astype(np.float32).tobytes())
        bv_norm = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": norm_off, "byteLength": norm_len, "target": 34962})

        use_u16 = len(pos) < 65535
        idx_arr = idx.astype(np.uint16 if use_u16 else np.uint32)
        idx_off, idx_len = append_bytes(idx_arr.tobytes())
        bv_idx = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": idx_off, "byteLength": idx_len, "target": 34963})

        acc_pos = len(accessors)
        accessors.append(
            {
                "bufferView": bv_pos,
                "componentType": 5126,
                "count": int(len(pos)),
                "type": "VEC3",
                "min": [float(x) for x in pos.min(axis=0)],
                "max": [float(x) for x in pos.max(axis=0)],
            }
        )
        acc_norm = len(accessors)
        accessors.append({"bufferView": bv_norm, "componentType": 5126, "count": int(len(norm)), "type": "VEC3"})
        acc_idx = len(accessors)
        accessors.append(
            {
                "bufferView": bv_idx,
                "componentType": 5123 if use_u16 else 5125,
                "count": int(len(idx_arr)),
                "type": "SCALAR",
            }
        )

        node_name = name if name.startswith("base_") else f"muscle_{name}"
        mesh_idx = len(meshes)
        meshes.append(
            {
                "name": node_name,
                "primitives": [{"attributes": {"POSITION": acc_pos, "NORMAL": acc_norm}, "indices": acc_idx, "mode": 4}],
            }
        )
        node_idx = len(nodes)
        nodes.append({"name": node_name, "mesh": mesh_idx})
        child_indices.append(node_idx)

    root_idx = len(nodes)
    nodes.append({"name": "AnatomyRoot", "children": child_indices})

    gltf = {
        "asset": {"version": "2.0", "generator": "YOYG Anatomy Labeler"},
        "scene": 0,
        "scenes": [{"nodes": [root_idx]}],
        "nodes": nodes,
        "meshes": meshes,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_chunks)}],
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_chunks)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    json_hdr = struct.pack("<II", len(json_bytes), 0x4E4F534A)
    bin_hdr = struct.pack("<II", len(bin_chunks), 0x004E4942)
    glb_bytes = header + json_hdr + json_bytes + bin_hdr + bytes(bin_chunks)

    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    OUT_GLB.write_bytes(glb_bytes)
    b64 = base64.b64encode(glb_bytes).decode("ascii")
    OUT_JS.write_text(f'window.ANATOMY_GLB_BASE64 = "{b64}";\n', encoding="utf-8")
    print(f"Exported {OUT_GLB} ({len(glb_bytes)/1024:.1f} KB) and {OUT_JS} ({len(b64)/1024:.1f} KB)")


def main():
    merged = load_source_meshes()
    m_pos, m_tris = merged["Muscle"]
    muscle_groups = classify_muscle_triangles(m_pos, m_tris)

    named_meshes = {}
    total_tris = 0

    # Decimate skeleton/tracts slightly coarser than interactive muscles
    for base_key, out_name, vox in [
        ("Skeleton", "base_skeleton", 0.013),
        ("Tract", "base_tracts", 0.013),
    ]:
        p_arr, t_arr = merged[base_key]
        dp, dn, di = decimate_mesh(p_arr, t_arr, vox)
        named_meshes[out_name] = (dp, dn, di)
        total_tris += len(di) // 3

    # Merge Other + Muscle base_other
    op, ot = merged["Other"]
    bo_tris = muscle_groups.pop("base_other", np.zeros((0, 3), dtype=np.int32))
    comb_pos = np.vstack([op, m_pos])
    comb_tris = np.vstack([ot, bo_tris + len(op)]) if len(bo_tris) else ot
    dp, dn, di = decimate_mesh(comb_pos, comb_tris, 0.014)
    named_meshes["base_other"] = (dp, dn, di)
    total_tris += len(di) // 3

    for mid in MUSCLE_IDS:
        t_arr = muscle_groups.get(mid)
        if t_arr is None or len(t_arr) == 0:
            print(f"WARNING: muscle {mid} has 0 triangles!")
            continue
        dp, dn, di = decimate_mesh(m_pos, t_arr, 0.0105)
        named_meshes[mid] = (dp, dn, di)
        nt = len(di) // 3
        total_tris += nt
        print(f"  {mid:12s}: {nt:5d} tris")

    print(f"Total decimated triangles: {total_tris}")
    render_preview(named_meshes)
    export_glb(named_meshes)


if __name__ == "__main__":
    main()
