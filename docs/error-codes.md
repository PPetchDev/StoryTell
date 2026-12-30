# API error codes

Every API error has the body `{ "error": { "code": "XXX.YYY.ZZZ", "message": "..." } }`:
`XXX` is the HTTP status, `YYY` the domain and `ZZZ` the case. The code is part of the API
contract: the frontend routes on it, never on the message. Defined in
`apps/api/src/errors/`.

A response that is not JSON, or has no code, did not come from the API. The frontend reads it
as "the API can't be reached" and shows the can't-connect screen (`apps/web/lib/api.ts`).

## Streamed turns

A turn asked for with `Accept: text/event-stream` (send, Retry, Continue, Regenerate, a User
Message edit) answers an error found before the turn starts (the send gate, a turn in
progress, a bad Message) as above: plain JSON with its status. Once the stream has begun, a
failure arrives as its last event, `event: error`, whose data is the same body and code; the
HTTP status is the endpoint's success status, already sent. A turn the user stops sends
nothing more: the request is gone. See `apps/api/src/api/chat/turn-response.ts`.

## Domains

| `YYY` | Domain |
|---|---|
| 000 | General (validation, unknown errors) |
| 001 | Model Gateway |
| 002 | Images |
| 003 | Story authoring |
| 004 | Chats and turns |
| 005 | Story drafting |
| 006 | Personas |
| 007 | Character cards |
| 008 | Saved replies and Replace rules |
| 009 | Audio (Dictation) |
| 010 | Sign-in |
| 011 | Alerts (Web Push) |

## Codes

