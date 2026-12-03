import { Injectable } from '@nestjs/common';

import { ModelGateway, ServedFor, TextCompletionRequest, TextCompletionResult } from '../../../service/model-gateway/model-gateway.js';
import { buildReplyCheckPrompt, readReplyCheck, REPLY_CHECK_TIMEOUT_MS, REPLY_REWRITE_TIMEOUT_MS, ReplyCheckInput, ReplyFault, rewriteMessages } from './reply-check.js';
import { buildSceneNotePrompt, readSceneNote, SCENE_NOTE_TIMEOUT_MS, SceneNoteInput } from './scene-note.js';
import { buildThoughtPrompt, readThought, THOUGHT_TIMEOUT_MS, ThoughtPromptInput } from './thoughts.js';

/** The call's answer, or a rejection once `ms` have gone by or `signal` (the user's Stop) aborts. */
async function within(ms: number, call: Promise<TextCompletionResult>, signal?: AbortSignal): Promise<TextCompletionResult> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms);
        onAbort = () => reject(new Error('stopped'));
        if (signal?.aborted) onAbort();
        else signal?.addEventListener('abort', onAbort, { once: true });
    });
    try {
        return await Promise.race([call, late]);
    } finally {
        clearTimeout(timer);
        if (onAbort) signal?.removeEventListener('abort', onAbort);
    }
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The calls that think around a reply, each under its own call kind in the text pool: a
 * Character's Thought (.scratch/character-minds/spec.md), and the Scene note, the Reply check and
 * the rewrite (.scratch/characters-think-first/spec.md). None decides anything: the Chat manager
 * decides who, when and what to do with the answer, and a failed or late call never stops a reply.
 */
@Injectable()
export class ThoughtsManagerService {
    constructor(private readonly gateway: ModelGateway) {}

    /** The thought, or null when the call failed, came back empty or took longer than `THOUGHT_TIMEOUT_MS`. */
    async think(input: ThoughtPromptInput, servedFor: ServedFor): Promise<{ text: string | null; error: string | null }> {
        const prompt = buildThoughtPrompt(input);
        try {
            const result = await within(THOUGHT_TIMEOUT_MS, this.gateway.completeText({ kind: 'character_thought', messages: prompt.messages, maxTokens: prompt.maxTokens, servedFor }));
            const text = readThought(result.text, input.character.name);
            return { text, error: text === null ? 'an empty answer' : null };
        } catch (error) {
            return { text: null, error: reason(error) };
        }
    }

    /** What still holds right now, or null when there is nothing to note, the call failed or took longer than `SCENE_NOTE_TIMEOUT_MS`. */
    async noteScene(input: SceneNoteInput, servedFor: ServedFor): Promise<{ note: string | null; error: string | null }> {
        const prompt = buildSceneNotePrompt(input);
        try {
            const result = await within(SCENE_NOTE_TIMEOUT_MS, this.gateway.completeText({ kind: 'scene_note', messages: prompt.messages, maxTokens: prompt.maxTokens, servedFor }));
            return { note: readSceneNote(result.text), error: null };
        } catch (error) {
            return { note: null, error: reason(error) };
        }
    }

    /** The faults found in a reply, or null when the call failed, was late or its answer could not be read, so the reply is kept. */
    async checkReply(input: ReplyCheckInput, servedFor: ServedFor, signal?: AbortSignal): Promise<{ faults: ReplyFault[] | null; error: string | null }> {
        const prompt = buildReplyCheckPrompt(input);
        try {
            const result = await within(
                REPLY_CHECK_TIMEOUT_MS,
                this.gateway.completeText({ kind: 'reply_check', messages: prompt.messages, maxTokens: prompt.maxTokens, json: prompt.json, servedFor }),
                signal,
            );
            const faults = readReplyCheck(result.text);
            return { faults, error: faults === null ? 'an answer that could not be read' : null };
        } catch (error) {
            return { faults: null, error: reason(error) };
        }
    }

    /** The reply written once more with its faults named, on the turn's own request; null when that failed, was late or came back empty. */
    async rewrite(turn: TextCompletionRequest, draft: string, faults: ReplyFault[], signal?: AbortSignal): Promise<{ result: TextCompletionResult | null; error: string | null }> {
        try {
            const result = await within(REPLY_REWRITE_TIMEOUT_MS, this.gateway.completeText({ ...turn, kind: 'reply_rewrite', messages: rewriteMessages(turn.messages, draft, faults) }), signal);
            return result.text.trim() === '' ? { result: null, error: 'an empty answer' } : { result, error: null };
        } catch (error) {
            return { result: null, error: reason(error) };
        }
    }
}
