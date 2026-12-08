'use client';

import { Step, TourSheet } from '@/components/chat/chat-tour';
import { ArrowUpIcon, AssistantIcon, BranchIcon, ChaptersIcon, PencilIcon, PlayIcon, SparkleIcon } from '@/components/icons';
import { setEditorTourSeen } from '@/lib/editor-tour';

/** The words of brief 2026-12-08-story-editor, section 9 (U4), exactly. Costs are always in words. */
const STEPS: Step[] = [
    {
        title: 'Fill in the tabs',
        intro: 'Only what is marked Required is needed to play. The rest is optional.',
        rows: [
            {
                name: 'Story, Role, Characters',
                icon: <PencilIcon size={18} />,
                text: 'The basics. To play: a Title, a Setting, an Opening, a Role, and one Character with Appearance, Personality and Voice.',
                tag: 'Free',
            },
            { name: 'Bonds, Scenes, Lore', icon: <BranchIcon size={18} />, text: 'Optional. A Scene you add needs its name, Situation and a way to move on, except the last one.', tag: 'Free' },
            { name: 'Arrows', icon: <ArrowUpIcon size={18} />, text: 'Move a Character or Scene up or down. Open a card to remove it.', tag: 'Free' },
        ],
    },
    {
        title: 'Let the AI help',
        intro: 'Both are optional, and both use text credit.',
        rows: [
            {
                name: 'Rewrite',
                icon: <SparkleIcon size={18} />,
                text: 'Next to a field. Rewrites just that field. If it fails, what you wrote is unchanged.',
                tag: 'Uses credit',
            },
            { name: 'Assistant', icon: <AssistantIcon size={20} />, text: 'Say what to change, in your own words. Every change has an Undo.', tag: 'Uses credit' },
        ],
    },
    {
        title: 'Play when it is ready',
        intro: 'Your changes save by themselves.',
        rows: [
            { name: 'Play', icon: <PlayIcon size={18} />, text: 'Dimmed until the Story has what it needs. Tap it to see what is missing.', tag: 'Free' },
            { name: 'N to fill in', icon: <ChaptersIcon size={18} />, text: 'Tap a missing item to jump straight to it.', tag: 'Free' },
        ],
    },
];

/**
 * The Story editor's tour: three steps in the Chat tour's sheet. Every way out marks it seen, so it
 * never opens by itself again on this device; "Show the editor tour" on the Story tab brings it back.
 */
export function EditorTour({ onClose }: { onClose(): void }) {
    const finish = () => {
        setEditorTourSeen(true);
        onClose();
    };
    return <TourSheet steps={STEPS} onFinish={finish} name="editor-tour" />;
}
