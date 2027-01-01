# drawing-board

The design workflows for any project that keeps its designs on a design canvas (a claude.ai Design
artifact) and builds them in Storybook: a Claude Code plugin with the process, and an npm package,
`@tinkerbench-studio/drawing-board`, with the snapshot commands the process relies on. Each project
keeps what is particular to it in one short file and one config file.

[Documentation and examples](https://tinkerbench-studio.github.io/drawing-board/).

| Skill | What it covers |
| --- | --- |
| `design-change` | A design is worked out on a prototype page named after the ticket, folded into the canvas on the owner's go-ahead, and only then built |
| `canvas-sync` | Who owns what, publishing and refreshing in the same change, refreshing only the boards you changed, reading a board, snapshot conflicts, a board and its story that disagree |
| `flow-pages` | One canvas page per user flow, and where a new board goes |
| `ux-picture` | The board-beside-story picture a UX bug or fix carries, and getting it onto the ticket |
| `design-audit` | The audit of the canvas against Storybook: one issue per page with a picture, for the real differences nobody has raised, and no code changed |

`canvas-sync` and `design-change` also watch the canvas's 512-file limit, and `flow-pages` keeps the
pages in `pages.json`.

## Using it in a project

1. The plugin is listed in the studio marketplace,
   [tinkerbench-studio/marketplace](https://github.com/tinkerbench-studio/marketplace), as
   `drawing-board@tinkerbench-studio`. Add that marketplace and turn the plugin on in the project's
   `.claude/settings.json`:

   ```json
   {
     "extraKnownMarketplaces": {
       "tinkerbench-studio": { "source": { "source": "github", "repo": "tinkerbench-studio/marketplace" } }
     },
     "enabledPlugins": { "drawing-board@tinkerbench-studio": true }
   }
   ```

2. For cloud sessions, install it in the environment's setup script as well:

   ```bash
   claude plugin marketplace add tinkerbench-studio/marketplace
   claude plugin install drawing-board@tinkerbench-studio
   ```

   The cloud environment's GitHub access must cover the marketplace repository and this one.

3. Copy [`plugin/templates/drawing-board.md`](plugin/templates/drawing-board.md) to
   `.claude/drawing-board.md` in the project and fill it in: the canvases and their links, the
   snapshot folder, the commands for each step and the ticket key for prototype pages. The flow
   pages go in the snapshot's `pages.json`.

4. Install the snapshot commands, the package below ("Setting it up in a project"). The skills and
   the template call `drawing-board snapshot`, `check`, `index`, `status` and `find`; without the package, map each
   of those steps to the project's own command in `.claude/drawing-board.md`, or say it has none.

5. Slim the project's own canvas skills down to what the template does not cover, and point them
   at these.

## The commands: `@tinkerbench-studio/drawing-board`

This repository is also an npm package, published to GitHub Packages, with every command the skills
rely on. The canvas is private, so CI reads a committed snapshot of it, kept as one set of files per
board so two pull requests conflict only when they change the same board.

**Convention over configuration.** Every command works in a project laid out the conventional way,
with no settings at all. A project that differs says only how, in a `drawing-board.config.json` file (below).

| Command | What it does |
| --- | --- |
| `drawing-board snapshot --from <folder> --version <version> [--boards A.dc.html,B.dc.html [--tokens]]` | Writes the snapshot from a folder read from the canvas (`project/canvas.json`, the tokens, each mapped board, `artifact-type/dc-runtime.js`), and its record, `artifact.json` (below). With `--boards`, rewrites only those boards and leaves every other board's files byte for byte; it then names the boards on the canvas that have no meta file and were not named, which a full refresh adds. Refuses, writing nothing, a board it cannot find |
| `drawing-board check` | Every board is mapped; every story it names exists; every mapped board's copy was read by a refresh (its hash matches, whatever the line endings); the story index, samples and components match the copies; the tokens board shows every token; `artifact.json` is the record of this canvas; every board is on a page `pages.json` lists, with its prefix; no board name is in two snapshots; the optional checks the project turned on (`checks`, below). Then the project's own checks (`checks()`, below). Exits 1 with each problem named. Then the canvas files and the warnings (below), which never change the exit code unless you pass `--strict`: then any warning fails the check too (exit 1, after the warnings are printed), for a CI that wants none. With several canvases it checks each one that has a snapshot, its id before each line |
| `drawing-board index` | Rewrites `story-index.json` from the map files, no canvas needed |
| `drawing-board report` | Boards with no story, and stories no board points at |
| `drawing-board lint --from <folder> [--boards A.dc.html,B.dc.html] [--strict]` | What code can find on the boards of a folder saved from the canvas, before a publish: boards mapped `none` too. Exits 1 naming each failing board and rule ("Linting boards", below). Writes nothing |
| `drawing-board status --from <folder>` | A folder read from the canvas against the snapshot, before a refresh: boards on the canvas with no meta file, meta files of boards no longer there, boards on another page, copies changed on the canvas, the files the canvas holds (counted as below), the design systems installed against the record and the `designSystems` setting, and each `data-sample` key a copy in the folder uses more than once (what `sampleKeyProblems` finds, whatever `checks.repeatedSampleKeys` says). Writes nothing; exits 0. Refuses a folder with no `project/canvas.json` |
| `drawing-board prototype --from <folder> --ticket <KEY> --boards A.dc.html,B.dc.html [--source <folder>]` | Adds the ticket's page and a `<Board>.<KEY>.dc.html` per board to a canvas's page index on disk ("Editing the page index", below) |
| `drawing-board fold-in --from <folder> --ticket <KEY> --page <id> --boards A.dc.html,B.dc.html [--source <folder>]` | Puts the agreed boards on their flow's page in the main canvas's page index on disk (below) |
| `drawing-board clean-up --from <folder> --ticket <KEY> [--page <id>]` | Removes the ticket's page, copies and notes from a canvas's page index on disk, and nobody else's (below) |
| `drawing-board find <words…>` | The boards whose name (its CamelCase words too), title, page, page flow and keywords (`pages.json`), story, tags, reason for no story, components or sample keys hold any of the words, whatever the case. Most words matched first, then by canvas and file: the canvas, page, board and story. Searches every snapshot |

`snapshot`, `check`, `index`, `report`, `status` and `find` take `--canvas <id>` to work on one canvas
of several (below). Without it, `check` and `find` read every canvas that has a snapshot, and the others
the main canvas.

### Linting boards: `lint`

`drawing-board lint --from <folder>` reads a folder saved from the canvas (`project/canvas.json`, the boards, the
tokens file and any stylesheet a board links) and checks every `project/<Board>.dc.html` it holds, or the ones
`--boards` names. It needs no snapshot copy, so a board with no story is checked too. Run it before you publish.

It exits 1 with a line for each problem, `- <Board>.dc.html: <rule>: <what>`, and writes nothing:

| Rule | Reports |
| --- | --- |
| `unlabelled-field` | An `<input>`, `<select>` or `<textarea>` with no label: no `<label>` around it or `for` its id, and no `aria-label`, `aria-labelledby` or `title`. An image's `alt` or an icon's `<title>` in a label counts. A placeholder is not a label. Hidden and button inputs are left alone |
| `clickable-div` | A `<div>` with an `onclick`, or with the role `button` or `link` |
| `email` | An email address, in the text, an attribute or the board's data, that is not on an example domain (`example.com`, `.net`, `.org`, `.example`, `.test`, `.invalid`, `.localhost`) or one `lint.emailDomains` lists |
| `raw-value` | A colour, or a size in `px`, `rem`, `em` or `pt`, written out in the board's `<style>` rules, `style` attributes or SVG paint, that is not the value of a token and is not already in the board's committed copy. Zero, percentages and viewport units are not reported, and linked stylesheets are not read for this rule |
| `size`, `masked`, `content` | The board's own rules, from `lint.boards` (below) |

**Tokens** are the `tokens` file in the folder, else the main snapshot's `tokens.json`; with neither, the command is refused.

**A board with no committed copy** (mapped `none`, new, or not yet refreshed) has nothing to tell a new raw value
from an old one, so its raw values never fail: they are listed in a `warning: ` line. `--strict` makes any warning
fail, as it does for `check`. Every other rule applies to such a board as to any other. A board with rules that the
index lists but the folder does not hold is warned about too, when no `--boards` is given.

**The command is refused**, checking nothing, for a folder that is missing, cannot be read or has no
`project/canvas.json`; a folder with no board; a `--boards` name the folder does not hold; an unknown rule or setting
in `lint`; and a `lint.boards` name that neither the canvas index, the folder nor any snapshot knows.

The per-board rules, and the two other settings, go in `drawing-board.config.json` (or `.drawing-board`):

```json
{
  "lint": {
    "maskAttribute": "data-personal",
    "emailDomains": ["acme.com"],
    "boards": {
      "BugReport.dc.html": {
        "size": { "w": 1280, "h": 820 },
        "masked": ["[data-sample=\"account.name\"]", "[data-sample=\"trip.ref\"]"],
        "content": ["personal details hidden", { "selector": ".sent dd", "matches": "^01[0-9a-z]{20,}$" }]
      }
    }
  }
}
```

- `size` is the frame's `w` and `h` in `canvas.json`.
- `masked` lists elements that must be hidden. Each selector must name at least one element, every element it names
  must carry the mask attribute or be inside one that does, and a style rule for that attribute alone
  (`[data-mask]{…}`, in the board or a stylesheet it links from the folder) must set `color: transparent` and a
  background. A rule inside a media query or another at-rule does not count, and an element inside a mask whose
  `style` attribute sets a `color` of its own is reported. It does not follow the rest of the cascade (a class that
  recolours), and does not look for the same words written elsewhere on the board.
- `content` lists what must be on the board: a text that is drawn, or `{ "selector", "matches"? }`, an element that
  must be there and, with `matches`, one of them must have text matching that regular expression.
- A selector is tags, `.classes`, `#ids`, `[attributes]` and `[attribute="value"]` (a value with no space), with
  spaces for "inside".
- `maskAttribute` is `data-mask` unless set. `emailDomains` adds domains, and their subdomains, an address may be on.

A ticket's prototype, `<Board>.<KEY>.dc.html`, is held to `<Board>.dc.html`'s rules (unless it has its own) and
compared with its committed copy.

### Editing the page index: `prototype`, `fold-in` and `clean-up`

The three steps of a design change that edit a canvas's page index, `project/canvas.json` (the
`design-change` skill). Each works on a folder read from the canvas (its `project/canvas.json`, and the
board files named below) and writes only to that folder. **None publishes or deletes anything on a
canvas**: each prints the files to publish and to delete, a line each (`publish project/…`,
`delete project/…`), never their contents, and you publish them with the Artifact tool.

- **`prototype`** adds the ticket's page (its id the ticket key; `--name` for its title) and, for each
  board, `<Board>.<KEY>.dc.html`. A copy already in the folder, or already listed in the index, is kept as it is. A new one that is not in the folder is copied from
  `--source`, a read of the canvas that holds the board (the folder itself when left out), and takes that
  board's size. A new screen has no such board: draw `<Board>.<KEY>.dc.html` into the folder and pass
  `--size <width>x<height>`. `--page <id>` uses one shared page in place of a page per ticket, for a project with no `prototypes` canvas.
- **`fold-in`** is run on the main canvas's folder. Each board named takes the text and size of the
  ticket's copy in `--source` (the read of the prototypes canvas; the folder itself when left out), under
  its own name, on `--page`. A board already there keeps its place unless it would then cover another; one
  new to the canvas goes under what the page holds. `--name` adds a page the index lacks. It refuses a
  prototype page, and a copy that imports another copy by its `.<KEY>` name. `--canvas <id>` folds into
  a canvas other than main.
- **`clean-up`** removes the ticket's page, every board on it, its `.<KEY>.dc.html` copies and the notes on
  that page. With `--page <id>`, the shared page, which stays, it also removes the notes there that name the
  ticket or one of its copies and no other ticket. Every other entry of the index keeps its bytes. After a
  fold-in on the same canvas, run it on the same folder.

Each checks its result first and, when it refuses, names the cause, writes nothing and exits 1: a board
file that is missing (or, for `clean-up`, a board that stays and imports one being removed), a name clash
(a board already on another page or, for `fold-in`, another canvas's; names that differ only in case; a
page title already used; another ticket's copy on this ticket's page), or more than `limits.files` files
(512). The files are counted as `status` counts them, from the index and the folder, so a folder that holds
only part of the canvas gives a lower bound. In the same way, `clean-up` looks for an import of a removed
board only in the board files the folder holds: one it was not given is not checked.

A flag a command does not take is refused, the `--flag=value` form too.

The browser commands need `playwright-core` (an optional peer dependency: `npm install --save-dev
playwright-core`) and a Chromium, found as "Which Chromium" (below) says. `drawing-board browser`
prints the one they would start and why:

| Command | What it does |
| --- | --- |
| `drawing-board annotate [--board <Board>.dc.html] [--storybook <dir>] [--story-id <id>] [--width N] [--theme light\|dark]` | The picture a UX change carries: the board's committed copy beside its story from the built Storybook, at one width, each under a banner naming where it came from (DESIGN CANVAS: the board, canvas link and copy version; STORYBOOK: the story, its state, its id, the commit, and whether a built Storybook or the `storyPage()` hook drew it), every difference boxed on both sides with the same number in its own colour, and a table. Writes `<out>/shots/<Board>-side-by-side.png` and `.md`. With no `--board`, every board a story shows. With no `--theme`, each board is drawn once for each of the `themes` setting, as `<Board>-side-by-side-<theme>.png` (and `.md`); with `--theme`, or with no `themes` set, once, as `<Board>-side-by-side.png`. **A change of output name:** a project that sets `themes` and ran `annotate` with no `--theme` now gets the `-<theme>` names and no `<Board>-side-by-side.png`; pass `--theme <theme>` to keep the single, unsuffixed picture. `board-shot` is its earlier name and still works. In code: `boardShots` from `'@tinkerbench-studio/drawing-board/pictures'` (see "The functions behind the commands" below). The story is the one in the built Storybook unless the project's `storyPage()` hook (below) draws it. A page the `storyPage()` hook draws does not change with the theme, so the looped pictures of it are alike and its banner names no theme. The differences come from `<differences>/<Board>.json` (the `differences` setting; `<snapshot>/differences/` unless set) when there is one, else from the comparison below (only what is visible; the table says so), unless the `requireDifferences` setting is on: a board with no file is then refused, naming the file to write, and gets no picture |
| `drawing-board layout [--board <Board>.dc.html] [--storybook <dir>] [--story-id <id>] [--width N] [--tolerance N] [--attr <attribute>] [--origin <selector>]` | Where the named landmarks sit on each board and on its story, measured from the top left of the screen at one width and in one font. A landmark is an element marked `data-landmark="name"` on the board and on the component the story draws (`--attr` names another attribute; `--origin` a selector to measure from, when the screen sits at an offset). Two boxes within `--tolerance` pixels (2 by default) are the same; each is reported as same, moved, resized, or on one side only. Writes `<out>/layout/layout.md`, and for every screen outside tolerance or with nothing marked a picture of each side (`<Board>-board.png`, `<Board>-story.png`). Advisory: it never sets an exit code. A board whose story cannot be drawn is listed as not measured |
| `drawing-board render-check --boards A.dc.html,B.dc.html [--storybook <dir>] [--width N] [--theme light\|dark] [--boards-dir <dir>]` | What can be measured on the named boards and their stories: sideways scroll, clipped text, targets under 44 px, low contrast and unlabelled controls ("What `render-check` measures", below). Exits 1 when it finds something or could not check something |
| `drawing-board compare [--storybook <dir>]` | Each board a story shows beside that story from the built Storybook, compared by wording: the headings, buttons, links, labels and list items only on one side, leaving values out (`decided` in a map entry keeps an agreed difference apart). An element's text is its parts joined with a space, but none where a `/` meets the join, so an `owner/name` split across elements reads as one name. With the `compare` setting's options on, it also says whether the shared texts come in the same order and which state of the story is closest (below). The story's markup comes from the project's `storyMarkup()` hook (below) when it returns some, else from the built Storybook, which is then read only if a story needs it. Writes `<out>/compare.md` |
| `drawing-board page-shots [--only page,page] [--theme <theme>] [--mark <selector>] [--out <dir>]` | The pages the project's `pages()` hook returns, each in every theme (set as `data-theme` on `<html>`) and a 390 px phone in the first; with no themes, as it is and its phone. Writes `<out>/pages/<page>-<variant>.png` |
| `drawing-board required-pictures [--base <ref>]` | The stories and pages a diff touches and the pictures each needs, as JSON on stdout: `{ "touched": [{ "kind": "story"\|"page", "id", "file" }], "required": [{ "for": "<id>", "name": "<base>-<variant>", "unchanged"?: true }] }`. A picture marked `unchanged` renders the same and needs no upload ("Marking views unchanged", below). The changed paths come from stdin, one per line, or from `git diff --name-only <ref>...HEAD` with `--base`. A story (found by the `stories` globs; its id is its title in lower case with dashes, `UI/Card` is `ui-card`) is touched when its file, or a file it imports directly or through other imports, is in the diff, and every story is touched by a change to `.storybook/preview.*`. A page is touched the same way through the entry files the `pageSources()` hook returns (below); **with no `pageSources()` hook no page is ever touched**. Relative imports only; a folder with the same name as a file never stands in for the file. The names are `story-<id>-<variant>` and `<page>-<variant>`, the variants each of `themes` and `phone`, or `default` and `phone` when `themes` is empty. Any failure (an unreadable file, a hook that throws, a bad `--base`) exits 1 with the reason on stderr and nothing on stdout. A repository points its Tick-it `design.requiredPictures` at it (tinkerbench-studio/tick-it#TCK-1690) |
| `drawing-board browser` | The Chromium the commands below would start and where it was found: the variable, the `chromium` setting, playwright-core's own or a known place ("Which Chromium", below). Fails, listing every path it looked in, when there is none |
| `drawing-board story-shot <storybook-static-dir> <story-id> <out.png> [--width N] [--theme light\|dark]` | One story from a built Storybook, on its own page. With neither flag it writes `<out>-dark.png`, `<out>-light.png` and `<out>-phone.png` (dark, 390 px); the theme is passed as Storybook's `theme` global. `--list` prints the story ids |
| `drawing-board compare-pictures <before-dir> <after-dir> <out-dir> [--from-x N] [--left BEFORE] [--right AFTER]` | Each picture in both folders, paired by name, before beside after under banners, with what changed outlined in red. The rows are lined up first, so a change that pushes a page down outlines only the change. A pair that is identical, pixel for pixel, gets no image (one an earlier run left in `<out-dir>` is removed) and no line: the last line printed counts them. A changed pair also gets a crop, `<out-dir>/crops/<name>-crop.png` ("The crop of the changes", below); an identical one has none. The changed pairs are listed by what changed in `<out-dir>/groups.txt` ("Groups of the same change", below). It also keeps which pairs are identical, for `required-pictures` ("Marking views unchanged", below) |

### What `render-check` measures

Each named board's committed copy, and each of its stories, is drawn at a desktop width (1280 px, or `--width`) and at
390 px. Its stories are every story with the title the board's map entry names, in each of the `themes` setting (or the
one `--theme` asks for), or the page the `storyPage()` hook draws. A `page` the map entry names that the build does not
have is listed as not checked, and the title's other stories are still drawn. A line is printed for each finding, naming the board
or `story <id>`, the width and the element, and a total:

```
Ticket.dc.html at 390px: sideways scroll: the page is 900px wide; widest: div.wide "w"
story pages-ticket--default at 1280px: target under 44px: button "Go" is 20×20
story pages-ticket--default at 1280px: low contrast: p.faint "Faint words" is 1.6:1, needs 4.5:1
story pages-ticket--default at 1280px: unlabelled control: input#q (Form elements must have labels)
story pages-ticket--default at 1280px: text cut off: div.name "Alexandra Montgomery"
Checked 4 of 4 renders: 5 findings.
```

- **Sideways scroll**: the page is wider than the window. The element named is the one reaching furthest right. A board
  drawn for a wide screen will scroll at 390 px. A page whose `html` or `body` hides or clips horizontal overflow
  does not scroll; the text it cuts off is reported as clipped text.
- **Clipped text**: text that runs past an element whose `overflow` is `hidden` or `clip`, open shadow roots included.
  The element named is the one that cuts it off (`html` or `body` for text past the window, to the side or below, that
  their `overflow` keeps from being scrolled to). Left out: text
  shortened with `text-overflow: ellipsis` or a line clamp, text in a box 1 px or smaller (text for screen readers),
  an element or page none of whose text shows (`text-indent: -9999px`, a skip link), and what a box that scrolls can
  bring into view. A slide or drawer parked outside a clipping box inside the page is reported when the box shows other
  text, and so is one parked below a page that cannot scroll; one wholly off a side or the top of the page, or hidden
  with `visibility: hidden`, is not.
- **Targets**: links, buttons, form controls, `summary`, `[onclick]` and the matching ARIA roles that are under 44 px
  wide or high, open shadow roots included. A control's `<label>` counts as part of it. Disabled controls, links inside a line of text and things
  1 px or smaller (text for screen readers) are left out.
- **Contrast and labels** are [axe-core](https://github.com/dequelabs/axe-core)'s rules, at the version this package
  pins. What axe-core cannot decide (text over an image, say) is listed as `not measured` and does not fail the command.
- **Not checked**: a board or story that cannot be drawn is listed as `not checked` with the reason, never as a pass:
  no copy in the snapshot, no map entry, no story of that title in the build, a script error, a script or stylesheet of
  its own that is not served, a Storybook error, or nothing drawn within 15 s. A board mapped `none` has no story, which
  a note says.

It refuses, checking nothing, a board name the snapshot does not have, and a Storybook build that is needed and not
there (`--storybook` or the `storybook` setting; no build is needed when the `storyPage()` hook draws every story).
In code: `renderCheck` from `'@tinkerbench-studio/drawing-board/pictures'`.

### Which Chromium

playwright-core starts only the browser build its own version was made with, so a project that pins
a different playwright-core than the machine's installed browsers could not take a picture. A Claude
Code cloud session, for one, ships Playwright's browsers for its own version in `/opt/pw-browsers`.
So the browser commands look for a Chromium in this order and start the first they find:

1. **`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`**, when set: that file. A path with no file there is
   refused, naming the variable, rather than quietly starting another browser.
2. **The project's `chromium` setting** in `drawing-board.config.json`: the first of its paths that
   exists (a relative path is from the project folder). Paths that do not exist on this machine are
   skipped, so one list can name a browser for each machine the project runs on.
3. **playwright-core's own browser**, when it is installed (`npx playwright-core install chromium`).
4. **The known places**, the first that exists:

   | Path | What it is |
   | --- | --- |
   | `/opt/pw-browsers/chromium` | A Claude Code cloud session's Chromium |
   | `/usr/bin/chromium`, `/usr/bin/chromium-browser` | A Linux package's Chromium |
   | `/usr/bin/google-chrome`, `/usr/bin/google-chrome-stable` | Google Chrome on Linux (and GitHub's Ubuntu runners) |
   | `/Applications/Chromium.app/Contents/MacOS/Chromium` | Chromium on macOS |
   | `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` | Google Chrome on macOS |
   | `<folder>/chromium-<build>/chrome-linux64/chrome` (and `chrome-linux`, `chrome-mac`, `chrome-mac-arm64`) | Any Playwright browser build, the newest first, in `PLAYWRIGHT_BROWSERS_PATH`, `~/.cache/ms-playwright` and `~/Library/Caches/ms-playwright` |

With none found, the command fails and lists every path it looked in.

**Overriding it.** For one machine or one run, set the variable:
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chrome npx drawing-board story-shot …`. For a project,
name its browsers in `drawing-board.config.json`; they are tried before playwright-core's own and the
known places:

```json
{ "chromium": ["tools/chromium/chrome", "/opt/company/chrome"] }
```

`"chromium"` takes one path or a list. In code, `launch({ chromium, root })` from
`'@tinkerbench-studio/drawing-board/pictures'` takes the same list, and `launchOptions(config)` gives
a loaded config's.

**A Storybook built under a path.** A Storybook built to be served inside a site (Vite's
`base: '/storybook/'`) asks for its scripts under that path. The commands read it from the built
`iframe.html` and serve the build there as well as at the root, so such a build needs no rebuild.

A fix's before and after: run `page-shots` (or `story-shot`) in a worktree of the merge base and on
the branch, then `compare-pictures` the two folders.

### The crop of the changes

A before/after image is 2,250 px wide at the page's full height, so a model that reads it sees it shrunk, small text
and all. For a model, or a quick check, `compare-pictures` also writes `<out-dir>/crops/<name>-crop.png` for each
changed pair: every run of changed rows with 40 px around it, before beside after at the pictures' own size, with no
outlines; runs close together are one part, and a magenta strip separates the parts. It is in a folder of its own, so
uploading `<out-dir>/*.png` leaves it out. The full image is the one for people and uploads.

`--from-x` is left out of what counts as a change here too, though the context around one can show those columns. When
the pixels differ only there, no crop is written and the command says to open the full image. A run of the command
removes the earlier crop of each pair it compares, so an identical pair is left with none.

### Groups of the same change

A change to a shared component shows the same block on many pages. `compare-pictures` writes `<out-dir>/groups.txt`,
which puts the changed pairs that changed the same way into one group, names its members and one crop to open:

```
3 changed pictures in 2 groups.

Group 1 (2 pictures): open crops/home-desktop-crop.png
  home-desktop
  trips-desktop

Group 2 (1 picture): open crops/home-phone-crop.png
  home-phone
```

Every changed pair of the run is in exactly one group; with none changed the file is not written (one an earlier run
left is removed). A pair with no crop is a group of its own, and names its full image.

**What a group shows.** Its members have the same pixels before and after inside each changed region (a box round
what differs, in each run of changed rows, in order from the top), wherever the regions sit on the page, and the same
picture widths and right-hand edge colour (the page's background), so different widths, and themes with different backgrounds, are not mixed.

**What it does not show.** That the members look the same anywhere else: their surroundings, where the change is, and
the space between two regions can differ, so a change that fits one page can overlap or crowd something on another. It
does not show that the same component or code made the change, nor that the change is right. Themes with the same
background are grouped when their changed pixels match. The reverse does not hold either: two
groups can show one change, when something else shares its rows or added rows line up differently.

### Marking views unchanged

A change to a shared file, a stylesheet say, can touch hundreds of stories and pages and alter only a few.
`required-pictures` renders nothing itself (it has to answer in seconds): it marks a picture `"unchanged": true` when
`compare-pictures` has found its before and after identical on this machine.

1. In a worktree of the merge base, make each picture under the name `required-pictures` prints:
   `story-shot <built-storybook> <story-id> before/story-<id>` for a story, `page-shots` for the pages. With no
   `themes` the names end `-default` and `-phone`, which those do not write on their own: for a story, name each file
   (`story-shot <built-storybook> <story-id> before/story-<id>-default.png --width 1100`, and
   `… before/story-<id>-phone.png --width 390`); for pages, rename each `-desktop.png` to `-default.png`.
2. On the branch, with your last edit made, build again and make the same pictures into `after/`.
3. From the project folder on the branch: `drawing-board compare-pictures before after out`. Compare only the base
   against the branch from there: what it keeps is not tied to a base, so two sets of branch pictures would mark views
   that differ from the base. `out` then holds an image for each pair that differs, and none for an identical one.
4. `drawing-board required-pictures --base origin/main` now marks the identical ones. Make uploads only for the rest.

`<id>` is the one in `required` (`ui-card`); the `<story-id>` you shoot is one of that title's stories
(`story-shot <dir> --list`). `page-shots` writes into `<out>/pages/`, which is the folder to compare for pages.

A picture is marked only when all of these hold:

- Every pixel of the pair is the same, whatever `--from-x` leaves out of the outlines.
- The after picture is newer than every file the view is drawn from (`compare-pictures` warns about one that is not).
  It cannot tell that the Storybook or the build you shot was older than your last edit, so build after it.
- Those files are still as they were when compared. They are: a story's file, or a page's `pageSources()` entries and
  the hooks module; what those import by relative path; for a story also every file of the project's `.storybook`
  folders and what those import; and the project folder's `package.json` and lockfile. Nothing else is followed, so
  after editing it, shoot and compare again: a file reached only through a package, a path alias, a CSS `url()` or
  `@import` with no `./`, or `import.meta.glob`; build config (`vite.config.*`, `tsconfig.json`, PostCSS); static
  files a build copies (`public/`); and a lockfile above the project folder.

What is kept is under `node_modules/.cache/drawing-board/compared/`, one small file per picture: delete the folder to
forget it all. A fresh install or clone has none, so nothing is marked there.

A board's differences file, `<snapshot>/differences/<Board>.json`, is optional unless the `requireDifferences`
setting is `true`. Without it `annotate` numbers what the wording comparison finds; with the setting on it refuses
the board, naming the file, and writes no picture for it. The file is `{ "fixture"?,
"differences": [{ "title", "detail", "board": "<selector>" | null, "story": "<selector>" | null }],
"notDifferences"?, "aligned"?, "notAligned"? }`, eight differences at most (one per colour). A
selector that matches nothing fails, so a list that drifts from the screen is noticed.

Each board has, under `<snapshot>/boards/`:

- `<Board>.meta.json`, written by a refresh: title, page, size and, for a board a story shows, its
  copy's hash and version, `data-sample` values and `data-component` markup. The version moves only
  when the copy does.
- `<Board>.map.json`, kept by hand: `{"story": "Pages/Account"}` (optionally `"status"`, `"page"` for
  its full-page story's export, `"decided"`, and `"tags"`, a list of words `find` uses), or
  `{"none": "why"}`. **A board that is built must be mapped to its story, not `none`:** the snapshot
  copies a board's markup only when a story shows it, so a `none` board has nothing to compare with.
  `check` warns (without failing) when a `none` board is named by a story or its note says it is
  built, and fails when a mapped board has no copy; `snapshot --boards` says when a named board is
  `none` and so was not copied. `check` also warns when `tags` is not a list of non-empty strings.
- `<Board>.dc.html`, the copy, for a board a story shows.

Beside `boards/`, the snapshot has:

- `artifact.json`, the record of the canvas, written by every refresh (below).
- `pages.json`, kept by hand and optional: the canvas's pages (below).
- `tokens.json`, the canvas's tokens, and `story-index.json`, the story-to-board index.

### The record: `artifact.json`

Every refresh writes the snapshot's record of the canvas it read, in this order:

```json
{
  "canvas": "main",
  "artifact": "https://claude.ai/artifact/…",
  "version": "52",
  "fullVersion": "48",
  "files": 311,
  "canvasBoards": 240,
  "unread": ["acme"],
  "boards": ["Account.dc.html", "Home.dc.html"],
  "designSystems": { "acme": "3" }
}
```

- `canvas` is the canvas's id in the config, and `artifact` its link.
- `version` is the version read. `fullVersion` is the version of the last full refresh; a partial one
  keeps it, and it is left out until there has been one.
- `files` is how many files the canvas holds, counted as in "The canvas's 512 files" below.
  `canvasBoards` is how many of them are boards, on every page. `unread` names the installed design
  systems whose files were not read, so `files` is a lower bound; it is left out when there are none.
- `boards` lists the boards on the canvas, outside prototype pages, that the snapshot holds a meta
  file for, sorted. A partial refresh leaves out the boards it did not add, so its diff does not name
  another change's boards.
- `designSystems` is each design system installed on the canvas (`designSystems` in `canvas.json`),
  namespace to version.

`check` fails when `canvas` or `artifact` is not the config's. An older `artifact.json` holding only
`{"artifact": …}` is still read; the next refresh writes the whole record.

### Pages: `pages.json`

A project may list its canvas's pages in `<snapshot>/pages.json`, by hand. A refresh never writes it.

```json
{
  "queue": { "flow": "Land a pull request, from review to merged", "prefixes": ["Queue", "Merge"], "keywords": ["merge queue", "review"] },
  "admin": { "flow": "Run the studio" }
}
```

- `flow` is the journey the page covers, in one line. It is required.
- `prefixes` are how its boards' names start. When a page lists any, `check` fails a board on it that
  starts with none of them.
- `keywords` are the words a ticket about the flow uses; `find` searches them, and the `flow-pages`
  skill matches a ticket's words to them.

When `pages.json` exists, `check` also fails a board on no page or on a page it does not list. A file
of the wrong shape is refused with what to fix.

### The canvas's 512 files, and the warnings

A Design canvas holds at most 512 files of its own: every board, `canvas.json`, the tokens file and any
installed design system's files (`project/ds/`). A publish over that is refused. A design adds about four
files: dark, light and a 390 px view of each.

A refresh counts them from what it read. A read holds only `canvas.json`, the tokens and the boards
a story shows, so the count does not rest on the folder alone: it is every board `canvas.json` lists,
on every page (prototype pages too), plus `canvas.json` and the tokens file, plus every other file the
folder holds (`project/ds/**`, assets); or the folder's own file count, when that is larger.

- **What it assumes.** `canvas.json` names each installed design system but not its files. So the
  count assumes every file under `project/ds/<namespace>/` was read when any of it was; reading only
  some of a namespace's files cannot be detected. `snapshot` and `status` say so.
- **Not read at all.** When the folder holds no files under `project/ds/<namespace>/` for a design
  system `canvas.json` lists, the refresh records it in `unread`, and `snapshot`, `status` and `check`
  say the canvas holds at least that many files.
- **A partial refresh** reads only a few boards, so its folder often lacks files a full read held. It
  takes the files that are not boards from the last record as a floor: the boards `canvas.json` lists
  now, plus the last `files` less the last `canvasBoards`, plus the files it read of each design
  system the last count left out (one installed since, or one the last record listed as `unread`).
  When it uses the floor, `unread` is the last one, plus each such design system it did not read,
  less the ones it did, and only design systems `canvas.json` still lists. A full refresh stores the
  count as counted. A count kept by the floor can stay too high
  after files are removed from the canvas, until the next full refresh. A record from before
  `canvasBoards` gives no floor, so the first partial refresh after upgrading stores what it counted.

`check` says how many are in use, from the record's `files` ("at least", with the reason, when the
record has `unread`):

```
Canvas files: 311 of 512 in use, 201 free (canvas version 52).
```

When there is no `artifact.json` yet, or it has no `files`, `check` counts the meta files plus 2, says
that is a lower bound ("at most … free"), and that a refresh records the count. For the count between
refreshes, run `status --from` on a fresh read.

The line is information while there is room. It becomes a **warning** when fewer than `headroom` files
are free (16 by default) or the canvas is full. Warnings are their own channel: printed after the
problems or the in-step line, each starting `warning: `, on stderr, and they never change the exit
code. `check` also warns about:

- boards `artifact.json` lists that have no meta file (one deleted by hand, or a record written by an
  earlier release, which listed the whole canvas);
- each design system in the `designSystems` setting whose recorded version is missing or different
  ("installed 2, expected 3: install it again on the canvas, then refresh");
- a board mapped `none` that a story names (by its file name, or its name beside the word "board"), or
  whose note says it is built unless the note opens with "not" or "no" (map it to its story and
  refresh, or its markup is never committed). A `none` that is right as it is carries `"keepNone": "why"`
  in its map file, and the warning stops;
- a board mapped to a story whose copy marks no `data-sample` value (its story then keeps, or retypes, its
  own data; a board mapped `not built` is left alone);
- a map entry's `tags` that is not a list of non-empty strings (`find` then leaves it out). A map
  entry may hold a project's own fields, so this never fails an existing project's check.

`checkWarnings(config)` returns them, beside `checkProblems(config)`; `filesInUse` builds the line.

### Several canvases: the `canvases` setting

One canvas is enough for most projects. A project that outgrows it spreads its designs over several,
by role:

| Role | What it holds | Snapshot |
| --- | --- | --- |
| `main` | The designs that are built, and the source of truth after they are built. Exactly one | Always: `design/canvas` unless set |
| `prototypes` | Designs under way, one page per ticket. At most one | Never: prototypes are not read into a snapshot |
| `reference` | Boards that are not app screens: architecture, another repository's UI | Only when `snapshot` is set |

```json
{
  "canvases": [
    { "id": "main", "role": "main", "artifact": "https://claude.ai/artifact/…" },
    { "id": "prototypes", "role": "prototypes", "artifact": "https://claude.ai/artifact/…" },
    { "id": "reference", "role": "reference", "artifact": "https://claude.ai/artifact/…", "snapshot": "design/reference" }
  ],
  "designSystems": { "acme": "3" }
}
```

- Each canvas has an `id` (lowercase, `[a-z][a-z0-9-]*`, unique), a `role` and its `artifact` link,
  and may have a `snapshot` and its own `prototypePages` (else the top-level one).
- With `canvases`, the top-level `artifact` and `snapshot` are refused: they belong to a canvas.
  Without it, the file is one canvas, `{ "id": "main", "role": "main" }`, from the top-level fields.
- `--canvas <id>` picks the canvas; the main one by default. An unknown id is refused, naming the ids.
  So are `--canvas` with no id and the `--canvas=<id>` form, rather than falling back to main.
- The tokens are the main canvas's: `tokensBoard`, `checks.tokenThemes` and `checks.tokensCss` hold
  only the main canvas to them.
- A board's name is unique across the snapshots: `check` fails a board with a meta file in two of them.
- Hooks are loaded with the main canvas's config, and `checks()` runs once.
- Components are shared through a design system, installed on each canvas. The canvas records it in
  `canvas.json` as `designSystems: [{ title, namespace, artifact, version, copiedAt }]`, and the
  `designSystems` setting says which version each canvas should have.

`loadConfig(path, canvasId)` gives one canvas's config; `snapshotConfigs(config)` one for each canvas
with a snapshot.

### The conventions, and `drawing-board.config.json`

The commands look for `drawing-board.config.json` (JSON) in the working folder and each folder above
it. With none, every setting is its convention. **`drawing-board.config.json` is the preferred name.**
`.drawing-board` is the earlier name and is still read, kept for compatibility: where both are in one
folder `drawing-board.config.json` wins and the other is ignored, and a nearer folder's file of either
name wins over a farther one's. `--config <file>` reads either name. New projects should use the
preferred name; an existing `.drawing-board` needs no change. An unknown setting is refused, so a typo is not ignored.

| Setting | Convention | What it is |
| --- | --- | --- |
| `artifact` | Read from `<snapshot>/artifact.json` | The canvas's link; set it once, for the first snapshot. Not with `canvases` |
| `snapshot` | `design/canvas` | The snapshot folder. Not with `canvases` |
| `canvases` | One `main` canvas from `artifact` and `snapshot` | The project's canvases by role (above) |
| `designSystems` | None | The design systems each canvas should have installed, namespace to version: `{ "acme": "3" }`. `check` warns when the record differs |
| `limits` | `{ "files": 512, "headroom": 16 }` | The canvas's file limit, and the free files below which `check` warns |
| `stories` | `["**/*.stories.{ts,tsx,js,jsx,mdx}"]` | Globs of the story files (never node_modules or the built Storybook); a story's title is its `title: '…'` |
| `storybook` | `storybook-static` | The built Storybook the browser commands read |
| `out` | `reports/design-canvas` | Where they write: `shots/`, `layout/`, `pages/`, `compare.md` |
| `differences` | `<snapshot>/differences` | The folder holding each board's differences list, `<Board>.json`, which `annotate` reads |
| `requireDifferences` | `false` | `true` makes `annotate` refuse a board with no differences file instead of seeding one from the wording comparison |
| `tokens` | `tokens.json` | The tokens file under `project/` in the folder a refresh reads |
| `prototypePages` | A ticket key (`NOK-12`, `proto-tck-153`) | A case-blind regular expression matched against each page's id and name; boards on a matching page are left out. A canvas in `canvases` may set its own |
| `lint` | None (the general rules only) | Per-board rules, the mask attribute and extra email domains for `drawing-board lint` ("Linting boards", above) |
| `tokensBoard` | None | A board that shows every token by `--name` and value, checked against the tokens |
| `themes` | None | The themes `page-shots` draws, `annotate` draws each board in and `render-check` draws each story in when no `--theme` is given, such as `["dark", "light"]` |
| `hooks` | `<snapshot>/drawing-board.{ts,tsx,mts,mjs,js}` | The project's hook module |
| `compare` | None (both off) | What `drawing-board compare` adds to the set difference: `{ "order": true, "closestState": true }`, below |
| `checks` | None (all off) | The optional generic checks `drawing-board check` runs, below |
| `chromium` | None | A Chromium executable, or a list tried in order, for the browser commands; tried after `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` and before playwright-core's own browser and the known places ("Which Chromium", under the commands) |

### The `compare` setting: order and closest state

`drawing-board compare` lists the wording only on each side. Two options, each off until named, add Nookivia's verdicts
to each board's section; with both off the report is exactly what it was.

- `order`: whether the texts a board and its story share come in the same order, by longest common subsequence. The
  report says `same`, or how many shared texts come in a different order, or `not judged` when a side has fewer than 3 items.
- `closestState`: compares the board with every state of its story (every story with that title, not only the one a
  map entry's `page` names) and reads the lists against the closest state, the one that keeps most of the board's texts in
  its order, which the report names. A board that shares less than 25% of its items with even that state is reported
  as unrelated, so the mapping is probably wrong; a board with fewer than 3 items is not judged.

The same verdicts are exported for a project that draws its own stories: `comparePage(…, decided, options)`,
`comparePages(…, options)` and `compareStates` (board against each state's markup), with `UNRELATED_BELOW` and `MIN_ITEMS`.

### Optional checks: the `checks` setting

Small checks every project could use, each off until it is named in `checks`, and each adding lines to
`drawing-board check`'s problems:

```json
{ "checks": { "repeatedSampleKeys": true, "outlineSelectors": true, "passedSamples": true, "tokenThemes": true, "tokensCss": ["src/**/*.css"] } }
```

| Flag | What it checks |
| --- | --- |
| `repeatedSampleKeys` | No committed copy uses a `data-sample` key twice. The snapshot refuses a repeat anyway; this names the board and key and how to fix it (numbered keys), and reports it on its own, before the snapshot comparison would stop at its plainer refusal |
| `outlineSelectors` | A board's map entry `outline` (`{ "board": [selectors], "story": [selectors] }`, for a board with a story) has readable selectors (tags, `.classes`, `#ids`, `[attributes]`, spaces for "inside") and each board selector names something in the board's copy |
| `passedSamples` | A `<dc-import>` passing a value with `data-sample-<prop>="group.name"` is well formed: the prop is passed, the key is `group.name`, used once, and the value is not empty or a `{{hole}}`. `snapshot` reads only leaf `data-sample` marks, so these values are not in `meta.json`; this only checks them (`passedSamples` is exported for a project to read them) |
| `tokenThemes` | Every colour in `tokens.json` has a string value for every theme listed in `color.themes` |
| `tokensCss` | A list of stylesheet globs from the project folder: each canvas colour and font family is declared as `--name` with the same value, and each radius and shadow is used (`border-radius`, `box-shadow`). A glob list that finds no file is a problem. Reads `color.tokens`, `type.families`, `radius.tokens` and `shadow.tokens`; a section the tokens lack is skipped |

The functions are exported too (`repeatedSampleKeys`, `outlineProblems`, `passedSamples`,
`themeValueProblems`, `tokenCssProblems`).

### Hooks: what only the project can supply

A project's own pieces go in one module, found by convention at `<snapshot>/drawing-board.ts` (or
`.tsx`, `.mts`, `.mjs`, `.js`). Every export is optional, and each gets `{ config, canvas }`: the
settings (`config.root` is the project folder) and the snapshot on disk.

```ts
import { componentProblems, componentsOf, type HookContext, type StoryRequest } from '@tinkerbench-studio/drawing-board'

/** More problems for drawing-board check. */
export const checks = ({ canvas }: HookContext) => componentProblems(componentsOf(canvas.metas())['Components.dc.html'] ?? {}, builtComponents())

/** The pages drawing-board page-shots shoots: HTML by name, or { html, width, css }. */
export const pages = () => ({ home: renderHome(sample) })

/**
 * Optional. The entry files of each page, from the project folder, for drawing-board required-pictures: a page is
 * touched when what its entries import reaches a changed file. Without it, no page is touched.
 * compare-pictures reads it too, to know which files each page is drawn from.
 */
export const pageSources = () => ({ home: ['src/pages/Home.tsx'] })

/**
 * How a story is served, for `annotate`, `layout` and `render-check`: the page to draw beside the board,
 * `{ html, assets?, ready?, title?, name?, id? }` (`assets` is a folder served at the page's root, for what the HTML
 * links; `ready` a selector to wait for). `title`, `name` (the state's name) and `id` name the story: `annotate`'s
 * STORYBOOK banner shows all three, and `layout`'s report the `name`. Left out, they are the map entry's story,
 * "the project’s storyPage() hook" and `storyPage`; given, each is one non-empty line of text. It gets
 * `{ config, canvas, board, story, page? }`: the board's file and its map entry's story title and full-page export.
 * Return undefined to fall back to the built Storybook. A project with no built Storybook of its own, or one that
 * draws stories from saved markup, supplies this instead of `storybook`.
 */
export const storyPage = ({ story }: HookContext & StoryRequest) => savedMarkup(story) && { html: pageAround(savedMarkup(story)), assets: 'assets' }

/**
 * A story's markup, for `compare`: the HTML the story draws, as a string, in place of the built Storybook. It gets the
 * same `{ config, canvas, board, story, page? }`; return undefined to read that story from the built Storybook.
 */
export const storyMarkup = ({ story }: HookContext & StoryRequest) => savedMarkup(story)
```

Where the differences list lives is the `differences` setting; how a story is served is the `storyPage()` hook, both
used by `annotate`, and the hook by `layout` and `render-check` as well.

The module is bundled with esbuild (an optional peer dependency, needed only when there are hooks)
into the project's `node_modules/.cache`, so it imports the project's own packages, TypeScript and JSX
(as the nearest `tsconfig.json` sets it), and Vite's eager `import.meta.glob` of JSON files.

### Setting it up in a project

1. Point npm at GitHub Packages for the scope, in the project's `.npmrc`:

   ```
   @tinkerbench-studio:registry=https://npm.pkg.github.com
   //npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
   ```

   GitHub Packages' npm registry asks for a token on every install, even for a public package. npm
   runs normally with `NODE_AUTH_TOKEN` unset; it is only read when a package from the scope is
   fetched. Where it is needed:

   - **Locally**, a token with `read:packages` and nothing else, not your full `gh auth token`: the
     package runs with whatever token the environment holds.
   - **In GitHub Actions**, the workflow's `GITHUB_TOKEN`, once the package's settings ("Manage
     Actions access") grant the project's repository read access.
   - **In a cloud session**, set in the environment, as the setup script's other secrets are.

   A git install (`github:tinkerbench-studio/drawing-board#v<version>`) also works, since `prepare`
   builds `dist/`, but while this repository is private it needs git credentials for it instead (an
   SSH key or `gh auth setup-git`; in CI, a deploy key), so it saves no secret.

2. Run it with a pinned `npx` script, which never touches `npm ci`:
   `"drawing-board": "npx --yes -p @tinkerbench-studio/drawing-board@0.8.0 -p playwright-core@<version> -p esbuild@<version> drawing-board"`.
   npx cannot see the project's `node_modules`, so the optional peers come with it: `playwright-core`
   for the browser commands and `esbuild` for hooks, each pinned to the project's own version. Run it
   as `npm run drawing-board -- check`. The version is pinned but not hashed, and `--yes` skips the
   prompt. A project whose CI runs `drawing-board check` may prefer a dev dependency
   (`npm install --save-dev @tinkerbench-studio/drawing-board@0.8.0`), hashed in the lockfile, at the
   cost of every `npm ci` needing the token.

3. Add a `drawing-board.config.json` (or the earlier `.drawing-board`) only for what differs from the conventions above. Nookivia's, for example:

   ```json
   {
     "snapshot": "fixtures/design-canvas",
     "tokens": "ds/nookivia/tokens.json",
     "prototypePages": "^prototypes\\b"
   }
   ```

4. Run the check in CI (`npx drawing-board check`, or the pinned script), with `NODE_AUTH_TOKEN`
   set to the workflow's `GITHUB_TOKEN` on that step.

The functions behind the commands are exported too (`'@tinkerbench-studio/drawing-board'`; the
browser half from `'@tinkerbench-studio/drawing-board/pictures'`). `annotate` is `boardShots(config, options)`
there, which returns `{ made, failed }` instead of an exit code; `boardShotOptions(argv)` reads its flags and
`boardShot(config, { board, … })` makes one board's picture. The entry does not load `playwright-core` or
`esbuild`, so import these from `/pictures`.

### Reading the samples in stories: `/samples` and `/samples/esbuild`

A story shows the values a board marks with `data-sample`, which a refresh copies into each
`boards/<Board>.meta.json`. `createCanvasSamples` reads them; it imports nothing from Node, so Vite and
Storybook bundle it. The project passes in the files, because Vite resolves `import.meta.glob` relative to the
file that calls it:

```ts
import type { BoardMeta } from '@tinkerbench-studio/drawing-board'
import { createCanvasSamples } from '@tinkerbench-studio/drawing-board/samples'

export const { canvasSample, canvasHas, canvasKeys } = createCanvasSamples(
  import.meta.glob<BoardMeta>('./boards/*.meta.json', { eager: true, import: 'default' }),
)
```

- `canvasSample(board, key)` is the text the board shows, and throws, naming the board and key, when the snapshot lacks it.
- `canvasHas(board, key)` says whether the board marks `key`; `canvasKeys(board)` lists its keys in board order.
- `canvasSampleOrNull(board, key)` is the same, with null for a key the board lacks.
- A board whose copy no refresh has read is ignored. A second argument, `{ extras: { '<Board>.dc.html': { 'group.name': 'text' } } }`, adds values that win over the board's own (values passed to an import, say) and makes such a board count.

Code that bundles such a module with esbuild (a script that renders pages, say) has no `import.meta.glob`.
`viteJsonGlob()` from `'@tinkerbench-studio/drawing-board/samples/esbuild'` is the esbuild plugin that gives it
the same files, read at bundle time (esbuild is the optional peer dependency; the plugin is Node only, which is
why it is its own entry):

```ts
import { viteJsonGlob } from '@tinkerbench-studio/drawing-board/samples/esbuild'

await esbuild.build({ entryPoints: ['pages.ts'], bundle: true, plugins: [viteJsonGlob()] })
```

It rewrites eager `import.meta.glob` calls of `.json` files (`import: 'default'` gives each file's JSON, as in Vite; with no `import`, each value is `{ default: <json> }`), in any `.js`, `.jsx`, `.ts` or `.tsx` file it
loads, and leaves every other glob alone (a lazy one included). The patterns are read from disk relative to the file that calls the
glob, so a snapshot kept elsewhere than that glob names is not found by a different setting. A type argument may nest
generics up to two levels (`Record<string, Record<string, string>>`). It uses `fs.globSync`, so it needs Node 22 or
newer. Hooks are bundled with it already.

### Releasing

A pull request never changes the version, a merge publishes a prerelease, and a release is cut on demand with a part (patch, minor or major): the same
process as the tick-it mod's. All of it is `.github/workflows/release.yml`.

1. **A pull request leaves both versions as they are.** The `version` job (`version-check` from `tinkerbench-studio/github-actions`) fails one that
   changes `version` in `package.json` or `plugin/.claude-plugin/plugin.json`.
2. **A merge publishes a prerelease.** When it changed something that ships, and the tests pass on `main`, the
   `prerelease` job commits `<next patch of the last full release>-pre.<n>` on top of the merge, tags that commit, pushes the tag and nothing else,
   publishes the package under the npm dist-tag `pre` and makes a GitHub prerelease. `main` keeps the last full release's version.
3. **A release is cut on demand**, from Tick-it (`cut_release`), or by hand with `gh workflow run release.yml -f part=patch` (or `minor`, `major`). The
   `dispatch` job tests `main`, raises the version from the last full release, commits that to `main`, publishes the package as `latest`, tags the commit
   `v<version>` and cuts the GitHub release. It refuses, changing nothing, when `main` has moved since it was asked. When nothing that ships changed since the
   last release it also fails, publishing and tagging nothing, with the annotation `tick-it-nothing-to-release`, which Tick-it shows as nothing to release
   rather than as a failure. After `v0.9.0`, `v0.9.1-pre.1` and `v0.9.1-pre.2`, part `patch` releases `0.9.1` and part `minor` releases `0.10.0`.

What ships is listed in `releases.paths` of `.tick-it/config.json`, and only there: both jobs read it from that file, and Tick-it reads it too.

Merges and releases run one at a time, the whole run, and up to 100 runs wait their turn (`queue: max`), none cancelling another. Dependency code runs only where there is no
write token and no secret: a `build` job makes `dist/`, and the `prerelease` and `dispatch` jobs install nothing and publish that `dist/` with
`--ignore-scripts`.

The package and the plugin are released under one version, the tag's: the release writes the package's version into `plugin.json`. The part is the
package's. A change to test files alone makes no tag.

Label a pull request `release:minor` or `release:major` when it needs more than a patch: Tick-it suggests the largest part among the held pull requests.

To try a prerelease, install `@tinkerbench-studio/drawing-board@pre` (or the exact version). The marketplace pins only a full release.

If the publish fails after the raise reached `main`, there is no tag or release and the tickets stay held. Run the release again: it takes the next
number.

The plugin marketplace pins this repository by the full release's tag. A published release makes a Ready ticket in
`tinkerbench-studio/marketplace`, "Pin drawing-board to <tag>", whose work is to run its `scripts/pin.mjs`; the rule is `.tick-it/config.json`
(`Ticket to pin in the marketplace`). The marketplace must list this repository under `automations.accepts`, or the ticket is refused
(tinkerbench-studio/marketplace#TCK-12). The `releases` section of the same file names `release.yml`, so Tick-it holds each merged ticket in Deployment
and moves it to Done when a full release is published; a prerelease moves none.

### The site

The documentation and examples site is built from this README, the skills in `plugin/skills/` and `docs/`, with the output of commands run on the
sample project in `site/example/`. `npm run site:build` writes it to `dist-site/`; it needs a Chromium ("Which Chromium", above). A full release
deploys it (`release.yml` calls `pages.yml`), and `gh workflow run pages.yml` deploys it from `main` by hand. CI builds it on every pull request.
If the deploy fails after a release, re-run the failed job or deploy by hand: the release is already out, so do not run it again.
A new `##` or `###` heading here needs its page in `site/pages.ts`, or the build fails.

## The commands a project provides

The skills name steps, and `.claude/drawing-board.md` maps each step to a command, which is
`drawing-board`'s by convention. A project names its own only where it differs (uploading a picture,
say), and says so in that file.

## License

[MIT](LICENSE) © Maddie Carter-Smith
