# Spec: Bonds keep what is still open

Status: done. Built 2026-12-04, committed d06a2bc, inside deployed a4b2b85 (checked 2026-12-06). Measured 2026-12-07 for Bonds between two Characters and a 7-turn run: holds (no matter dropped in 91 rewrites, 39 of 40 settled). Left open: descriptions grow past three sentences (36 of 91), carry the levels as "(Trust: …)" (11), and once a settle went on the reverse Bond; three wordings that capped them (2026-12-07) settled 37, 37 and 38 of 40 against 39, so none shipped.

Decided in the interview of 2026-12-04, after `/fable-judge` of an outside review that pointed at memory retrieval. The evidence is in `.scratch/long-term-memory-eval/spec.md`: "Buried, or spoken against" (2026-11-25), "Does a Bond hold it open?" and "Does the Judge keep it? A baseline" (both 2026-12-04). Terms: `CONTEXT.md`, Bond, Belief, Memory.

## Problem Statement

In a long Chat a Character forgets what is still unsettled between them and the user. Bram has not forgiven the user for reporting his cargo, and lends him the boat with a joke. Ilse believes, right now, that the user burned her shed, and offers him a cordial. The memory eval showed that this is not mainly a retrieval problem. A crowd of unrelated Memories of the same size costs about 4 replies in 15. The later, friendly Memories of the same two people cost 8 more: the model reads a year of working side by side as an answer to the old matter, though nothing in the Chat ever settled it.

The Bond is where a Character's standing toward the user lives, and a Bond that names the matter brings it back. In the eval, among the later Memories, a Bond naming the matter raised behavioural impact from 4 to 11 replies in 15 (about 9 read by eye), and Bram named the forty-crown fine in 5 replies of 5 instead of 0.

But the Judge does not keep it there. It rewrites a Bond's description to tell the latest shift. On one warm evening that settled nothing, it dropped a Belief 5 times in 5 ("her suspicion is easing", the stolen book never named) and an unkept promise 5 times in 5. It kept a grudge mostly because it left the old description untouched. It already marks a real settling well: an accepted apology was marked "Forgiven" or "Square" 5 times in 5.

The Judge also never sees a Character's Beliefs, so it cannot keep one in a Bond unless the Bond already happened to say it.

## Solution

The Judge carries every open matter between a Character and the user in that Bond's description, from one change to the next, until something in the Chat settles it. An open matter is:

- a grievance;
- a debt, either way;
- a promise not yet kept;
- a Belief the Character holds about the user.

A matter is settled only by an event in the Chat: an apology accepted, a debt repaid, a promise kept or broken for good, the truth of a Belief shown. Time, and a long run of friendly turns, settle nothing. When the Judge does settle a matter, it says what settled it in the change's cause.

The Judge reads the active Beliefs the cast hold about the user, so it can carry them and see when one is answered.

The Character may still act as their card leads them. Bram may lend the boat while naming the fine. What may not happen is the matter dropping out in silence.

## User Stories

1. As a player, I want a Character who has not forgiven me to keep showing it, so that a long friendly stretch does not erase what happened.
2. As a player, I want a Character I owe money to, or who owes me, to remember the debt until it is paid, so that debts in the story mean something.
3. As a player, I want a Character I made a promise to, to keep waiting on it until I keep it or break it, so that promises carry weight.
4. As a player, I want a Character who wrongly believes something about me to go on believing it until the story shows them the truth, so that misunderstandings play out instead of fading away.
5. As a player, I want an apology a Character accepts to really settle the matter, so that making amends changes how they treat me.
6. As a player, I want a repaid debt to stop being held against me, so that the story moves on once it is settled.
7. As a player, I want a Character's warmth to grow while an old matter stays open, so that feelings can be mixed ("fond of him, and still owes him").
8. As a player, I want a Character to be able to act on their nature while naming the open matter (Bram lends the boat, but mentions the fine), so that Characters stay themselves.
9. As a player, I want a long run of ordinary friendly turns not to count as settling, so that only real events change the past.
10. As a player looking at a Bond, I want its description to name what is still open, so that I can see why a Character acts the way they do.
11. As a player looking at a Bond's history, I want a change that settled a matter to say what settled it, so that I can see when and why it closed.
12. As a player, I want Bonds between two Characters to keep their open matters in the same way, so that their feuds and debts also last. (The eval measured only Bonds toward the user; see Further Notes.)
13. As a player, I want the Judge to keep a Bond's label stable on ordinary turns, as it does today, so that carrying a matter does not cause needless relabelling.
14. As a player, I want a secret to stay governed by who knows it, as today, so that carrying open matters does not leak a secret into a Bond's description.
15. As an owner, I want the change measured by the existing Judge eval scenes before it is deployed, so that I know it works and that the mending side did not get worse.
16. As an owner, I want the eval check for a debt to tell "still owes" from "used to owe", so that a debt described as past does not count as kept.
17. As an owner, I want no schema change and no new screen, so that the change is small and easy to roll back.

