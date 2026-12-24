import { garmentWords, looksOnly } from '../../story/appearance.js';

/**
 * Which outfits the dressed stage draws (.scratch/living-stage/issues/09-which-outfits-are-drawn.md).
 * What the Judge notes is often not a whole outfit, so `outfitToDraw` decides, for the drawing and
 * for what a Chat answers alike. A note is drawn only when every word of it is understood, in a form
 * known here; one that is not means nothing is drawn, so what must never be drawn needs no list.
 */
export type OutfitToDraw =
    /** Only things held: it says nothing about clothes, so the outfit before stands. */
    | { kind: 'unsaid' }
    /** Their own clothes, or a note not understood: their Expressions show. */
    | { kind: 'usual' }
    /** Another whole outfit, in place of everything worn in the Reference image. */
    | { kind: 'whole'; worn: string }
    /** Something worn over their own clothes, which stay as they are. */
    | { kind: 'over'; worn: string };

/**
 * Every word understood, by a letter for what it is; a piece of a note is then read as a string of
 * these letters. To let more outfits be drawn, add a word here, but never one that can tell of a
 * garment open, moved, thin or off, or of a part of the body it could show.
 */
const WORDS: Record<string, string> = {
    // Garments: F covers the body, U its upper half, L its lower, O an outer layer, S what dresses nobody by itself, t a part or a trim.
    F: 'dress dresses gown gowns ballgown robe robes tunic tunics leathers suit uniform armour armor overalls coveralls dungarees smock kirtle frock shift sundress kimono yukata cassock habit livery vestments',
    U: 'shirt shirts blouse blouses doublet jerkin sweater jumper',
    L: 'trousers pants breeches skirt skirts jeans slacks kilt',
    O: 'coat overcoat greatcoat raincoat cloak cape capelet mantle shawl poncho',
    S: 'boot boots shoe shoes slippers sandals glove gloves gauntlet gauntlets pauldron pauldrons hat cap bonnet helmet crown circlet tiara apron belt sash scarf stockings socks tights glasses spectacles monocle necklace choker chain ring rings earring earrings bracelet bracelets bangle bangles brooch pin clasp locket pendant amulet seal badge medal medals ribbon ribbons bow tie cravat hairpin pouch vest waistcoat jacket cardigan breastplate',
    t: 'sleeve sleeves hem collar cuff cuffs button buttons ties laces trim embroidery lining hood pocket pockets buckle buckles ruffles fringe tassels flowers roses stars feather feathers band',
    // What a garment is like.
    m: "black white off-white red blue green yellow orange purple pink brown grey gray gold golden silver silvery cream ivory teal plum scarlet crimson cherry burgundy wine rose emerald sapphire ruby amber bronze copper brass navy turquoise violet lavender lilac indigo charcoal tan beige olive rust ochre coral apricot peach russet maroon azure jade pale light dark deep bright soft midnight forest royal linen wool woollen woolen silk satin velvet cotton leather suede fur denim brocade tweed canvas homespun felt flannel knitted steel iron wooden oak clay pearl diamond straw wicker oilskin plate plain simple striped checked checkered plaid tartan floral patterned long short full wide narrow fitted flowing pleated layered tailored tall high heavy thick large big huge small round square pointed brimmed rimmed heeled hooded ruffled puffed quilted padded formal elegant fine fancy modest sturdy practical neat crisp warm new old riding travelling traveling travel hunting work winter summer festival court ceremonial guild military school peasant wedding opera witch's maid's ankle-length knee-length floor-length full-length knee-high",
    // A trim, never what a garment is made of: that may show what is under it.
    l: 'lace',
    e: 'trimmed embroidered lined edged belted buttoned',
    // A harmless state: left out of what is drawn.
    s: 'wet damp soaked soaking drenched sodden dripping through dry muddy muddied mud dusty dust dirty rain spattered splattered stained scorched singed frayed ruined crushed crumpled creased wrinkled wiped brushed polished clean done fastened',
    // The same, but not when it says where: torn at the neck may show what is under it.
    z: 'torn loose worn',
    // Held things, holding, taking off, and where a thing is put down.
    H: 'wand sword dagger axe lance spear staff broom ledger book scroll cup mug jug jugs saucer bowl basket hamper pail lantern torch key keys fan parasol umbrella cane letter tray',
    c: 'holding carrying clutching',
    k: 'held carried',
    r: 'removed discarded folded set laid hung',
    W: 'fence rail wall chair bench table hook peg door',
    h: 'hand hands arm arms',
    // Hair and body that is always in sight, and where small things sit.
    b: 'hair curls braid braids ponytail bun tail horns ears barefoot',
    p: 'waist throat neck hip hips wrist wrists',
    // Joining words.
    d: 'a an the her his their one both',
    '&': 'and with',
    o: 'over under',
    v: 'of in',
    x: 'at on by',
    i: 'it',
    j: 'shouldered',
};
const LETTER = new Map(Object.entries(WORDS).flatMap(([letter, words]) => words.split(' ').map((word): [string, string] => [word, letter])));

