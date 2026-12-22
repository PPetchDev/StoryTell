import { UnparseableOutputError } from '../../../errors/model-gateway.errors.js';
import { AUTHOR_MODEL, MessageKind } from '../../../model/chat/entities/message.entity.js';
import { TIMES_OF_DAY, TimeOfDay } from '../../../model/chat/entities/chat.entity.js';
import {
    BOND_AXES,
    BOND_AXIS_NAMES,
    BondAxis,
    BondLevels,
    bondAxisScale,
    bondLevelWord,
    clampToRange,
    isBondLevel,
    sameBondLevels,
} from '../../../model/ledger/bond-axes.js';
import { PromptMessage } from '../../../service/model-gateway/model-gateway.js';
import { exchangeUserLine } from '../exchange.js';
import { renderUser } from '../memory/render-user.js';
import { castMemberNamed, sameName } from '../names.js';
import { estimateTokens } from '../turn/prompt-tokens.js';

/**
 * Bonds over a stretch (.scratch/lives-of-their-own/issues/02-bonds-over-a-stretch.md, decision 9):
 * a separate Bond-only background call over the exchanges since the Bonds were last looked at this
 * way. A good in-story day together may move one level one step; a plain stretch moves nothing; the
 * Judge keeps moving a Bond at once on a big event. The answer is asked three times and voted axis by
 * axis: only a direction at least two answers move an axis in reaches the ledger; every change names
 * the moments in the stretch that earned it. A kept change also carries the Bond's words as they
 * should read now: the label only changes when the feeling changed in kind, and a description that
 * is no longer true is written anew by the Judge's rule, keeping every open grievance, debt, promise
 * and Belief named. Pure logic over plain inputs: the manager gathers them.
 */

/** How many times the stretch is asked; a change is kept only when at least this many agree (two of three). */
export const BOND_STRETCH_ASKS = 3;
/** At least this many answers must be readable for a run to count as a look. */
export const BOND_STRETCH_MAJORITY = 2;
/**
 * Enough written replies since the last look to look again: 30. Chat 9's two in-story days ran
 * about 40 to 49 written replies each, so 30 is about a day's worth of exchanges; a day that turns
 * is looked at then, and a story whose clock barely moves is still looked at about once a day. One
 * step per axis per look then keeps growth to about one step a day.
 */
export const BOND_STRETCH_REPLIES = 30;
/**
 * The most exchanges one look reads, newest kept: an old Chat with no look yet (Chat 3 and Chat 4
 * hold hundreds of replies) is looked at over its newest stretch only, never from its start.
 */
export const BOND_STRETCH_MAX_EXCHANGES = 30;
/** The most estimated tokens of exchanges one look reads, newest kept; the newest exchange is always kept. */
export const BOND_STRETCH_EXCHANGE_TOKEN_BUDGET = 18_000;
/** What one Bond stretch answer may write: several changes, each with new words, a cause and moments. */
export const BOND_STRETCH_MAX_TOKENS = 1600;
/** One level step an axis a run, up or down. */
export const BOND_STRETCH_MAX_STEP = 1;

export interface BondStretchCastMember {
    id: number;
    name: string;
    personality: string;
    /** Not in the story now: no Bond change from them (others may still change how they feel toward them). */
    sittingOut?: boolean;
}

export interface BondStretchBond {
    fromCharacterId: number;
    toCharacterId: number | null;
    label: string;
    description: string;
    /** null while the Bond has no levels yet: only the Judge measures those, never this call. */
    levels: BondLevels | null;
}

/** One exchange of the stretch, oldest first. */
export interface BondStretchExchange {
    messageId: number;
    /** The reply's Message position, shown as "reply #N". */
    position: number;
    /** The name the user wrote this exchange as; defaults to the input's identityName. */
    identityName?: string;
    /** null after a Continue. */
    userText: string | null;
    aiText: string;
}

/** One Bond the Judge moved inside the stretch, with the levels before and after that move. */
export interface BondStretchJudgeMove {
    fromCharacterId: number;
    toCharacterId: number | null;
    before: BondLevels;
    after: BondLevels;
}

