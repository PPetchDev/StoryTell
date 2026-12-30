"""Makes the picture files of the painted Room Valcrest (.scratch/painted-rooms/spec.md) from its original art.

    python apps/web/scripts/painted-room-art.py "<folder with bake.py and the painted sheets>"

Needs Python with Pillow, numpy and scipy (nothing the app itself uses). The original art is 100 MB and stays out
of the repo: it is valcrest-fix-1/source, whose own bake.py draws the ground, the houses and the loose things, with
the townspeople seen from the front and from behind in valcrest-fix-1/art/people beside it. A Place of the town kit has
the same folders, drawn already; with a people.json in art/people it brings its own people.
That runs in a temporary copy; this script then packs what it drew into public/room/painted/<key>/:

    background.webp   the ground and the houses
    glow.webp         light from the windows, a quarter of the background's size: it is a soft blur
    water.webp        where the river is, a quarter of the background's size
    fountain.webp     the fountain's water: red where it falls, green where it lies (only for a Place with a fountain)
    things-4.webp     every loose thing and townsperson, with air around each, so a small copy never mixes two
    things-4.json     where each lies in it, and where the middle of a thing's painted base is
    opening-2.webp    a small blurred picture of what the Room opens on, shown while the rest comes; indoors only the dark around it

/room/ is kept by a browser for a year: a changed picture needs a new key, so a new folder, or for the things alone the
next number (THINGS and OPENING, and in components/map/painted/files.ts).

A Place indoors has its window glass, sun and fire beside these, made by the town kit.

The start is read from the Place's data: <key>.ts beside the folder, else the API's own copy.
"""
import argparse, importlib, json, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd

WEB = Path(__file__).resolve().parent.parent
DATA = WEB.parent / 'api' / 'src' / 'model' / 'stage' / 'painted'
# Air around each picture of the atlas (AIR in components/map/painted/painter.ts). The drawing blurs with copies up to
# 8 times smaller, and the wind moves leaves up to 9 px out of their own picture.
AIR = 12
ATLAS_WIDTH = 2048
THINGS = 'things-4'
OPENING = 'opening-2'

# The townspeople's sheets: the rows of each (first and last px, top of the head, soles), who is in it and how tall, in cm.
SHEETS = [
    ('p_npc1.png', [(20, 330, 40, 304), (350, 655, 376, 631), (680, 1010, 726, 993)], ['market', 'smith', 'guard'], [163, 176, 180]),
    ('p_npc2.png', [(10, 330, 26, 306), (350, 655, 371, 636), (690, 1010, 714, 992)], ['lady', 'scholar', 'sister'], [174, 180, 167]),
    ('p_npc3.png', [(15, 330, 34, 307), (355, 655, 374, 635), (695, 1010, 716, 994)], ['docker', 'baker', 'courier'], [172, 170, 172]),
]
# The same person in other clothes: how far the cloth's hue turns. The market woman's skirt and the smith's vest are
# found by where they are instead (other_clothes).
OTHER_CLOTHES = {'market': 0, 'smith': 0, 'lady': 96, 'scholar': 150}
# The other market woman's skirt where the light falls on it, and how bright the painted green is there.
WINE, GREEN_LIGHT = (107, 53, 64), 78
PERSON_PX = 112
CM_TO_PX = 0.376
# A Place that brings its own people: a folder with each of these pictures of everybody in its people.json.
FRAMES = [*'01234567', 'S0', 'S1', 'S2', 'N0', 'N1', 'N2']


