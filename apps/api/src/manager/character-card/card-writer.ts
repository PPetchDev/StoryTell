import { Backdrop, Balance, Company, Difficulty, Pacing, StoryResponse } from '../../model/story/entities/story.entity.js';
import { fillPlaceholders } from '../story/opening-questions.js';
import { SELECTIVE_LOGIC } from './card-mapping.js';

/**
 * The card writer (spec: "Exporting a card"): a Story and one of its Characters to the V2 and
 * V3 card JSON. Pure. Every text has the Role's name, as a whole word, written as `{{user}}`,
 * so another app's user sees their own name. Never written: ids, Chats, Memories, Bonds,
 * Scenes, Starting Bonds, Snapshots, Documents, Expressions, Saved replies, Replace rules. Storytell's
 * own block carries the voices and the Backdrop choice, each only when it isn't the default, and
 * the Opening questions with the Opening as written when there are some; the card's own Opening
 * and the `{{user}}` name read the default answers (.scratch/opening-questions/spec.md).
 */

type Character = StoryResponse['characters'][number];

export const EXPORT_CREATOR_NOTES = 'Exported from Storytell AI.';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The Role's name, as a whole word, written as `{{user}}`; a name inside a longer word is left. */
export function userMacro(text: string, roleName: string): string {
    const name = roleName.trim();
    if (name === '') return text;
    return text.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(name)}(?![\\p{L}\\p{N}_])`, 'gu'), '{{user}}');
}

/** Appearance, Voice, Background and Secrets as labelled paragraphs, blanks left out. */
export function labelledDescription(character: Pick<Character, 'appearance' | 'voice' | 'background' | 'secrets'>): string {
    return (
        [
            ['Appearance', character.appearance],
            ['Voice', character.voice],
            ['Background', character.background],
            ['Secrets', character.secrets],
        ] as const
    )
        .filter(([, text]) => text.trim() !== '')
        .map(([label, text]) => `${label}: ${text.trim()}`)
        .join('\n\n');
}

/**
 * Each Example line as its own `<START>` block. Lines labelled with the Character's or the
 * Role's name keep those labels as `{{char}}:` / `{{user}}:`; an Example line with no labels
 * is the Character's, `{{char}}: <line>`.
 */
export function exampleBlocks(lines: string[], characterName: string, roleName: string): string {
    const label = (name: string) => (name.trim() === '' ? null : new RegExp(`^${escapeRegExp(name.trim())}\\s*:\\s*`, 'i'));
    const own = label(characterName);
    const user = label(roleName);
    return lines
        .map((line) => line.trim())
        .filter((line) => line !== '')
        .map((line) => {
            const rows = line.split('\n');
            const labelled = rows.some((row) => own?.test(row) || user?.test(row));
            const body = labelled
                ? rows
                      .map((row) => {
                          if (own?.test(row)) return `{{char}}: ${row.replace(own, '')}`;
                          if (user?.test(row)) return `{{user}}: ${row.replace(user, '')}`;
                          return row;
                      })
                      .join('\n')
                : `{{char}}: ${line}`;
            return `<START>\n${userMacro(body, roleName)}`;
        })
        .join('\n');
}

export interface CardDefinitions {
    v2: Record<string, unknown>;
    v3: Record<string, unknown>;
}

const unixSeconds = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

export function writeCard(story: StoryResponse, character: Character): CardDefinitions {
    const questions = story.openingQuestions ?? [];
    // Another app reads the Opening and the user's name with the default answers in.
    const withDefaults = (text: string) => fillPlaceholders(text, questions, null);
    const role = withDefaults(story.role.name);
    const u = (text: string) => userMacro(text.trim(), role);
    const lore = [...story.lore, ...(story.loreSets ?? []).flatMap((set) => set.entries)].filter((entry) => entry.text.trim() !== '');
    // The Lore trigger settings go where SillyTavern reads them (card-mapping.ts reads them back):
    // Patterns as `/source/i` keys, second keywords as selective second keys, the rest in extensions.
    const entries = lore.map((entry, index) => ({
        keys: [
            ...[entry.name, ...entry.keywords].map((key) => key.trim()).filter((key) => key !== '').map(u),
            ...entry.patterns.map((source) => `/${source}/i`),
        ],
        secondary_keys: entry.secondaryKeywords.map(u),
        content: u(entry.text),
        extensions: {
            selectiveLogic: entry.secondaryMode === 'unless' ? SELECTIVE_LOGIC.notAny : SELECTIVE_LOGIC.andAny,
            sticky: entry.sticky,
            cooldown: entry.cooldown,
            delay: entry.delay,
            probability: entry.chance,
            useProbability: true,
            group: entry.group,
            exclude_recursion: !entry.recursable,
        },
        enabled: true,
        insertion_order: index,
        constant: entry.alwaysOn,
        selective: entry.secondaryKeywords.length > 0,
        name: u(entry.name),
        comment: u(entry.name),
    }));

    const data = {
        name: character.name,
        description: u(labelledDescription(character)),
        personality: u(character.personality),
        scenario: u(story.setting),
        first_mes: u(withDefaults(story.opening)),
        mes_example: exampleBlocks(character.exampleLines, character.name, role),
        creator_notes: EXPORT_CREATOR_NOTES,
        system_prompt: '',
        post_history_instructions: '',
        alternate_greetings: [] as string[],
        tags: [] as string[],
        creator: '',
        character_version: '',
        ...(entries.length > 0 && { character_book: { name: story.title, entries, extensions: {} } }),
        extensions: {
            storytell: {
                version: 1,
                character: {
                    // For the player (.scratch/app-rework/spec.md): only here, where no other app reads it into a prompt, and only when there is one.
                    ...(character.introduction ? { introduction: u(character.introduction) } : {}),
                    // The same, and a name: as written, like the card's own.
                    ...(character.introducedAs ? { introducedAs: character.introducedAs } : {}),
                    // Their Signature (.scratch/ink-look/spec.md), each half only when set.
                    ...(character.signatureColour ? { signatureColour: character.signatureColour } : {}),
                    ...(character.signaturePiece ? { signaturePiece: character.signaturePiece } : {}),
                    appearance: u(character.appearance),
                    personality: u(character.personality),
                    voice: u(character.voice),
                    exampleLines: character.exampleLines.map(u),
                    background: u(character.background),
                    secrets: u(character.secrets),
                    arcDirections: u(character.arcDirections),
                    // Ticket 06: written only when set, so another app's block stays as before.
                    ...(character.speakingVoice !== null && { speakingVoice: character.speakingVoice }),
                },
                // As written, placeholders kept, so a Storytell import asks the questions again.
                role: {
                    name: story.role.name,
                    description: u(story.role.description),
                    // Only when it has some (.scratch/role-sections/spec.md), so a card without stays as before.
                    ...((story.role.sections ?? []).length > 0 && {
                        sections: story.role.sections.map((section) => ({ heading: u(section.heading), text: u(section.text) })),
                    }),
                },
                ...(questions.length > 0 && {
                    openingQuestions: questions.map((question) => ({ ...question })),
                    opening: u(story.opening),
                }),
                style: {
                    pov: story.style.pov,
                    tense: story.style.tense,
                    replyLength: story.style.replyLength,
                    // The style controls: written only when set, like the Backdrop, so a card of a Story that sets none is as before.
                    ...(story.style.pacing !== Pacing.Natural && { pacing: story.style.pacing }),
                    ...(story.style.balance !== Balance.Balanced && { balance: story.style.balance }),
                    ...(story.style.difficulty !== Difficulty.Normal && { difficulty: story.style.difficulty }),
                    ...(story.style.company && story.style.company !== Company.Natural && { company: story.style.company }),
                    imageStyle: u(story.style.imageStyle),
                    ...(story.narrationVoice !== null && { narrationVoice: story.narrationVoice }),
                    ...(story.backdrop !== Backdrop.None && { backdrop: story.backdrop }),
                },
            },
        },
    };

    const v3Data = {
        ...data,
        nickname: '',
        group_only_greetings: [] as string[],
        creation_date: unixSeconds(story.createdAt),
        modification_date: unixSeconds(story.updatedAt),
        assets: [{ type: 'icon', uri: 'ccdefault:', name: 'main', ext: 'png' }],
        ...(entries.length > 0 && {
            character_book: { name: story.title, entries: entries.map((entry) => ({ ...entry, use_regex: false })), extensions: {} },
        }),
    };

    return {
        v2: { spec: 'chara_card_v2', spec_version: '2.0', data },
        v3: { spec: 'chara_card_v3', spec_version: '3.0', data: v3Data },
    };
}