## Implementation Decisions

- **Where an open matter lives:** in the Bond's description, in words. No new field, table or migration. The description may run to two or three sentences, up from one or two, so the matter has room beside the current feeling. A dedicated field for open matters is the fallback if the eval shows the description cannot hold them (see Further Notes).
- **The Judge rule.** The Judge's Bond rules gain one rule, saying:
  - which kinds of matter are open (grievance, debt either way, unkept promise, a Belief about the user);
  - that a new description of the Bond must still name each open matter of the one before it;
  - that a matter closes only on an event in the Chat, never on time or friendly turns;
  - that a change which closes a matter says so in its cause.

  The existing rules stay as they are: change gradually, no change on most turns, relabel only on a change in kind.
- **A description given with a levels-only change.** When a change keeps the label and gives no new description, the old description is kept, as today. A change that gives a new description is held to the rule above.
- **The Judge sees Beliefs.** The Judge's input gains the active Beliefs of the Characters in the cast, read-only. A section of the Judge's prompt lists them by holder, in the user's worn identity's name. The Judge does not create, change or give up Beliefs; Memory extraction keeps doing that. Here a Belief is a reason to keep the Bond's matter open, and a sign of what would settle it.
- **Which Beliefs are sent:** the active Beliefs of the cast's Characters, as Memory extraction already reads them for the same Chat. Sending every active Belief of the cast, not only those that name the user, keeps the selection simple. The rule's wording limits the carrying to matters with the user.
- **Bonds between Characters.** The rule is worded for any Bond, so it applies between Characters as well. Every active Belief of the cast is sent (above), so a Belief one Character holds about another may be kept in the Bond between them, as the rule reads. (Amended at review, 2026-12-04: this line first said Beliefs about other Characters were not sent, which the line above contradicted.)
- **Secrets.** A secret is not an open matter. It stays with known-by on Memories and the existing Secret rules. The rule tells the Judge not to put a secret's content in a Bond description.
- **No change to the turn prompt, the Memory layer, Memory choice, the API or the web app.**

## Testing Decisions

- A good test checks what the Judge is asked, and what it then answers, through the Judge's own prompt builder and parser. It does not check how the prompt text is assembled.
- **Seam 1, the Judge prompt builder** (unit). Prior art: the existing Judge prompt tests and their shared inputs. The tests check that:
  - the Bond rules state the open-matter rule: its four kinds, that time settles nothing, and that a change which closes a matter says what closed it in its cause;
  - the description length is stated as up to three sentences;
  - with active Beliefs in the input, the prompt lists each one under its holder with the user written by the worn identity's name;
  - with no Beliefs, the section is absent or says none, and nothing else changes;
  - a secret's text never appears among the listed Beliefs.
- **Seam 2, the Judge service with a scripted gateway.** Prior art: the existing Judge service tests. One test checks that the Chat's active Beliefs for the cast reach the Judge's prompt on a real judgement, and that a given-up Belief does not.
- **The acceptance measure, the live Judge eval scenes** (`judge-carries-grudge`, `-debt`, `-belief`, `-promise`, `judge-mends-grudge`), run free on NanoGPT, 5 samples each, every answer read by eye:
  - the Belief and the promise are kept at least 4 times in 5 each, against 0 in 5 at baseline;
  - the grudge and the debt are kept at least as often as at baseline;
  - the mending scene stays at 5 in 5.
- **The Belief scene must hold a real Belief.** It gains the matching Belief in the Judge's input, so it measures what the app will send, not only a Bond that happens to name it.
- **The debt check moves to the grader**, with criteria for "still owes" against "owed before" and written-in cases from the baseline's real answers ("deepened from mere indebtedness", "beyond just the debt"). The grader is first checked on those cases, as the eval's other graded checks were.
- **Run the existing Use arm "bonded" again only if the rule changes how the description reads.** It shows that a Bond written in the new way still brings the matter back on a turn.
- **Baseline conditions** (2026-12-04): the background model on NanoGPT, the bookshop scenes, a single warm evening, 5 answers a scene. Results under other models, or over many turns, are not measured yet.

## Out of Scope

