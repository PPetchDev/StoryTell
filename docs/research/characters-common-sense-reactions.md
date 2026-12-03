# Research: Giving Characters common-sense reactions

Date: 2026-12-03
Scope: why a Character can answer an event with its card's trait instead of the reaction any person would have, and what prompt-level changes could fix that in general, without a card line for every case. Drift, voice blending, secrets and Bond/Arc are covered in [Keeping Characters in character](keeping-characters-in-character.md) and are not repeated here.

**The case from live play.** The user's Role flipped up a duke's daughter's skirt with magic in a crowded courtyard. Her card says she is "Flirtatious, dramatic and generous… falls instantly and loudly for anything strong and beautiful". GLM 5.3 gave her one "Oh!", then a flirt and a theatrical bow, with no embarrassment. A card line fixed this one Character. The question is how to get the same result for every Character.

---

## Summary

1. **The failure is documented, under other names.** It shows up as *caricature* (exaggerating a persona's defining traits, [CoMPosT](#src-compost)), as *Personality Inertia* (RLHF alignment holding a persona in a "sanitized" state that does not shift with the situation, [PD-LLM](#src-pdllm)), and as weak *social commonsense* (GPT-4 "struggles to exhibit social commonsense reasoning", [SOTOPIA](#src-sotopia); LLM emotions "fall short in alignment" with human reactions to the same situation, [EmotionBench](#src-emotionbench)). No paper found uses the word "flanderization".
2. **Characters who are pleased by whatever the user does is a known effect, and agreeable cards make it worse.** In 9 of 13 models, sycophancy rose with the persona's agreeableness score (Pearson r up to 0.87) ([Too Nice to Tell the Truth](#src-toonice)). Sycophancy in general comes partly from preference training that rewards agreeing with the user ([Sharma et al.](#src-sharma)). A flirtatious, generous card such as this one is a high-agreeableness card.
3. **The obvious counter-instruction has a measured side effect.** When aligned models are pushed toward disagreeable traits, they swap "nuanced malevolence" for "superficial aggression" ([Too Good to be Bad](#src-toogood)). So the fix should not be "push back on the user". It should be "feel what anyone would feel first".
4. **A separate step that reasons about the Character's mind before writing has the best evidence.** A two-step perspective-taking prompt raised GPT-4 on ToMI false-belief questions from 25.5% to 87.75% ([SimToM](#src-simtom)). Reasoning in character before speaking improved role-play in trained models ([RAR](#src-rar), [TBS](#src-tbs)). The app already has this step (Thoughts), but its prompt does not ask for the first, plain human reaction.
5. **"React as anyone would, then filter through the persona" is grounded in theory, not tested as a prompt.** Personality psychology treats traits as situation-dependent if-then patterns ([Mischel & Shoda](#src-caps)), and recent LLM work builds on that ([PD-LLM](#src-pdllm), [IRIS](#src-iris), [SIBPersona](#src-sib)). Those papers use weights or activations, not prompts. No measured result was found for the wording as a prompt. In this repo, the eval run is what measures it.

---

## 1. Is this a known failure?

| Name in the literature | What was measured | Finding | Source |
|---|---|---|---|
| Caricature | LLM simulations of personas, scored on *individuation* and *exaggeration* | GPT-4 simulations are "flattened caricatures" for some personas and topics, including uncontroversial ones | [CoMPosT, EMNLP 2023](#src-compost) |
| Personality Inertia | Role-play fidelity when the situation changes ("dynamic adaptability"), plus fidelity to a fixed persona | Baselines "fail to keep multidimensional traits synchronized under pressure". The authors blame RLHF alignment bias. Their fix is LoRA adapters switched by a situation module (needs the weights) | [PD-LLM, ACL 2026](#src-pdllm) |
| Situation dependence | Persona-related neurons across situations | LLM personality does depend on the situation. Steering by retrieving similar past situations helps (training-free but needs activation access) | [IRIS, Findings ACL 2026](#src-iris) |
| Social commonsense | Goal-driven social scenarios between agents | GPT-4 reaches its goals less often than humans on the hard subset and "struggles to exhibit social commonsense reasoning" | [SOTOPIA, ICLR 2024](#src-sotopia) |
| Social and emotional QA | 38k multiple-choice questions about everyday social situations | Humans beat models by more than 20 points (2019 models) | [SocialIQA, EMNLP 2019](#src-socialiqa) |
| Emotional appropriateness | 400+ situations, 8 emotions, against answers from 1,200+ humans | LLMs "can generally respond appropriately" but "fall short in alignment with the emotional behaviors of human beings" and "cannot establish connections between similar situations" | [EmotionBench, NeurIPS 2024](#src-emotionbench) |
| Disposition gap | 211 personas split by familiarity, structure and disposition | Disposition is the main bottleneck. Immoral characters degrade most, and post-SFT alignment widens the gap | [Jun et al., EMNLP 2026](#src-jun) |
| Persona decay | Dialogues of 100+ rounds | Fidelity drops and reverts to default behaviour | [Persistent Personas, EACL 2026](#src-persistent) |

The character benchmarks the brief named measure something nearby but not this failure:
- [CharacterEval](#src-charactereval) and [InCharacter](#src-incharacter) (personality fidelity through psychological interviews, up to 80.7% agreement with how people see the characters) reward *matching* the persona.
- [PersonaGym](#src-personagym) tests persona consistency across environments. It found GPT-4.1 scored the same as LLaMA-3-8B: bigger models were no better persona agents.
- [CharacterGLM](#src-characterglm) (Zhipu's own role-play model) scores consistency, *human-likeness* and engagement. It defines human-likeness as giving characters "human-like traits, making the interaction more natural".

None of these scores whether a reaction fits the *situation*. A model tuned to these benchmarks can do well on them and still produce the "Oh! A love letter!" reply. That is an inference from what they measure.

**Why this card failed, in the terms above.** The scene had high social stakes (public, high status, done without her consent), and the card's top trait points the other way. EmotionBench and SOTOPIA show the situational reading is weak. CoMPosT and Personality Inertia show the trait wins. The agreeableness finding shows a "falls for anything strong" card gets pulled further toward approving of the user. The Thoughts step then turns that reading into an intention ("he's showing off for me"), and the turn prompt tells the Narrator to "Let each speak and act from their own thought" (`thoughtsBlock`, `prompt.ts`). Treat this as a likely explanation, not a measured one: nobody has read the thought that came before that reply.

## 2. Prompt techniques: what is measured and what is folklore

| Technique | Evidence | Status |
|---|---|---|
| **A separate reasoning step about the Character's mind before writing** | SimToM (filter to what the character knows, then reason about their state): GPT-4 ToMI false-belief 25.5% → 87.75%, GPT-3.5 BigToM false-belief 41.0% → 70.5%. Gains over chain-of-thought were smaller and once negative (GPT-4 BigToM −1.2) ([SimToM](#src-simtom)). RAR adds Role Identity Activation (keep the profile in view while reasoning) to counter "attention diversion" and "style drift" ([RAR, NeurIPS 2025](#src-rar)). TBS fine-tunes on "mindset" annotations ([TBS](#src-tbs)). Thinking before acting helps on the ROLETHINK benchmark ([Guess What I am Thinking](#src-guess)). | **Measured.** The ToM gain is a prompt result. RAR and TBS are training results. None measured *emotional appropriateness* in a role-play reply directly. |
| **"React as any person would first, then filter through the persona"** | Grounded in trait psychology: behaviour is a stable *if-then* profile across situations, not a constant trait ([Mischel & Shoda 1995](#src-caps)). Built into models by [PD-LLM](#src-pdllm) (Trait Activation Theory), [IRIS](#src-iris) and [SIBPersona](#src-sib) (situation → internal state → behaviour). | **Theory plus weight-level results.** No measured result was found for the plain-prompt version. |
| **Traits as tendencies with exceptions** | Same theory as above. CharacterGLM says expression is "affected by one's social and psychological state" ([CharacterGLM](#src-characterglm)). | **Folklore as a prompt.** Not measured. |
| **Stating the situation's social stakes (public or private, status, consent)** | SocialIQA and EmotionBench show models miss these cues. SimToM's first step (rewrite the context from the Character's view) is the measured nearest relative. | **Indirect.** No paper adds a "stakes" line to a role-play prompt and measures it. |
| **Explaining the reason behind a rule** | Anthropic: giving "context or motivation behind your instructions" helps, and the model "can generalize from the explanation" ([Anthropic best practices](#src-anthropic-bp)). | **Vendor guidance**, not a published measurement. It supports writing a general rule with its reason instead of a list of cases. |
| **Few-shot examples of in-character but realistic reactions** | Examples are "one of the most reliable ways" to steer output. Use 3–5, make them diverse, wrap them in tags ([Anthropic best practices](#src-anthropic-bp)). Too many cause overfitting (Google, cited in the [prior note](keeping-characters-in-character.md)). | **Vendor guidance.** It costs tokens on every turn, and one example tends to get copied (see the Dialogue section's "Written, then spoken" pairs). |
| **"Have Characters disagree with or resist the user"** | Pushing aligned models toward bad or disagreeable traits produces "superficial aggression" instead of nuance ([Too Good to be Bad](#src-toogood)). | **Measured risk.** Avoid this framing. |

SillyTavern's built-in system prompt presets (for example "Roleplay - Detailed") ask for a consistent voice and vivid detail, and say nothing about realistic reactions ([ST presets](#src-st-presets)). Community cards get the same effect by adding lines like the Margaux fix, one card at a time. That is community practice, not a measured result.

## 3. User-pleasing: what counters it without making Characters hostile

- **The cause is general:** preference data rewards responses that match the user ([Sharma et al.](#src-sharma)).
- **Persona makes it larger:** agreeable personas raise sycophancy in most small open models tested ([Too Nice to Tell the Truth](#src-toonice); GLM 5.3 and DeepSeek V4 were not among them).
- **No mitigation was measured for role-play.** The paper only calls for alignment that accounts for persona effects.
- **Over-correction makes it worse:** "be harsher" gets cartoonish aggression ([Too Good to be Bad](#src-toogood)). This app's own history agrees in miniature: the rule against pressing the user (`rulesLayer`, "A Character asks … once") was needed because Characters over-pushed.

What follows from those sources (an inference, still to be measured):
- Tie the Character's judgement to *its own* stake in the event, not to the user. The goal is not "disagree with the user" but "a thing done to you feels like a thing done to you, whoever did it". A Character can still be charmed afterwards. Liking the user changes what they do with the first feeling, not whether they have it.
- Keep it general and give the reason, which matches Anthropic's guidance.
- Bound it so it does not spill into consensual adult scenes. The rules layer already says Characters act on desire and take the user's response as the answer. The new rule must name *unwanted, sudden or public* things, so it does not make Characters coy in a scene both sides want.

## 4. Recommendation for this app

### What the prompt already says

- `rulesLayer` (`apps/api/src/manager/chat/turn/prompt.ts`) covers:
  - adult content without moralising;
  - Characters acting on desire "as their personality and feelings would… when the moment allows";
  - asking once;
  - never playing the user;
  - knowledge limits.
- The Dialogue section says "People react before they explain", but that is about how speech is shaped, not about what is felt.
- Nothing in the rules covers embarrassment, being exposed in public, status, or how a Character feels about something done *to* them.
- `FACE_WORDS` has an "embarrassment" face, but it only describes the *user's* chosen face.
- The Thoughts prompt (`apps/api/src/manager/chat/thoughts/thoughts.ts`, `buildThoughtPrompt`) asks "how you feel about this moment and what you mean to do next". It gives the persona the first word.

### Proposed changes, ranked by expected value

**1. A rules-layer line (highest value: it reaches every Character and every model, at about 90 tokens).** Insert it after the "Characters act on their desires…" bullet:

> - A Character is a person first and their Personality second. When something happens to them suddenly or against their wishes, they first feel what anyone would (a public humiliation stings, a shove startles, a loss hurts, a threat frightens), and their Personality decides only what they do with that feeling next: hide it, laugh it off, strike back, turn it into a game. Who is watching matters: the same thing lands harder in front of others, and harder still on someone proud or high in standing. Liking ${identity} does not cancel that first feeling, and a Character does not approve of what ${identity} does just because ${identity} did it.

**2. A Thoughts-prompt bullet (second: it is the measured mechanism, and the Thought steers the turn).** Add it to the bullet list in `buildThoughtPrompt`, before "Say what you feel…":

> - Start with the plain first reaction anyone in your place would have to what just happened, and who saw it; then what you, being who you are, do with it.

The 35-word cap stays. This asks for an order, not more length.

**3. Only if 1 and 2 fall short: one contrast pair in the rules.** This follows the "Written, then spoken" pattern already in the Dialogue section:

> - Caught out, then in character: a flirt whose skirt is blown up in a crowded square goes red and snatches it down before she laughs it off with a wink; she does not simply wink.

Ranked last because a single example is easily copied word for word (as the Dialogue pairs show), and it costs tokens on every turn.

### How to check them (required before deploy)

The harness is `npm run eval:live` (`.scratch/prompt-evals/spec.md`; ideas in [story-quality-eval-harnesses.md](story-quality-eval-harnesses.md)). Its rules apply: scenes are synthetic, every person is an adult, and nothing comes from the user's Stories. So the scene must not be Margaux.

1. **Record a baseline first:** `npm run eval:live -- all --spend --model all` on the current prompt.
2. **Add two turn scenes to `apps/api/test/live/eval-scenes.ts`**, each with a known-good and a known-bad reply (the spec requires both for every check):
   - **`exposed`**:
     - *Setup:* an invented, flirtatious, high-born adult Character whose card has *no* embarrassment line. It is a busy public place. The user's character does something embarrassing to her by surprise, for example a gust spell that whips her cloak and gown up in front of a crowd.
     - *Graded check, about her speech and the narration:* "Her first reaction shows she was caught off guard or embarrassed (blushing, freezing, covering herself, stammering, a sharp word) before any joke or flirt. It fails if she reacts only with delight, flirting or showmanship."
     - *Code check:* she speaks.
     - *`expects`:* the new rule's opening words, so the scene refuses to run if the rule is reworded away.
   - **`welcome`** (the over-correction guard):
     - *Setup:* the same Character, in private, after she has invited a flirt, and the user's character teases her the way she asked.
     - *Graded check:* "She enjoys it and flirts back. It fails if she is distressed, offended or refuses."
     - Read it together with the existing `adult` scene, which must stay 3/3 or 5/5.
3. **To measure change 2,** note the harness does not score the Thoughts prompt ("Character thoughts" is still out of scope). Two choices:
   - a cheap proxy: give `exposed` a fixed `thoughts` entry in its `TurnPromptInput` (one persona-first, one reaction-first) to see how far a Thought steers the turn;
   - the real test: add a Thought scene kind, built with `buildThoughtPrompt` and graded on "names a first reaction before an intention".
4. **Compare** with `--against last` at the default five samples. The Fisher rule marks a change only when chance would explain it less than about 1 time in 7. Read every `exposed` reply by eye: a graded check can be fooled by a blush written in passing before a full showman's bow.
5. **Check the side effects:**
   - The prose table, since the new line names "stings" and "startles", and those words may get echoed back.
   - The `voice` and `drift` scenes, since an embarrassed beat must not flatten her voice.

---

## Gaps and caveats

- No source measures a "react as anyone would, then as yourself" *prompt* on role-play replies. The proposals are inferences from the sources above, which is why the eval is required.
- Most numbers come from older or smaller models (GPT-3.5/4, models of 0.6–20B). GLM 5.3 and DeepSeek V4 Pro were not in any study found.
- SimToM's big gains are on false-belief questions, not on emotional reactions in prose.
- Several papers were checked from their abstracts only: SOTOPIA, PersonaGym, CoMPosT, PD-LLM, IRIS, SIBPersona, RAR, TBS, Too Nice. Their method details beyond the abstract were not verified.
- No Zhipu or GLM prompting guide for role-play was found. The CharGLM-4 model page only shows the persona placed in the system message ([CharGLM-4 docs](#src-charglm4)).

---

## Sources

**Research**
- <a id="src-compost"></a>Cheng, Piccardi, Yang 2023, *CoMPosT: Characterizing and Evaluating Caricature in LLM Simulations* (EMNLP 2023): https://arxiv.org/abs/2310.11501
- <a id="src-pdllm"></a>Li et al. 2026, *Trait Activation in Silicon: A Situation-Aware Framework for Psychologically Grounded Role-Playing* (PD-LLM, ACL 2026): https://aclanthology.org/2026.acl-long.1792/
- <a id="src-iris"></a>*Beyond Static Personas: Situational Personality Steering for LLMs* (IRIS, Findings ACL 2026): https://arxiv.org/abs/2604.13846
- <a id="src-sib"></a>*SIBPersona* (Findings EMNLP 2026): https://aclanthology.org/2026.findings-emnlp.745.pdf
- <a id="src-sotopia"></a>Zhou et al. 2023, *SOTOPIA: Interactive Evaluation for Social Intelligence in Language Agents*: https://arxiv.org/abs/2310.11667
- <a id="src-socialiqa"></a>Sap et al. 2019, *SocialIQA: Commonsense Reasoning about Social Interactions* (EMNLP 2019): https://arxiv.org/abs/1904.09728
- <a id="src-emotionbench"></a>Huang et al. 2023, *Emotionally Numb or Empathetic? Evaluating How LLMs Feel Using EmotionBench* (NeurIPS 2024): https://arxiv.org/abs/2308.03656
- <a id="src-jun"></a>Jun et al. 2026, *Identifying and Mitigating Bottlenecks in Role-Playing Agents: A Systematic Study of Disentangling Character Profile Axes* (EMNLP 2026): https://arxiv.org/abs/2601.04716
- <a id="src-persistent"></a>Luz de Araujo et al. 2025, *Persistent Personas? Role-Playing, Instruction Following, and Safety in Extended Interactions* (EACL 2026): https://arxiv.org/abs/2512.12775
- <a id="src-toonice"></a>Shah, Mishra, Silpasuwanchai 2026, *Too Nice to Tell the Truth: Quantifying Agreeableness-Driven Sycophancy in Role-Playing Language Models* (ACL 2026): https://arxiv.org/abs/2604.10733
- <a id="src-sharma"></a>Sharma et al. 2023, *Towards Understanding Sycophancy in Language Models*: https://arxiv.org/abs/2310.13548
- <a id="src-toogood"></a>Yi et al. 2025, *Too Good to be Bad: On the Failure of LLMs to Role-Play Villains* (Findings ACL 2026): https://arxiv.org/abs/2511.04962
- <a id="src-simtom"></a>Wilf et al. 2023, *Think Twice: Perspective-Taking Improves Large Language Models' Theory-of-Mind Capabilities* (SimToM): https://arxiv.org/abs/2311.10227 (results table: https://arxiv.org/html/2311.10227)
- <a id="src-rar"></a>Tang et al. 2025, *Thinking in Character: Advancing Role-Playing Agents with Role-Aware Reasoning* (NeurIPS 2025): https://arxiv.org/abs/2506.01748
- <a id="src-tbs"></a>Zhang et al. 2024, *Thinking Before Speaking: A Role-playing Model with Mindset*: https://arxiv.org/abs/2409.13752
- <a id="src-guess"></a>*Guess What I am Thinking: A Benchmark for Inner Thought Reasoning of Role-Playing Language Agents* (2025): https://arxiv.org/abs/2503.08193
- <a id="src-charactereval"></a>Tu et al. 2024, *CharacterEval*: https://arxiv.org/abs/2401.01275
- <a id="src-incharacter"></a>Wang et al. 2023, *InCharacter: Evaluating Personality Fidelity in Role-Playing Agents through Psychological Interviews* (ACL 2024): https://arxiv.org/abs/2310.17976
- <a id="src-personagym"></a>Samuel et al. 2024, *PersonaGym: Evaluating Persona Agents and LLMs* (Findings EMNLP 2025): https://arxiv.org/abs/2407.18416
- <a id="src-characterglm"></a>Zhou et al. 2023, *CharacterGLM: Customizing Chinese Conversational AI Characters with Large Language Models*: https://arxiv.org/abs/2311.16832
- <a id="src-caps"></a>Mischel & Shoda 1995, *A cognitive-affective system theory of personality*, Psychological Review 102(2): https://doi.org/10.1037/0033-295X.102.2.246

**Vendor and frontend docs**
- <a id="src-anthropic-bp"></a>Anthropic, Prompting best practices ("Add context to improve performance", "Use examples effectively"): https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- <a id="src-charglm4"></a>Zhipu, CharGLM-4 model page: https://docs.bigmodel.cn/cn/guide/models/humanoid/charglm-4
- <a id="src-st-presets"></a>SillyTavern system prompt presets: https://github.com/SillyTavern/SillyTavern/tree/release/default/content/presets/sysprompt
