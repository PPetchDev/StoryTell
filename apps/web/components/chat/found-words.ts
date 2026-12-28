import { FoundWords, placeOfWords } from '@/lib/found-words';

/** How long the words stay marked. */
const MARKED_MS = 4_000;
/** Styled in globals.css, `::highlight(found-words)`. */
const MARK = 'found-words';

let marked = 0;

function unmark(): void {
    window.clearTimeout(marked);
    if ('highlights' in CSS) CSS.highlights.delete(MARK);
}

/** The words as they stand in a Message on the page: in its own (`data-words`), not in a name or what is under it. */
function rangeOf(message: Element, found: FoundWords): Range | null {
    const texts: Text[] = [];
    for (const words of message.querySelectorAll('[data-words]')) {
        const walker = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) texts.push(walker.currentNode as Text);
    }
    const place = placeOfWords(texts.map((text) => text.data), found);
    if (!place) return null;
    const range = document.createRange();
    range.setStart(texts[place.start.text], place.start.at);
    range.setEnd(texts[place.end.text], place.end.at);
    return range;
}

/**
 * After the way to a Message, which has it in the middle of the view: marks the words found in it for a moment
 * and, where it is longer than the view, puts them in the middle instead. Without `found`, or where the words are not
 * on the page, the view stays at the Message. The mark is painted over the text, so the Message itself is left alone;
 * a browser without that has the Message's outline.
 */
export function showFoundWords(message: Element, found: FoundWords | undefined): void {
    unmark();
    const range = found && rangeOf(message, found);
    if (!range) return;
    const thread = message.closest('[data-thread]');
    if (thread && message.getBoundingClientRect().height > thread.clientHeight) {
        const words = range.getBoundingClientRect();
        const view = thread.getBoundingClientRect();
        thread.scrollTop += (words.top + words.bottom) / 2 - (view.top + view.bottom) / 2;
    }
    if (!('highlights' in CSS)) return;
    CSS.highlights.set(MARK, new Highlight(range));
    marked = window.setTimeout(unmark, MARKED_MS);
}
