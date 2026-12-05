import { CastName, readQuotedParagraphs, ReplyPart } from './reply-parser.js';

/**
 * Speech-line repair (.scratch/reply-repair/spec.md, "1. Speech-line repair"): a reply with no
 * speech line at all, whose narration quotes someone speaking, has the quoted words moved onto
 * speech lines of the Character who said them. Seen in a real played Chat (the prompt eval run,
 * 2026-11-24): six replies in a row wrote every word a Character said in quotation marks inside
 * the narration, so in the app the Narrator would have spoken all of it and the Character nothing.
 *
 * The reading itself is the reply parser's shape B (`readQuotedParagraphs`,
 * .scratch/reply-shapes/spec.md), so a turn, an edited AI Message, the Opening, a Reach-out and the
 * history all read a quoted paragraph the same way. The turn calls it here, after the reply's echo
 * of the user's message is taken out, so each reading is logged and counted for the Usage page.
 */

export interface SpeechLineRepair {
    /** The reply's parts, mended; the same parts when nothing moved. */
    parts: ReplyPart[];
    /** How many quotations became speech lines. */
    moved: number;
    /** True when the reply had no speech line and quoted something: a repair was weighed, made or not. */
    considered: boolean;
}

/**
 * The reply with its quoted speech on speech lines. `speakers` are the Story's Characters who are
 * present and not sitting out; `identityName` is the worn identity's. A reply that already has a
 * speech line is never touched.
 */
export function repairSpeechLines(parts: ReplyPart[], speakers: CastName[], identityName: string): SpeechLineRepair {
    return readQuotedParagraphs(parts, speakers, identityName);
}