def wine_skirt(picture):
    """The skirt is so grey a green that its folds have no hue: whatever is dull and dark below the waist, in one piece."""
    pixels = np.asarray(picture).astype(int).copy()
    red, green = pixels[..., 0], pixels[..., 1]
    bright, chroma = pixels[..., :3].max(2), np.ptp(pixels[..., :3], axis=2)
    rows = np.flatnonzero((pixels[..., 3] > 60).any(1))
    away = ((np.arange(len(pixels)) - rows[0]) / (rows[-1] - rows[0] + 1))[:, None]
    below = (away > 0.44) & (away < 0.88) & (pixels[..., 3] > 60)
    dull = below & (bright >= 22) & (bright < 112) & ((chroma <= 14) | (green >= red - 2))
    pieces, count = nd.label(dull, np.ones((3, 3)))
    skirt = np.isin(pieces, [one for one in range(1, count + 1) if (pieces == one).sum() > 30])
    # And its edge, where it mixes with the outline.
    skirt = nd.binary_dilation(skirt, iterations=1, mask=skirt | (below & (bright < 70) & (chroma <= 24)))
    pixels[..., :3] = np.where(skirt[..., None], np.minimum(np.array(WINE) * bright[..., None] / GREEN_LIGHT, 255), pixels[..., :3])
    return Image.fromarray(pixels.astype(np.uint8), 'RGBA')


def other_clothes(name, picture):
    hsv = np.asarray(picture.convert('RGB').convert('HSV')).copy()
    hue, saturation, value = hsv[..., 0].astype(int), hsv[..., 1].copy(), hsv[..., 2]
    # With the purple of its own dark edges, or that stays behind as a line of specks.
    cloth = (hue > 70) & (hue < (200 if name == 'lady' else 220)) & (saturation > 40)
    hsv[..., 0] = np.where(cloth, (hue + OTHER_CLOTHES[name]) % 256, hue)
    if name == 'lady':
        # Her blue and the orange of the trim mix to purple where they meet, and her belt is purple: as brown as the dress. Not the boots.
        mixed = (hue >= 200) & (hue < 235) & (saturation > 40)
        mixed[int(len(mixed) * 0.8):] = False
        hsv[..., 0] = np.where(mixed, 4, hsv[..., 0])
    if name == 'market':
        return wine_skirt(picture)
    if name == 'smith':
        # The vest is leather brown, as the boots are, and near the hands' red: only what is in the middle of the upper body.
        brown = (hue < 18) & (saturation > 100) & (value > 45) & (value < 185) & (np.asarray(picture.getchannel('A')) > 60)
        rows = np.flatnonzero((np.asarray(picture.getchannel('A')) > 60).any(1))
        top, height, width = rows[0], rows[-1] - rows[0] + 1, brown.shape[1]
        brown[:top + int(height * 0.2)] = brown[top + int(height * 0.56):] = False
        pieces, count = nd.label(brown)
        vest = np.zeros_like(brown)
        shoulders = np.flatnonzero(brown[top + int(height * 0.26):top + int(height * 0.4)].any(0))
        middle = (shoulders[0] + shoulders[-1]) / 2
        for one in range(1, count + 1):
            lines, columns = np.nonzero(pieces == one)
            # Between the vest and its hem is the belt: its buckle stays as it is.
            belt = 0.41 < (lines.mean() - top) / height < 0.465
            if len(columns) > 12 and abs(columns.mean() - middle) < width * 0.2 and not belt:
                vest |= pieces == one
        # Its folds are darker and redder than the leather, like the belt: those that touch the vest above and below that.
        away = (np.arange(len(vest)) - top) / height
        folds = ((hue < 18) | (hue > 235)) & (saturation > 100) & (value > 25) & (value < 185) & (np.asarray(picture.getchannel('A')) > 60)
        folds &= (((away > 0.2) & (away < 0.41)) | ((away > 0.47) & (away < 0.56)))[:, None]
        vest = nd.binary_dilation(vest, iterations=3, mask=folds | vest)
        hsv[..., 0] = np.where(vest, 150, hue)
        hsv[..., 1] = np.where(vest, 90, saturation)
    out = Image.fromarray(hsv, 'HSV').convert('RGB')
    out.putalpha(picture.getchannel('A'))
    return out


