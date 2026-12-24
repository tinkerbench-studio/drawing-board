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
    expect(rules).toContain('Read it from the canvas yourself, in the same session, before you publish it')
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
