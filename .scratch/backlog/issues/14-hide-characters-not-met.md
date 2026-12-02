# Hide Characters you haven't met

Type: task
Status: ready-for-agent
Needs: no model

## The idea

The Dashboard, Character profiles, Memory graph and Nudge row show only the Characters who have appeared in this Chat; the rest read "Not met yet", so a profile doesn't give away who is coming.

Evidence it is missing: the Dashboard gets the whole cast; profiles hide only Secrets and Arc directions.

## Triage (2026-12-03)

ready-for-agent: Assumption for the spec: a Character has been met once they have a line (@Name:) or are named in a reply of this Chat, or are in the opening Scene. The Dashboard, profiles, Memory graph and Nudge row show only met Characters. The spec should confirm with the user what counts as met. Spec next.

Spec: [.scratch/hide-characters-not-met/spec.md](../../hide-characters-not-met/spec.md) (2026-12-03).
