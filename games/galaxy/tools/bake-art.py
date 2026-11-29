#!/usr/bin/env python3
"""Bake top-level art (art-src/<name>.png, git-ignored) to committed WebP in art/<name>.webp.
Usage: python3 games/galaxy/tools/bake-art.py ship-colony starbase-1 ...  (no args = every art-src/*.png whose art/*.webp is missing)
Sizes: starbase* 256 px, everything else keeps its source size (ships are authored at their in-game size)."""
import pathlib, sys
from PIL import Image
G = pathlib.Path(__file__).resolve().parent.parent
SRC, DST = G / 'art-src', G / 'art'
names = sys.argv[1:] or [f.stem for f in SRC.glob('*.png') if not f.name.startswith('_') and not (DST / (f.stem + '.webp')).exists()]
for n in names:
    im = Image.open(SRC / (n + '.png')).convert('RGBA')
    px = 256 if n.startswith('starbase') else im.width
    if im.width > px: im = im.resize((px, round(im.height * px / im.width)), Image.LANCZOS)
    out = DST / (n + '.webp'); im.save(out, 'WEBP', quality=82, alpha_quality=90, method=6)
    print(f'{n}: {im.size} {out.stat().st_size // 1024} KB')
