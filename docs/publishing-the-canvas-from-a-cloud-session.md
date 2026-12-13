# Publishing the design canvas from a cloud session

The canvas is a private claude.ai Design artifact. A session edits it only through the **Artifact tool**
(`canvas-sync`, "Traps"); there is no other route, and no git or API fallback.

## What a session needs

| Need | How to see it |
| --- | --- |
| The **Artifact tool** in the session's tool list | `Artifact` with `action: "list"` answers (a refusal or a missing tool means no) |
| The canvas among the artifacts the person can edit | The listing shows it as `(mine, Design)`, or a read of it says "writer"; "reader" or "commenter" cannot publish |
| No permission rule refusing the publish | Shown only when a publish is tried; a refusal is the owner's to lift |
| `NODE_AUTH_TOKEN` with `read:packages`, for the snapshot commands after the publish | `.claude/drawing-board.md`, "Commands" |

No claude.ai connector is needed: the Artifact tool is built into the session. Connectors such as GitHub or Tick-it
do not publish a canvas, and `DesignSync` is for design-system projects, not this canvas. The session also needs
the repository's `.claude/drawing-board.md` to name the canvas URL.

## Why the session on tinkerbench-studio/tick-it#TCK-2226 could not

Not known, and the notes will not guess. The record shows two sessions of the same person on the same ticket:
one (`s_911b710120ea42c8a1b7`) said "A person with canvas access must publish the 12 Releases boards" and
stopped; the next (`s_94a463600b6d4b68a41f`) published them to the deploys canvas (version 1796856945-c8de).
So the canvas and the person's access to it were fine. What differed was that first session's tools or
permissions, and neither session said which (no missing tool, no refusal text), and Tick-it records no tool list
for a session. The same gap shows on tinkerbench-studio/nookivia#NOK-968, where sessions wrote "the private canvas,
which this session cannot reach" without a cause. The check in `canvas-sync` ("Before you start canvas work")
now makes a session name the cause.

## Defects found

- Sessions are not asked for the cause: raised as tinkerbench-studio/tick-it#TCK-2422 (Tick-it should record why a session cannot publish).
- `canvas-sync` had no check before building, only "if a permission rule refuses the publish, stop": fixed here.
