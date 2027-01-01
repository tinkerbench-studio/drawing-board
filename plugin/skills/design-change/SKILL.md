---
name: design-change
description: How a design change is made in a project with a design canvas — any request to design, redesign, add to, move or reword something a person sees (a screen, panel, component, its layout or copy), whether it comes as a ticket, a canvas comment or a chat message. The design is worked out on a prototype page named after the ticket, moved onto the real board on the owner's go-ahead, and only then built in code and Storybook. Use whenever a design change is asked for, before touching components, stories, stylesheets or any canvas board for something new, and whenever a UX ticket asks for something new rather than reporting a bug.
---

# Changing a design

The canvas is where a design is decided. The code follows the board, never the other way round,
so a design change starts on the canvas and reaches the code last. `canvas-sync` has the mechanics
of publishing and refreshing; this skill is the order to work in. Read `.claude/drawing-board.md`
first for the project's canvases, pages and ticket key.

Do not write a script to edit a canvas's page index (`project/canvas.json`): the steps below name the
`drawing-board` command for each edit. A command works on a folder read from the canvas, writes only
there, and prints the files to publish and delete; you publish them with the Artifact tool. When it
refuses, it has written nothing: fix the cause it names. A project whose pinned `drawing-board` lacks
these commands edits the index by hand, in the same order.

## Before you publish: the free files

A canvas holds at most 512 files of its own, and a publish over that is refused with a 422. A design
adds about four files: dark, light and a 390 px view of each. Before you publish a prototype, and
again before you fold one in, check that the canvas you publish to has enough free files: run
`drawing-board status --from <folder>` on a fresh read for the current count (`drawing-board check`
gives the count at the last refresh). When it has too few, stop: set the ticket to need a person,
say how many files are free and how many the design needs, and do not publish. Never delete another
board to make room; a board is deleted only when its design is deprecated. The canvas stays the
source of truth after a design is built: a board that is built stays on the canvas, and later
changes to it start there.

## The flow

1. **Make a prototype page for the ticket**, named by its key (`NOK-123`, `TCK-45`). One page per
   ticket, so two tickets' prototypes never sit on the same page. When the project has a
   `prototypes` canvas, the page goes there; otherwise on the main canvas, as before. Prototype pages
   and the prototypes canvas are never snapshotted. A project with a `prototypes` canvas always has a page
   per ticket there: nothing reads that canvas into a snapshot. Only a project without one, whose
   snapshot cannot yet skip per-ticket pages, may name one shared page in `.claude/drawing-board.md`;
   follow that, prefix each copy with the ticket key so two tickets' copies stay apart, and pass the
   page to step 2's command as `--page <id>`.
2. **Copy, do not move.** Copy each board you will change onto it as a new file
   named `<Board>.<KEY>.dc.html` (for example `Settings.TCK-45.dc.html`), the whole screen so the
   change is seen in context. A copy is needed because a `<dc-import>` reaches only its own canvas,
   so a prototype cannot import a main board. A new screen is
   drawn there from the library's components and tokens. When a design system is installed on the
   canvas, mount its components (`<x-import component-from-global-scope="…">`) rather than copying
   their markup, so the board follows the system.
   A board you read only for reference goes through a helper agent, from the committed snapshot when it
   holds it, and never as a whole canvas page (`canvas-sync`, "Reading a board"). The canvas files you
   work from, and what to do before you publish them, are there too ("Canvas files you work from").
   **Command:** read the index (`project/canvas.json`) of the canvas the page goes on into a folder, and
   the index and the boards to copy of the main canvas into another, then run
   `drawing-board prototype --from <folder> --source <main folder> --ticket <KEY> --boards A.dc.html,B.dc.html`
   (leave out `--source` when the page goes on the main canvas itself). It copies the boards and adds
   them to the page. For a new screen, draw `<Board>.<KEY>.dc.html` into the folder first and pass
   `--size <width>x<height>`.
3. **Draw every variant the change needs**: dark and light where the project has both, and a
   phone view of each. Where there is a real choice, show each option beside the other and say
   what each costs.
