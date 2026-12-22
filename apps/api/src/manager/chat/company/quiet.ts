import type { AloneWish } from '../../../model/chat/entities/message.entity.js';
import { Company } from '../../../model/story/entities/story.entity.js';
import { mentionsName } from '../names.js';

export type { AloneWish } from '../../../model/chat/entities/message.entity.js';

/**
 * Company and quiet (.scratch/lives-of-their-own/issues/04-company-and-quiet.md, decisions 1 to 5).
 * Quiet limits company on an ordinary day, and honours the wish to be alone the Judge read from the
 * user's own words and kept at the AI Message that answered them. The wish lasts until the user goes
 * out, calls or invites someone; one Character with a standing appointment may break it once, and
 * may grumble or argue a little before leaving. Appointments are the open Loose ends that name a
 * Character and an appointment, so nothing new is recorded for them. A visit is counted only for a
 * Character who was actually there: who spoke, or whom the Judge placed in the exchange. Pure logic
 * over plain inputs: the prompt reads the history, the loose ends and the cast, and state goes back
 * with the Messages themselves (rollback, Reset, Branch).
 */

export interface QuietMessage {
    role: 'user' | 'assistant';
    text: string;
    /** What the Judge read in the user's line this reply answered; kept at the AI Message. */
    alone?: AloneWish | null;
    /** Characters who were there in this reply (spoke, or the Judge placed them in the exchange). */
    present?: readonly string[] | null;
}

export interface QuietCastMember {
    id: number;
    name: string;
}

export interface QuietLooseEnd {
    text: string;
    state: 'open' | 'kept' | 'broken';
    cause?: string | null;
}

export interface QuietPromptState {
    /** The user has asked to be alone and has not since gone out, called or invited anyone. */
    quiet: boolean;
    /** Characters with an open standing appointment. */
    appointments: string[];
    /** Those who already came for it since this quiet began. */
    usedAppointments: string[];
    /** Those who may break the quiet once in this reply. */
    allowedAppointments: string[];
}

/** Words that make an open Loose end a standing appointment with the Role. */
const APPOINTMENT_WORDS =
    /\b(?:appointment|appointments|appointed|meet|meets|meeting|rendezvous|visit|visits|visiting|come by|comes by|coming by|come over|comes over|coming over|come to|comes to|coming to|return|returns|returning|expected|expects|waiting for|waits for|supper|dinner|lunch|breakfast|tea|lesson|lessons|duel|date|audience|trial|council)\b|นัด|มาหา|แวะ|เยี่ยม|ประชุม|สอน|ดวล|ดินเนอร์|มื้อ|รับประทาน|พบ|เจอ|รอ|กลับมา/;

/**
 * The quiet state as this reply finds it: read from the `alone` the Judge kept at each earlier AI
 * Message, and the appointments from the Chat's open Loose ends. The reply that answered the
 * send-away itself (the Message holding `alone: "start"`) does not use up an appointment; a later
 * reply does when a Character is actually there, named in `present` (speaking, or placed in the
 * exchange by the Judge), never merely mentioned.
 */
export function quietStateFor(input: {
    messages: readonly QuietMessage[];
    cast: readonly QuietCastMember[];
    loose: readonly QuietLooseEnd[];
}): QuietPromptState {
    let quiet = false;
    let startIndex = -1;
    for (const [index, message] of input.messages.entries()) {
        if (message.role !== 'assistant' || !message.alone) continue;
        if (message.alone === 'start') {
            if (!quiet) startIndex = index;
            quiet = true;
        } else if (message.alone === 'end') {
            quiet = false;
            startIndex = -1;
        }
    }
    const castNames = input.cast.map((member) => member.name);
    const appointments: string[] = [];
    for (const end of input.loose) {
        if (end.state !== 'open' || !APPOINTMENT_WORDS.test(end.text)) continue;
        const mentioned = input.cast.filter((member) => mentionsName(end.text, member.name, castNames));
        if (mentioned.length === 1 && !appointments.includes(mentioned[0].name)) appointments.push(mentioned[0].name);
    }
    const used = new Set<string>();
    if (quiet && startIndex >= 0) {
        for (let index = startIndex + 1; index < input.messages.length; index++) {
            const message = input.messages[index];
            if (message.role !== 'assistant') continue;
            const present = message.present ?? [];
            for (const member of input.cast) {
                if (present.some((name) => mentionsName(name, member.name, castNames))) used.add(member.name);
            }
        }
    }
    return {
        quiet,
        appointments,
        usedAppointments: appointments.filter((name) => used.has(name)),
        allowedAppointments: appointments.filter((name) => !used.has(name)),
    };
}

/** The Style lines Quiet adds; Natural and an unset company add none, so the prompt is as it was. */
export function companyControlLines(company: Company | undefined, identity: string): string[] {
    if (company !== Company.Quiet) return [];
    return [
        `Company: quiet. On an ordinary day at most two other Characters are in a scene with ${identity}, unless ${identity} invites more or it is a big event. A Character may come uninvited only seldom, with a real errand of their own, stays briefly, then leaves.`,
        `Characters have lives of their own off the page, shown through rumours and traces in the scene. A Character whose card has them live at ${identity}'s door nearly always keeps away too, and only once in a long while shows themselves.`,
        `If ${identity} sends people away, says they want to be alone, goes to sleep or asks for quiet, honour it in this reply: the others leave, and no one comes back until ${identity} goes out, calls or invites someone.`,
    ];
}

/** The trailing block for an active quiet, with the one standing-appointment exception; null when not quiet. */
export function quietBlock(state: QuietPromptState, identity: string): string | null {
    if (!state.quiet) return null;
    const lines = [
        `# Quiet (${identity} wants to be alone)`,
        `${identity} has asked to be alone. The quiet lasts until ${identity} goes out, calls or invites someone; it has no time limit. From this reply on, anyone with ${identity} leaves, and no Character comes back on their own or drops in. Characters already sent away stay away.`,
    ];
    if (state.allowedAppointments.length > 0) {
        lines.push(
            `One standing appointment may break the quiet once: ${state.allowedAppointments.join(', ')}. That Character may come for the appointment; if ${identity} sends them away, they go and the quiet returns, but they need not give in at once: they may grumble, sulk or argue a little first, in character. By the end of the reply they have left and are out of sight, and ${identity} is alone again; do not leave them at the door, in the doorway or still talking.`,
        );
    } else {
        lines.push('No Character has a standing appointment to come for now.');
    }
    if (state.usedAppointments.length > 0) {
        lines.push(`${state.usedAppointments.join(', ')} already came for the appointment and does not come again for it.`);
    }
    return lines.join('\n');
}
