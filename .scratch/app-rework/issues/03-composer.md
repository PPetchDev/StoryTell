# 03 The composer and the row under a reply (web)

Status: Hana PASS, Nao PASS (2026-12-25), build 8; waits for the owner's word to go live
Blocked by: nothing; builds on 02

The brief `2026-12-24-app-rework-step-1-composer-brief.md`. It takes in step 3 of the thread's brief.

**2026-12-24, Rin:** the Snapshot sheet keeps "Write the prompt" on a tap. It would cost nothing today (Haru: 22 prompts on NanoGPT, $0, about 9,000 tokens), but the hint is typed before it, and a prompt written on opening would be written twice.

**2026-12-24, Nao's review: FIX 2.**
- The end of the story is hidden when the reply cards open or the box grows (6 of 12 card shots, all of five-lines). Read in the code: `onScroll` in `useFollowEnd` takes the app's own late scroll event, after the thread has shrunk, for the player leaving the end. It is older than this ticket.
- The reply cards are at most `40dvh` at every height, with their title and Hide staying in place.
- Her word on the three questions: all accepted.

**2026-12-25, Hana's round (seq 9709): FAIL, 2 points.**
- The end of the story hidden, measured at 390x844: 5 pasted lines 88 px, 3 lines 44 px (live: 0); cards of about 115 letters 426 px, of about 230 letters 637 px (live: 322 and 446).
- Long cards push the box and Continue off the screen: at 390x600 the box ends at 621, at 320x640 at 909. Nao's `40dvh` covers it.
- `dashboard.spec.ts` looked for Edit on the row; already right in the tree.
- Decided by Rin: a tap on a card's words over words already typed gives an Undo, as Write for me does. Today they are gone for good, on live too.
- Haru's emoji fix (01): PASS.

**2026-12-25, Airi's fixes (seq 9716).** The browser tells of a scroll one frame late; now only a real move up ends the following. Hidden: 0 px in every case measured. Cards at most `40dvh`, an Undo over typed words. The next copy to check, thread, composer and menu (04) together: `C:\Users\titiw\OpenBot\Shared\chat-build-2-2026-12-24\` (133 files, 3 deleted, hashes right). For Hana to look at: `e2e/harness/thread-blocks.ts`, whose jump test had stopped watching the top bar, and Saved replies, whose title and Hide still scroll away in a long list.
