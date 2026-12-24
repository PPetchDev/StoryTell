# Keep the text of a Send the API never got

Type: bug
Status: ready-for-agent
From: Hana, QA of .scratch/living-stage/issues/08-light-watching.md (2026-12-24)

## What happens

With the API out of reach, Send shows "Storytell can't be reached right now."; after Try again the composer is empty and the text is lost. The same on 7bfd0a5, so not new.

`apps/web/components/chat/chat-screen.tsx`, in the `ApiUnreachableError` branch of a turn: `unsent?.()` puts the text back and `reportUnreachable()` takes the page away in the same step, before the Unsent text of the Chat is stored on the device.

## Done

The text is in the composer after Try again, and after a reload. An e2e test for both that fails today.
