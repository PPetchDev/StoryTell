import { useShortName } from '@/components/chat/character-profile';

/** The button of a round picture with a name under it: as wide as the name needs, so none is cut. */
export const FACE_BUTTON = 'bare-button flex w-max min-w-[76px] max-w-48 shrink-0 cursor-pointer flex-col items-center rounded-lg px-1 py-1.5 press focus-ring-inset';

/** The short name, on one line (one longer than the button may be wraps); a screen reader hears the whole one. */
export function NameUnderFace({ character }: { character: { id: number; name: string } }) {
    const short = useShortName()(character);
    return (
        <span className="text-center text-md leading-[1.25] font-medium text-text [overflow-wrap:anywhere]" title={character.name} data-name-under-face="">
            {short === character.name ? (
                short
            ) : (
                <>
                    <span aria-hidden="true">{short}</span>
                    <span className="sr-only">{character.name}</span>
                </>
            )}
        </span>
    );
}