export interface BondStretchInput {
    cast: BondStretchCastMember[];
    identityName: string;
    bonds: BondStretchBond[];
    beliefs?: Array<{ characterName: string; text: string }>;
    exchanges: BondStretchExchange[];
    sittingOut?: number[];
    /** Bonds the Judge already moved at this same reply: never moved again by this run. */
    movedByJudge?: ReadonlyArray<{ fromCharacterId: number; toCharacterId: number | null }>;
    /**
     * Moves the Judge made inside the stretch: a level it moved one way is not moved that same way
     * again for the same moments.
     */
    judgeMovesInStretch?: ReadonlyArray<BondStretchJudgeMove>;
}

/** One change the model gave for the stretch, with the Bond's words as they should read now. */
export interface BondStretchJudgedChange {
    from: string;
    to: string;
    label: string;
    description: string;
    levels: Partial<BondLevels> | null;
    cause: string;
    /** Exchange numbers (1 to N, as numbered in the stretch) that earned the change. */
    moments: number[];
}

export interface BondStretchAnswer {
    bondChanges: BondStretchJudgedChange[];
}

/** A change at least two answers agreed on, with the app's rules applied. */
export interface BondStretchChange {
    fromCharacterId: number;
    toCharacterId: number | null;
    fromName: string;
    /** null means toward the user. */
    toName: string | null;
    /** The Bond's words as they should read now, from the agreeing answers. */
    label: string;
    description: string;
    before: { label: string; description: string; levels: BondLevels };
    levels: BondLevels;
    cause: string;
    moments: number[];
    /** The ledger event: the moments (exchange and reply numbers) and the cause. */
    event: string;
}

export interface BondStretchResult {
    changes: BondStretchChange[];
    rejected: string[];
    /** How many of the three answers could be read. */
    readable: number;
}

const SITTING_OUT_MARK = ' [SITTING OUT: not in the story now. No Bond changes from them; others may still change how they feel toward them.]';

/** The Bond rules of the stretch call, over the stretch rather than one exchange. */
export const BOND_STRETCH_SYSTEM = `You track hidden feelings (Bonds) for Characters in an interactive story. You judge what CHANGED over a stretch of exchanges since the Bonds were last reviewed.

Bond rules:
- A Bond is directional: one Character's feelings toward the user ("user") or toward another Character. Shape: a 1–3 word English label plus a 1–3 sentence description, and a level on four axes:
${BOND_AXES.map((axis) => `  ${bondAxisScale(axis)}`).join('\n')}
- Bonds shift GRADUALLY. Most Bonds stay unchanged in a stretch: a plain stretch of errands, small talk, or ordinary days with nothing given or promised moves nothing.
- A good in-story day together may move a level ONE step: someone showed real care, kept a promise, shared something of themselves, or the bond deepened through what they did together. Judge the whole stretch: it may hold ordinary days and still earn a step if, over the stretch, that happened. A big event (betrayal, rescue, confession, first intimacy, a serious threat, a change of feeling in kind) moves a Bond at once, and the Judge handles those.
- Judge each Bond on its own: one Bond may move while the others stay unchanged, and most Bonds in a stretch stay unchanged. Move only a Bond with a clear, unmistakable moment of its own in the stretch; usually only one or two Bonds move in a stretch, and never every Bond at once. A moment about someone else, or a moment that was brief or ordinary, is not enough. Move a level when the stretch as a whole earns it, not only the latest exchange: an exchange earlier in the stretch can earn the step even if the latest one is quiet. Never move it just because people were polite, present, or talked.
- Each axis moves at most ONE step per stretch: trust, affection, desire and tension each may go up or down by one, never more. Every change moves at least one level; never send new words alone.
- A level the Judge already moved inside this stretch is not moved again the same way for the same moments.
- Every change gives the Bond's label and description as they should read now, beside its new levels. A label is a 1–3 word feeling or bond (e.g. "Cautious trust", "Wary respect"), never a question, a role or an accusation. If the old label no longer fits how the Character feels now, or contradicts the new levels (an old label of suspicion, fear or enmity after trust has grown), replace it with a new label that fits the feeling now; never just rephrase or intensify the old one. If the old label still fits, keep it. When the old description is no longer true of the feeling, write the whole description anew in 1–3 sentences: do not paste the old sentences in front of the new ones, and do not keep old claims that no longer hold. Keep the old description only when it is still true as written. A new description may state only what this stretch itself shows, or what the old description or a Belief already holds: never add an event, motive, promise or feeling the stretch does not show, and never give the Character credit for what the user did (if the user burned a letter, wrote a note or made a gift, say the user did, or leave it out). A new description follows the Judge's rule: what is still unsettled between the two stays named: a grievance, a debt, either way, a promise not yet kept, and a Belief the Character holds about the other stay open until an event in the story settles them: an apology accepted, the debt repaid, the promise kept or broken for good, the truth shown. Time and friendly turns settle nothing. A new description must still name every open matter of the one before it, beside how the feeling stands now, in plain sentences, never as a list or heading. Name only matters the story or the Bond already holds; never invent one. A change that settles one says in its cause what settled it, and the description then leaves it out. Never put a Secret's content in a description.
- At most one change per Bond per stretch.
- Only move a Bond listed under Current Bonds, and only from a Character not sitting out. Never create a new pair.
- Every change must name the moments in the stretch that earned it: "moments" is a list of exchange numbers (1 to N, as numbered in the stretch: 1, 2, ... N) where it happened, and "cause" says in one sentence what happened there. Never cite an exchange number outside the stretch; a change without moments is not a change.
- When in doubt about a Bond, leave that Bond unchanged.

Reply with JSON only:
{"bond_changes":[{"from":"Name","to":"user|Name","label":"...","description":"...","levels":{"trust":0,"affection":0,"desire":0,"tension":0},"cause":"...","moments":[1,4]}]}
Empty arrays when nothing changed.`;

