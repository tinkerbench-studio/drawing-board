// The examples page: the built CLI run on a copy of the sample project (site/sample). What it prints and the pictures it
// makes are what the page shows, so none of it is written by hand. A command that exits other than expected fails the build.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { escaped } from './markdown.ts'

type Example = {
  args: readonly string[]
  /** `lint` exits 1 for what it finds, and the sample has a finding to show. */
  status?: number
  /** A file the command wrote, shown under what it printed. */
  file?: string
  /** Pictures the command wrote, from the project folder. */
  pictures?: readonly string[]
  /** Run before the command, on the copy. */
  before?: (project: string) => void
}

const EXAMPLES: readonly Example[] = [
  { args: ['snapshot', '--from', 'canvas-read', '--version', '1'] },
  { args: ['check'] },
  { args: ['find', 'account'] },
  { args: ['report'] },
  { args: ['status', '--from', 'canvas-read'] },
  { args: ['lint', '--from', 'canvas-read'], status: 1 },
  { args: ['compare'] },
  { args: ['annotate', '--board', 'Account.dc.html'], file: 'reports/design-canvas/shots/Account-side-by-side.md', pictures: ['reports/design-canvas/shots/Account-side-by-side.png'] },
  { args: ['page-shots', '--out', 'before'], pictures: ['before/account-desktop.png', 'before/account-phone.png'] },
  {
    args: ['page-shots', '--out', 'after'],
    pictures: ['after/account-desktop.png', 'after/account-phone.png'],
    before: project => {
      const story = join(project, 'stories/Account.html')
      const text = readFileSync(story, 'utf8')
      if (!text.includes('>Save<')) throw new Error('The sample story no longer has the button the example changes.')
      writeFileSync(story, text.replace('>Save<', '>Save changes<'))
    },
  },
  { args: ['compare-pictures', 'before', 'after', 'compared'], pictures: ['compared/account-desktop-before-after.png'] },
]

/** Runs each example, copies its pictures into `<out>/images/` and returns the examples page's content. */
export const examples = ({ root, out, cli }: { root: string; out: string; cli: string }): string => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'drawing-board-sample-')))
  try {
    cpSync(join(root, 'site/sample'), project, { recursive: true })
    mkdirSync(join(out, 'images'), { recursive: true })
    const blocks = EXAMPLES.map(({ args, status = 0, file, pictures = [], before }, at) => {
      before?.(project)
      const command = `drawing-board ${args.join(' ')}`
      const ran = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' })
      if (ran.status !== status) throw new Error(`${command} exited ${ran.status}, not ${status}:\n${ran.stdout}${ran.stderr}`)
      const printed = `${ran.stdout}${ran.stderr}`.replaceAll(project, '.').trimEnd()
      const written = file === undefined ? '' : `<pre tabindex="0">${escaped(readFileSync(join(project, file), 'utf8').trimEnd())}</pre>\n`
      const shown = pictures.map(picture => {
        const name = `${at + 1}-${picture.split('/').at(-1)}`
        cpSync(join(project, picture), join(out, 'images', name))
        return `<figure><a href="images/${escaped(name)}"><img src="images/${escaped(name)}" alt="${escaped(`${picture}, made by ${command}`)}"></a><figcaption>${escaped(picture)}</figcaption></figure>\n`
      })
      return `<h2><code>${escaped(command)}</code></h2>\n${printed === '' ? '' : `<pre tabindex="0">${escaped(printed)}</pre>\n`}${written}${shown.join('')}`
    })
    return `<h1>Examples</h1>\n<p>Each command below ran on the <a href="https://github.com/tinkerbench-studio/drawing-board/tree/main/site/sample">sample project</a> when this site was built.</p>\n${blocks.join('')}`
  } finally {
    rmSync(project, { recursive: true, force: true })
  }
}
