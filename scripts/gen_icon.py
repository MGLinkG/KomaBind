#!/usr/bin/env python3
"""生成 KomaBind 应用图标：蓝紫→青渐变圆角方块 + 2x2 漫画分镜网格。

仅用 Python 标准库，无需 Pillow。输出 src-tauri/icons/icon.png (1024x1024)。
用法：python3 scripts/gen_icon.py
"""
import os
import struct
import zlib

SIZE = 1024
PRIMARY = (108, 99, 255)    # #6C63FF
SECONDARY = (62, 207, 207)  # #3ECFCF
OUT = os.path.join(os.path.dirname(__file__), "..", "src-tauri", "icons", "icon.png")


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def in_rrect(px, py, x0, y0, x1, y1, r):
    if px < x0 or px > x1 or py < y0 or py > y1:
        return False
    if (x0 + r <= px <= x1 - r) or (y0 + r <= py <= y1 - r):
        return True
    cx = x0 + r if px < x0 + r else x1 - r
    cy = y0 + r if py < y0 + r else y1 - r
    return (px - cx) ** 2 + (py - cy) ** 2 <= r * r


# 2x2 网格小方块
cell = SIZE * 0.20
gap = SIZE * 0.07
total = 2 * cell + gap
start = (SIZE - total) / 2
cell_r = SIZE * 0.05
cells = []
for i in range(2):
    for j in range(2):
        x0 = start + i * (cell + gap)
        y0 = start + j * (cell + gap)
        cells.append((x0, y0, x0 + cell, y0 + cell))

bg_r = SIZE * 0.225  # 外框圆角

rows = bytearray()
for y in range(SIZE):
    rows.append(0)  # filter type 0
    for x in range(SIZE):
        if not in_rrect(x, y, 0, 0, SIZE - 1, SIZE - 1, bg_r):
            rows += bytes((0, 0, 0, 0))
            continue
        t = (x + y) / (2 * SIZE)
        col = lerp(PRIMARY, SECONDARY, t)
        white = any(in_rrect(x, y, cx0, cy0, cx1, cy1, cell_r) for (cx0, cy0, cx1, cy1) in cells)
        if white:
            rows += bytes((255, 255, 255, 255))
        else:
            rows += bytes((col[0], col[1], col[2], 255))


def chunk(tag, data):
    return (
        struct.pack(">I", len(data))
        + tag
        + data
        + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


png = b"\x89PNG\r\n\x1a\n"
png += chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0))
png += chunk(b"IDAT", zlib.compress(bytes(rows), 9))
png += chunk(b"IEND", b"")

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "wb") as f:
    f.write(png)
print(f"written: {os.path.abspath(OUT)} ({len(png)} bytes)")