/** "Trust: inclined to trust (1) · Affection: fond (1) · ..." */
export function bondLevelsWithNumbers(levels: BondLevels): string {
    return BOND_AXES.map((axis) => `${BOND_AXIS_NAMES[axis]}: ${bondLevelWord(axis, levels[axis])} (${levels[axis]})`).join(' · ');
}

/** The stretch call's prompt: Cast, Current Bonds, Beliefs, Judge moves inside the stretch, and the numbered exchanges since the last look. */
export function buildBondStretchPrompt(input: BondStretchInput): { messages: PromptMessage[]; maxTokens: number } {
    const cast = input.cast
        .map((member) => `- ${member.name}: ${member.personality}${member.sittingOut ? SITTING_OUT_MARK : ''}`)
        .join('\n');
    const nameOf = (id: number | null): string | null => (id === null ? 'user' : (input.cast.find((member) => member.id === id)?.name ?? null));
    const bonds = input.bonds
        .flatMap((bond) => {
            if (bond.levels === null) return [];
            const fromName = nameOf(bond.fromCharacterId);
            const toName = nameOf(bond.toCharacterId);
            if (!fromName || !toName) return [];
            return [`- ${fromName} → ${toName}: "${bond.label}" — ${bond.description} (${bondLevelsWithNumbers(bond.levels)})`];
        })
        .join('\n') || '(none yet)';
    const beliefs = input.beliefs ?? [];
    const beliefBlock =
        beliefs.length > 0
            ? `\n\n# Beliefs\n${beliefs.map((belief) => `- ${belief.characterName} believes: ${renderUser(belief.text, input.identityName)}`).join('\n')}`
            : '';
    const judgeMoves = (input.judgeMovesInStretch ?? []).flatMap((move) => {
        const fromName = nameOf(move.fromCharacterId);
        const toName = nameOf(move.toCharacterId);
        if (!fromName || !toName) return [];
        const deltas = BOND_AXES.filter((axis) => move.before[axis] !== move.after[axis]).map(
            (axis) => `${BOND_AXIS_NAMES[axis]} ${move.before[axis]} → ${move.after[axis]}`,
        );
        if (deltas.length === 0) return [];
        return [`- ${fromName} → ${toName}: ${deltas.join(', ')}`];
    });
    const judgeBlock =
        judgeMoves.length > 0
            ? `\n\n# Already moved by the Judge inside this stretch\n${judgeMoves.join('\n')}\nDo not move those levels the same way again for the same moments.`
            : '';
    const exchanges = input.exchanges
        .map((exchange, index) => {
            const latest = index === input.exchanges.length - 1 ? ' (the latest)' : '';
            const userLine = exchangeUserLine(exchange.identityName ?? input.identityName, exchange.userText);
            return `### Exchange ${index + 1}${latest}\n${userLine}\n\n${exchange.aiText}`;
        })
        .join('\n\n');
    const user = `# Cast
${cast}
The user plays ${input.identityName} (refer to them as "user").

# Current Bonds
${bonds}${beliefBlock}${judgeBlock}

# Stretch (oldest first; judge the whole stretch, not only the last exchange)
${exchanges}

# Reminder
Judge the whole stretch above, not only the latest exchange: an earlier exchange can earn a change even when the latest one is quiet. Move only Bonds with a clear moment of their own; most Bonds stay unchanged. Cite each change's moments by exchange number (1 to ${input.exchanges.length}).`;
    return {
        messages: [
            { role: 'system', content: BOND_STRETCH_SYSTEM },
            { role: 'user', content: user },
        ],
        maxTokens: BOND_STRETCH_MAX_TOKENS,
    };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Reads the model's JSON loosely: items without a from and a to are dropped; other fields read safely. */
export function parseBondStretch(text: string): BondStretchAnswer {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new UnparseableOutputError('The Bond stretch writer wrote no JSON object.');
    let json: unknown;
    try {
        json = JSON.parse(match[0]);
    } catch (error) {
        throw new UnparseableOutputError(`The Bond stretch writer's JSON could not be read: ${(error as Error).message}`);
    }
    if (!isObject(json)) throw new UnparseableOutputError('The Bond stretch writer wrote no JSON object.');
    const bondChanges = (Array.isArray(json.bond_changes) ? json.bond_changes : []).flatMap((item): BondStretchJudgedChange[] => {
        if (!isObject(item)) return [];
        const from = str(item.from);
        const to = str(item.to);
        if (!from || !to) return [];
        return [
            {
                from,
                to,
                label: str(item.label),
                description: str(item.description),
                levels: readLevels(item.levels),
                cause: str(item.cause),
                moments: readMoments(item.moments),
            },
        ];
    });
    return { bondChanges };
}

/** Only known axes with a whole number in range; anything else is ignored. Null when not an object. */
function readLevels(value: unknown): Partial<BondLevels> | null {
    if (!isObject(value)) return null;
    const levels: Partial<BondLevels> = {};
    for (const axis of BOND_AXES) {
        const level = value[axis];
        if (isBondLevel(axis, level)) levels[axis] = level;
    }
    return levels;
}

/** Exchange numbers as given: whole numbers, or strings of digits; anything else is dropped. */
function readMoments(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item): number[] => {
        if (typeof item === 'number' && Number.isInteger(item) && item >= 1) return [item];
        if (typeof item === 'string' && /^\d+$/.test(item.trim()) && Number(item.trim()) >= 1) return [Number(item.trim())];
        return [];
    });
}

