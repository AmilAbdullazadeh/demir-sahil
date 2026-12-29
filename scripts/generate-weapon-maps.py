#!/usr/bin/env python3
"""Generate seamlessly tileable 512x512 two-scale PBR PNG maps for weapons.

Outputs to public/textures/weapons/:
  - gunmetal_albedo.png     (neutral brushed anodized steel albedo + crevice AO + edge wear)
  - gunmetal_normal.png     (two-scale tangent-space RGB normal map, OpenGL +Y)
  - gunmetal_roughness.png  (grayscale physical roughness with worn-edge contrast)
  - polymer_albedo.png      (neutral glass-filled tactical polymer albedo + crevice AO + edge wear)
  - polymer_normal.png      (two-scale tangent-space RGB normal map, OpenGL +Y)
  - polymer_roughness.png   (grayscale physical roughness with worn-edge contrast)

Combines two explicit spatial scales per material via wrapped Sobel normal
blending: macro CNC seams, hex socket rivets, and machined flutes/mold grooves,
layered with micro brushed anodized grain or glass-filled polymer pebble stipple.

Uses pure Python 3 + Pillow (no numpy required).
"""

from __future__ import annotations

import math
import random
from pathlib import Path
from PIL import Image

SIZE = 512
OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "textures" / "weapons"


def clamp_u8(val: float) -> int:
    if val <= 0.0:
        return 0
    if val >= 255.0:
        return 255
    return int(val + 0.5)


def clamp01(val: float) -> float:
    if val <= 0.0:
        return 0.0
    if val >= 1.0:
        return 1.0
    return val


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = clamp01((x - edge0) / max(1e-6, edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def hex_distance(dx: float, dy: float) -> float:
    """Flat-top regular hexagon signed-radius metric centered at origin."""
    ax = abs(dx)
    ay = abs(dy)
    return max(ax * 0.8660254 + ay * 0.5, ay)


def sobel_slopes(height: list[float], size: int) -> tuple[list[float], list[float]]:
    """Compute seamlessly wrapped horizontal/vertical height gradients via Sobel."""
    n = size * size
    dx_out = [0.0] * n
    dy_out = [0.0] * n
    for y in range(size):
        ym = ((y - 1) % size) * size
        y0 = y * size
        yp = ((y + 1) % size) * size
        for x in range(size):
            xm = (x - 1) % size
            xp = (x + 1) % size

            tl = height[ym + xm]
            tc = height[ym + x]
            tr = height[ym + xp]
            ml = height[y0 + xm]
            mr = height[y0 + xp]
            bl = height[yp + xm]
            bc = height[yp + x]
            br = height[yp + xp]

            idx = y0 + x
            dx_out[idx] = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl)
            dy_out[idx] = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr)
    return dx_out, dy_out


def save_two_scale_normal_png(
    macro_height: list[float],
    micro_height: list[float],
    size: int,
    macro_strength: float,
    micro_strength: float,
    out_path: Path,
) -> None:
    """Blend two explicit spatial-scale normal layers in OpenGL +Y tangent space."""
    mdx, mdy = sobel_slopes(macro_height, size)
    fdx, fdy = sobel_slopes(micro_height, size)
    n = size * size
    pixels = bytearray(n * 3)
    idx_out = 0
    for i in range(n):
        # OpenGL tangent-space convention: +X right, +Y up, +Z out
        mnx = -mdx[i] * macro_strength
        mny = mdy[i] * macro_strength
        mnz = 1.0
        minv = 1.0 / math.sqrt(mnx * mnx + mny * mny + mnz * mnz)
        mnx *= minv
        mny *= minv
        mnz *= minv

        fnx = -fdx[i] * micro_strength
        fny = fdy[i] * micro_strength
        fnz = 1.0
        finv = 1.0 / math.sqrt(fnx * fnx + fny * fny + fnz * fnz)
        fnx *= finv
        fny *= finv
        fnz *= finv

        # Whiteout / detail-oriented normal combination
        nx = mnx + fnx
        ny = mny + fny
        nz = mnz * fnz
        inv_len = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)

        pixels[idx_out] = clamp_u8((nx * inv_len * 0.5 + 0.5) * 255.0)
        pixels[idx_out + 1] = clamp_u8((ny * inv_len * 0.5 + 0.5) * 255.0)
        pixels[idx_out + 2] = clamp_u8((nz * inv_len * 0.5 + 0.5) * 255.0)
        idx_out += 3

    img = Image.frombytes("RGB", (size, size), bytes(pixels))
    img.save(out_path, "PNG", optimize=True, compress_level=9)


