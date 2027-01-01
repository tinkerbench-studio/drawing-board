// Holds the rules in the plugin's skills that a reworded or removed line would silently drop.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** A skill with its line wrapping taken out. */
const skill = (name: string) => readFileSync(new URL(`../plugin/skills/${name}/SKILL.md`, import.meta.url), 'utf8').replace(/\s+/g, ' ')
/** The text of one `## ` section of canvas-sync. */
const section = (title: string) => skill('canvas-sync').split(' ## ').find((part) => part.startsWith(`${title} `)) ?? ''

describe('reading back after a publish', () => {
  const rules = section('Every publish ends with a refresh')

  it('reads a published board back only when it is mapped to a story', () => {
    expect(rules).toContain('Read back a published board only when it is mapped to a story')
  })

  it('reads only the canvas index, and the tokens, for a board mapped to none, and takes the version from the publish or that read', () => {
    expect(rules).toContain('For a board mapped to none, or with no map entry, the snapshot keeps no copy: read back only the canvas index (`project/canvas.json`), and the tokens if they changed')
    expect(rules).toContain('read it if the folder lacks it')
    expect(rules).toContain('Take the version from the publish or from that read.')
  })
})

describe('linting before a publish', () => {
  it('has canvas-sync say to run the lint before publishing', () => {
    expect(section('Every publish ends with a refresh')).toContain('**Lint before you publish.** Run `drawing-board lint --from <folder>')
  })

  it('has the README document the command, its rules and its config', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
    expect(readme).toContain('| `drawing-board lint --from <folder> [--boards A.dc.html,B.dc.html] [--strict]` |')
    for (const rule of ['`unlabelled-field`', '`clickable-div`', '`email`', '`raw-value`', '`size`, `masked`, `content`']) expect(readme).toContain(`| ${rule} |`)
    expect(readme).toContain('"maskAttribute": "data-personal"')
  })
})

