'use client';

import { useRef } from 'react';

import { announce } from '@/components/announcer';
import { CloseIcon } from '@/components/icons';
import { CharacterPortrait } from '@/components/portrait/character-portrait';
import { Portrait } from '@/lib/character-colour';
import { Character, CHARACTER_INTRODUCTION_MAX, characterRemovalWarning, CharacterSecretFields, INTRODUCED_AS_MAX, Story, storyApi } from '@/lib/story';
import { VoiceList, dubVoiceLabel } from '@/lib/voices';
import { ADD_CHARACTER_ID } from './editor-tabs';
import { useFieldMarks } from './field-marks';
import { ExportCardButton } from './export-card';
import { Expressions } from './expressions';
import { ChangedMark, ConfirmButton, FIELD_FLASH, FIELD_HINT, FIELD_INPUT, INTRODUCTION_HINT, OrderButtons, TextField, Toolbar, WrappingLine } from './fields';
import { cardToggle, FoldingCard, SUBSECTION, SUBSECTION_LEGEND } from './folding-card';
import { Wardrobes } from './wardrobes';
import { ReferenceImage } from './reference-image';
import { CharacterSecrets } from './character-secrets';
import { VoiceField } from './voice-field';
import { fieldDomId, FieldRewrites, rewritableField, rewriteKey } from './rewrite';
import { UndoNotice, useUndo } from './undo-notice';

/**
 * On a desktop, nine rows: the Reference image down the left, the fields two by two, Expressions and
 * Example lines across both. Every row is explicit, so the image's column spans them all.
 */
const CHARACTER_BODY = 'lg:grid lg:grid-cols-[13rem_repeat(2,minmax(0,1fr))] lg:grid-rows-[repeat(9,auto)] lg:items-start lg:gap-x-6 lg:gap-y-1';

type TextKey = 'name' | 'introduction' | 'introducedAs' | 'appearance' | 'personality' | 'voice' | 'background' | 'secrets' | 'arcDirections';

interface CharacterCardProps {
    storyId: number;
    character: Character;
    /** The Story's Image style, which the Reference image follows (ticket 30). */
    imageStyle: string;
    index: number;
    count: number;
    /** Their Character colour and Portrait, for the picture in the card's header. */
    colour: string;
    portrait?: Portrait;
    rewrites: FieldRewrites;
    onText(field: TextKey, value: string): void;
    /** Read aloud: the voice list (null while it loads), and the Story's Narration voice as it reads. */
    voices: VoiceList | null;
    narrationVoice: string;
    onSpeakingVoice(voice: string | null): void;
    /** A Japanese dub (.scratch/japanese-dub/spec.md): their voice in it, shown while the Story is dubbed. */
    dubbed?: boolean;
    onDubVoice?(voice: string | null): void;
    /** The cost hint goes under the first sample button on the page: the first Character's. */
    sampleHint?: string;
    onExampleLines(lines: string[]): void;
    onMove(direction: -1 | 1): void;
    /** Removes the Character; focus moves to the next card once the promise it returns settles. */
    onRemove(): void | Promise<unknown>;
    /** For the Reference image: send pending edits, and run a whole-Story write after them. */
    flush(): Promise<void>;
    commit(run: () => Promise<Story>, onError: (message: string) => void): Promise<Story | undefined>;
    /** A drawn Expression's answer, of which only the Expressions are taken. */
    onExpressionDrawn(story: Story): void;
    /** Their Secrets one by one (.scratch/secret-reveals/spec.md): the Role's name the level reads, and one Secret's change. */
    roleName?: string;
    onSecret?(secretId: number, fields: CharacterSecretFields): void;
}