def save_gray(values: list[float], size: int, out_path: Path) -> None:
    buf = bytes(clamp_u8(v * 255.0) for v in values)
    img = Image.frombytes("L", (size, size), buf)
    img.save(out_path, "PNG", optimize=True, compress_level=9)


def save_rgb(values: list[int], size: int, out_path: Path) -> None:
    img = Image.frombytes("RGB", (size, size), bytes(values))
    img.save(out_path, "PNG", optimize=True, compress_level=9)


def generate_gunmetal() -> None:
    rng = random.Random(40412026)
    size = SIZE
    n = size * size

    macro_h = [0.5] * n
    micro_h = [0.5] * n
    ao = [1.0] * n
    wear = [0.0] * n
    rough = [0.33] * n

    # --- MICRO SCALE: brushed anodized grain + directional machining scratches ---
    row_grain = [0.0] * size
    for y in range(size):
        wave = (
            0.38 * math.sin(2.0 * math.pi * y / 16.0)
            + 0.24 * math.sin(2.0 * math.pi * y / 8.0 + 1.1)
            + 0.18 * math.cos(2.0 * math.pi * y / 32.0 + 0.4)
        )
        row_grain[y] = rng.uniform(-1.0, 1.0) * 0.58 + wave * 0.42

    for y in range(size):
        base_g = row_grain[y]
        row_off = y * size
        phase_a = rng.uniform(0.0, 2.0 * math.pi)
        freq_a = rng.choice([2, 3, 4, 6])
        amp_a = rng.uniform(0.008, 0.020)
        for x in range(size):
            mod = amp_a * math.sin(2.0 * math.pi * freq_a * x / size + phase_a)
            fine = base_g * 0.032 + mod
            micro_h[row_off + x] = clamp01(0.5 + fine)
            rough[row_off + x] = clamp01(0.32 - fine * 1.45)

    # Tileable micro-scratches (mostly horizontal lathe/mill passes, few angled wear marks)
    for i in range(440):
        sx = rng.randrange(size)
        sy = rng.randrange(size)
        length = rng.randint(18, 92)
        slope = 0.0 if i < 355 else rng.uniform(-0.18, 0.18)
        bright = rng.random() > 0.36
        strength = rng.uniform(0.028, 0.075) * (1.0 if bright else -1.0)
        for s in range(length):
            px = (sx + s) % size
            py = int(sy + s * slope) % size
            t = math.sin(math.pi * s / max(1, length - 1))
            idx = py * size + px
            micro_h[idx] = clamp01(micro_h[idx] + strength * t)
            if bright:
                wear[idx] = min(0.75, wear[idx] + 0.30 * t)
                rough[idx] = clamp01(rough[idx] - 0.09 * t)
            else:
                ao[idx] = max(0.45, ao[idx] - 0.09 * t)
                rough[idx] = clamp01(rough[idx] + 0.10 * t)

    # --- MACRO SCALE: machined flutes/grooves, CNC panel seams, hex socket rivets ---
    # Shallow horizontal machined relief flutes in upper & lower bands
    for center_y in (96, 128, 384, 416):
        half_w = 10
        for dy in range(-half_w, half_w + 1):
            y = (center_y + dy) % size
            row_off = y * size
            u = abs(dy) / half_w
            if u < 0.72:
                # Recessed flute channel with flat floor and sloped walls
                t = 1.0 - smoothstep(0.48, 0.72, u)
                h_delta = -0.22 * t
                ao_mul = 1.0 - 0.28 * t
                r_add = 0.14 * t
                w_add = -0.10 * t
            else:
                # Chamfered flute lip catching bright edge wear
                t = 1.0 - abs(u - 0.85) / 0.15
                t = max(0.0, t)
                h_delta = 0.045 * t
                ao_mul = 1.0
                r_add = -0.11 * t
                w_add = 0.36 * t
            for x in range(size):
                idx = row_off + x
                macro_h[idx] = clamp01(macro_h[idx] + h_delta)
                ao[idx] *= ao_mul
                rough[idx] = clamp01(rough[idx] + r_add)
                wear[idx] = max(-0.4, min(0.8, wear[idx] + w_add))

    # Main horizontal CNC panel seam at y=256 (and subtle edge bevel)
    for sr in (256,):
        for dy in range(-5, 6):
            y = (sr + dy) % size
            row_off = y * size
            ad = abs(dy)
            if ad == 0:
                depth, ao_mul, r_add, w_add = -0.38, 0.42, 0.34, -0.30
            elif ad == 1:
                depth, ao_mul, r_add, w_add = -0.26, 0.58, 0.24, -0.18
            elif ad == 2:
                depth, ao_mul, r_add, w_add = -0.07, 0.82, 0.06, 0.08
            elif ad == 3:
                depth, ao_mul, r_add, w_add = 0.065, 1.0, -0.12, 0.44
            else:
                depth, ao_mul, r_add, w_add = 0.025, 1.0, -0.05, 0.16
            for x in range(size):
                idx = row_off + x
                macro_h[idx] = clamp01(macro_h[idx] + depth)
                ao[idx] *= ao_mul
                rough[idx] = clamp01(rough[idx] + r_add)
                wear[idx] = max(-0.4, min(0.8, wear[idx] + w_add))

    # Vertical CNC panel cross-seams at x=0 and x=256
    for sc in (0, 256):
        for dx in range(-4, 5):
            x = (sc + dx) % size
            ad = abs(dx)
            if ad == 0:
                depth, ao_mul, r_add, w_add = -0.30, 0.48, 0.30, -0.26
            elif ad == 1:
                depth, ao_mul, r_add, w_add = -0.17, 0.68, 0.18, -0.12
            elif ad == 2:
                depth, ao_mul, r_add, w_add = 0.055, 1.0, -0.10, 0.36
            else:
                depth, ao_mul, r_add, w_add = 0.02, 1.0, -0.04, 0.12
            for y in range(size):
                idx = y * size + x
                macro_h[idx] = clamp01(macro_h[idx] + depth)
                ao[idx] *= ao_mul
                rough[idx] = clamp01(rough[idx] + r_add)
                wear[idx] = max(-0.4, min(0.8, wear[idx] + w_add))

    # Countersunk hex socket cap rivets along both sides of the CNC panel seams
    rivet_centers = [
        (48, 232), (208, 232), (304, 232), (464, 232),
        (48, 280), (208, 280), (304, 280), (464, 280),
        (128, 32), (384, 32), (128, 480), (384, 480),
    ]
    r_outer = 8.5
    for cx, cy in rivet_centers:
        for dy in range(-10, 11):
            y = (cy + dy) % size
            row_off = y * size
            for dx in range(-10, 11):
                x = (cx + dx) % size
                dist = math.sqrt(dx * dx + dy * dy)
                if dist > r_outer:
                    continue
                idx = row_off + x
                u = dist / r_outer
                if u > 0.78:
                    # Deep countersunk pocket ring
                    t = 1.0 - abs(u - 0.89) / 0.11
                    macro_h[idx] = clamp01(macro_h[idx] - 0.28 * max(0.25, t))
                    ao[idx] *= lerp(0.82, 0.46, max(0.0, t))
                    rough[idx] = clamp01(rough[idx] + 0.24)
                    wear[idx] = min(wear[idx], -0.22)
                else:
                    # Flat-chamfered hex screw head with crisp outer rim wear
                    h_dist = hex_distance(dx, dy)
                    if h_dist < 3.1:
                        # Deep recessed hex socket
                        macro_h[idx] = 0.18
                        ao[idx] *= 0.38
                        rough[idx] = 0.74
                        wear[idx] = -0.32
                    elif h_dist < 3.9:
                        # Sharp inner socket chamfer
                        macro_h[idx] = 0.62
                        ao[idx] *= 0.88
                        rough[idx] = 0.18
                        wear[idx] = 0.48
                    else:
                        # Machined fastener flange crown
                        rim = smoothstep(0.56, 0.77, u)
                        macro_h[idx] = clamp01(0.66 - rim * 0.14)
                        ao[idx] *= lerp(1.0, 0.86, rim)
                        rough[idx] = clamp01(0.20 + (1.0 - rim) * 0.06)
                        wear[idx] = max(wear[idx], 0.26 + rim * 0.22)

    # Combine albedo with subtle macro panel tonal break, crevice AO & edge wear
    albedo = [0] * (n * 3)
    for y in range(size):
        sy_term = math.sin(2.0 * math.pi * y / size)
        row_off = y * size
        for x in range(size):
            sx_term = math.cos(2.0 * math.pi * x / size)
            macro_tone = (sy_term * sx_term) * 0.022 + math.sin(4.0 * math.pi * y / size + 0.6) * 0.014
            idx = row_off + x
            h_combo = (macro_h[idx] - 0.5) * 0.28 + (micro_h[idx] - 0.5) * 0.55
            lum = (0.815 + macro_tone + h_combo + wear[idx] * 0.15) * (0.48 + 0.52 * ao[idx])
            lum = max(0.24, min(0.97, lum))
            out_i = idx * 3
            albedo[out_i] = clamp_u8((lum - 0.012) * 255.0)
            albedo[out_i + 1] = clamp_u8((lum + 0.002) * 255.0)
            albedo[out_i + 2] = clamp_u8((lum + 0.024) * 255.0)

    save_rgb(albedo, size, OUT_DIR / "gunmetal_albedo.png")
    save_two_scale_normal_png(
        macro_h,
        micro_h,
        size,
        macro_strength=3.1,
        micro_strength=1.55,
        out_path=OUT_DIR / "gunmetal_normal.png",
    )
    # Keep high dynamic range between worn edges (~0.16) and matte crevices (~0.72)
    save_gray([clamp01(v * 0.90 + 0.05) for v in rough], size, OUT_DIR / "gunmetal_roughness.png")