/**
 * One run's levels: each axis at most ONE step from where it stands, up or down, and in range.
 * Axes the change leaves out keep their level. Tension is held to one step here too (the Judge
 * alone may raise it two on a big event).
 */
export function stepBondStretchLevels(current: BondLevels, judged: Partial<BondLevels> | null): { levels: BondLevels; clamped: string[] } {
    const clamped: string[] = [];
    if (judged === null) return { levels: { ...current }, clamped };
    const levels = { ...current };
    for (const axis of BOND_AXES) {
        const wanted = judged[axis];
        if (wanted === undefined) continue;
        const moved = clampToRange(axis, Math.min(current[axis] + BOND_STRETCH_MAX_STEP, Math.max(current[axis] - BOND_STRETCH_MAX_STEP, wanted)));
        if (moved !== wanted) clamped.push(`${BOND_AXIS_NAMES[axis]} ${current[axis]} → ${wanted} clamped to ${moved}`);
        levels[axis] = moved;
    }
    return { levels, clamped };
}

/** "Across exchanges 3, 7 (replies #58, #62): <cause>" */
export function formatBondStretchEvent(cause: string, moments: readonly number[], exchanges: readonly BondStretchExchange[]): string {
    const refs = moments.map((number) => `#${exchanges[number - 1].position}`).join(', ');
    return `Across ${moments.length === 1 ? 'exchange' : 'exchanges'} ${moments.join(', ')} (${moments.length === 1 ? 'reply' : 'replies'} ${refs}): ${cause}`;
}

/**
 * What reaches the ledger from the three answers: vote each axis on its own, and keep a direction at
 * least two answers moved that axis in (after the one-step rule, with a cause and valid moments).
 * A kept change needs at least one axis with a majority. Unknown names and pairs, unmeasured Bonds,
 * sitting-out Characters, self-Bonds, no-op levels, Bonds the Judge already moved at this reply, and
 * levels the Judge already moved the same way inside the stretch are dropped. For a kept change the
 * Bond's words are the ones most of the agreeing answers gave (first answer on a tie); words never
 * change without a kept level change. `rejected` says why each dropped item was dropped, for the log.
 */
