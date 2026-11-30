/**
 * The text side of the app's own speech (.scratch/own-speech/spec.md): cleaning the text, fixing
 * espeak-ng's phonemes for Kokoro, splitting what is too long for one run, and turning phonemes
 * into the model's token ids. Pure: the worker phonemizes and runs the model.
 *
 * The cleaning and the phoneme fixes follow kokoro-js 1.2.1 (Apache-2.0), which reads Kokoro the
 * way the model was trained.
 */

/** The most phonemes the model reads at once (512 positions, less the two boundary tokens). */
export const MAX_PHONEMES = 510;

/** Punctuation kept as it is: espeak-ng is never asked to read it. */
const PUNCTUATION = ';:,.!?¡¿—…"«»“”(){}[]';
const PUNCTUATION_RUN = new RegExp(`(\\s*[${PUNCTUATION.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}]+\\s*)+`, 'g');

/** "1990" as a year, "3:05" as a time; other numbers as they are. */
function readYearOrTime(text: string): string {
    if (text.includes('.')) return text;
    if (text.includes(':')) {
        const [hours, minutes] = text.split(':').map(Number);
        if (minutes === 0) return `${hours} o'clock`;
        return minutes < 10 ? `${hours} oh ${minutes}` : `${hours} ${minutes}`;
    }
    const year = parseInt(text.slice(0, 4), 10);
    if (year < 1100 || year % 1000 < 10) return text;
    const left = text.slice(0, 2);
    const right = parseInt(text.slice(2, 4), 10);
    const plural = text.endsWith('s') ? 's' : '';
    if (year % 1000 >= 100 && year % 1000 <= 999) {
        if (right === 0) return `${left} hundred${plural}`;
        if (right < 10) return `${left} oh ${right}${plural}`;
    }
    return `${left} ${right}${plural}`;
}

function readMoney(text: string): string {
    const unit = text[0] === '$' ? 'dollar' : 'pound';
    const amount = text.slice(1);
    if (isNaN(Number(amount))) return `${amount} ${unit}s`;
    if (!amount.includes('.')) return `${amount} ${unit}${amount === '1' ? '' : 's'}`;
    const [whole, fraction] = amount.split('.');
    const cents = parseInt(fraction.padEnd(2, '0'), 10);
    const small = text[0] === '$' ? (cents === 1 ? 'cent' : 'cents') : cents === 1 ? 'penny' : 'pence';
    return `${whole} ${unit}${whole === '1' ? '' : 's'} and ${cents} ${small}`;
}

function readDecimal(text: string): string {
    const [whole, fraction] = text.split('.');
    return `${whole} point ${fraction.split('').join(' ')}`;
}

/** The text as Kokoro should hear it: plain quotes, titles, years, times, money and decimals spelt out. */
export function cleanForSpeech(text: string): string {
    return text
        .replace(/[‘’]/g, "'")
        .replace(/«/g, '“')
        .replace(/»/g, '”')
        .replace(/[“”]/g, '"')
        .replace(/\(/g, '«')
        .replace(/\)/g, '»')
        .replace(/[^\S \n]/g, ' ')
        .replace(/  +/g, ' ')
        .replace(/(?<=\n) +(?=\n)/g, '')
        .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
        .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister')
        .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
        .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs')
        .replace(/\betc\.(?! [A-Z])/gi, 'etc')
        .replace(/\b(y)eah?\b/gi, "$1e'a")
        .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, readYearOrTime)
        .replace(/(?<=\d),(?=\d)/g, '')
        .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, readMoney)
        .replace(/\d*\.\d+/g, readDecimal)
        .replace(/(?<=\d)-(?=\d)/g, ' to ')
        .replace(/(?<=\d)S/g, ' S')
        .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
        .replace(/(?<=X')S\b/g, 's')
        .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (match) => match.replace(/\./g, '-'))
        .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-')
        .trim();
}

/** The text cut into words to phonemize and punctuation to keep, in order. */
export function splitPunctuation(text: string): { text: string; punctuation: boolean }[] {
    const parts: { text: string; punctuation: boolean }[] = [];
    let at = 0;
    for (const match of text.matchAll(PUNCTUATION_RUN)) {
        const index = match.index ?? 0;
        if (at < index) parts.push({ text: text.slice(at, index), punctuation: false });
        if (match[0].length > 0) parts.push({ text: match[0], punctuation: true });
        at = index + match[0].length;
    }
    if (at < text.length) parts.push({ text: text.slice(at), punctuation: false });
    return parts;
}

/** espeak-ng's phonemes with Kokoro's fixes; `american` for an `a*` voice. */
export function fixPhonemes(phonemes: string, american: boolean): string {
    let fixed = phonemes
        .replace(/kəkˈoːɹoʊ/g, 'kˈoʊkəɹoʊ')
        .replace(/kəkˈɔːɹəʊ/g, 'kˈəʊkəɹəʊ')
        .replace(/ʲ/g, 'j')
        .replace(/r/g, 'ɹ')
        .replace(/x/g, 'k')
        .replace(/ɬ/g, 'l')
        .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
        .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z');
    if (american) fixed = fixed.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di');
    return fixed.trim();
}

/** The text cut at sentence ends, so each piece is phonemized and read on its own when needed. */
export function sentences(text: string): string[] {
    return text
        .split(/(?<=[.!?…])\s+|\n+/)
        .map((piece) => piece.trim())
        .filter((piece) => piece.length > 0);
}

/**
 * Phoneme strings, one per sentence, packed into runs of at most `max` phonemes. A sentence longer
 * than that is cut after a comma or a space, or anywhere as a last resort.
 */
export function packPhonemes(sentencePhonemes: string[], max = MAX_PHONEMES): string[] {
    const pieces: string[] = [];
    for (const sentence of sentencePhonemes) {
        let rest = sentence;
        while ([...rest].length > max) {
            const chars = [...rest];
            const window = chars.slice(0, max).join('');
            const cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf(' '));
            const at = cut > 0 ? cut + 1 : window.length;
            pieces.push(rest.slice(0, at).trim());
            rest = rest.slice(at).trim();
        }
        if (rest.length > 0) pieces.push(rest);
    }
    const runs: string[] = [];
    for (const piece of pieces) {
        const last = runs.at(-1);
        if (last !== undefined && [...last].length + 1 + [...piece].length <= max) runs[runs.length - 1] = `${last} ${piece}`;
        else runs.push(piece);
    }
    return runs;
}

/** The model's token ids for one run: each phoneme the vocabulary knows, between two 0s. */
export function tokenIds(phonemes: string, vocab: Readonly<Record<string, number>>): number[] {
    const ids: number[] = [];
    for (const char of phonemes) {
        const id = vocab[char];
        if (id !== undefined) ids.push(id);
    }
    return [0, ...ids.slice(0, MAX_PHONEMES), 0];
}

/** A voice id Kokoro reads in English here: `a` American or `b` British, then the gender, then a name. */
export function isEnglishVoice(id: string): boolean {
    return /^[ab][fm]_[a-z]+$/.test(id);
}
