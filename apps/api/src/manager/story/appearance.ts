/** Words that say how a garment is worn or what state it is in just now, not what it is: "ties loose" and "ties done" are one outfit; "ruined gloves" are the same gloves. */
const PASSING = new Set(['a', 'an', 'the', 'and', 'with', 'of', 'at', 'on', 'in', 'to', 'her', 'his', 'their', 'is', 'being', 'now', 'still', 'just', 'half', 'partly', 'slightly', 'loose', 'loosened', 'done', 'undone', 'open', 'opened', 'closed', 'fastened', 'unfastened', 'tied', 'untied', 'tight', 'rumpled', 'messy', 'mussed', 'askew', 'up', 'down', 'ruined', 'torn', 'stained', 'dirty', 'tattered', 'frayed']);

/** The words that carry meaning in an outfit or an Appearance sentence: lowercased, without passing words. */
export function garmentWords(outfit: string): Set<string> {
    return new Set(outfit.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1 && !PASSING.has(word)));
}

/** Words that mark a sentence of the Appearance as describing clothes, armour or a prop, not the person. */
const CLOTHING_WORDS = new Set([
    'armour', 'armor', 'breastplate', 'pauldron', 'pauldrons', 'gauntlet', 'gauntlets', 'corset', 'corsets', 'bodice',
    'gown', 'gowns', 'dress', 'dresses', 'robe', 'robes', 'coat', 'coats', 'cloak', 'cloaks', 'cape', 'capes', 'capelet', 'capelets',
    'mantle', 'mantles', 'tunic', 'tunics', 'blouse', 'blouses', 'jabot', 'jabots', 'overskirt', 'overskirts', 'underskirt', 'underskirts',
    'skirt', 'skirts', 'trousers', 'pants', 'breeches', 'leggings', 'stockings', 'boot', 'boots', 'shoe', 'shoes', 'sandal', 'sandals',
    'glove', 'gloves', 'hat', 'hats', 'helmet', 'helmets', 'belt', 'belts', 'sash', 'sashes', 'scarf', 'scarves', 'brooch', 'brooches',
    'necklace', 'necklaces', 'earring', 'earrings', 'bracelet', 'bracelets', 'bangle', 'bangles', 'cuff', 'cuffs', 'collar', 'collars',
    'scabbard', 'scabbards', 'wand', 'wands', 'sword', 'swords', 'lance', 'lances', 'ledger', 'ledgers', 'broom', 'brooms', 'staff',
    'staffs', 'stave', 'staves', 'uniform', 'uniforms', 'clothes', 'clothing', 'outfit', 'outfits', 'garment', 'garments', 'attire',
]);
const CLOTHING_SENTENCE =
    /\b(?:wears?|wearing|worn|dressed|clad|signature\s+props?|props?)\b|\b(?:at|on|around|across)\s+(?:her|his|their)\s+(?:waist|hip|hips|wrist|wrists|finger|fingers|neck|throat|collar|back|shoulders?)\b/i;

/**
 * The part of an Appearance about the person alone: its sentences describing clothing, armour or
 * props are dropped, so a new outfit replaces everything worn and a new expression keeps the
 * outfit shown in the picture. Hair ribbons, glasses and features stay.
 */
export function looksOnly(appearance: string): string {
    return appearance
        .trim()
        .split(/(?<=[.!?])\s+/)
        .filter((sentence) => {
            if (sentence === '' || CLOTHING_SENTENCE.test(sentence)) return false;
            const words = garmentWords(sentence);
            return ![...words].some((word) => CLOTHING_WORDS.has(word) || CLOTHING_WORDS.has(word.replace(/s$/, '')));
        })
        .join(' ');
}
