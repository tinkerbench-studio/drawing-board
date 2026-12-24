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
