'use client';

import Link from 'next/link';
import { ReactNode, useId, useState } from 'react';

import { CoverPicture } from '@/components/home/cover-picture';
import { PlayIcon } from '@/components/icons';
import { PaperBalloon, type Slant, SlantedPicture } from '@/components/ink/ink';
import { isWideFigure } from '@/lib/figure';
import { ContinuableStory, playedAgo } from '@/lib/home';
import { ownColour } from '@/lib/character-colour';
import { langOf } from '@/lib/lang';
import { inQuotes } from '@/lib/novel-text';
import { placePictureUrl } from '@/lib/map';
import { pieceOf } from '@/lib/signature';
import { type LastLine, referenceImageUrl, storyTitle } from '@/lib/story';
import { storyPageHref } from '@/lib/story-page';

const SLANT: Slant = { topRightY: 'var(--rise)', bottomLeftY: 'var(--fall)' };
const PICTURE = 'relative z-raised lg:h-[372px] [--fall:20px] [--rise:14px] lg:[--fall:26px] lg:[--rise:20px]';

/**
 * The Story played last, at the top of Home (brief 2026-12-26-ink-step-1-home-story, section 5): where
 * it stands and the picture open its Story page; the last line a Character said, on paper with Continue
 * in it, opens its newest Chat in one tap. `alone` when it is the only Story: its Cover, large.
 */
export function ContinueStory({ story, alone }: { story: ContinuableStory; alone: boolean }) {
    // An older API sends none of these: each reads as nothing.
    const { sceneName, lastLine = null, figures = [], placePicturePath = null } = story.latestChat;
    const [speakerFailed, setSpeakerFailed] = useState(false);
    const colour = lastLine && ownColour(lastLine.colour);
    const ago = playedAgo(story.lastPlayedAt);
    // Nobody stands there without the speaker: the Cover is the picture then.
    const standing = !alone && lastLine !== null && figures.length > 0 && !speakerFailed;
    const chat = `/stories/${story.id}/chats/${story.latestChat.id}`;
    const shown = figures.slice(0, 3);
    // Wings would hide the face beside them: then the speaker stands behind the others, in the same place.
    const [wide, setWide] = useState<Readonly<Record<number, boolean>>>({});
    const behind = shown.length > 1 && wide[shown[0].characterId] === true && wide[shown[1].characterId] === false;
    return (
        <section aria-label="Last played" data-last-played={standing ? 'figures' : 'cover'} className={`relative mb-6 ${standing ? 'lg:mt-[4.125rem]' : ''}`}>
            <Link href={storyPageHref(story.id)} className="relative block text-text no-underline [-webkit-tap-highlight-color:transparent] focus-visible:outline-offset-8">
                {/* From 1024px on a brush stroke over the picture's lower left corner. */}
                <span className={`block lg:ink-label lg:absolute lg:bottom-[34px] lg:left-4 lg:z-2 lg:mb-0 lg:max-w-[30rem] lg:py-3 lg:pr-[70px] lg:pl-6 ${standing ? 'mb-[72px]' : 'mb-3.5'}`}>
                    <strong className="line-clamp-2 max-lg:[@media(max-height:599px)]:line-clamp-1 font-title text-[1.375rem] leading-[1.2] [overflow-wrap:anywhere] max-[359px]:text-xl lg:text-[1.5625rem]">{sceneName || storyTitle(story)}</strong>
                    <span className={`mt-0.5 text-note leading-snug text-muted [overflow-wrap:anywhere] lg:text-on-picture-text ${alone ? 'line-clamp-1 lg:line-clamp-2' : 'line-clamp-2 max-lg:[@media(max-height:699px)]:line-clamp-1'}`}>
                        {sceneName ? `${storyTitle(story)}, played ${ago}` : `Played ${ago}`}
                    </span>
                </span>
                <SlantedPicture
                    slant={SLANT}
                    ink={colour ?? undefined}
                    className={`${PICTURE} ${alone ? 'h-[clamp(144px,100svh-430px,min(476px,56svh))]' : 'h-[clamp(176px,28svh,236px)] max-lg:[@media(min-height:600px)_and_(max-height:699px)]:h-[clamp(144px,23svh,176px)] max-lg:[@media(max-height:599px)]:h-32'}`}
                    before={
                        standing && (
                            <Figures>
                                {shown.map((figure, index) => (
                                    <Figure key={figure.characterId} path={figure.cutoutPath} place={shown.length === 1 ? ALONE : PLACES[index]} behind={index === 0 && behind} onWidth={(is) => setWide((known) => ({ ...known, [figure.characterId]: is }))} onFail={index === 0 ? () => setSpeakerFailed(true) : undefined} />
                                ))}
                            </Figures>
                        )
                    }
                >
                    {standing ? <Place story={story} path={placePicturePath} /> : <CoverPicture story={story} large moves className="size-full" />}
                </SlantedPicture>
            </Link>
            {lastLine ? (
                <Words line={lastLine} colour={colour ?? 'var(--character-neutral)'} href={chat} />
            ) : (
                <Link href={chat} className="button mt-4 w-full lg:max-w-[26rem]">
                    <PlayIcon size={26} /> Continue
                </Link>
            )}
        </section>
    );
}

