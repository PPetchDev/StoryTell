import { PromptMessage } from '../../../service/model-gateway/model-gateway.js';
import { estimateTokens } from '../turn/prompt-tokens.js';

/**
 * The Scene note (.scratch/characters-think-first/spec.md): one play-model call before the reply,
 * beside the Thoughts, that reads the latest of the story and writes down what still holds right
 * now, so the reply keeps to it: where people are, what they hold, an injury or the dark, and who
 * was not there for something. It only notes: it never plans what happens next.
 */

/** The most a note may run to once read, in characters: a few short lines. */
export const SCENE_NOTE_MAX = 700;
export const SCENE_NOTE_LINES = 5;
export const SCENE_NOTE_MAX_TOKENS = 260;
/** It runs beside the Thoughts, so it waits no longer than they do. */
export const SCENE_NOTE_TIMEOUT_MS = 12_000;
/** How much of the latest story the note reads, newest first, in estimated tokens. */
export const SCENE_NOTE_STORY_TOKENS = 3_000;

export interface SceneNoteInput {
    setting: string;
    identityName: string;
    /** The Characters in the moment, by name. */
    present: string[];
    place: string | null;
    timeOfDay: string | null;
    /** The latest of the story as it was told, oldest first; the user's lines begin with their name. */
    story: string[];
    /** What the user just said or did; null on a Continue. */
    userText: string | null;
    /** What the Chat keeps of the story's state (kept-state.ts); null or left out without any. */
    kept?: string | null;
}

function newestThatFit(items: string[], budget: number): string[] {
    const kept: string[] = [];
    let used = 0;
    for (let index = items.length - 1; index >= 0; index--) {
        const cost = estimateTokens(items[index]);
        if (used + cost > budget) break;
        kept.unshift(items[index]);
        used += cost;
    }
    return kept;
}

export function buildSceneNotePrompt(input: SceneNoteInput): { messages: PromptMessage[]; maxTokens: number } {
    const identity = input.identityName;
    const where = [input.place ? `Place: ${input.place}.` : null, input.timeOfDay ? `Time: ${input.timeOfDay}.` : null].filter((line): line is string => line !== null);
    const system = [
        'You keep track of an ongoing piece of interactive fiction for adult readers, so the writer of its next moment keeps to what the story has already set up. Every character is an adult.',
        input.setting.trim() ? `Setting: ${input.setting.trim()}` : null,
    ]
        .filter((block): block is string => block !== null)
        .join('\n\n');
    const user = [
        `In the moment: ${input.present.length > 0 ? input.present.join(', ') : 'nobody but the user'}. The user plays ${identity}.${where.length > 0 ? ` ${where.join(' ')}` : ''}`,
        input.kept ? `What the Chat records as true now, however long ago the story set it. Your note may repeat any of it that bears on this moment:\n<kept_state>\n${input.kept}\n</kept_state>` : null,
        `The latest of the story, as it was told. Lines labelled "${identity}:" are ${identity}'s own.\n<story>\n${newestThatFit(input.story, SCENE_NOTE_STORY_TOKENS).join('\n\n')}\n</story>`,
        input.userText !== null ? `What ${identity} just said or did:\n${identity}: ${input.userText.trim()}` : null,
        `Write a short note of what still holds right now that the next moment must keep to, in at most ${SCENE_NOTE_LINES} lines, each starting "- ":
- where each person is, and anything they hold, wear or have just done that matters now;
- an injury, exhaustion, drink, the dark, distance or anything else that limits what someone can do or see;
- who was not there, or was not told, for something that matters now, and so does not know it (say who and what);
- anything already done or settled that must not happen again or be contradicted (an object already picked up, a name already given, a promise).
Use only what the story says. Never suggest what should happen next, and never decide anything for ${identity}. If nothing needs noting, answer "Nothing to note."`,
    ]
        .filter((block): block is string => block !== null)
        .join('\n\n');
    return {
        messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
        ],
        maxTokens: SCENE_NOTE_MAX_TOKENS,
    };
}

/** The note's lines, out of a code fence, cut at a whole line within SCENE_NOTE_MAX. Null when there is nothing to note. */
export function readSceneNote(text: string): string | null {
    let note = text.trim();
    const fenced = note.match(/^```[^\n]*\n([\s\S]*?)\n?```$/);
    if (fenced) note = fenced[1].trim();
    const lines = note
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '' && !/^-?\s*(none|nothing( to note)?)\.?$/i.test(line));
    const kept: string[] = [];
    // At most five lines, as it is asked for, and within the cap.
    for (const line of lines.slice(0, SCENE_NOTE_LINES)) {
        if ([...kept, line].join('\n').length > SCENE_NOTE_MAX) break;
        kept.push(line);
    }
    return kept.length === 0 ? null : kept.join('\n');
}
