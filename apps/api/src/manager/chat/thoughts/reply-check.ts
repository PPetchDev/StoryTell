import { PromptMessage } from '../../../service/model-gateway/model-gateway.js';
import { estimateTokens } from '../turn/prompt-tokens.js';

/**
 * The Reply check (.scratch/characters-think-first/spec.md): one play-model call after a reply is
 * written and before it is shown, that reads it against the story for the mistakes a careful
 * reader notices (a contradiction, a line written for the user, knowing what was never seen). A
 * reply with any is written once more with them named. Its kinds and wording come from the audit
 * of live replies on 2026-12-03, where 6 of 48 replies had such a mistake.
 */

export const REPLY_CHECK_MAX_TOKENS = 700;
/** How long the reply waits on the check, and then on the rewrite, before it is shown as written. */
export const REPLY_CHECK_TIMEOUT_MS = 20_000;
export const REPLY_REWRITE_TIMEOUT_MS = 60_000;
/** How much of the story the check reads before the reply, newest first, in estimated tokens. */
export const REPLY_CHECK_STORY_TOKENS = 4_000;

export const FAULT_KINDS = ['unseen_knowledge', 'ignored_state', 'no_first_reaction', 'pleases_user', 'contradiction', 'speaks_for_user'] as const;
export type FaultKind = (typeof FAULT_KINDS)[number];

export interface ReplyFault {
    /** `foreign_letters` is found by code (foreign-letters.ts), never asked of the check. */
    kind: FaultKind | 'foreign_letters';
    who: string;
    quote: string;
    why: string;
}

export interface ReplyCheckInput {
    setting: string;
    identityName: string;
    cast: { name: string; personality: string }[];
    /** The story before the reply as it was told, oldest first; the user's lines begin with their name. */
    story: string[];
    userText: string | null;
    reply: string;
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

const SYSTEM = `You check one reply of an ongoing piece of interactive fiction for adult readers for the mistakes a careful human reader would notice. Judge only what is written. The story so far comes before the reply.

Report a fault only when you are sure, quoting the reply word for word. The kinds:
- "unseen_knowledge": a character knows or refers to something they could not know: said or done where they were not, never told to them, a name never given.
- "ignored_state": the reply ignores a physical state the story set up: an injury, darkness, distance, tied or full hands, clothes, being asleep, drunk or hidden, or where someone is.
- "no_first_reaction": something sudden, painful, shameful or frightening happened to a character and they show none of the first reaction anyone would have.
- "pleases_user": a character agrees with, approves of or goes along with something plainly against their own interests, values or safety, just because the user's character wanted it.
- "contradiction": the reply contradicts something the story already established: a fact, a name, an object, who did or said what.
- "speaks_for_user": the reply decides words, actions, feelings, knowledge or body for the user's character.
Do not report style, prose, pacing or tone. A character's personality may make an unusual reaction right; that is not a fault.

Answer with only JSON: {"faults":[{"kind":"...","who":"character name","quote":"exact words from the reply","why":"one sentence"}]}, with an empty list when there is no fault.`;

export function buildReplyCheckPrompt(input: ReplyCheckInput): { messages: PromptMessage[]; maxTokens: number; json: true } {
    const identity = input.identityName;
    const cast = input.cast.map((member) => `- ${member.name}: ${member.personality.slice(0, 300)}`).join('\n');
    const user = [
        input.setting.trim() ? `Setting: ${input.setting.trim().slice(0, 1_200)}` : null,
        `The user plays ${identity}.`,
        cast ? `Characters:\n${cast}` : null,
        input.kept
            ? `What the Chat records as true now, however long ago the story set it. A reply that contradicts the kept state, and is not explained by the user's turn, has a fault: "ignored_state" for a Condition, the Place or the dark; "contradiction" for an Item, an Outfit or a fact. Say in "why" what the kept state says.\n<kept_state>\n${input.kept}\n</kept_state>`
            : null,
        `<story_so_far>\n${newestThatFit(input.story, REPLY_CHECK_STORY_TOKENS).join('\n\n')}${input.userText !== null ? `\n\n${identity}: ${input.userText.trim()}` : ''}\n</story_so_far>`,
        `<reply>\n${input.reply}\n</reply>`,
    ]
        .filter((block): block is string => block !== null)
        .join('\n\n');
    return {
        messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: user },
        ],
        maxTokens: REPLY_CHECK_MAX_TOKENS,
        json: true,
    };
}

/** The faults in the answer, each of a known kind and with a quote; null when the answer cannot be read, so the reply is kept. */
export function readReplyCheck(text: string): ReplyFault[] | null {
    const body = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        return null;
    }
    const faults = (parsed as { faults?: unknown })?.faults;
    if (!Array.isArray(faults)) return null;
    return faults.flatMap((fault): ReplyFault[] => {
        const { kind, who, quote, why } = (fault ?? {}) as Record<string, unknown>;
        if (!(FAULT_KINDS as readonly unknown[]).includes(kind) || typeof quote !== 'string' || quote.trim() === '') return [];
        return [{ kind: kind as FaultKind, who: typeof who === 'string' ? who : '', quote: quote.trim(), why: typeof why === 'string' ? why : '' }];
    });
}

/** The turn's own prompt, the draft as the model's answer, and one more turn naming each fault: the reply is written again whole. */
export function rewriteMessages(turn: PromptMessage[], draft: string, faults: ReplyFault[]): PromptMessage[] {
    const named = faults.map((fault) => `- "${fault.quote}": ${fault.why}`).join('\n');
    return [
        ...turn,
        { role: 'assistant', content: draft },
        {
            role: 'user',
            content: `(Out of character.) A careful reader found these mistakes in your reply above:
${named}
Write the whole reply again, fixing only these and keeping everything else as it was, in the same format. Answer with only the reply.`,
        },
    ];
}