/** The last line said and Continue, one link: nothing in it is a button of its own. */
function Words({ line, colour, href }: { line: LastLine; colour: string; href: string }) {
    const words = useId();
    const piece = pieceOf(line.piece);
    // As the Chat has it at the start of a line; an older API sends only the whole name.
    const name = line.shortName ?? line.name;
    return (
        <Link
            href={href}
            aria-label="Continue"
            aria-describedby={words}
            className={`relative z-raised block rounded-xl no-underline [-webkit-tap-highlight-color:transparent] lg:absolute lg:top-16 lg:left-7 lg:mt-0 lg:w-[412px] ${piece ? 'mt-9' : 'mt-8'}`}
        >
            <PaperBalloon colour={colour} piece={piece} words="lg:pt-5 lg:pr-[22px] lg:pb-4 lg:pl-[22px]" tail="lg:top-[52px] lg:left-[calc(100%-13px)] lg:[transform:rotate(90deg)_scaleX(-1)]">
                <span id={words} className="line-clamp-3 max-lg:[@media(max-height:599px)]:line-clamp-2 font-story text-[1.1875rem] leading-[1.55] [overflow-wrap:anywhere] lg:text-[1.375rem]" lang={langOf(line.text)}>
                    <span className="font-sans text-[1.03rem] font-semibold text-(--speaker)" lang={langOf(line.name)}>
                        {name}:
                    </span>{' '}
                    {inQuotes(line.text)}
                </span>
                <span className="button mt-2 w-full">
                    <PlayIcon size={26} /> Continue
                </span>
            </PaperBalloon>
        </Link>
    );
}

/** The Place the Chat stands at; without a picture of it the Cover, too soft and dark to be taken for one. */
function Place({ story, path }: { story: ContinuableStory; path: string | null }) {
    const url = placePictureUrl(path, 1280);
    const [failed, setFailed] = useState<string | null>(null);
    if (!url || failed === url) return <CoverPicture story={story} large className="size-full scale-110 blur-[10px] brightness-[0.65] saturate-[1.4]" />;
    // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder, already a thumbnail
    return <img src={url} alt="" className="size-full object-cover object-[50%_60%]" onError={() => setFailed(url)} />;
}

/**
 * Who stands before the Place: their heads over its upper edge, cut off along its lower one. The box
 * is 90px higher and 16px wider each way than the picture, which on a phone is the edge of the screen.
 */
function Figures({ children }: { children: ReactNode }) {
    const top = (y: string) => `calc(90px + ${y})`;
    const foot = (y: string) => `calc(100% - ${y})`;
    const clip = ['0 0', '100% 0', `100% ${top('var(--rise)')}`, `calc(100% - 16px) ${top('var(--rise)')}`, 'calc(100% - 16px) 100%', `16px ${foot('var(--fall)')}`, `16px ${top('0px')}`, `0 ${top('0px')}`];
    return (
        <span aria-hidden="true" data-figures="" className="pointer-events-none absolute inset-x-[-16px] top-[-90px] bottom-0 overflow-hidden" style={{ clipPath: `polygon(${clip.join(', ')})` }}>
            {children}
        </span>
    );
}

/** The speaker on the right and in front, the next to their left behind them, a third only from 1024px. `x` is their middle, from the right edge. */
const PLACES = [
    'z-3 [--x:min(21cqw,142px)] w-[min(71.4cqw+144px,440px)] top-[max(74px-16cqw,2px)] lg:w-[540px]',
    'z-2 [--x:calc(min(21cqw,142px)+min(42cqw,162px))] w-[min(74.3cqw+106px,420px)] top-[max(92px-14cqw,34px)] lg:w-[500px]',
    'z-1 hidden lg:block [--x:459px] w-[480px] top-11',
];

/** Nobody beside the speaker: nearer to the middle. */
const ALONE = 'z-3 [--x:min(35cqw,300px)] w-[min(71.4cqw+144px,440px)] top-[max(74px-16cqw,2px)] lg:w-[540px]';

/** One figure, there only once it is whole, so none is seen half drawn. */
function Figure({ path, place, behind, onWidth, onFail }: { path: string; place: string; behind: boolean; onWidth(wide: boolean): void; onFail?(): void }) {
    const [come, setCome] = useState(false);
    const src = referenceImageUrl(path);
    return (
        // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder, already a thumbnail
        <img
            src={`${src}?w=640`}
            srcSet={`${src}?w=640 1x, ${src}?w=1280 2x`}
            alt=""
            draggable={false}
            // One not shown at this width is not asked for.
            loading={place.includes('hidden') ? 'lazy' : 'eager'}
            className={`absolute right-[calc(var(--x)+16px)] aspect-[2/3] max-w-none translate-x-1/2 object-contain object-top ${place} ${come ? '' : 'opacity-0'}`}
            style={behind ? { zIndex: 0 } : undefined}
            onLoad={(event) => {
                onWidth(isWideFigure(event.currentTarget));
                setCome(true);
            }}
            onError={onFail}
        />
    );
}
