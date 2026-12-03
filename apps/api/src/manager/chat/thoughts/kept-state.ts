import { ChatItem } from '../details/items.js';
import { renderUser } from '../memory/render-user.js';
import { estimateTokens } from '../turn/prompt-tokens.js';

/**
 * What the Chat keeps of the story's state (.scratch/scene-state/spec.md), as one block for the
 * Scene note and the Reply check: they read only the latest of the story, so without it an Item
 * given away or a fact set long before is out of their sight.
 */

/** The block's cap, in estimated tokens. */
export const KEPT_STATE_TOKENS = 800;

export interface KeptStateInput {
    identityName: string;
    place: string | null;
    timeOfDay: string | null;
    weather: string | null;
    /** Each person's Outfit under their name. */
    outfits: ReadonlyArray<{ name: string; outfit: string }>;
    /** Each person's Condition under their name, the user's by the worn identity's. */
    conditions: ReadonlyArray<{ name: string; condition: string }>;
    /** The Chat's Items, oldest first, held and gone; a holder may be `{user}`. */
    items: readonly ChatItem[];
    /** The Established facts, oldest first. */
    facts: ReadonlyArray<{ topic: string; fact: string }>;
}

const END_WORDS: Record<NonNullable<ChatItem['end']>, string> = { used: 'used up', lost: 'lost', destroyed: 'destroyed' };

function section(heading: string, lines: readonly string[]): string | null {
    return lines.length === 0 ? null : `${heading}:\n${lines.map((line) => `- ${line}`).join('\n')}`;
}

function render(input: KeptStateInput, items: readonly ChatItem[], facts: KeptStateInput['facts']): string | null {
    const moment = [
        input.place ? `Place: ${input.place}` : null,
        input.timeOfDay ? `Time of day: ${input.timeOfDay}` : null,
        input.weather ? `Weather: ${input.weather}` : null,
    ].filter((line): line is string => line !== null);
    const blocks = [
        moment.length > 0 ? moment.join('\n') : null,
        section('Conditions (how each is now in body or senses)', input.conditions.map((person) => `${person.name}: ${person.condition}`)),
        section('Wearing', input.outfits.map((person) => `${person.name} is wearing ${person.outfit}`)),
        section(
            'Items',
            items.map((item) => `${item.name}: ${item.end === null ? `held by ${renderUser(item.holder, input.identityName)}` : `${END_WORDS[item.end]}${item.how ? `, ${item.how}` : ''}`}`),
        ),
        section('Established facts', facts.map((fact) => `${fact.topic}: ${fact.fact}`)),
    ].filter((block): block is string => block !== null);
    return blocks.length === 0 ? null : blocks.join('\n\n');
}

/**
 * The block, or null when nothing is kept. Within `KEPT_STATE_TOKENS`: the oldest facts go first,
 * then the oldest Items; the moment, the Conditions and the Outfits always stay.
 */
export function keptStateBlock(input: KeptStateInput): string | null {
    let items = [...input.items];
    let facts = [...input.facts];
    let block = render(input, items, facts);
    while (block !== null && estimateTokens(block) > KEPT_STATE_TOKENS && (facts.length > 0 || items.length > 0)) {
        if (facts.length > 0) facts = facts.slice(1);
        else items = items.slice(1);
        block = render(input, items, facts);
    }
    return block;
}
