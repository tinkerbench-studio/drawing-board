// The examples: each is a command of the built CLI, run on a copy of the sample project in site/example, and the page
// shows what it printed and the pictures it made. A command that exits another way fails the build.
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

import { escaped } from './render.ts'

const ROOT = resolve(import.meta.dirname, '..')

type Picture = { file: string; alt: string }
type Example = {
  id: string
  title: string
  about: string
  args: readonly string[]
  /** The exit code it must end with. */
  exit?: number
  env?: Record<string, string>
  /** A file the command wrote, shown below what it printed. */
  report?: string
  pictures?: readonly Picture[]
  /** Run before the command, in the project folder. */
  before?: (project: string) => void
}

export const EXAMPLES: readonly Example[] = [
  {
    id: 'snapshot',
    title: 'Take the snapshot',
    about: 'The canvas is private, so CI reads a committed copy of it. The sample canvas has three boards, two of them mapped to a story.',
    args: ['snapshot', '--from', 'canvas', '--version', '1'],
  },
  { id: 'check', title: 'Check it', about: 'What CI runs on every pull request.', args: ['check'] },
  { id: 'report', title: 'Boards and stories with no partner', about: 'One board here is designed and not yet built.', args: ['report'] },
  { id: 'find', title: 'Find a board', about: 'By its name, title, page, story or keywords.', args: ['find', 'renew'] },
  {
    id: 'lint',
    title: 'Lint boards before publishing',
    about: 'A draft adds a Reminders board with a field with no label, a clickable div and a real email address. The command exits 1.',
    args: ['lint', '--from', 'draft'],
    exit: 1,
  },
  { id: 'status', title: 'See what a refresh would change', about: 'The same draft against the snapshot.', args: ['status', '--from', 'draft'] },
  { id: 'compare', title: 'Compare wording', about: 'Each board beside its story. The built Loans screen has drifted from its design.', args: ['compare'], report: 'reports/design-canvas/compare.md' },
  {
    id: 'annotate',
    title: 'The picture a UX change carries',
    about: 'The board beside the built screen, each difference boxed and numbered on both sides. The sample has no Storybook, so its storyPage() hook draws the screen.',
    args: ['annotate', '--board', 'Loans.dc.html'],
    pictures: [{ file: 'reports/design-canvas/shots/Loans-side-by-side.png', alt: 'The Loans board beside the built screen. Boxed: the board’s Renew all button; the screen’s extra Renewals left column; its Renew selected button.' }],
  },
  {
    id: 'compare-pictures',
    title: 'Before and after',
    about: 'Shoot the pages on the merge base and on the branch with page-shots, then compare the two folders.',
    args: ['compare-pictures', 'before', 'reports/design-canvas/pages', 'changes'],
    pictures: [{ file: 'changes/loan-desktop-before-after.png', alt: 'The loan page before and after, with the changed sentence and button outlined in red on both.' }],
    before: project => {
      run(project, ['page-shots'])
      renameSync(join(project, 'reports/design-canvas/pages'), join(project, 'before'))
      run(project, ['page-shots'], { EXAMPLE_AFTER: '1' })
    },
  },
]

/** Runs the built CLI in the project and gives what it printed, stdout then stderr. */
function run(project: string, args: readonly string[], env: Record<string, string> = {}, exit = 0): string {
  const result = spawnSync(process.execPath, [join(ROOT, 'dist/cli.js'), ...args], { cwd: project, encoding: 'utf8', env: { ...process.env, ...env } })
  const printed = `${result.stdout}${result.stderr}`
  if (result.status !== exit) throw new Error(`drawing-board ${args.join(' ')} exited ${result.status}, not ${exit}:\n${printed}`)
  return printed.replaceAll(`${project}/`, '')
}

/** Runs every example, copies its pictures into `out`/examples and gives the page's content. */
export const examplesContent = (out: string): string => {
  const project = mkdtempSync(join(tmpdir(), 'drawing-board-example-'))
  try {
    cpSync(join(ROOT, 'site/example'), project, { recursive: true })
    mkdirSync(join(out, 'examples'), { recursive: true })
    const parts = EXAMPLES.map(example => {
      example.before?.(project)
      const printed = run(project, example.args, example.env, example.exit)
      const report = example.report === undefined ? '' : `<details><summary>${escaped(basename(example.report))}</summary><pre tabindex="0"><code>${escaped(readFileSync(join(project, example.report), 'utf8'))}</code></pre></details>`
      const pictures = (example.pictures ?? []).map(({ file, alt }) => {
        const name = basename(file)
        copyFileSync(join(project, file), join(out, 'examples', name))
        return `<figure><a href="${name}"><img src="${name}" alt="${escaped(alt)}" loading="lazy"></a></figure>`
      })
      return `<section aria-labelledby="${example.id}">
<h2 id="${example.id}">${escaped(example.title)}</h2>
<p>${escaped(example.about)}</p>
<pre tabindex="0"><code>$ drawing-board ${escaped(example.args.join(' '))}
${escaped(printed)}</code></pre>
${report}${pictures.join('')}
</section>`
    })
    return `<h1>Examples</h1>
<p class="lead">Real output: the site’s build runs these commands on <a href="https://github.com/tinkerbench-studio/drawing-board/tree/main/site/example">a small sample project</a>, an invented library app.</p>
${parts.join('\n')}`
  } finally {
    rmSync(project, { recursive: true, force: true })
  }
}
