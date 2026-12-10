"""
把官方节点边框图集 `frame.webp` 按 `data/node-frame-atlas.json` 的坐标裁成单张 PNG。

来源说明：节点外框（PassiveSkillScreenPassiveFrame* 等）在 dat 表里登记得很清楚
（PassiveSkillTreeUIArt.PassiveFrame / PassiveSkillTreeNodeFrameArt），但本机客户端包
缺少整棵 `Art/2DArt/UIImages/InGame/` 子树（流式资源没有落地），
所以改用官方天赋页（腾讯官方工具）同一套图集，键名与 GGPK 的 art key 一一对应。

    python scripts/build-node-frames.py
"""
import json
import urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ATLAS = ROOT / 'data' / 'node-frame-atlas.json'
CACHE = ROOT / '.cache' / 'wegame'
OUT = ROOT / 'data' / 'icons' / 'official' / 'frame'


def main() -> None:
    atlas = json.loads(ATLAS.read_text(encoding='utf-8'))
    CACHE.mkdir(parents=True, exist_ok=True)
    source = CACHE / atlas['source']
    if not source.exists():
        print(f'下载 {atlas["sourceUrl"]}')
        urllib.request.urlretrieve(atlas['sourceUrl'], source)

    sheet = Image.open(source).convert('RGBA')
    OUT.mkdir(parents=True, exist_ok=True)
    written = 0
    for key, rect in atlas['coords'].items():
        box = (rect['x'], rect['y'], rect['x'] + rect['w'], rect['y'] + rect['h'])
        sheet.crop(box).save(OUT / f'{key}.png')
        written += 1
    print(f'裁出 {written} 张节点边框 → {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()