export function voteBondStretch(input: BondStretchInput, answers: ReadonlyArray<BondStretchAnswer | null>): BondStretchResult {
    const rejected: string[] = [];
    const readable = answers.filter((answer): answer is BondStretchAnswer => answer !== null).length;
    if (readable < BOND_STRETCH_MAJORITY) {
        return { changes: [], rejected: [`fewer than ${BOND_STRETCH_MAJORITY} readable answers`], readable };
    }
    const sittingOut = new Set([...(input.sittingOut ?? []), ...input.cast.filter((member) => member.sittingOut).map((member) => member.id)]);
    const measured = new Map<string, BondStretchBond>();
    const pairKey = (fromId: number, toId: number | null): string => `${fromId}->${toId ?? 'user'}`;
    for (const bond of input.bonds) {
        if (bond.levels === null) continue;
        measured.set(pairKey(bond.fromCharacterId, bond.toCharacterId), bond);
    }
    const movedByJudge = new Set((input.movedByJudge ?? []).map((bond) => pairKey(bond.fromCharacterId, bond.toCharacterId)));
    /** For each Bond, the axis directions (+1/-1) the Judge already moved inside the stretch. */
    const judgeDirections = new Map<string, Set<string>>();
    for (const move of input.judgeMovesInStretch ?? []) {
        const key = pairKey(move.fromCharacterId, move.toCharacterId);
        const directions = judgeDirections.get(key) ?? new Set<string>();
        for (const axis of BOND_AXES) {
            const delta = move.after[axis] - move.before[axis];
            if (delta !== 0) directions.add(`${axis}:${delta > 0 ? 1 : -1}`);
        }
        judgeDirections.set(key, directions);
    }

    interface Candidate {
        key: string;
        bond: BondStretchBond;
        fromName: string;
        toName: string | null;
        levels: BondLevels;
        label: string;
        description: string;
        cause: string;
        moments: number[];
        answerIndex: number;
    }
    const candidates: Candidate[] = [];
    for (const [answerIndex, answer] of answers.entries()) {
        if (answer === null) continue;
        const seen = new Set<string>();
        for (const change of answer.bondChanges) {
            const from = castMemberNamed(input.cast, change.from);
            const towardUser = sameName(change.to, 'user') || sameName(change.to, input.identityName);
            const to = towardUser ? null : castMemberNamed(input.cast, change.to);
            if (!from || (!towardUser && !to)) {
                rejected.push(`Bond ${change.from} → ${change.to}: unknown name`);
                continue;
            }
            if (sittingOut.has(from.id)) {
                rejected.push(`Bond ${from.name} → ${change.to}: ${from.name} is sitting out`);
                continue;
            }
            if (to && to.id === from.id) {
                rejected.push(`Bond ${from.name} → ${from.name}: a Character's feelings toward itself`);
                continue;
            }
            const key = pairKey(from.id, to?.id ?? null);
            if (seen.has(key)) {
                rejected.push(`Bond ${from.name} → ${to?.name ?? 'user'}: a second change in one answer`);
                continue;
            }
            seen.add(key);
            if (movedByJudge.has(key)) {
                rejected.push(`Bond ${from.name} → ${to?.name ?? 'user'}: the Judge moved it at this reply`);
                continue;
            }
            const bond = measured.get(key);
            if (!bond || bond.levels === null) {
                rejected.push(`Bond ${from.name} → ${to?.name ?? 'user'}: not a measured Bond`);
                continue;
            }
            if (change.moments.length === 0 || change.moments.some((moment) => !Number.isInteger(moment) || moment < 1 || moment > input.exchanges.length)) {
                rejected.push(`Bond ${from.name} → ${to?.name ?? 'user'}: moments must be exchange numbers 1 to ${input.exchanges.length}`);
                continue;
            }
            if (change.cause === '') {
                rejected.push(`Bond ${from.name} → ${to?.name ?? 'user'}: no cause named`);
                continue;
            }
            const step = stepBondStretchLevels(bond.levels, change.levels);
            if (sameBondLevels(bond.levels, step.levels)) {
                rejected.push(`Bond ${from.name} → ${to?.name ?? 'user'}: no level moved`);
                continue;
            }
            // A level the Judge already moved one way inside the stretch is not moved that way again.
            const levels = { ...step.levels };
            const blocked: string[] = [];
            const directions = judgeDirections.get(key);
            for (const axis of BOND_AXES) {
                const delta = levels[axis] - bond.levels[axis];
                if (delta === 0 || !directions) continue;
                const direction = delta > 0 ? 1 : -1;
                if (directions.has(`${axis}:${direction}`)) {
                    blocked.push(`${BOND_AXIS_NAMES[axis]} ${bond.levels[axis]} → ${levels[axis]}`);
                    levels[axis] = bond.levels[axis];
                }
            }
            if (sameBondLevels(bond.levels, levels)) {
                rejected.push(
                    blocked.length > 0
                        ? `Bond ${from.name} → ${to?.name ?? 'user'}: the Judge already moved ${blocked.join(', ')} that way inside the stretch`
                        : `Bond ${from.name} → ${to?.name ?? 'user'}: no level moved`,
                );
                continue;
            }
            const moments = [...new Set(change.moments)].sort((a, b) => a - b);
            candidates.push({
                key,
                bond,
                fromName: from.name,
                toName: to?.name ?? null,
                levels,
                label: change.label,
                description: change.description,
                cause: change.cause,
                moments,
                answerIndex,
            });
        }
    }

    const byBond = new Map<string, Candidate[]>();
    for (const candidate of candidates) {
        const group = byBond.get(candidate.key) ?? [];
        group.push(candidate);
        byBond.set(candidate.key, group);
    }
    const changes: BondStretchChange[] = [];
    for (const group of byBond.values()) {
        const bond = group[0].bond;
        const bondLevels = bond.levels;
        if (bondLevels === null) continue;
        const label = `${group[0].fromName} → ${group[0].toName ?? 'user'}`;
        // Vote each axis on its own: keep a direction at least two answers moved that axis in.
        // Two answers agreeing on Trust are not cancelled by a split on Tension.
        const keptAxes = new Map<BondAxis, number>();
        for (const axis of BOND_AXES) {
            const directions = new Map<number, Set<number>>();
            for (const candidate of group) {
                const delta = candidate.levels[axis] - bondLevels[axis];
                if (delta === 0) continue;
                const direction = delta > 0 ? 1 : -1;
                const answers = directions.get(direction) ?? new Set<number>();
                answers.add(candidate.answerIndex);
                directions.set(direction, answers);
            }
            const majority = [...directions.entries()].find(([, answers]) => answers.size >= BOND_STRETCH_MAJORITY)?.[0];
            if (majority !== undefined) keptAxes.set(axis, majority);
        }
        if (keptAxes.size === 0) {
            rejected.push(`Bond ${label}: no axis moved the same way in ${BOND_STRETCH_MAJORITY} of ${readable} readable answers`);
            continue;
        }
        const levels = { ...bondLevels };
        for (const [axis, direction] of keptAxes) {
            levels[axis] = clampToRange(axis, bondLevels[axis] + direction);
        }
        // Answers that back at least one kept move and oppose none of them supply the words, cause and moments.
        const supporting = group.filter((candidate) => {
            let backs = false;
            for (const [axis, direction] of keptAxes) {
                const delta = candidate.levels[axis] - bondLevels[axis];
                if (delta === 0) continue;
                if (Math.sign(delta) !== direction) return false;
                backs = true;
            }
            return backs;
        });
        const matches = (candidate: Candidate): number =>
            [...keptAxes.entries()].filter(([axis, direction]) => Math.sign(candidate.levels[axis] - bondLevels[axis]) === direction).length;
        const primary = [...supporting].sort((a, b) => matches(b) - matches(a) || a.answerIndex - b.answerIndex)[0];
        // Words from the agreeing answers: the most common pair, first answer on a tie; an empty
        // field keeps the old words. Words never change unless the level change is kept.
        const wordCounts = new Map<string, { count: number; first: number; label: string; description: string }>();
        for (const entry of supporting) {
            if (entry.label === '' && entry.description === '') continue;
            const wordKey = `${entry.label}\u0000${entry.description}`;
            const seen = wordCounts.get(wordKey);
            if (seen) seen.count += 1;
            else wordCounts.set(wordKey, { count: 1, first: entry.answerIndex, label: entry.label, description: entry.description });
        }
        const chosenWords = [...wordCounts.values()].sort((a, b) => b.count - a.count || a.first - b.first)[0];
        changes.push({
            fromCharacterId: bond.fromCharacterId,
            toCharacterId: bond.toCharacterId,
            fromName: group[0].fromName,
            toName: group[0].toName,
            label: chosenWords?.label || bond.label,
            description: chosenWords?.description || bond.description,
            before: { label: bond.label, description: bond.description, levels: bondLevels },
            levels,
            cause: primary.cause,
            moments: primary.moments,
            event: formatBondStretchEvent(primary.cause, primary.moments, input.exchanges),
        });
    }
    return { changes, rejected, readable };
}

