import { DetailKind } from '../../../model/ledger/entities/detail-change.entity.js';
import { PLACE_WEATHERS } from '../../../model/stage/stage.entities.js';
import type { PlaceLook, PlaceWeather } from '../../../model/stage/stage.entities.js';
import type { PromptMessage } from '../../../service/model-gateway/model-gateway.js';

/**
 * How the place the Chat is in should look now (.scratch/living-stage/spec.md, "Weather"): its
 * weather in one of a few words and whether it is indoors, noted by the Judge beside the Weather and
 * kept as the Place is, so a rollback, a Regenerate and a Branch carry it. Only the stage reads it.
 * Pure logic over plain inputs. Kept apart from the Judge's own prompt file: a Chat that does not
 * dress the stage is asked nothing, and its prompt is byte for byte what it was.
 */

/** A recorded change, oldest first in a list. */
export interface LookRecord {
    kind: DetailKind;
    value: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const weatherOf = (value: unknown): PlaceWeather | null => {
    const word = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return (PLACE_WEATHERS as readonly string[]).includes(word) ? (word as PlaceWeather) : null;
};

export function lookValue(look: PlaceLook): string {
    return JSON.stringify({ weather: look.weather, indoors: look.indoors });
}

/** A look as it was recorded; null for a value that cannot be read. */
export function readLook(value: string): PlaceLook | null {
    try {
        const json: unknown = JSON.parse(value);
        const weather = isObject(json) ? weatherOf(json.weather) : null;
        return weather === null ? null : { weather, indoors: (json as Record<string, unknown>).indoors === true };
    } catch {
        return null;
    }
}

/** The look as it stands: the newest record's; null before any. */
export function currentLook(records: readonly LookRecord[]): PlaceLook | null {
    let look: PlaceLook | null = null;
    for (const record of records) if (record.kind === DetailKind.Look) look = readLook(record.value) ?? look;
    return look;
}

/** What the Judge answered, each half null when it is missing or not one of the words. */
export interface JudgedLook {
    weather: PlaceWeather | null;
    indoors: boolean | null;
}

/** The `look` of the Judge's reply, read loosely. */
export function readJudgedLookFrom(reply: string): JudgedLook {
    const none: JudgedLook = { weather: null, indoors: null };
    const match = reply.match(/\{[\s\S]*\}/);
    if (!match) return none;
    try {
        const json: unknown = JSON.parse(match[0]);
        const look = isObject(json) ? json.look : undefined;
        return isObject(look) ? { weather: weatherOf(look.weather), indoors: typeof look.indoors === 'boolean' ? look.indoors : null } : none;
    } catch {
        return none;
    }
}

/** The change one judgement makes: what it left out stands as it was noted, and an answer equal to that is no change. */
export function applyLook(current: PlaceLook | null, judged: JudgedLook): Array<{ kind: DetailKind.Look; characterId: null; value: string }> {
    if (judged.weather === null && judged.indoors === null) return [];
    const next: PlaceLook = { weather: judged.weather ?? current?.weather ?? 'clear', indoors: judged.indoors ?? current?.indoors ?? false };
    if (current && current.weather === next.weather && current.indoors === next.indoors) return [];
    return [{ kind: DetailKind.Look, characterId: null, value: lookValue(next) }];
}

export const LOOK_HEADING = '# How the place looks';

/** What answering about it adds to the Judge's token cap. */
export const LOOK_EXTRA_TOKENS = 30;

export const LOOK_SHAPE = '"look":{"weather":"clear|rain|snow|fog|storm|eclipse","indoors":false}';

export const LOOK_RULE = [
    'Look rule: give "look" in your JSON every time, changed or not: how the place everyone is in should look at the end of the latest exchange.',
    '"weather": what the sky and the air there are doing now, exactly one of:',
    '- "rain": rain is falling.',
    '- "snow": snow is falling.',
    '- "fog": thick fog or mist hangs over the place.',
    '- "storm": a thunderstorm, or a violent storm with wind and rain.',
    '- "eclipse": the moon is covering the sun. Only an eclipse of the sun.',
    '- "clear": none of these: sun, clouds, stars, a dry wind, or the weather has passed. Every other strange sky is "clear" too: a red or second moon, an eclipse of the moon, northern lights, a comet, falling stars, a glowing or magical sky.',
    'Weather goes on until the story shows that it stopped, changed, or was left behind by going somewhere far away or by time passing: until then answer the one noted above. When it has stopped, answer "clear". Going indoors does not stop it: the rain is still seen through the windows, so it stays "rain" with "indoors": true.',
    'Weather that is only talked about, remembered, foretold, dreamed, sung of or painted, or that falls somewhere else, changes nothing: answer the one noted above.',
    '"indoors": answer the one noted above unless the latest exchange itself shows them going in or coming out; a move the story does not show is no move. true inside something closed on all sides (a room, a hall, a shop, a tent, a carriage, a cave), false in the open. Cover overhead alone is still the open: a tarp or canvas held over a fire, an awning, a porch, a tree.',
].join('\n');

/** The Judge's section about it: what was noted before the judged reply, then the rule. */
export function judgeLookSection(current: PlaceLook | null): string {
    const noted = current ? `"weather": "${current.weather}", "indoors": ${current.indoors}` : 'nothing yet (answer "clear" unless the story shows otherwise)';
    return `${LOOK_HEADING}\nNoted before: ${noted}\n${LOOK_RULE}`;
}

/** The reply shape with `look`, inside the shape itself as the Conditions are, so the model returns it. */
export function withLookShape(system: string): string {
    const shaped = system.replace(/\}\nEmpty arrays when nothing changed\.$/, `,\n ${LOOK_SHAPE}}\nEmpty arrays when nothing changed.`);
    return shaped !== system ? shaped : `${system}\nThe JSON also has ${LOOK_SHAPE}.`;
}

/** The Judge's prompt with the look: only for a Chat that dresses the stage. */
export function withLookJudge<P extends { messages: PromptMessage[]; maxTokens: number }>(prompt: P, section: string): P {
    const messages = prompt.messages.map((message, index) => {
        if (index === 0 && message.role === 'system') return { ...message, content: withLookShape(message.content) };
        if (index === prompt.messages.length - 1 && message.role === 'user') return { ...message, content: `${message.content}\n\n${section}` };
        return message;
    });
    return { ...prompt, messages, maxTokens: prompt.maxTokens + LOOK_EXTRA_TOKENS };
}