| Code | Error | Meaning |
|---|---|---|
| `XXX.000.000` | (any `HttpException`) | Framework error with that HTTP status, e.g. `400.000.000` for a failed validation. |
| `500.000.000` | (unhandled) | Unexpected server error. |
| `502.001.001` | `ProviderOutageError` | The model provider failed or is down, including a rate limit or host overload (OpenRouter 429 or 503) that outlasted the gateway's same-host retries. The message carries the host's own code, e.g. `(DeepInfra: engine_overloaded)`. Also raised when Sampling values were sent and OpenRouter finds no endpoint that takes them; the message then reads "DeepInfra no longer takes one of the Sampling values for <model>. Reset Sampling for it in Settings." Show with Retry. |
| `422.001.002` | `ModelRefusalError` | The model refused, or the host stopped the output for content. Show with Retry. |
| `402.001.003` | `OutOfCreditError` (text) | Text credit is used up: OpenRouter answered 402 (balance, key limit or the per-request credit reservation) or a 403 budget block, the only answers that carry a `limit_source`. Never raised for a 429, whatever its metadata says. Blocks play. |
| `402.001.004` | `OutOfCreditError` (image) | The Venice pool ("Images and audio (Venice)") is used up. Blocks only Snapshots, Reference images and new audio: Dictation, and Read aloud and voice samples not already on disk. Audio already made still plays. A camera press answers it at once when the balance is known to be used up; a failed Snapshot job carries it as its error otherwise. |
| `502.001.005` | `UnparseableOutputError` | The model's output could not be read. Show with Retry. |
| `422.001.006` | `SamplerNotOfferedError` | A Sampling value (`PUT /api/settings/samplers/:playModel`) for a parameter that play model's host does not list. Nothing is saved. Resetting it with `null` is always allowed. |
| `404.002.001` | `ImageNotFoundError` | No image file at that path. |
| `400.002.002` | `InvalidImagePathError` | The path is absolute or leaves the image folder. |
| `404.002.003` | `ReferenceCandidateNotFoundError` | No such Reference image candidate: it was picked, replaced by a newer round, expired, or never made. Generate again. |
| `422.002.004` | `NoAppearanceError` | A Reference image was asked for while the Character's Appearance is empty. |
| `404.002.005` | `SnapshotNotFoundError` | No Snapshot with that id in this Story. |
| `404.002.006` | `SnapshotJobNotFoundError` | No such Snapshot job in this Chat: it succeeded, was dismissed, or the API restarted. Take the Snapshot again. |
| `409.002.007` | `SnapshotJobNotFailedError` | A Retry or dismiss of a Snapshot job that is still running. |
| `400.002.008` | `NoImageFileError` | An upload with no file in its `image` field. |
| `415.002.009` | `UnsupportedImageError` | An uploaded file whose bytes are not a PNG, JPEG or WebP picture. |
| `413.002.010` | `ImageTooLargeError` | An uploaded picture over the size limit (15 MB for a Cover). |
| `422.002.011` | `SnapshotSizeNotOfferedError` | A Settings change that asks for a Snapshot size the Snapshot model is not drawn at, such as 2K for Seedream V4.5 edit. |
| `415.002.014` | `NotSeeThroughError` | An uploaded Expression cut-out (`PUT .../expressions/:emotion/cutout`) that is not a PNG or WebP with see-through pixels: a JPEG, or a fully opaque picture such as a painted checkerboard. Nothing is stored. |
| `422.002.023` | `CutoutShapeMismatchError` | An uploaded cut-out of a Character's Expression or Reference image (`PUT .../expressions/:emotion/cutout`, `PUT .../reference-image/cutout`) whose shape (width to height) differs from the picture it belongs to, such as a trimmed one. Any size of the same shape is taken. Nothing is stored, and the cut-out there before stays. |
| `409.002.015` | `OwnCutoutUnavailableError` | A cut-out asked for from the app's own background remover (`POST .../expressions/:emotion/cutout?with=own`) on a computer where it is not set up (its model file is missing). Nothing is stored and no call is made. |
| `409.002.017` | `AlibabaNotSetUpError` | A Settings change to the Snapshot model Wan 2.7 (`PUT /api/settings`) on a server with no `ALIBABA_API_KEY`. Nothing is saved. |
| `400.002.022` | `InvalidThumbnailKindError` | A picture (`GET /api/images/…`) asked for with `still` or `v` and a value the app does not make, with both at once, or without `w`. |
| `404.002.012` | `SnapshotPromptNotFoundError` | Draw Snapshot (`POST .../snapshots`) with a Snapshot prompt the Chat no longer holds: drawn already, replaced by a newer one, an hour old, or the API restarted. Nothing is drawn; write it again. |
| `404.003.001` | `StoryNotFoundError` | No Story with that id. |
| `404.003.002` | `CharacterNotFoundError` | No Character with that id in this Story, including an id outside the cast in a Chat's Sitting out set or a turn's `nudgeCharacterId` (nothing changes). |
| `404.003.003` | `SceneNotFoundError` | No Scene with that id in this Story. |
| `404.003.004` | `StartingBondNotFoundError` | No StartingBond with that id in this Story. |
| `422.003.005` | `CastFullError` | The Story already has 8 Characters. |
| `409.003.006` | `DuplicateStartingBondError` | That Character already has a StartingBond in that direction. |
| `422.003.007` | `SelfStartingBondError` | A StartingBond from a Character toward itself. |
| `422.003.008` | `InvalidOrderError` | A reorder that does not list every Character (or Scene) of the Story exactly once, or every Replace rule of its scope: the message names "the Story's" Replace rules, or "your app-wide" ones. |
| `409.003.009` | `NoReferenceImageError` | A Portrait crop for a Character with no Reference image. Add one first. |
| `422.003.010` | `InvalidCoverChoiceError` | A Cover pick that names both a Snapshot and a Character, or neither. |
| `409.003.011` | `NoCoverError` | A Cover focus point for a Story with no Cover. |
| `409.003.012` | `NoReferenceImageForCoverError` | A Cover picked from a Character with no Reference image. |
| `404.003.013` | `LoreEntryNotFoundError` | No Lore entry with that id in this Story: edited or removed. |
| `422.003.014` | `InvalidLorePatternError` | A Lore pattern that does not compile as a regular expression (case-insensitive, Unicode, multi-line). The message names the pattern and the reason; nothing of that write is saved. |
| `422.003.015` | `EmptyDocumentError` | A Document added with nothing but whitespace. No embedding call is made. |
| `413.003.016` | `DocumentTooLargeError` | A Document over 200,000 characters after trimming, refused before any embedding call. Split or trim it. |
| `422.003.017` | `DocumentLimitError` | A 21st Document in a Story, or a Document that would take the Story past 1,000 passages in all, refused before any embedding call. |
| `404.003.018` | `DocumentNotFoundError` | No Document with that id in this Story: removed, or another Story's. |
| `422.003.019` | `InvalidPageAddressError` | A fetch-page address that isn't `http:` or `https:`, carries credentials, or names the PC itself (`localhost`, `*.localhost`, `127.0.0.0/8`, `::1`, `::ffff:127.x.x.x`), given or reached by a redirect. Refused before it is fetched. The message says which, and to paste the text instead. |
| `502.003.020` | `PageFetchError` | A page that couldn't be fetched or read: unreachable, a timeout (15 s), a non-2xx answer, more than 5 redirects, a type other than `text/html` or `text/plain`, a body over 2 MB, or no text. The message says which, and to paste the text instead. |
| `422.003.021` | `UnknownVoiceError` | A Narration voice, Speaking voice or voice sample (`POST /api/voices/:voiceId/preview`) naming a voice that `GET /api/voices` doesn't list. Nothing changes and no call is made; `null` (the default) is always allowed. |
| `404.003.022` | `ExpressionNotFoundError` | Setting or resetting the square of, or removing, an Expression the Character does not have for that emotion. An emotion outside the seven (`neutral` included) is a validation error (`400.000.000`). |
| `409.003.023` | `NoReferenceImageToDrawError` | Drawing an Expression (`POST .../expressions/:emotion/draw`) for a Character with no Reference image. No call is made. Add a Reference image first. |
| `409.003.040` | `NoPictureToCropError` | A face square set on the Role's picture (`PUT /api/stories/:storyId/role/image/crop`) or a Persona's (`PUT /api/personas/:personaId/image/crop`) with no picture (`.scratch/your-faces/spec.md`). Nothing changes. |
| `404.003.026` | `SuddenEventNotFoundError` | No Sudden event with that id in this Story (`PATCH`/`DELETE /api/stories/:storyId/sudden-events/:eventId`). Nothing changes. |
| `422.003.027` | `SuddenEventLimitError` | A fourteenth Sudden event on one Story. Nothing is added. |
| `404.003.028` | `EndingNotFoundError` | No Ending with that id in this Story (`PATCH`/`DELETE /api/stories/:storyId/endings/:endingId`, `.scratch/endings/spec.md`). Nothing changes. |
| `422.003.029` | `EndingLimitError` | A ninth Ending on one Story. Nothing is added. |
| `404.003.030` | `LoreSetNotFoundError` | No Lore set with that id for this Account when linking (`PUT /api/stories/:storyId/lore-sets`), or one this Story does not link when renaming it, deleting it or changing its entries (`…/lore-sets/:setId…`, `.scratch/shared-lore/spec.md`). Another Account's set answers the same. Nothing changes. |
| `422.003.031` | `LoreSetLimitError` | A sixth Lore set linked to one Story, by linking or by making a new one. Nothing changes. |
| `422.003.040` | `InvalidOpeningQuestionsError` | Opening questions (`PUT /api/stories/:storyId/opening-questions`, `.scratch/opening-questions/spec.md`) that break a rule: more than 8, a placeholder key that isn't a lowercase letter then a–z, 0–9 or `_` (30 at most), `user` or `char`, two with one key, or a blank question or default answer. The message says which; the whole list is refused and nothing changes. |
| `422.003.041` | `InvalidStatsError` | A Role's Stats (`PATCH /api/stories/:storyId/role`, `.scratch/judge-rolls/spec.md`) with more than 6, a name blank, longer than 24 characters or on two lines, two names the same ignoring case, or a number that is not whole or not from -3 to 5. The whole list is refused and nothing changes. |
| `422.003.025` | `EmptyStartingBeliefError` | Starting Beliefs (`PUT /api/stories/:storyId/starting-beliefs`) with one whose text is nothing but whitespace. The whole list is refused and nothing changes. A Character outside the cast is `CharacterNotFoundError`. |
| `404.003.150` | `SecretNotFoundError` | No Secret with that id on that Character (`PATCH`/`DELETE /api/stories/:storyId/characters/:characterId/secrets/:secretId`, `.scratch/secret-reveals/spec.md`). Nothing changes. |
| `422.003.151` | `InvalidSecretError` | A Secret's level that breaks a rule: a feeling without a level or a level without a feeling, or a level outside the feeling's scale. The message says which; nothing changes. A text over 1,000 characters, or a feeling other than the four, is a validation error (`400.000.000`). |
| `422.003.152` | `SecretLimitError` | A ninth Secret on one Character. Nothing is added. |
| `404.003.160` | `PlaceNotFoundError` | No Place with that id in this Story (`PATCH`/`DELETE /api/stories/:storyId/places/:placeId`, `POST …/draw`, `.scratch/places-ahead/spec.md`). Nothing changes. |
| `422.003.161` | `InvalidPlaceError` | A Place with no name, a name or looks too long, a name the Story has already (in any case or spacing), or a 31st Place (`POST`/`PATCH /api/stories/:storyId/places…`). The message says which. Nothing changes. |
| `409.003.162` | `PlaceBeingDrawnError` | Drawing a Place in a light while that picture is being drawn already (`POST /api/stories/:storyId/places/:placeId/draw`). No call is made. |
| `409.003.163` | `NoDayPlacePictureError` | Drawing a Place's evening or night before its day picture, which they are edits of (`POST …/places/:placeId/draw`). No call is made. |
| `422.003.175` | `InvalidRoomError` | A Place's room (`PUT /api/stories/:storyId/places/:placeId/room`, Map step 2b) that breaks a layout rule: a door off the edge, in a corner or touching another door, more than 4 doors on a side, a piece out of the room, on another piece, on a door or its doorstep, under 60% of the tiles free, free tiles not all joined, a door to its own Place, or two doors to the same Place. The message says which. Nothing changes. A door to a Place outside the Story is `PlaceNotFoundError`; a wrong type, an unknown piece or over 30 pieces or 8 doors is a validation error (`400.000.000`). |
| `404.003.179` | `PaintedRoomNotFoundError` | A key that is not one of the painted Rooms: given to a Place (`PUT /api/stories/:storyId/places/:placeId/painted-room`) or asked for (`GET /api/painted-rooms/:key`), `.scratch/painted-rooms/spec.md`. Nothing changes. |
| `404.003.181` | `PaintedMapNotFoundError` | A key that is not one of the painted World Maps, given to a Story (`PUT /api/stories/:storyId/places/world-map`, `.scratch/world-map/spec.md`). Nothing changes. |
| `409.003.180` | `PlaceHasOtherRoomError` | A painted Room given to a Place with a room laid out on the grid (`PUT …/places/:placeId/painted-room`), or a room laid out on a Place with a painted Room (`PUT …/places/:placeId/room`). The message says which goes first. Nothing changes. |
| `404.004.001` | `ChatNotFoundError` | No Chat with that id in this Story. |
| `422.004.002` | `StoryNotPlayableError` | The Story has a required field empty. The message names the missing fields. Blocks starting a Chat, sending, Continue and Regenerate. |
| `409.004.003` | `NoTurnToRetryError` | Retry when the Chat is not waiting for a reply to a User Message. |
| `409.004.004` | `TurnInProgressError` | A send, a Continue, a Regenerate, Suggested replies, Write for me, a Message edit, choosing a Reply version, a reset, a Branch or a manual Retry of the judge or Memory extraction while this Chat's turn is still being written, or while a manual Retry of either background call runs for it (a Retry holds the Chat's turn lock, so a Branch or another write meanwhile is refused, and a Retry tapped while a Branch copies the Chat is refused too). |
| `422.004.005` | `EmptyMessageError` | A send or a Message edit with nothing but whitespace. |
| `404.004.006` | `MessageNotFoundError` | No Message with that id in this Chat. |
| `409.004.007` | `BackgroundStillSavingError` | A send, Retry, Continue, Regenerate, Message edit, choosing a Reply version, reset or Branch while one of the previous AI Message's background calls (the judge, Memory extraction) was still pending past the short wait. Try again in a moment. |
| `409.004.008` | `BackgroundFailedError` | A send, Retry, Continue or Regenerate while one of the previous AI Message's background calls has failed, and so has its one automatic retry (`BACKGROUND_RETRY_MS` later). The message names which in plain words ("Couldn't save the Memories from the last reply."); retry it (on the Chat screen or the dashboard) first. |
| `409.004.009` | `NoFailedJudgeError` | A judge retry on a Message whose judge did not fail, or that is not the latest AI Message. |
| `409.004.010` | `NoFailedExtractionError` | A Memory extraction retry on a Message whose extraction did not fail, or that is not the latest AI Message. |
| `404.004.011` | `MemoryNotFoundError` | No Memory with that id in this Chat. |
| `422.004.012` | `EmptyMemoryError` | A Memory added or edited with nothing but whitespace. |
| `409.004.013` | `AwaitingReplyError` | A Continue while the last User Message still awaits its reply. Nothing stored; Retry that Message instead. |
| `409.004.014` | `NotRegenerableError` | A Regenerate on a Message that is not the Chat's newest Message, on a User Message, or on the Opening. Nothing changes and no call is made. |
| `502.004.015` | `UnreadableSuggestionsError` | The Suggested replies the model wrote could not be read as exactly three suggestions, one each of `action`, `speech` and `move`, each with text. Nothing stored. The client shows "Couldn't suggest replies, try again". |
| `422.004.016` | `EmptyStorySoFarError` | The Story so far saved with nothing but whitespace. Nothing changes. |
| `409.004.017` | `NoStorySoFarError` | The Story so far saved while the Chat has none yet: the whole Chat still fits in the turn prompt, so it would cover no Messages. Nothing changes. |
| `404.004.018` | `ReplyVersionNotFoundError` | A Reply version chosen that the Message does not have: a number outside 1..m of its ‹ n/m ›. Only the newest AI Message has more than one version, so any number but 1 on another Message is refused too. Nothing changes and no call is made. |
| `502.004.019` | `UnreadableWriteForMeError` | Write for me's answer held nothing once a leading label for the worn identity and everything from the first `@` line (a Character's line) were taken off. Nothing stored. The client shows "Couldn't write it, try again". |
| `502.004.020` | `UnreadableThaiReadingError` | The background model answered a Thai reading with nothing. Nothing stored. The client shows "Couldn't make a Thai reading, try again". |
| `409.004.021` | `NudgeSittingOutError` | A send, Retry, Continue, Regenerate or User Message edit whose `nudgeCharacterId` names a Character sitting out of the Chat. Checked before anything is stored; nothing changes. "<Name> is sitting out. Bring them back before nudging them." |
| `404.004.022` | `NotReadableError` | Read aloud (`GET` or `POST /api/stories/:storyId/chats/:chatId/messages/:messageId/speech`) on a User Message: only AI Messages have a play queue. No call. |
| `404.004.023` | `SpeechItemNotFoundError` | A Read aloud item (`POST .../speech/:index`) outside the Message's queue as it reads now: an edit, a Regenerate or a Replace rule may have changed it since the queue was read. No call; read the queue again. |
| `404.004.024` | `BeliefNotFoundError` | No Belief with that id in this Chat: an edit or delete (`PATCH`/`DELETE /api/stories/:storyId/chats/:chatId/beliefs/:beliefId`) of one that is gone, or another Chat's. Nothing changes. |
| `422.004.025` | `EmptyBeliefError` | A Belief added or edited with nothing but whitespace. Nothing changes. |
| `409.004.026` | `NothingNewForDiaryError` | A Diary entry asked of a Character (`POST /api/stories/:storyId/chats/:chatId/characters/:characterId/diary`) who already wrote one at the Chat's newest AI Message (`.scratch/diary/spec.md`). No call. "<Name> has already written about this. Play on, then ask again." |
| `502.004.027` | `UnreadableDiaryEntryError` | The play model answered a Diary entry with nothing. Nothing stored. The client shows "Couldn't write the diary entry. Try again." |
| `409.004.029` | `AlreadyEpilogueError` | An Epilogue asked for (`POST /api/stories/:storyId/chats/:chatId/epilogue`) when the Chat's newest AI Message is one (`.scratch/endings/spec.md`). No call; nothing stored. "The story already has its epilogue. Use Again to write it anew, or play on." While a User Message waits for its reply the answer is `409.004.013`, as for a Continue. |
| `409.004.030` | `NoSuggestedEndingError` | A suggested Ending dismissed (`DELETE /api/stories/:storyId/chats/:chatId/ending`) in a Chat that has none: it has reached no Ending, or one the author wrote, which can't be dismissed (`.scratch/endings/spec.md`). Nothing changes. |
| `422.004.031` | `FactWithoutTopicError` | An Established fact set (`PUT /api/stories/:storyId/chats/:chatId/facts`) with a topic of no letters or digits (`.scratch/facts-panel/spec.md`). Nothing is written. |
| `422.004.032` | `TooManyFactsError` | A new Established fact set when the Chat already holds 40. A change to a listed fact is always taken. Nothing is written. |
| `404.004.028` | `DiaryEntryNotFoundError` | No Diary entry with that id in this Chat (`DELETE /api/stories/:storyId/chats/:chatId/diary/:entryId`): one already deleted, taken back with its Message, or another Chat's. Nothing changes. |
| `422.004.090` | `NotAMoveError` | A Move on (`POST /api/stories/:storyId/chats/:chatId/scene`) to the Scene the Chat is already on, to free play from free play, to a Scene that isn't the Story's, or in a Story with no Scenes (`.scratch/scene-chapters/spec.md`). Nothing changes. A Move on during a turn answers `409.004.004`; while the newest reply's background calls are still saving `409.004.007`; after one failed `409.004.008`. |
| `404.004.091` | `ChapterNotFoundError` | No Chapter with that id in this Chat (`PUT …/chapters/:chapterId`, `POST …/chapters/:chapterId/write`): taken back with its Scene advance, or another Chat's. Nothing changes. |
| `422.004.092` | `EmptyChapterError` | A Chapter summary saved with nothing but whitespace. Nothing changes. |
| `409.004.093` | `ChapterNotFailedError` | Try again (`POST …/chapters/:chapterId/write`) on a Chapter whose summary did not fail: written, being written, waiting, or with no Messages. No call. |
| `409.004.170` | `NothingToSuggestLoreFromError` | Lore suggestions asked for (`POST /api/stories/:storyId/chats/:chatId/lore-suggestions`) in a Chat with nothing after its Opening (`.scratch/lore-from-chat/spec.md`). No call. An unreadable answer is `502.001.005`; nothing is added either way. |
| `409.004.120` | `NothingToRecapError` | A "Previously on…" Recap asked for (`POST /api/stories/:storyId/chats/:chatId/recap`) in a Chat with nothing after its Opening (`.scratch/previously-on/spec.md`). No call. A failed write answers the gateway's own error (`502.001.001` and the like), and a Member at their cap `402.010.009`; nothing is stored either way. |
| `409.004.130` | `NothingToWriteError` | A Book write (`POST /api/stories/:storyId/chats/:chatId/book/write`) when every Book chapter that can be written is written and up to date (`.scratch/chat-novel/spec.md`). No call. At the Monthly cap it answers `402.010.009` first. |
| `422.004.131` | `BookChapterNotWritableError` | A Book write naming a chapter whose Chapter has no Messages, or was taken back. No call. |
| `404.004.132` | `BookChapterNotFoundError` | A Book chapter number with neither a Chapter nor a Book chapter in this Chat. |
| `409.004.133` | `BookChapterBusyError` | Editing or removing a Book chapter while it waits to be written or is being written. Nothing changes. |
| `409.004.134` | `EmptyBookError` | The Book's EPUB (`GET …/book/epub`) while no chapter is written. |
| `422.004.135` | `EmptyBookChapterError` | A Book chapter saved (`PUT …/book/chapters/:number`) with a blank title or text. Nothing changes. |
| `422.004.140` | `ItemWithoutNameError` | An Item set (`PUT /api/stories/:storyId/chats/:chatId/items`) with a name of no letters or digits (`.scratch/story-items/spec.md`). Nothing is written. |
| `422.004.141` | `ItemWithoutHolderError` | An Item set as held (no `end`) with no holder. Nothing is written. |
| `422.004.142` | `TooManyItemsError` | A new held Item, or a gone one set held again, when the Chat already holds 30. A change to a held one, or marking one gone, is always taken. Nothing is written. |
| `422.004.144` | `PersonWithoutNameError` | A person met (`PUT /api/stories/:storyId/chats/:chatId/people`) whose name has no letters or digits. Nothing is written. |
| `422.004.145` | `TooManyPeopleError` | A new person met when the Chat already lists 40. A change to a listed one is always taken. Nothing is written. |
| `422.004.146` | `NotAPersonMetError` | A person met set to a name a Character of the cast or the user already has. Nothing is written. |
| `422.004.147` | `LooseEndWithoutTextError` | A loose end set (`PUT /api/stories/:storyId/chats/:chatId/loose-ends`) whose text has no letters or digits (`.scratch/open-threads/spec.md`). Nothing is written. |
| `422.004.148` | `TooManyLooseEndsError` | A new open loose end when the Chat already keeps 30 open. Marking one kept or broken is always taken. Nothing is written. |
| `403.004.143` | `PlaceNotOpenError` | A Place's room in a Chat (`GET /api/stories/:storyId/chats/:chatId/rooms/:placeId`, `PUT …/rooms/:placeId/state`, Map step 2b) when the Place is not open to the Chat: it is not the Chat's Place now and the Chat has never been there. A missing Chat or Place is a 404 first. Nothing changes. |
| `422.004.149` | `NobodyCanStandThereError` | A spot in a painted Room (`PUT …/rooms/:placeId/state`) that is not on its ground: off it, on a thing, behind a painted house or cut off from the start. None of the request is saved. In a grid Room a spot off the grid stays a validation error (`400.000.000`), as is one between half tiles anywhere. |
| `409.004.160` | `WatchRunningError` | Watch started (`POST /api/stories/:storyId/chats/:chatId/watch`) while one already runs in the Chat (`.scratch/watch-mode/spec.md`). Nothing changes; Stop it first. Other refusals of a start are a Continue's: `409.004.013`, `422.004.002`, `409.004.004`, out of credit, the Monthly cap. |
| `409.004.161` | `WatchNeedsYouError` | Watch started while a Sudden event is under way: its Gauge moves by how the user plays, so the user must play it. Nothing changes. |
| `502.005.001` | `UnreadableDraftError` | The model's draft or rewrite could not be read (no JSON object, or no text). Nothing saved. Show with Retry. |
| `502.005.002` | `InvalidDraftError` | The draft does not fit a Story (0 or 9 Characters, a Style value outside its set, a required field empty, a bad StartingBond). Nothing saved. Show with Retry. |
| `422.005.003` | `EmptyIdeaError` | A draft was asked for with a blank idea. |
| `422.005.004` | `NotRewritableError` | A rewrite named a field that is not a text field of that part of the Story. |
| `502.005.005` | `UnreadableChangeSetError` | The assistant's answer could not be read (no JSON object). Nothing saved. Show with Retry. |
| `502.005.006` | `InvalidChangeSetError` (from the model) | The assistant's change set does not fit the Story (an unknown Character or Scene, a field that does not exist, a Style value outside its set, a bad StartingBond, a blank required field on a new Character or Scene). Nothing saved. Show with Retry. |
| `422.005.007` | `InvalidChangeSetError` (from the client) | A change set sent to `assistant/apply` does not fit the Story as it is now. Nothing saved. |
| `409.005.008` | `RemovalNeedsConfirmationError` | A change set sent to `assistant/apply` removes a Character or Scene without `confirmRemovals`. Nothing saved. |
| `422.005.009` | `EmptyInstructionError` | An assistant instruction with nothing but whitespace. |
| `404.006.001` | `PersonaNotFoundError` | No Persona with that id: read, updated or deleted, or worn through a Chat's identity swap. |
| `422.006.002` | `EmptyPersonaNameError` | A Persona created or renamed with nothing but whitespace as its Name. |
| `400.007.001` | `NoCardFileError` | A card import (or preview) with no file in its `card` field. |
| `415.007.002` | `UnsupportedCardError` | A card file whose bytes are neither a PNG nor JSON text (a WebP, a JPEG, a CHARX zip, a JSON array). Read from the bytes, never the file name. |
| `413.007.003` | `CardTooLargeError` | A card file over 15 MB, refused before it is read. |
| `422.007.004` | `UnreadableCardError` | The card's JSON is broken, is not an object, has a `spec` but no `data`, or has none of name, description and first message. Nothing is made. |
| `422.007.005` | `InvalidGreetingError` | An import asking for a greeting the card doesn't have (0 is the first message, 1..n the alternate greetings). Nothing is made. |
| `422.007.006` | `NoCardInPictureError` | A PNG with neither a `ccv3` nor a `chara` text chunk: an ordinary picture. Nothing is made. |
| `415.007.007` | `NotAPngError` | A Character card export whose uploaded picture is not a PNG (the web draws one; a JPEG or a broken PNG is refused). |
| `422.008.001` | `EmptySavedReplyError` | A Saved reply added or edited with nothing but whitespace. Over 1,000 characters is a validation error (`400.000.000`). |
| `422.008.002` | `TooManySavedRepliesError` | A 51st Saved reply in one scope (app-wide, or one Story). Nothing is added. |
| `404.008.003` | `SavedReplyNotFoundError` | A Saved reply id that isn't in that scope: an app-wide route given a Story's line, or a Story's route given another Story's or an app-wide one. |
| `422.008.004` | `TooManyReplaceRulesError` | A 51st Replace rule in one scope (app-wide, or one Story). Nothing is added. |
| `404.008.005` | `ReplaceRuleNotFoundError` | A Replace rule id that isn't in that scope. |
| `422.008.006` | `InvalidReplaceRuleError` | A Replace rule refused at save (create or update), nothing saved; the message is the plain reason the editor shows under Find: the engine's message for a regex that doesn't compile, "This would match between every letter", "This pattern is too slow" (over 250 ms on the probe texts, in a worker thread), or, with On my Messages on, "This rule would change your text again if run twice". A Find over 500 characters, or empty, is a validation error (`400.000.000`). |
| `400.009.001` | `NoAudioFileError` | A dictation (`POST /api/stories/:storyId/chats/:chatId/dictation`) with no file in its `audio` field. No call. |
| `415.009.002` | `UnsupportedAudioError` | A dictation whose bytes are not a WebM, MP4/M4A, Ogg or WAV recording (read from the first bytes, not the label). No call. |
| `413.009.003` | `AudioTooLargeError` | A dictation recording over 10 MB. No call. |
| `422.009.004` | `RecordingTooLongError` | A dictation whose `durationMs` is over 125,000 (the two-minute limit and five seconds' grace). No call. A `language` other than `th` or `en`, or a missing duration, is a validation error (`400.000.000`); the Venice pool known to be used up answers `402.001.004`. |
| `401.010.001` | `SignInRequiredError` | Sign-in is on (`LOGIN_PASSWORD` set) and the request has no valid session cookie: none, forged, expired, or signed for an older password. Every route but health and `/api/auth/*` answers it. The web app shows the sign-in screen. |
| `401.010.002` | `WrongPasswordError` | `POST /api/auth/login` with the wrong password. No cookie is set; it counts toward the lockout. |
| `429.010.003` | `TooManySignInTriesError` | Ten wrong passwords within 15 minutes: every sign-in, the right password too, is refused until 15 minutes after the tenth. The message says how many minutes are left. |
| `401.010.004` | `SupabaseTokenInvalidError` | `POST /api/auth/supabase` with an access token that doesn't verify: wrong signature or key, another project (issuer), another audience, not `authenticated`, anonymous, expired, or malformed (`.scratch/accounts/spec.md`). No cookie is set. |
| `403.010.005` | `NotOnPeopleListError` | A Supabase sign-in by an email that isn't on People, was removed, or is already bound to another Supabase user. The message tells them to ask the Owner. |
| `403.010.006` | `AccountDisabledError` | A Supabase sign-in by an Account the Owner paused. (A paused Account's existing cookie answers `401.010.001`.) |
| `403.010.007` | `OwnerOnlyError` | A Member at an Owner-only route: People, changing Settings, the backup status. |
| `409.010.008` | `EmailAlreadyListedError` | `POST /api/people` with an email already on People. |
| `402.010.009` | `MonthlyCapReachedError` | A paid call by a Member who has spent their Monthly cap this calendar month (UTC): a send, Snapshot, suggestion, Write for me, picture, reading aloud. A turn already sent still finishes its own background calls. The message names the cap and the day it starts again. A `ModelGatewayError`, so a turn shows it like out-of-credit. |
| `404.010.010` | `SupabaseNotSetUpError` | `POST /api/auth/supabase` on an API without `SUPABASE_URL`. |
| `422.010.011` | `CantChangeOwnerError` | Pausing or removing the Owner through People. |
| `404.010.012` | `PersonNotFoundError` | A People id that isn't listed (or was removed). |
| `429.010.013` | `TooManyCallsAtOnceError` | A Member starting a paid call while 4 of theirs still run. Try again when they finish. |
| `403.010.014` | `EmailNotProvenError` | A first Supabase sign-in by email + password claiming a listed email, while `SUPABASE_EMAILS_CONFIRMED` isn't set: with "Confirm email" off in Supabase, anyone could have made that Supabase user. Signing in with Google proves the email. |
| `404.011.001` | `AlertsOffError` | `PUT /api/push/subscription` while the server has no VAPID keys (.scratch/push-alerts/spec.md). The Settings card is hidden then, so it is only seen by a stale page. |
| `422.011.002` | `UnknownPushServiceError` | A push subscription whose endpoint is not https on a known push service (FCM, Mozilla, Apple, Windows). Nothing is stored. |