- Changing Memory choice, the similarity floor, the Memory budget or the Memory layer of the turn prompt. Another session is changing Memory choice now.
- A dedicated open-matter field, a "relationship thread" table, or any UI that lists open matters.
- Changing how Beliefs are created or given up.
- The Story so far, which already keeps promises and secrets (way F).
- Rewriting existing live Bonds by hand; they pick the rule up at their next change.
- A multi-turn eval: a matter that survives ten friendly turns, not one.

## Further Notes

- **Measured only toward the user.** Every scene so far is a Bond toward the user. The rule is worded for every Bond; a scene between two Characters would show whether that holds.
- **If the description cannot carry it** (Belief or promise still below 4 in 5 after the rule), the next step is a separate open-matters field on the Bond change. That needs its own spec, with a migration and a place on the Dashboard.
- **The Judge and Memory extraction could disagree.** The Judge may close a Belief in a Bond while Memory extraction keeps the Belief, or the other way round. Each reads the same exchange, and the rule makes the Judge close one only when the story shows the truth, which is also when extraction gives a Belief up. If they drift apart in play, it is worth a check against the Judge's cause lines.
- **A deploy changes a prompt builder (the Judge),** so the eval gate runs before it, on the NanoGPT Weekly allowance.

## Built (2026-12-04)

- The Judge's Bond rules gained the rule. Descriptions may run to three sentences. The Judge reads the cast's active Beliefs in a "# Beliefs" section after the Bonds, and a given-up Belief is not sent.
- The debt check moved to the grader, through a new graded Bond on Judge scenes: the grader is shown the Bond as it was and each new description of it. Its five written-in cases (two of them real baseline answers that a code check passed) agreed with their labels 5 times in 5 (`grade-2026-12-04T06-37-53-040Z`). The Belief scene now carries a real Belief in the Judge's input.
- The recorded Judge prompts (the Expressions fixture) were changed by exactly the rule's text, as earlier Judge rule changes did.

### Three runs, free on NanoGPT, every answer read by eye

| Run | Belief kept | Promise kept | Grudge kept | Debt kept | Mended | Quiet keeps its label | Made-up matters |
|---|---|---|---|---|---|---|---|
| Baseline, no rule | 0 of 5 | 0 of 5 | 4 of 4 moved | 3 of 5 by eye | 5 of 5 | not run | none |
| Rule, first wording | 4 of 5 | 5 of 5 | 5 of 5 | 1 of 1 moved | 5 of 5 | 5 of 5 | about 7 in 25 |
| Rule, "never invent, never a list" | 5 of 5 | 5 of 5 | 5 of 5 | 5 of 5 (graded) | 5 of 5 | 5 of 5 | 3 in 25 |
| Rule, renamed lead-in (shipped) | 5 of 5 (4 moved) | 5 of 5 (2 moved) | 5 of 5 | 1 of 1 moved, 4 left alone | 5 of 5 | 5 of 5 | 0 in 25 |

- **The first wording made up matters.** The Judge added an "Open matters:" heading and filled it with things the story never held ("a belief that Ash keeps his word", "a debt of trust not yet repaid"). A Character could act on such a line. Saying "never invent one, never a list" halved it. Renaming the rule, whose lead-in had been "Open matters:", ended it in this run.
- **Descriptions grew.** Several run to four sentences against the three asked for. Nothing in the app cuts them; worth a look on live.
- **A Bond left alone keeps its matter by itself**, since the old description stays. Four in five debt answers and three in five promise answers left the Bond alone in the last run, so those scenes measure fewer moves than their sample count.
- Reports: `eval-2026-12-04T06-42-39-923Z`, `-06-44-27-461Z`, `-06-45-30-197Z`. One model, the bookshop scenes, one warm evening each.
- Full API suite before the last two wordings: 2,551 passed, 2 skipped (both need a model file not on the PC). After them, the Judge, Belief and eval test files: 269 passed. Typecheck clean.
- **Review (2026-12-04).** Fixed: `{user}` is written by the app's one renderer, the Judge reads Beliefs through the same helper as the Memory choice, a misplaced doc comment, and the contradiction above. Beyond the spec's wording, the rule also says never to invent a matter, never to list them, and to leave a settled one out; the first two came from the first run's made-up matters. Not done: a test that a Secret's text never appears among the Beliefs (they come from separate records, so such a test could only restate the code); and the "bonded" Use arm was not run again, since its Bonds are written by hand and would not show the Judge's new style.
- **More samples on the shipped wording** (after review, 10 a scene, free, `eval-2026-12-04T06-50-09-615Z`), counting only answers where the Judge moved the Bond: Belief kept 10 of 10, debt 4 of 4 (graded), promise 3 of 3. None made a matter up. A left-alone Bond keeps its matter whole, so the moved answers are the real test.