def generate_polymer() -> None:
    rng = random.Random(88212026)
    size = SIZE
    n = size * size

    # Tileable pebble stipple cell grid (64x64 cells = 8px spacing)
    cell = 8
    grid = size // cell
    cell_jx = [0.0] * (grid * grid)
    cell_jy = [0.0] * (grid * grid)
    cell_h = [0.0] * (grid * grid)
    for gi in range(grid * grid):
        cell_jx[gi] = rng.uniform(0.22, 0.78)
        cell_jy[gi] = rng.uniform(0.22, 0.78)
        cell_h[gi] = rng.uniform(0.68, 1.0)

    # Finer glass-filled matte grain table (64x64 smooth bilinear base reduces PNG entropy)
    f_cell = 8
    f_grid = size // f_cell
    f_val = [rng.uniform(-1.0, 1.0) for _ in range(f_grid * f_grid)]

    macro_h = [0.5] * n
    micro_h = [0.5] * n
    ao = [1.0] * n
    wear = [0.0] * n
    rough = [0.64] * n

    # --- MACRO SCALE: molded panel seams, grip ribbing channels & hex ejector bosses ---
    for y in range(size):
        row_off = y * size
        # Horizontal mold-line channel every 128px with beveled edge lip
        rib_d = min(y % 128, 128 - (y % 128))
        if rib_d == 0:
            rh, r_ao, r_r, r_w = -0.26, 0.62, 0.22, -0.18
        elif rib_d == 1:
            rh, r_ao, r_r, r_w = -0.16, 0.76, 0.14, -0.06
        elif rib_d == 2:
            rh, r_ao, r_r, r_w = -0.03, 0.92, 0.02, 0.06
        elif rib_d == 3:
            rh, r_ao, r_r, r_w = 0.06, 1.0, -0.12, 0.30
        else:
            rh, r_ao, r_r, r_w = 0.0, 1.0, 0.0, 0.0

        broad_y = math.sin(2.0 * math.pi * y / 256.0)
        for x in range(size):
            idx = row_off + x
            # Subtle vertical parting seam every 256px
            vx_d = min(x % 256, 256 - (x % 256))
            vh, v_ao, v_r, v_w = 0.0, 1.0, 0.0, 0.0
            if vx_d == 0:
                vh, v_ao, v_r, v_w = -0.18, 0.70, 0.16, -0.10
            elif vx_d == 1:
                vh, v_ao, v_r, v_w = -0.08, 0.86, 0.08, 0.0
            elif vx_d == 2:
                vh, v_ao, v_r, v_w = 0.04, 1.0, -0.09, 0.22

            broad = broad_y * math.cos(2.0 * math.pi * x / 256.0) * 0.018
            macro_h[idx] = clamp01(0.5 + rh + vh + broad)
            ao[idx] = r_ao * v_ao
            rough[idx] = clamp01(0.65 + r_r + v_r + broad * 1.4)
            wear[idx] = r_w + v_w

    # Recessed polymer hex mold-pins along seams (tactile hard-surface cues)
    pin_centers = [(64, 128), (192, 128), (320, 128), (448, 128), (64, 384), (192, 384), (320, 384), (448, 384)]
    for cx, cy in pin_centers:
        for dy in range(-9, 10):
            y = (cy + dy) % size
            row_off = y * size
            for dx in range(-9, 10):
                x = (cx + dx) % size
                dist = math.sqrt(dx * dx + dy * dy)
                if dist > 7.5:
                    continue
                idx = row_off + x
                u = dist / 7.5
                if u > 0.78:
                    macro_h[idx] = clamp01(macro_h[idx] - 0.19)
                    ao[idx] *= 0.62
                    rough[idx] = clamp01(rough[idx] + 0.18)
                    wear[idx] = -0.14
                else:
                    hd = hex_distance(dx, dy)
                    if hd < 2.6:
                        macro_h[idx] = 0.26
                        ao[idx] *= 0.54
                        rough[idx] = 0.78
                        wear[idx] = -0.22
                    else:
                        rim = smoothstep(0.55, 0.76, u)
                        macro_h[idx] = clamp01(0.58 - rim * 0.08)
                        ao[idx] *= lerp(1.0, 0.88, rim)
                        rough[idx] = clamp01(0.46 + (1.0 - rim) * 0.08)
                        wear[idx] = max(wear[idx], 0.22 + rim * 0.16)

    # --- MICRO SCALE: crisp glass-filled polymer pebble stipple + subtle diamond knurl ---
    for y in range(size):
        row_off = y * size
        gy = y // cell
        ly = (y % cell) / cell
        fgy = y // f_cell
        fly = (y % f_cell) / f_cell
        fgy1 = (fgy + 1) % f_grid
        for x in range(size):
            gx = x // cell
            lx = (x % cell) / cell
            fgx = x // f_cell
            flx = (x % f_cell) / f_cell
            fgx1 = (fgx + 1) % f_grid

            best_d2 = 9.0
            best_h = 0.85
            for oy in (-1, 0, 1):
                ny_g = (gy + oy) % grid
                for ox in (-1, 0, 1):
                    nx_g = (gx + ox) % grid
                    gi = ny_g * grid + nx_g
                    dx = (ox + cell_jx[gi]) - lx
                    dy = (oy + cell_jy[gi]) - ly
                    d2 = dx * dx + dy * dy
                    if d2 < best_d2:
                        best_d2 = d2
                        best_h = cell_h[gi]

            d = math.sqrt(best_d2)
            dome = max(0.0, 1.0 - (d / 0.60) ** 2)
            pebble = (dome * dome * best_h - 0.36) * 0.22

            # Subtle molded diamond micro-texture
            diag = math.sin(2.0 * math.pi * (x + y) / 16.0) * math.sin(2.0 * math.pi * (x - y) / 16.0)
            diamond = diag * 0.042

            g00 = f_val[fgy * f_grid + fgx]
            g10 = f_val[fgy * f_grid + fgx1]
            g01 = f_val[fgy1 * f_grid + fgx]
            g11 = f_val[fgy1 * f_grid + fgx1]
            grain = lerp(lerp(g00, g10, flx), lerp(g01, g11, flx), fly) * 0.036

            idx = row_off + x
            mh = clamp01(0.5 + pebble + diamond + grain)
            micro_h[idx] = mh

            # Raised pebble crowns catch slightly smoother satin sheen; troughs stay chalky matte
            r_val = clamp01(rough[idx] - (mh - 0.5) * 0.52)
            rough[idx] = r_val
            if mh > 0.54:
                wear[idx] += (mh - 0.54) * 0.35
            else:
                ao[idx] *= 1.0 - (0.54 - mh) * 0.38

    # High neutral brightness so White / Olive / Sand / Black / Pink tints remain vibrant
    albedo = [0] * (n * 3)
    for i in range(n):
        h_combo = (macro_h[i] - 0.5) * 0.22 + (micro_h[i] - 0.5) * 0.24
        lum = (0.915 + h_combo + wear[i] * 0.08) * (0.66 + 0.34 * ao[i])
        lum = max(0.54, min(0.99, lum))
        u = clamp_u8(lum * 255.0)
        out_i = i * 3
        albedo[out_i] = u
        albedo[out_i + 1] = u
        albedo[out_i + 2] = clamp_u8(min(255.0, lum * 255.0 + 1.5))

    save_rgb(albedo, size, OUT_DIR / "polymer_albedo.png")
    save_two_scale_normal_png(
        macro_h,
        micro_h,
        size,
        macro_strength=2.55,
        micro_strength=1.55,
        out_path=OUT_DIR / "polymer_normal.png",
    )
    save_gray([clamp01(0.46 + (v - 0.44) * 0.78) for v in rough], size, OUT_DIR / "polymer_roughness.png")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    generate_gunmetal()
    generate_polymer()

    total = 0
    print(f"Generated weapon PBR maps in {OUT_DIR}:")
    for p in sorted(OUT_DIR.glob("*.png")):
        sz = p.stat().st_size
        total += sz
        print(f"  {p.name:28s} {sz / 1024:7.1f} KB")
    print(f"Total PNG size: {total / 1024:.1f} KB ({total / (1024 * 1024):.3f} MB)")


if __name__ == "__main__":
    main()
