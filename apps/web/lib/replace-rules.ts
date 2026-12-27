import { apiFetch, apiSend } from './api';
import type { ReplaceRuleLogic } from './apply-replace-rules';
import type { Story } from './story';

export * from './apply-replace-rules';

// Mirrors the API's Replace rule DTOs (apps/api/src/api/replace-rule/dto/replace-rule.response.dto.ts).

/** What a rule does, and where it applies (.scratch/saved-replies-and-replace-rules/spec.md). */
export interface ReplaceRuleFields {
    /** Never trimmed: its spaces are part of the pattern. */
    find: string;
    /** May be empty: what was found is removed. */
    replace: string;
    regex: boolean;
    ignoreCase: boolean;
    /** Applied to AI Messages as shown; what is stored never changes. */
    onAi: boolean;
    /** Applied to my Messages before sending. */
    onMine: boolean;
}

export interface ReplaceRule extends ReplaceRuleFields {
    id: number;
}

/** A rule as the Chat detail lists it, in apply order (app-wide, then the Story's), parked ones left out. */
export type ChatReplaceRule = ReplaceRuleFields;

export interface ReplaceRuleList {
    replaceRules: ReplaceRule[];
}

/** Where a list of rules is saved: each write answers the scope's whole list, in order. */
export interface ReplaceRuleStore {
    /** The list as it is stored now. */
    read(): Promise<ReplaceRule[]>;
    add(fields: ReplaceRuleFields): Promise<ReplaceRule[]>;
    update(id: number, fields: Partial<ReplaceRuleFields>): Promise<ReplaceRule[]>;
    remove(id: number): Promise<ReplaceRule[]>;
    reorder(ids: number[]): Promise<ReplaceRule[]>;
}

const list = (answer: ReplaceRuleList) => answer.replaceRules;

/** The app-wide list is read with useApiQuery('/replace-rules'). */
export const appReplaceRules: ReplaceRuleStore = {
    read: () => apiFetch<ReplaceRuleList>('/replace-rules').then(list),
    add: (fields) => apiSend<ReplaceRuleList>('POST', '/replace-rules', fields).then(list),
    update: (id, fields) => apiSend<ReplaceRuleList>('PATCH', `/replace-rules/${id}`, fields).then(list),
    remove: (id) => apiSend<ReplaceRuleList>('DELETE', `/replace-rules/${id}`).then(list),
    reorder: (ids) => apiSend<ReplaceRuleList>('PUT', '/replace-rules/order', { ids }).then(list),
};

/** A Story's own: each write answers the whole Story, handed to `onStory` before its rules are taken. */
export function storyReplaceRules(storyId: number, onStory: (story: Story) => void = () => {}): ReplaceRuleStore {
    const rules = (story: Story) => {
        onStory(story);
        return story.replaceRules;
    };
    const base = `/stories/${storyId}/replace-rules`;
    return {
        read: () => apiFetch<Story>(`/stories/${storyId}`).then((story) => story.replaceRules),
        add: (fields) => apiSend<Story>('POST', base, fields).then(rules),
        update: (id, fields) => apiSend<Story>('PATCH', `${base}/${id}`, fields).then(rules),
        remove: (id) => apiSend<Story>('DELETE', `${base}/${id}`).then(rules),
        reorder: (ids) => apiSend<Story>('PUT', `${base}/order`, { ids }).then(rules),
    };
}

const logicOf = ({ find, replace, regex, ignoreCase }: ChatReplaceRule): ReplaceRuleLogic => ({ find, replace, regex, ignoreCase });

/** The Chat's rules that change how AI Messages read: on AI Messages, in apply order. */
export function onAiRules(rules: readonly ChatReplaceRule[]): ReplaceRuleLogic[] {
    return rules.filter((rule) => rule.onAi).map(logicOf);
}

/** The Chat's rules that fix my Messages before they are sent: on my Messages, in apply order. */
export function onMineRules(rules: readonly ChatReplaceRule[]): ReplaceRuleLogic[] {
    return rules.filter((rule) => rule.onMine).map(logicOf);
}

/**
 * Why a regex Find doesn't compile, or null (spec: "Checks at save"). Compiling never runs the
 * pattern, so it can't hang the page; the API stays the authority on everything else.
 */
export function regexCompileError(find: string, ignoreCase = false): string | null {
    try {
        new RegExp(find, ignoreCase ? 'gi' : 'g');
        return null;
    } catch (error) {
        return (error as Error).message;
    }
}