def straight(folder):
    """The same people seen from the front (s) and from behind (n): a step, standing, the other step."""
    feet = json.loads((folder / 'feet.json').read_text())
    out = []
    for _, _, names, heights in SHEETS:
        for name, cm in zip(names, heights):
            for side in 'SN':
                # The fourth is the second again.
                for frame in range(3):
                    picture = Image.open(folder / f'{name}_{side}{frame}.png').convert('RGBA')
                    foot = (*feet[f'{name}_{side}{frame}'], cm * CM_TO_PX / PERSON_PX)
                    out.append((f'{name}_{side.lower()}{frame}', picture, *foot))
                    if name in OTHER_CLOTHES:
                        out.append((f'{name}2_{side.lower()}{frame}', other_clothes(name, picture), *foot))
    return out


def people(bake, folder):
    """(name, picture, foot x, foot y, drawing px to one of its px): 4 walking towards the viewer, 4 away."""
    out = []
    for path, rows, names, heights in SHEETS:
        sheet = bake.key(str(folder / path))
        for (y0, y1, head, soles), name, cm in zip(rows, names, heights):
            band = sheet[y0:y1]
            solid = band[..., 3] > 100
            size = PERSON_PX / (soles - head)
            labels, count = nd.label(nd.binary_closing(solid, iterations=4))
            weights = nd.sum(solid, labels, range(1, count + 1))
            found = sorted(((nd.find_objects((labels == k + 1).astype(int))[0], k) for k in range(count) if weights[k] > 4000), key=lambda one: one[0][1].start)
            if len(found) != 8:
                sys.exit(f'{path}: {name} has {len(found)} figures, not 8')
            for frame, (box, k) in enumerate(found):
                figure = band[:, box[1]].copy()
                figure[..., 3] *= labels[:, box[1]] == k + 1
                upper = figure[max(0, head - y0):head - y0 + int((soles - head) * 0.34), :, 3]
                middle = (upper.sum(0) * np.arange(figure.shape[1])).sum() / upper.sum()
                picture = bake.img(figure)
                picture = picture.resize((round(picture.width * size), round(picture.height * size)), Image.LANCZOS)
                foot = (middle * size, (soles - y0) * size, cm * CM_TO_PX / PERSON_PX)
                out.append((f'{name}_{frame}', picture, *foot))
                if name in OTHER_CLOTHES:
                    out.append((f'{name}2_{frame}', other_clothes(name, picture), *foot))
    return out


def framed(folder):
    """(name, picture, foot x, foot y, drawing px to one of its px), everybody in the folder's people.json, named as the app asks for them."""
    feet, about = (json.loads((folder / name).read_text(encoding='utf8')) for name in ('feet.json', 'people.json'))
    return [(f'{who}_{frame.lower()}', Image.open(folder / f'{who}_{frame}.png').convert('RGBA'), *feet[f'{who}_{frame}'], one['scale'])
            for who, one in about.items() for frame in FRAMES]


def helpers():
    """What the drawing itself needs, in the same picture: a flat dot, a lamp's halo, a soft-edged disc and the tap ring."""
    dot = Image.new('RGBA', (8, 8), (255, 255, 255, 255))
    yy, xx = np.mgrid[0:128, 0:128]
    far = np.hypot(xx - 63.5, yy - 63.5) / 64
    halo = np.zeros((128, 128, 4))
    for channel, stops in enumerate(((255, 255, 255), (214, 170, 140), (140, 80, 60))):
        halo[..., channel] = np.interp(far, (0, 0.25, 1), stops)
    halo[..., 3] = np.interp(far, (0, 0.25, 1), (0.95, 0.42, 0)) * 255
    big = Image.new('L', (512, 512), 0)
    ImageDraw.Draw(big).ellipse((8, 8, 503, 503), fill=255)
    disc = Image.new('RGBA', (64, 64), (255, 255, 255, 0))
    disc.putalpha(big.resize((64, 64), Image.LANCZOS))
    big = Image.new('L', (512, 512), 0)
    ImageDraw.Draw(big).ellipse((8, 8, 503, 503), outline=255, width=48)
    ring = Image.new('RGBA', (64, 64), (255, 255, 255, 0))
    ring.putalpha(big.resize((64, 64), Image.LANCZOS))
    return [('dot', dot), ('halo', Image.fromarray(halo.round().clip(0, 255).astype(np.uint8))), ('disc', disc), ('ring', ring)]