4. **Mark sample data now.** Every value a board displays (a name, a figure, a date, a row's text)
   is marked `data-sample="group.name"` on a leaf element (a value shown twice gets a numbered key,
   `group.name2`), so the agreed board moves onto the main
   page without rework and the story can read the same values. Fixed wording is not marked.
5. **Look before you show.** Render the prototype and screenshot it. Measure the tallest state and
   set the board's height to it, so nothing is cut off. Prefix a prototype's own CSS classes so they
   cannot clash with the shared stylesheet. Fix what is broken.
6. **Show the owner** the canvas link, what changed and what is open. Do not build, and do not
   open a pull request that changes what a person sees, from a prototype. Before you ask for
   approval, in this order:
   - **Push the work so far** to the ticket's draft pull request (open it as a draft when the ticket
     has none), because a new cloud session starts from a fresh clone. With nothing to commit, there
     is nothing to push.
   - **Write the hand-over note** ("The hand-over note", below).
   - **Ask for a fresh session to build** in the approval request, where the project's ticket tool
     offers it. Where it does not, ask for approval as usual and carry on in this session.
7. **Apply feedback** until the owner agrees. When the design changes, bring the hand-over note up
   to date before you ask again, and push anything new first.
8. **On the go-ahead, fold in, in one step:** check the free files on the main canvas first (above).
   Move the agreed boards onto their flow's page (`flow-pages`), delete the prototype page, publish
   only the files you changed, and refresh the snapshot for those boards (`canvas-sync`). With a
   `prototypes` canvas, fold-in copies the agreed boards to the main canvas and removes the prototype
   page from the prototypes canvas in the same change. Remove only your own ticket's copies and the
   notes that pointed to them; another ticket's stay as they are. Map each new board to its story, or say it is not
   built yet. Record the folded boards and the canvas version on the ticket. A design-only ticket
   still refreshes the snapshot in its own pull request; it does not leave that to the build.
   **A fresh session starts from the hand-over note**, and still reads each board it will change from
   the canvas before publishing (`canvas-sync`, "Canvas files you work from"): the note holds no
   source, and a board may have changed since it was written.
   **Commands:** read the main canvas's index and the boards to be replaced into one folder, and the
   prototypes canvas's index and copies into another. Run
   `drawing-board fold-in --from <main folder> --source <prototypes folder> --ticket <KEY> --page <flow page> --boards A.dc.html,B.dc.html`,
   then `drawing-board clean-up --from <prototypes folder> --ticket <KEY>`. With no `prototypes` canvas,
   both run on the one folder, and `--source` is left out. Add `--page <id>` to `clean-up` when the
   project uses one shared prototype page, which it keeps.
9. **Then the code.** Build the agreed board as a component or page in Storybook from the library's
   components and tokens, then put the app behind it.

## The hand-over note

The session that drew the design carries all of it on every later call; a fresh one can build from
a short note. Write it before the approval request (step 6), as a comment on the ticket, and keep
that one note up to date (step 7). It lists:

- the canvas links
- the prototype page and its version (the canvas version you last published or read)
- each prototype board, the main board it becomes, the page it goes on and the story it maps to (or
  "not built yet")
- the decisions taken
- what is left to do

It holds **names and versions, never a board's source**. For example:

```text
Hand-over for TCK-45
Canvases: main <link>, prototypes <link>
Prototype page: TCK-45, version 128
- Settings.TCK-45.dc.html -> Settings.dc.html, page account, story Pages/Settings
- Invite.TCK-45.dc.html -> Invite.dc.html (new), page account, story not built yet
Decided: invite in an inline form, not a dialog
Left: fold in, refresh the snapshot, build both stories, put the app behind them
```

## Before you ask the design reviewer

The same few findings recur after the push. Check them yourself on the stories you built:

1. **Board beside story.** Run `drawing-board compare` (or the command `.claude/drawing-board.md` names). A difference you leave goes in the pull
   request with which side is right.
2. **Controls.** Every input, select, textarea and button is styled by the project's classes, not
   left as the browser's.
3. **Badges and chips** are the board's, from the shared stylesheet, not a new class.
4. **The phone.** Each changed story at phone width: nothing clipped, nothing scrolling sideways,
   targets 44 px or more, with the longest real value, not the short sample. `drawing-board render-check --boards <Board>.dc.html` measures
   clipped text, scrolling and targets, and contrast and labels too, on each board and its stories; read what it says is not checked.
5. **States.** Every state the change draws (empty, long, filtered, error) has a story.
6. **Screen readers.** A count or mark beside words is hidden from the text it sits in and given
   its meaning in a label, so it is not read as part of the words.

Say in the pull request which you ran and which you could not, and why.

## Rules

- **Ask before publishing a main board** unless the owner asked for that edit in this session.
  Your ticket's prototype page needs no asking.
- **A request for a design change is answered on the canvas first.** Its code waits for the
  go-ahead; say so on the ticket.
- **A bug is not a design change.** An app that differs from an agreed board is fixed in the code
  (`canvas-sync`, "When a board and its story disagree").
- **No invented data.** A value on a board is sample data, never presented as real.
