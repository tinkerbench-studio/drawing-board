// What `drawing-board render-check` is asked and what it prints. The browser half is render-check-run.ts.
import { boardList } from './snapshot.ts'

export class RenderCheckError extends Error {}

/** The phone width every board and story is also drawn at. */
export const PHONE_WIDTH = 390
export const DESKTOP_WIDTH = 1280
/** A target narrower or shorter than this is reported. */
export const MIN_TARGET = 44

export type RenderFindingKind = 'scroll' | 'target' | 'contrast' | 'label' | 'clipped' | 'unmeasured'
/** One thing found in a render: its kind and the element with what is wrong with it. */
export type RenderFinding = { kind: RenderFindingKind; detail: string }

const KIND_TEXT: Record<RenderFindingKind, string> = {
  scroll: 'sideways scroll',
  target: `target under ${MIN_TARGET}px`,
  contrast: 'low contrast',
  label: 'unlabelled control',
  clipped: 'text cut off',
  unmeasured: 'not measured',
}

/** `subject` is a board file or `story <id>`; a render that failed has `reason` and no findings. */
export type Render = { subject: string; width: number; findings: RenderFinding[] } | { subject: string; width: number; reason: string }

/** Text from a board or a story as one plain line: no control characters, at most `max` long. */
export const oneLine = (text: string, max = 200): string => {
  const flat = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\s]+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

const counted = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * The report: a line for each finding and each render that was not checked, identical ones counted once (`×3`), then the
 * notes and a total. `passed` only when every render was checked and nothing was found; `not measured` lines do not
 * fail it.
 */
export const renderReport = (renders: readonly Render[], notes: readonly string[] = []): { report: string; passed: boolean } => {
  const lines = new Map<string, number>()
  const add = (line: string) => lines.set(line, (lines.get(line) ?? 0) + 1)
  let found = 0
  let unmeasured = 0
  let unchecked = 0
  for (const render of renders) {
    const where = `${oneLine(render.subject)} at ${render.width}px`
    if ('reason' in render) {
      unchecked++
      add(`${where}: not checked: ${oneLine(render.reason, 300)}`)
      continue
    }
    for (const finding of render.findings) {
      if (finding.kind === 'unmeasured') unmeasured++
      else found++
      add(`${where}: ${KIND_TEXT[finding.kind]}: ${oneLine(finding.detail)}`)
    }
  }
  const total = `Checked ${renders.length - unchecked} of ${counted(renders.length, 'render')}: ${found === 0 ? 'nothing found' : counted(found, 'finding')}${unmeasured > 0 ? `, ${unmeasured} not measured` : ''}${unchecked > 0 ? `, ${unchecked} not checked` : ''}.`
  const body = [...lines].map(([line, n]) => (n > 1 ? `${line} (×${n})` : line))
  return { report: [...body, ...notes.map(n => oneLine(n, 300)), total].join('\n'), passed: found === 0 && unchecked === 0 }
}

export type RenderCheckOptions = { boards: string[]; storybook?: string; boardsDir?: string; width?: number; theme?: 'light' | 'dark' }

const USAGE = 'Usage: drawing-board render-check --boards A.dc.html,B.dc.html [--storybook <storybook-static-dir>] [--width N] [--theme light|dark] [--boards-dir <dir>]'
const FLAGS = new Set(['--boards', '--storybook', '--width', '--theme', '--boards-dir', '--config', '--canvas'])

/** The options of `render-check`; anything it does not take is refused, so a misspelt flag is never silently left out. */
export const renderCheckOptions = (argv: readonly string[]): RenderCheckOptions => {
  const flags: Record<string, string> = {}
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i]!
    const value = argv[i + 1]
    if (!FLAGS.has(name)) throw new RenderCheckError(`"${oneLine(name)}" is not a flag or argument here. ${USAGE}`)
    if (value === undefined || value === '' || value.startsWith('--')) throw new RenderCheckError(`${name} needs a value. ${USAGE}`)
    flags[name.slice(2)] = value
  }
  const boards = boardList(flags.boards ?? '')
  if (boards.length === 0) throw new RenderCheckError(`Name the boards to check. ${USAGE}`)
  const width = flags.width === undefined ? undefined : Number(flags.width)
  if (width !== undefined && (!Number.isInteger(width) || width <= PHONE_WIDTH)) throw new RenderCheckError(`--width is the desktop width in pixels, above ${PHONE_WIDTH}.`)
  const { theme } = flags
  if (theme !== undefined && theme !== 'light' && theme !== 'dark') throw new RenderCheckError('--theme is light or dark')
  return {
    boards,
    ...(flags.storybook === undefined ? {} : { storybook: flags.storybook }),
    ...(flags['boards-dir'] === undefined ? {} : { boardsDir: flags['boards-dir'] }),
    ...(width === undefined ? {} : { width }),
    ...(theme === undefined ? {} : { theme }),
  }
}
