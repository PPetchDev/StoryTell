import { PinIcon } from '@/components/icons';

/**
 * The 44px dot of a Place on a Map canvas: its picture, or a pin on a flat disc. `number` is the small
 * chip with the Place's order (Arrange only). The ring is the current Place (Map) or the selected one (Arrange).
 */
export function PlaceDot({ url, ringed, lifted, number }: { url: string | null; ringed?: boolean; lifted?: boolean; number?: number }) {
    const ring = ringed ? 'border-accent shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_30%,transparent)]' : 'border-field-line';
    return (
        <span
            className={`relative grid size-11 flex-none place-items-center rounded-full motion-safe:transition-transform ${lifted ? 'scale-110 shadow-lg' : ''}`}
            aria-hidden="true"
        >
            <span className={`grid size-full place-items-center overflow-hidden rounded-full border-2 bg-quiet-fill text-muted ${ring}`}>
                {url ? <img src={url} alt="" draggable={false} className="size-full object-cover" loading="lazy" /> : <PinIcon size={20} />}
            </span>
            {number !== undefined && (
                <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border border-field-line bg-surface text-xs leading-none font-bold text-text">
                    {number}
                </span>
            )}
        </span>
    );
}