export interface BondStretchDueMessage {
    id: number;
    position: number;
    kind: MessageKind | 'user' | 'ai';
    model: string | null;
}

export interface BondStretchDueInput {
    messages: ReadonlyArray<BondStretchDueMessage>;
    timeChanges: ReadonlyArray<{ fromTime: TimeOfDay | null; toTime: TimeOfDay; messageId: number }>;
    /** The AI Message of the last stretch look; null before the first. */
    lastLookMessageId: number | null;
}

/**
 * When a stretch look is due: an in-story day has turned since the last look (the clock moved back,
 * e.g. night to dawn), or BOND_STRETCH_REPLIES written replies have passed since it. The first
 * known time (null to a time) and a move forward within the same day (morning to evening) are not a
 * day turning. The Opening and the author's Messages do not count as replies.
 */
export function bondStretchDue(input: BondStretchDueInput): boolean {
    const positionOf = new Map(input.messages.map((message) => [message.id, message.position]));
    const lastPosition = input.lastLookMessageId === null ? -1 : (positionOf.get(input.lastLookMessageId) ?? -1);
    const replies = input.messages.filter(
        (message) => message.kind === MessageKind.Ai && message.model !== null && message.model !== AUTHOR_MODEL && message.position > lastPosition,
    ).length;
    if (replies >= BOND_STRETCH_REPLIES) return true;
    return input.timeChanges.some((change) => {
        const position = positionOf.get(change.messageId);
        if (position === undefined || position <= lastPosition || change.fromTime === null) return false;
        return TIMES_OF_DAY.indexOf(change.toTime) < TIMES_OF_DAY.indexOf(change.fromTime);
    });
}