def pack(items):
    """Shelves, tallest first. A rect: x, y, w, h in the atlas; the foot in it; drawing px to one of its px."""
    items = sorted(items, key=lambda one: (-one[1].height, one[0]))
    x = y = shelf = 0
    places, rects = [], {}
    for name, picture, foot_x, foot_y, scale in items:
        if x + picture.width + 2 * AIR > ATLAS_WIDTH:
            x, y, shelf = 0, y + shelf, 0
        places.append((picture, x + AIR, y + AIR))
        rects[name] = [x + AIR, y + AIR, picture.width, picture.height, round(foot_x, 1), round(foot_y, 1), round(scale, 4)]
        x += picture.width + 2 * AIR
        shelf = max(shelf, picture.height + 2 * AIR)
    atlas = Image.new('RGBA', (ATLAS_WIDTH, y + shelf))
    for picture, left, top in places:
        atlas.paste(picture, (left, top))
    return atlas, dict(sorted(rects.items()))


def place_of(key, source):
    """Where the owner first stands, in px of the drawing, and whether the Place is indoors."""
    for path in (source.parent / f'{key}.ts', DATA / f'{key}.ts'):
        if path.exists():
            found = re.search(r'\bstart: \{ col: (-?[\d.]+), row: (-?[\d.]+)', text := path.read_text(encoding='utf8'))
            if not found:
                sys.exit(f'{path} has no start')
            col, row = map(float, found.groups())
            return ((col - row) * 24, (col + row) * 12), re.search(r'^\s*indoors: \{', text, re.M) is not None
    sys.exit(f'No data for {key}: neither beside the pictures nor in {DATA}')


def around(still):
    """Indoors, the dark around the room and no more: how large the room shows depends on the screen, and it weighs so little that it is there at once."""
    return Image.new('RGB', (600, 300), still.crop((0, 0, 8, 8)).resize((1, 1), Image.BOX).getpixel((0, 0)))


def opening(still, town, start):
    """
    What the Room's first frame shows, as large as there (startZoom, keepInside and AIM_UP in lib/painted-room.ts): 800 px
    of the drawing from top to bottom, and wide enough for a desk. The page shows it no smaller (painted-room-screen.tsx).
    """
    size = still.width / town['Z'], still.height / town['Z']
    wide, high = min(1600, size[0] - 20), min(800, size[1] - 20)
    middle = start[0] - town['x0'], start[1] - 52 - town['y0']
    x, y = (min(max(at, half + 4), whole - half - 4) for at, half, whole in zip(middle, (wide / 2, high / 2), size))
    box = [round(side * town['Z']) for side in (x - wide / 2, y - high / 2, x + wide / 2, y + high / 2)]
    return still.crop(box).resize((round(wide * 0.375), round(high * 0.375)), Image.LANCZOS).filter(ImageFilter.GaussianBlur(7))