/** One Character on the Characters tab, folding. Their starting Bonds are on the Bonds tab. */
export function CharacterCard(props: CharacterCardProps) {
    const { character, index, count, rewrites } = props;
    const heading = character.name.trim() === '' ? `Character ${index + 1}` : character.name;

    const linesId = fieldDomId({ target: 'character', id: character.id, field: 'exampleLines' });
    const linesFlashed = useFieldMarks(linesId).flashed;
    const linesChanged = rewrites.highlights.has(rewriteKey({ target: 'character', id: character.id, field: 'exampleLines' }));
    const ofCharacter = (field: TextKey) => rewritableField({ target: 'character', id: character.id, field }, rewrites);

    const lineList = useRef<HTMLOListElement>(null);
    const undo = useUndo();
    /** One tap removes a line; Undo puts the list back as it was (audit H3). */
    const removeLine = (lineIndex: number) => {
        const before = character.exampleLines;
        props.onExampleLines(before.filter((_, i) => i !== lineIndex));
        undo.offer({
            message: `Removed example line ${lineIndex + 1}.`,
            undo: () => props.onExampleLines(before),
            focusAfterUndo: () => lineList.current?.querySelector<HTMLElement>(`[aria-label="Remove example line ${lineIndex + 1}"]`),
        });
    };
    const setLine = (lineIndex: number, value: string) => {
        const lines = [...character.exampleLines];
        lines[lineIndex] = value;
        props.onExampleLines(lines);
    };
    const moveLine = (lineIndex: number, direction: -1 | 1) => {
        const lines = [...character.exampleLines];
        const [line] = lines.splice(lineIndex, 1);
        lines.splice(lineIndex + direction, 0, line);
        props.onExampleLines(lines);
    };

    return (
        <FoldingCard
            foldKey={`character:${character.id}`}
            label={`Character ${index + 1}`}
            fieldPrefixes={[`field-character.${character.id}.`]}
            bodyClassName={CHARACTER_BODY}
            title={
                <>
                    <CharacterPortrait name={heading} colour={props.colour} portrait={props.portrait} className="size-9 flex-none text-note" />
                    <span className="line-clamp-2 min-w-0" title={heading}>
                        {heading}
                    </span>
                </>
            }
            tools={
                <Toolbar>
                    <OrderButtons index={index} count={count} what={heading} onMove={props.onMove} />
                    <ConfirmButton
                        label="Remove"
                        danger
                        question={`Remove ${heading}?`}
                        warning={characterRemovalWarning(heading)}
                        confirmLabel="Remove"
                        ariaLabel={`Remove Character ${index + 1}`}
                        onConfirm={props.onRemove}
                        focusAfter={() => cardToggle(`Character ${index + 1}`) ?? cardToggle(`Character ${index}`) ?? document.getElementById(ADD_CHARACTER_ID)}
                    />
                </Toolbar>
            }
        >
            <TextField
                label="Name"
                required
                value={character.name}
                hint="What everyone calls them."
                onChange={(v) => props.onText('name', v)}
                {...ofCharacter('name')}
            />
            <TextField
                label="Introduction"
                value={character.introduction ?? ''}
                wrap
                maxLength={CHARACTER_INTRODUCTION_MAX}
                hint={INTRODUCTION_HINT}
                domId={fieldDomId({ target: 'character', id: character.id, field: 'introduction' })}
                onChange={(v) => props.onText('introduction', v)}
            />
            <TextField
                label="Introduced as"
                value={character.introducedAs ?? ''}
                maxLength={INTRODUCED_AS_MAX}
                hint="The name on the Story page. Leave empty to use their Name."
                domId={fieldDomId({ target: 'character', id: character.id, field: 'introducedAs' })}
                onChange={(v) => props.onText('introducedAs', v)}
            />
            <TextField
                label="Appearance"
                required
                value={character.appearance}
                multiline
                hint="How they look: face, body, hair, ears, tails, marks. Keep clothing in the Wardrobe. Snapshots and the Reference image are drawn from this."
                onChange={(v) => props.onText('appearance', v)}
                {...ofCharacter('appearance')}
            />
            <Wardrobes storyId={props.storyId} character={character} commit={props.commit} />
            <ReferenceImage
                storyId={props.storyId}
                character={character}
                colour={props.colour}
                imageStyle={props.imageStyle}
                flush={props.flush}
                commit={props.commit}
            />
            <Expressions
                storyId={props.storyId}
                character={character}
                colour={props.colour}
                commit={props.commit}
                flush={props.flush}
                onDrawn={props.onExpressionDrawn}
            />
            <TextField
                label="Personality"
                required
                value={character.personality}
                multiline
                hint="How they think and act. The AI plays them from this."
                onChange={(v) => props.onText('personality', v)}
                {...ofCharacter('personality')}
            />
            <TextField
                label="Voice"
                required
                value={character.voice}
                multiline
                hint="How they talk: rhythm, words they use, what they never say."
                onChange={(v) => props.onText('voice', v)}
                {...ofCharacter('voice')}
            />
            <VoiceField
                label="Speaking voice"
                value={character.speakingVoice}
                noneLabel="Same as narration"
                voices={props.voices}
                sampleVoice={character.speakingVoice ?? props.narrationVoice}
                onChange={props.onSpeakingVoice}
                hint={props.sampleHint ?? 'How their lines sound when read aloud.'}
            />
            {props.dubbed && props.onDubVoice && (
                <VoiceField
                    label="Japanese voice"
                    value={character.dubVoice ?? null}
                    noneLabel={`Default (${dubVoiceLabel(props.voices?.defaultDubVoice ?? 'Ono_Anna')})`}
                    voices={props.voices}
                    options={(props.voices?.dubVoices ?? []).map((id) => ({ id, label: dubVoiceLabel(id) }))}
                    sampleVoice={character.dubVoice ?? props.voices?.defaultDubVoice ?? 'Ono_Anna'}
                    onChange={props.onDubVoice}
                    hint="Their lines in the Japanese dub, said with each line's feeling."
                />
            )}

            <fieldset id={linesId} className={[SUBSECTION, 'lg:col-span-2', linesFlashed && FIELD_FLASH].filter(Boolean).join(' ')}>
                <legend className={SUBSECTION_LEGEND}>Example lines {linesChanged && <ChangedMark />}</legend>
                <p className={`${FIELD_HINT} mb-2`}>Optional. A few lines in their voice, for you and for card export. The Narrator does not read them: write how they talk in Voice.</p>
                <ol ref={lineList} className="m-0 mb-2 grid list-none gap-4 p-0">
                    {character.exampleLines.map((line, lineIndex) => (
                        // The line has the whole width and wraps, its buttons in a row under it: beside it they left
                        // the line ~130px on a phone (docs/ui-audit-2026-11-13.md, M9).
                        <li key={lineIndex} className="grid gap-1">
                            <WrappingLine
                                className={FIELD_INPUT}
                                aria-label={`Example line ${lineIndex + 1}`}
                                value={line}
                                onChange={(value) => setLine(lineIndex, value)}
                            />
                            {/* Three 44px buttons, 8px apart, at the line's end. */}
                            <div className="flex justify-end gap-2">
                                <OrderButtons
                                    index={lineIndex}
                                    count={character.exampleLines.length}
                                    what={`example line ${lineIndex + 1}`}
                                    onMove={(direction) => moveLine(lineIndex, direction)}
                                />
                                <button
                                    type="button"
                                    className="button button-quiet"
                                    aria-label={`Remove example line ${lineIndex + 1}`}
                                    onClick={() => removeLine(lineIndex)}
                                >
                                    <CloseIcon size={18} />
                                </button>
                            </div>
                        </li>
                    ))}
                </ol>
                <UndoNotice undo={undo} />
                <button
                    type="button"
                    className="button button-quiet mt-2"
                    onClick={() => props.onExampleLines([...character.exampleLines, ''])}
                >
                    Add example line
                </button>
            </fieldset>

            <TextField
                label="Background"
                value={character.background}
                multiline
                hint="Optional. Their past, as far as it matters here."
                onChange={(v) => props.onText('background', v)}
                {...ofCharacter('background')}
            />
            <TextField
                label="Secrets"
                value={character.secrets}
                multiline
                hint="Optional. What only this Character knows."
                onChange={(v) => props.onText('secrets', v)}
                {...ofCharacter('secrets')}
            />
            {props.onSecret && (
                <CharacterSecrets
                    character={character}
                    roleName={props.roleName ?? 'the Role'}
                    onChange={props.onSecret}
                    onAdd={() => props.commit(() => storyApi.addSecret(props.storyId, character.id), (message) => announce(message, 'assertive'))}
                    onRemove={(secretId) => props.commit(() => storyApi.removeSecret(props.storyId, character.id, secretId), (message) => announce(message, 'assertive'))}
                />
            )}
            <TextField
                label="Arc directions"
                value={character.arcDirections}
                multiline
                hint='Optional. How they might change, e.g. "if trusted, her coldness thaws".'
                onChange={(v) => props.onText('arcDirections', v)}
                {...ofCharacter('arcDirections')}
            />
            <ExportCardButton storyId={props.storyId} character={character} colour={props.colour} />
        </FoldingCard>
    );
}