/**
 * The exchanges one look sends: at most `maxExchanges` newest exchanges, and then only the newest
 * that fit `tokenBudget` estimated tokens. The newest exchange is always kept, even if it alone is
 * over the budget. The kept exchanges are renumbered 1 to N by the prompt.
 */
export function boundBondStretchExchanges(
    exchanges: readonly BondStretchExchange[],
    identityName: string,
    maxExchanges: number = BOND_STRETCH_MAX_EXCHANGES,
    tokenBudget: number = BOND_STRETCH_EXCHANGE_TOKEN_BUDGET,
): BondStretchExchange[] {
    const newest = exchanges.slice(-Math.max(1, maxExchanges));
    const kept: BondStretchExchange[] = [];
    let remaining = tokenBudget;
    for (let index = newest.length - 1; index >= 0; index--) {
        const exchange = newest[index];
        const userLine = exchangeUserLine(exchange.identityName ?? identityName, exchange.userText);
        const cost = estimateTokens(`### Exchange 1\n${userLine}\n\n${exchange.aiText}`) + 4;
        if (kept.length > 0 && cost > remaining) break;
        remaining -= cost;
        kept.unshift(exchange);
    }
    return kept;
}

/** The exchanges to send for a look: written replies after the last look through `throughPosition`. */
export function bondStretchExchanges(input: {
    messages: ReadonlyArray<{ id: number; position: number; kind: MessageKind | 'user' | 'ai'; model: string | null; identityName?: string | null; userText?: string | null; aiText?: string }>;
    afterPosition: number;
    throughPosition: number;
    identityName: string;
}): BondStretchExchange[] {
    return input.messages
        .filter(
            (message) =>
                message.kind === MessageKind.Ai &&
                message.model !== null &&
                message.model !== AUTHOR_MODEL &&
                message.position > input.afterPosition &&
                message.position <= input.throughPosition,
        )
        .map((message) => ({
            messageId: message.id,
            position: message.position,
            identityName: message.identityName ?? input.identityName,
            userText: message.userText ?? null,
            aiText: message.aiText ?? '',
        }));
}