def main():
    arguments = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    arguments.add_argument('source', type=Path)
    arguments.add_argument('--key', default='valcrest-2')
    arguments.add_argument('--background-quality', type=int, help='58, or 84 indoors, where the picture is small and its wood and stone fill the screen')
    arguments.add_argument('--things-quality', type=int, default=82)
    options = arguments.parse_args()
    source = options.source.resolve()
    start, indoors = place_of(options.key, source)
    out = WEB / 'public' / 'room' / 'painted' / options.key
    out.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as temporary:
        work = Path(temporary) / 'source'
        shutil.copytree(source, work, ignore=shutil.ignore_patterns('*.html', '__pycache__', 'bg.png', 'still.png'))
        print('Drawing the town (about a minute)...', flush=True)
        # Anything it says is a thing standing on a roof or off the picture.
        said = subprocess.run([sys.executable, 'bake.py'], cwd=work, check=True, capture_output=True, text=True).stdout.strip()
        if said:
            sys.exit(f'bake.py found faults in the layout:\n{said}')
        town = json.loads((work / 'town.json').read_text())
        sys.path.insert(0, str(work))
        bake = importlib.import_module('bake')
        os.chdir(work)
        bake.load()
        bake.props()

        items = [(name, picture, picture.width / 2, picture.height / 2, 1) for name, picture in helpers()]
        # Boats and far trees are part of the background already.
        loose = {thing['n'] for thing in town['things']}
        for name in loose:
            picture = Image.open(work / 'art' / f'{name}.png').convert('RGBA')
            items.append((name, picture, picture.width / 2, picture.height, 1 / town['Z']))
        folk = source.parent / 'art' / 'people'
        items += framed(folk) if (folk / 'people.json').exists() else people(bake, work) + straight(folk)
        trimmed, middles = [], {}
        for name, picture, foot_x, foot_y, scale in items:
            box = picture.getchannel('A').getbbox()
            # A thing stands on the lowest px it has; a person on its soles.
            foot = picture.crop(box).height if name in loose else foot_y - box[1]
            trimmed.append((name, picture.crop(box), foot_x - box[0], foot, scale))
            # The middle of its painted base goes on the middle of its footprint; without one, the foot of the picture does.
            if name in loose and name in bake.ANC:
                middles[name] = [round((bake.ANC[name][0] - box[0]) * scale, 1), round((bake.ANC[name][1] - box[1]) * scale, 1)]
            if name == 'fountain':
                Image.open(source.parent / 'art' / 'fountain-water.png').convert('RGB').crop(box).save(out / 'fountain.webp', lossless=True, quality=100, method=6)
        atlas, rects = pack(trimmed)

        background = Image.open(work / 'bg.png').convert('RGB')
        glow = Image.open(work / 'glow.png').convert('RGB')
        background.save(out / 'background.webp', quality=options.background_quality or (84 if indoors else 58), method=6)
        glow.resize((background.width // 4, background.height // 4), Image.LANCZOS).save(out / 'glow.webp', quality=80, method=6)
        Image.open(work / 'water.png').convert('L').save(out / 'water.webp', lossless=True, quality=100, method=6)
        atlas.save(out / f'{THINGS}.webp', quality=options.things_quality, alpha_quality=90, method=6)
        still = Image.open(work / 'still.png').convert('RGB')
        (around(still) if indoors else opening(still, town, start)).save(out / f'{OPENING}.webp', quality=70, method=6)
        background.close()
        glow.close()
        still.close()
        # Windows does not remove a folder somebody is in.
        os.chdir(WEB)

    names = ['background.webp', 'glow.webp', 'water.webp', *(['fountain.webp'] if 'fountain' in loose else []), f'{THINGS}.webp', f'{OPENING}.webp']
    bytes_of = {name: (out / name).stat().st_size for name in names}
    (out / f'{THINGS}.json').write_text(json.dumps({'width': atlas.width, 'height': atlas.height, 'bytes': bytes_of, 'middles': dict(sorted(middles.items())), 'rects': rects}, separators=(',', ':')) + '\n', encoding='utf8', newline='\n')
    for name in [*names, f'{THINGS}.json']:
        print(f'{name:16} {(out / name).stat().st_size / 1e6:6.3f} MB')
    print(f"{'together':16} {sum(path.stat().st_size for path in out.iterdir()) / 1e6:6.3f} MB, atlas {atlas.size}")


if __name__ == '__main__':
    main()