/** Phrases read as one word, or as nothing. */
const PHRASES: [RegExp, string][] = [
    [/’/g, "'"],
    [/\b(?:now|still)\b/g, ' '],
    [/^\s*(?:wearing|dressed in|clad in)\b/, ' '],
    [/\b(?:taken|pulled) off\b|\bset aside\b|\bput away\b/g, 'removed'],
    [/\btorn at (?:the|its|her|his|their|one) (?:hem|sleeves?|cuffs?)\b/g, 'torn'],
    [/\b(sleeves|cuffs) rolled(?: up)?(?: to the elbows?)?\b/g, '$1'],
    [/\bhood (?:up|down)\b/g, 'hood'],
    [/\b(hair|curls|braids?) (?:up|down|loose)\b/g, '$1'],
    [/\b(?:(?:draped|thrown) )?(?:over|around) (?:her|his|their|the) shoulders\b/g, 'shouldered'],
];

/** The forms a piece can have, in the letters of `WORDS`, once its states are out. */
const LIKE = '(?:[me]|(?<=m)&(?=m))*';
const STATE = /(?:s|z(?!x))+(?:[v&]d*(?:s|z(?!x))+)*(?:xd*[pt])?/g;
const THING = `d*${LIKE}l?[SOHt]+(?:xd*${LIKE}[St]+)?`;
const THINGS = `${THING}(?:&${THING})*`;
/** Held or taken off. Never a dress, a shirt or trousers: who took those off may wear nothing. */
const LEFT_OUT = new RegExp(`^(?:c${THINGS}|${THINGS}(?:[vxo]d*h|(?:&?[rk])+(?:[vxo]d*(?:h|W+))?)|d*${LIKE}l?H+(?:xd*p)?)$`);
const HAIR = new RegExp(`^d*${LIKE}b+(?:vd*${LIKE}b+)?$`);
const WORN = new RegExp(
    `^[v&o]?d*${LIKE}(?:[FULOS]*(?:[FUL]|Oj?|S(?:xd*[pb]|vd*b|xd*${LIKE}[St]+(?:xd*p)?)?)|l?t+)` + // the garment, where a small one sits, or what it hangs on
        `(?:vd*${LIKE}m)?(?:e(?:[&v]d*${LIKE}(?:l?t+|[ml])|xd*p)?|&d*${LIKE}(?:l?t+|[ml]))*(?:oi)?$`, // of what, trimmed with what, over it
);

interface Word {
    word: string;
    gap: string;
    letter: string;
}
interface Part {
    text: string;
    /** The letter of the garment, and its name. */
    letter: string;
    garment: string;
    /** The words said of the garment itself, not of its trims. */
    like: string[];
}

const lettersOf = (words: readonly Word[]): string => words.map(({ letter }) => letter).join('');

