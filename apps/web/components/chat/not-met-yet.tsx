'use client';

/**
 * The one entry that stands in for every Character not met yet (.scratch/hide-characters-not-met/spec.md):
 * no names, no pictures, no count, and nothing to tap. `as` picks the element for the list it sits in;
 * `words` says more where no list says of whom.
 */
export function NotMetYet({ as: Tag = 'span', className = '', words = 'Not met yet' }: { as?: 'span' | 'li' | 'p'; className?: string; words?: string }) {
    return (
        <Tag className={`text-sm text-muted italic ${className}`} data-not-met-yet>
            {words}
        </Tag>
    );
}
