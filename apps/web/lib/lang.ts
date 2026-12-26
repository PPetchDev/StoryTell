/** Thai letters (U+0E00–U+0E7F). */
const THAI = /[฀-๿]/g;

/**
 * The language of a line (audit M29): Thai when most of its letters are Thai, so a screen reader
 * reads it with a Thai voice under the app's English `<html lang>`. Undefined leaves it English.
 */
export function langOf(text: string): 'th' | undefined {
    const thai = text.match(THAI)?.length ?? 0;
    if (thai === 0) return undefined;
    const letters = text.match(/\p{L}/gu)?.length ?? 0;
    return thai * 2 >= letters ? 'th' : undefined;
}
