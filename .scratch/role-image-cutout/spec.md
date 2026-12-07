# Spec: Role image cut-out

Status: done — committed 2c331ec (2026-12-02); live runs 9a8dfd3 (checked 2026-12-07).
Builds on: [Role image](../role-image/spec.md), [Stage pictures](../stage-pictures/spec.md), [Your faces](../your-faces/spec.md).

## Problem

In the Visual novel view a Character's neutral line stands on the Backdrop as its Reference image's
cut-out. The user's own line, written as the Role with no face (or a face the Role has no
Expression for), shows nothing: the Role's picture has no cut-out, and its whole picture with its
background would stand as a box over the scene.

## Solution

The Role's picture gets a cut-out, as a Reference image has one. It is made in the app by the same
makers as an Expression's (the app's own, free; Venice's, paid; the soft cut-out, free), or
uploaded. On the stage, a user line written as the Role without that face's Expression stands as
the Role's cut-out, the way a Character's neutral line does. A new or cleared picture drops it.

## User stories

1. As a player, I want my character to stand in the scene for my lines with no face, so the stage
   isn't empty while I speak.
2. As an author, I want to make the cut-out with one tap, free, and see it on a checkerboard.
3. As an author, I want to upload a cut-out I made elsewhere.
4. As an author, I want a new picture not to keep the old picture's cut-out.

## Implementation decisions

- **Storage:** a `role_cutout` table (`role_id` primary key, `image_path`, `cut_from`), migration
  `RoleCutout1764590000000`. A table of its own, as `reference_cutout` is, so a Role autosave never
  writes it. The Role answers `imageCutoutPath` only while `cut_from` is its `imagePath`.
- **Files:** `role-images/story-<id>/picture-cutout-<token>.<png|webp>`, a fresh name each time.
  Replacing or clearing the picture deletes the row and the file; deleting the Story deletes the
  file; Duplicate copies a current cut-out, cut from the copy's picture.
- **Routes:**
  - `PUT /api/stories/:storyId/role/image/cutout`, multipart `image`, the Role image's 15 MB limit:
    a see-through PNG or WebP, else 415.002.014. Free, no model call.
  - `POST /api/stories/:storyId/role/image/cutout?with=own|soft|venice`: one `image_cutout` call
    through `YourFaceManagerService`, as an Expression's Cut out. Left out, the app's own where set
    up. Venice with its pool used up is 402.001.004, refused before the call. A soft cut-out that
    enlarges first answers at once and lands later. A cut-out finishing after the picture changed is
    not kept.
  - Both refuse a Role without a picture with 409.003.165. Both answer the Story.
- **Chat:** `roleImageCutoutPath` beside `roleImagePath`.
- **Web:** the Role tab's Picture card shows the cut-out on a checkerboard, with Cut out (free or
  Venice), Venice cut-out, Soft cut-out and Upload cut-out, as an Expression row has. The novel view
  draws a Role line without its face's Expression as a `StageFigure` of the cut-out
  (`data-role-cutout`); a Persona's line is unchanged.

## Testing

- API: `apps/api/test/role-image-cutout.spec.ts`: upload (refusals, replace), make with the fake
  gateway (default maker and `?with=soft`), dropped by a new and by a cleared picture, Duplicate and
  Story deletion, and the Chat's `roleImageCutoutPath`.
- Web: `apps/web/e2e/role-image.spec.ts` makes the cut-out on the Role tab at 360 px.
