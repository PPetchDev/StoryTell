# Keep a half-written message

Type: task
Status: ready-for-agent
Needs: no model

## The idea

The text in the composer is kept on the phone for each Chat, so it is still there after the phone closes the app or the user switches Chats. Nothing kept this way ever sends itself (the MVP's rule against queued sends still holds).

Evidence it is missing: the box's text lives only in memory (apps/web/components/chat/chat-screen.tsx).

## Triage (2026-12-03)

ready-for-agent: Small and web-only: keep the composer text in the phone's storage per Chat (the composer already keeps a per-Chat key the same way), clear it when the Message is sent, and never send it by itself. Spec next.

Spec: [.scratch/keep-a-half-written-message/spec.md](../../keep-a-half-written-message/spec.md) (2026-12-03).