describe('reading a board', () => {
  const rules = section('Reading a board')

  it('gives a reference read to a helper agent that returns no board source', () => {
    expect(rules).toContain('**A helper agent reads a board you need only for reference**')
    expect(rules).toContain('Ask it for the sizes, styles and names you need')
    expect(rules).toContain('it never returns a whole board source')
  })

  it('takes a reference board from the snapshot when the snapshot holds it', () => {
    expect(rules).toContain('**Take a reference board from the committed snapshot**')
    expect(rules).toContain('when the snapshot holds it, instead of reading the canvas')
  })

  it("never loads a canvas's whole page", () => {
    expect(rules).toContain("**Never load a canvas's whole page.** Read the named files you need")
  })

  it('still has a board about to be changed read from the canvas in the same session before publishing', () => {
    expect(rules).toContain('Have it saved from the canvas to disk in the same session')
    expect(section('Every publish ends with a refresh')).toContain('Read each board you will change from the canvas, not from your checkout, in the same session.')
  })

  it('runs the helper on Haiku and says how to ask for it', () => {
    expect(rules).toContain("**Run that helper on Haiku:** start it with the Agent tool's `model` set to `haiku`.")
    expect(rules).toContain('Where the board links a stylesheet, name that file in the request')
  })

  it("repeats the read on the session's own model when the report falls short", () => {
    expect(rules).toContain("**Repeat the read on your session's own model** (start the helper again without `model`)")
    expect(rules).toContain('when the report is missing something you asked for, or contradicts the board')
  })

  it('is pointed to from design-change, which does not restate the model rule', () => {
    expect(skill('design-change')).toContain('`canvas-sync`, "Reading a board"')
    expect(skill('design-change')).not.toMatch(/haiku|session's own model/i)
  })
})

describe('canvas files on disk', () => {
  const rules = section('Reading a board')

  it('has a Haiku helper save named canvas files into a named folder and report only paths and the version', () => {
    expect(rules).toContain('**A helper saves them to disk.** Start a helper on Haiku')
    expect(rules).toContain('the index (`project/canvas.json`), the tokens')
    expect(rules).toContain("the stylesheets the boards link, your ticket's prototype boards and any other board you will change")
    expect(rules).toContain('(its mapped boards; `artifact-type/dc-runtime.js` for a full refresh)')
    expect(rules).toContain('(`artifact-files/<artifact id>/`')
    expect(rules).toContain("It reports only the saved paths and the version, never a file's text.")
  })

  it('reads a canvas by its link alone at most once a session, and says why', () => {
    expect(rules).toContain('**Read the canvas by its link alone at most once a session**')
    expect(rules).toContain('because a publish is refused until the publishing session has read the canvas by its link')
  })

  it('keeps a copy to edit and a checksum list at a named path', () => {
    expect(rules).toContain('copy it to `canvas/<canvas id>/` in your scratchpad directory')
    expect(rules).toContain('a list beside the copy, `canvas/<canvas id>.sha256`, with paths relative to the saved folder')
  })

  it('asks for the link read again only when a publish is refused for a newer version', () => {
    expect(rules).toContain('The one exception: a publish refused because the canvas has a newer version asks for it again.')
  })

  it('has the session make that read itself, since a helper\'s does not count', () => {
    expect(rules).toContain('make that read yourself, not through a helper')
    expect(rules).toContain("a helper's read does not count")
  })

  it('checks a saved board is still the latest before publishing over it', () => {
    expect(rules).toContain('**Check a saved board is still the latest before you publish it.**')
    expect(rules).toContain('have the helper read again the files you will publish')
    expect(rules).toContain('The same version you saved from: nothing has changed.')
    expect(rules).toContain('inside the saved folder, which now holds the new read, run `sha256sum -c <full path of the list>`')
    expect(rules).toContain("write their lines in the list again from inside your copy, and take the publish's version")
    expect(rules).toContain('never publish the older copy')
  })

  it('is pointed to from design-change, which does not restate it', () => {
    expect(skill('design-change')).toContain('("Canvas files you work from")')
    expect(skill('design-change')).not.toMatch(/link[- ]only|by its link|sha256|artifact-files/i)
  })
})

describe('editing the page index', () => {
  const change = skill('design-change')
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')

  it('names the command at each step of design-change that edits it', () => {
    const step = (n: number) => change.slice(change.indexOf(` ${n}. **`), change.indexOf(` ${n + 1}. **`))
    expect(step(2)).toContain('`drawing-board prototype --from <folder> --source <main folder> --ticket <KEY> --boards')
    expect(step(8)).toContain('`drawing-board fold-in --from <main folder> --source <prototypes folder> --ticket <KEY> --page <flow page> --boards')
    expect(step(8)).toContain('`drawing-board clean-up --from <prototypes folder> --ticket <KEY>`')
  })

  it('describes each command in the README', () => {
    for (const command of ['prototype', 'fold-in', 'clean-up']) expect(readme).toContain(`| \`drawing-board ${command} --from <folder> --ticket <KEY>`)
    expect(readme).toContain('None publishes or deletes anything on a')
  })
})

describe('handing over at approval', () => {
  const change = skill('design-change')
  const between = (from: string, to: string) => change.slice(change.indexOf(from), change.indexOf(to))
  const approval = between(' 6. **', ' 7. **')
  const note = between(' ## The hand-over note ', ' ## Before you ask the design reviewer ')

  it('says when to write the note, where it goes and what it lists, with an example', () => {
    expect(approval).toContain('Before you ask for approval')
    expect(approval).toContain('**Write the hand-over note**')
    expect(note).toContain('Write it before the approval request (step 6), as a comment on the ticket')
    expect(note).toContain('- the canvas links - the prototype page and its version')
    expect(note).toContain('each prototype board, the main board it becomes, the page it goes on and the story it maps to')
    expect(note).toContain('- the decisions taken - what is left to do')
    expect(note).toContain('```text Hand-over for TCK-45')
    expect(note).toContain('Settings.TCK-45.dc.html -> Settings.dc.html, page account, story Pages/Settings')
  })

  it('keeps board source out of the note', () => {
    expect(note).toContain("It holds **names and versions, never a board's source**")
  })

  it('pushes to the draft pull request before asking', () => {
    expect(approval).toMatch(/Before you ask for approval, in this order: - \*\*Push the work so far\*\* to the ticket's draft pull request/)
  })

  it('asks for a fresh session where the ticket tool offers it, and otherwise carries on', () => {
    expect(approval).toContain("**Ask for a fresh session to build** in the approval request, where the project's ticket tool offers it.")
    expect(approval).toContain('Where it does not, ask for approval as usual and carry on in this session.')
  })

  it('brings the note up to date after feedback', () => {
    expect(between(' 7. **', ' 8. **')).toContain('bring the hand-over note up to date before you ask again')
  })

  it('has a fresh session start from the note and read each board before publishing', () => {
    expect(between(' 8. **', ' 9. **')).toContain('**A fresh session starts from the hand-over note**, and still reads each board it will change from the canvas before publishing')
  })
})

describe('where a prototype goes', () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\s+/g, ' ')

  it('allows a shared prototype page only without a prototypes canvas', () => {
    const change = skill('design-change')
    expect(change).toContain('A project with a `prototypes` canvas always has a page per ticket there')
    expect(change).toContain('Only a project without one, whose snapshot cannot yet skip per-ticket pages, may name one shared page')
  })

  it('has the config template and the README say the same', () => {
    expect(read('plugin/templates/drawing-board.md')).toContain('(Only with no prototypes canvas, and a snapshot that cannot skip those yet, name the one prototype page to use instead')
    expect(read('README.md')).toContain('`--page <id>` uses one shared page in place of a page per ticket, for a project with no `prototypes` canvas.')
  })
})
