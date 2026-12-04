'use client';

/**
 * The one entry that stands in for every Character not met yet (.scratch/hide-characters-not-met/spec.md):
 * no names, no pictures, no count, and nothing to tap. `as` picks the element for the list it sits in.
 */
export function NotMetYet({ as: Tag = 'span', className = '' }: { as?: 'span' | 'li' | 'p'; className?: string }) {
    return (
        <Tag className={`text-sm text-muted italic ${className}`} data-not-met-yet>
            Not met yet
        </Tag>
    );
}