/** The words of a piece by their letters; null with one not understood. */
function read(piece: string): Word[] | null {
    const text = PHRASES.reduce((said, [phrase, as]) => said.replace(phrase, as), piece.toLowerCase());
    const words = [...text.matchAll(/([\s-]*)([a-z]+-(?:length|high|white)\b|[a-z]+(?:'s)?|[^\s-])/g)].map(([, gap, word]) => ({ word, gap: gap === '-' ? '-' : ' ', letter: LETTER.get(word) ?? '?' }));
    return words.some(({ letter }) => letter === '?') ? null : words;
}

/** The words without those a pattern finds in their letters. */
function without(words: Word[], pattern: RegExp): Word[] {
    const gone = [...lettersOf(words).matchAll(pattern)].map((found) => [found.index, found.index + found[0].length]);
    return words.filter((_, at) => !gone.some(([from, to]) => at >= from && at < to));
}

/** Apart where a joining word stands between two garments: "a cloak over a gown". A trim stays with its garment. */
function apart(words: Word[]): Word[][] {
    const letters = lettersOf(words);
    const at = [...letters].findIndex((letter, n) => /[&o]/.test(letter) && /[FULOS]/.test(letters.slice(0, n)) && new RegExp(`^d*${LIKE}t*[FULOS]`).test(letters.slice(n + 1)));
    return at < 0 ? [words] : [words.slice(0, at), ...apart(words.slice(at + 1))];
}

/** What a note says is worn now; null when any of it is not understood. `held`: things held are all it names. */
function understood(note: string): { parts: Part[]; held: boolean } | null {
    const inBrackets: string[] = [];
    const text = note.replace(/\(([^()]*)\)/g, (_, inside: string) => (inBrackets.push(...inside.split(/[,;]/)), ' '));
    const parts: Part[] = [];
    let held = true;
    for (const [n, piece] of [...inBrackets, ...text.replace(/\.\s*$/, '').split(/[,;]|\.\s/)].entries()) {
        const all = read(piece);
        if (!all) return null;
        const words = without(without(all, STATE), new RegExp(`&d*${LIKE}l?H+$`, 'g'));
        const letters = lettersOf(words);
        if (all.length === 0) continue;
        if (LEFT_OUT.test(letters)) {
            if (/[SOt]/.test(letters)) held = false;
            continue;
        }
        held = false;
        // A state, hair, or a part of a garment alone names nothing to draw.
        if (letters === '' || /^[&v]?d*t+$/.test(letters) || HAIR.test(letters)) continue;
        if (n < inBrackets.length) return null;
        for (const part of apart(words)) {
            if (!WORN.test(lettersOf(part))) return null;
            const worn = without(part, /^[v&o]|oi$|j$/g);
            const last = /[FULOSt]+/.exec(lettersOf(worn))!;
            const end = last.index + last[0].length;
            const { letter, word } = worn[end - 1];
            const itself = worn.slice(0, end + /^(?:vd*[me&]*m)?/.exec(lettersOf(worn.slice(end)))![0].length);
            const like = itself.filter((_, n) => !(itself[n + 1]?.letter === 'e' && itself[n + 1].gap === '-')).map((one) => one.word);
            parts.push({ text: worn.map((one) => one.gap + one.word).join('').trim(), letter, garment: word, like });
        }
    }
    return { parts, held };
}

const textOf = (parts: readonly Part[]): string => parts.map(({ text }) => text).join(', ');
const layersOf = (parts: readonly Part[]): Part[] => parts.filter(({ letter }) => letter === 'O');

/** Whether what is worn covers the body: a dress or leathers do, a shirt with trousers does; a shirt, a cloak or boots alone do not. */
function coversBody(parts: readonly Part[]): boolean {
    const letters = parts.map(({ letter }) => letter).join('');
    return letters.includes('F') || (letters.includes('U') && letters.includes('L'));
}

/** Each family by its words, with the families each word is in: teal is a blue and a green. */
const families = (words: Record<string, string>): Map<string, string[]> => {
    const of = new Map<string, string[]>();
    for (const [family, names] of Object.entries(words)) for (const name of [family, ...names.split(' ')]) of.set(name, [...(of.get(name) ?? []), family]);
    return of;
};
/** Garments of one kind. */
const KINDS = families({
    dress: 'dresses gown gowns ballgown ballgowns frock frocks sundress kirtle kirtles',
    coat: 'coats overcoat greatcoat raincoat tailcoat tailcoats',
    shirt: 'shirts blouse blouses',
    skirt: 'skirts overskirt overskirts underskirt underskirts',
    trousers: 'pants breeches slacks',
    robe: 'robes',
    tunic: 'tunics',
    cloak: 'cloaks cape capes capelet capelets mantle mantles',
    armour: 'armor',
    sweater: 'sweaters jumper jumpers',
    overalls: 'dungarees',
});
/** Colours by their shades, with some that only an Appearance says. */
const COLOURS = families({
    black: 'charcoal jet ebony obsidian raven',
    white: 'off-white cream creamy ivory pearl snow snowy alabaster champagne',
    grey: 'gray charcoal silver silvery slate ash ashen',
    red: 'scarlet crimson cherry burgundy wine ruby rust russet coral maroon rose garnet vermilion carmine',
    pink: 'rose coral peach apricot salmon blush fuchsia magenta',
    orange: 'amber apricot peach coral rust copper ochre',
    yellow: 'gold golden amber ochre brass honey mustard lemon saffron topaz champagne',
    brown: 'bronze copper tan beige rust russet ochre chestnut chocolate cocoa coffee mahogany tawny khaki camel fawn sand sandy',
    green: 'teal emerald turquoise olive jade forest aquamarine aqua mint sage moss',
    blue: 'teal sapphire navy turquoise indigo azure midnight aquamarine aqua sky cobalt cerulean cyan',
    purple: 'plum violet lavender lilac indigo wine burgundy amethyst mauve aubergine magenta mulberry',
});
const CLOTHS = families({
    wool: 'woollen woolen flannel tweed felt cashmere',
    silk: 'satin silken',
    velvet: '',
    linen: 'homespun',
    cotton: 'denim canvas',
    leather: 'suede',
    fur: '',
    brocade: '',
    metal: 'steel iron plate',
    oilskin: '',
});
/** Told apart only between two pictures: on a card and in a note, a length counts for nothing. */
const LENGTHS = families({
    long: 'full-length floor-length ankle-length ballgown',
    short: 'knee-length sundress',
});
/** Says nothing of what it looks like, unless a colour or a material does. */
const ANY_LOOK = /^(?:uniform|suit|livery|vestments|habit)$/;

const kindOf = (garment: string): string => KINDS.get(garment)?.[0] ?? garment;
/** The colours, or the cloths, that words name. Of "cherry red" only the red counts. */
const named = (words: readonly string[], among: ReadonlyMap<string, string[]>): string[][] => words.flatMap((word, n) => (among.has(word) && !among.has(words[n + 1] ?? '') ? [among.get(word)!] : []));
const allIn = (some: readonly string[][], others: readonly string[][]): boolean => some.every((one) => others.some((other) => other.some((family) => one.includes(family))));
/** Two garments alike in colour, in cloth and in length: one that names none agrees with any. */
const agree = (one: Part, other: Part): boolean =>
    [COLOURS, CLOTHS, LENGTHS].every((among) => {
        const [a, b] = [named(one.like, among), named(other.like, among)];
        return a.length === 0 || b.length === 0 || (allIn(a, b) && allIn(b, a));
    });

const SOMETIMES = /\b(?:when|whenever|if|sometimes|occasionally|disguised?|at\s+night|in\s+bed|in\s+winter|(?:in|for)\s+battle|for\s+travel(?:ling)?|on\s+the\s+road)\b/i;

const BODY = String.raw`(?:hair|eyes?|curls|braids?|ponytail|bangs|fringe|lashes|skin|lips|cheeks|ears?|tail|horns?|wings?)\b`;
const COLOUR_OF_BODY = new RegExp(String.raw`(?:\b(?:${WORDS.m.split(' ').join('|')}|and)[\s-]+)*\b${BODY}`, 'gi');

/**
 * The clothes of an Appearance, piece by piece in words: without the sentences and pieces about the
 * person, and without what it says is worn only sometimes ("When she sneaks out, a plain cloak").
 */
function usualClothes(appearance: string): string[][] {
    const wordsIn = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const garment = (text: string) => wordsIn(text).some((word) => KINDS.has(word) || /[FULO]/.test(LETTER.get(word) ?? ''));
    const pieces: string[][] = [];
    for (const sentence of appearance.split(/(?<=[.!?])\s+/)) {
        if (looksOnly(sentence) !== '' && !garment(sentence)) continue;
        for (const clause of sentence.split(';')) {
            for (const piece of clause.split(',')) {
                if (new RegExp(String.raw`^\W*(?:and\s+|but\s+)?${SOMETIMES.source}`, 'i').test(piece)) break;
                if (SOMETIMES.test(piece) || (!garment(piece) && new RegExp(String.raw`\b${BODY}`, 'i').test(piece))) continue;
                pieces.push(wordsIn(piece.replace(COLOUR_OF_BODY, ' ')));
            }
        }
    }
    return pieces;
}

/** Decides what the stage draws of an outfit as the Judge noted it, for a Character with this Appearance. */
export function outfitToDraw(note: string, appearance: string): OutfitToDraw {
    const said = understood(note);
    if (!said) return { kind: 'usual' };
    if (said.parts.length === 0) return { kind: said.held ? 'unsaid' : 'usual' };

    const card = usualClothes(appearance);
    /** Every word's families: a card may say a shade in more words than one. */
    const has = (pieces: readonly string[][], among: ReadonlyMap<string, string[]>) => pieces.flat().flatMap((word) => (among.has(word) ? [among.get(word)!] : []));
    /**
     * The card's own: a garment of its kind, in no colour the card's clothes do not have. A blouse
     * and a skirt are called a dress too. The Judge adds a cloth of its own accord, so a cloth tells
     * only where no colour is named and the card says another one of that garment.
     * An outer layer's colour is its own where the card says one: brown boots make no brown cloak.
     */
    const own = ({ letter, garment, like }: Part): boolean => {
        const [colours, cloths] = [named(like, COLOURS), named(like, CLOTHS)];
        const ofKind = (kind: string) => card.filter((piece) => piece.some((word) => kindOf(word) === kind));
        const its = ofKind(kindOf(garment));
        const same = its.length === 0 && kindOf(garment) === 'dress' ? ofKind('skirt') : its;
        if (same.length === 0) return ANY_LOOK.test(garment) && colours.length + cloths.length === 0;
        const layers = letter === 'O' ? has(same, COLOURS) : [];
        if (colours.length > 0) return allIn(colours, layers.length > 0 ? layers : has(card, COLOURS));
        return has(same, CLOTHS).length === 0 || allIn(cloths, has(card, CLOTHS));
    };
    if (!said.parts.filter(({ letter }) => /[FUL]/.test(letter)).every(own)) return coversBody(said.parts) ? { kind: 'whole', worn: textOf(said.parts) } : { kind: 'usual' };
    // Nothing else is named under it, or only their own clothes: those stay as they are.
    const added = layersOf(said.parts).filter((part) => !own(part));
    return added.length > 0 ? { kind: 'over', worn: textOf(added) } : { kind: 'usual' };
}

/** A place or an outfit as a key: lowercased, its spaces tidied, so the same words find the same picture. */
export function stageKey(text: string): string {
    return text.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** Marks a key as something over their own clothes: an older picture of a cloak alone, in plain clothes, is never taken for it. */
const OVER_KEY = 'over their own clothes: ';

/**
 * The key to draw or show an outfit by: one already drawn in the Chat when this is the same in other
 * words, else its own. The same: the same kinds of garments, alike in colour, cloth and length,
 * and two thirds of the words. So "a red wool dress" never shows the blue one, nor one drawn when no
 * colour was named, nor leathers a cloak.
 */
export function outfitKey(outfit: { kind: 'whole' | 'over'; worn: string }, drawn: readonly string[]): string {
    const words = garmentWords(outfit.worn);
    const mine = understood(outfit.worn)?.parts ?? [];
    /** Clothes whose colour is named, against a picture drawn without one. */
    const newColour = (part: Part, other: Part) => /[FULO]/.test(part.letter) && named(part.like, COLOURS).length > 0 && named(other.like, COLOURS).length === 0;
    const alike = (some: readonly Part[], others: readonly Part[]): boolean =>
        some.every((part) => {
            const same = others.filter(({ garment }) => kindOf(garment) === kindOf(part.garment));
            return same.length > 0 ? same.some((other) => agree(part, other)) : /[St]/.test(part.letter);
        });
    for (const key of drawn) {
        if (key.startsWith(OVER_KEY) !== (outfit.kind === 'over')) continue;
        const its = understood(outfit.kind === 'over' ? key.slice(OVER_KEY.length) : key)?.parts ?? [];
        if (!alike(mine, its) || !alike(its, mine)) continue;
        if (mine.some((part) => its.some((other) => kindOf(other.garment) === kindOf(part.garment) && newColour(part, other)))) continue;
        const others = garmentWords(textOf(its));
        const shared = [...words].filter((word) => others.has(word)).length;
        const all = new Set([...words, ...others]).size;
        if (all > 0 && shared / all >= 2 / 3) return key;
    }
    return stageKey(outfit.kind === 'over' ? `${OVER_KEY}${outfit.worn}` : outfit.worn);
}
