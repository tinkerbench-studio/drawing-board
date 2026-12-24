// Holds the rules in the plugin's skills that a reworded or removed line would silently drop.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** A skill with its line wrapping taken out. */
const skill = (name: string) => readFileSync(new URL(`../plugin/skills/${name}/SKILL.md`, import.meta.url), 'utf8').replace(/\s+/g, ' ')
/** The text of one `## ` section of canvas-sync. */
const section = (title: string) => skill('canvas-sync').split(' ## ').find((part) => part.startsWith(`${title} `)) ?? ''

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

  it('is pointed to from design-change', () => {
    expect(skill('design-change')).toContain('`canvas-sync`, "Reading a board"')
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
