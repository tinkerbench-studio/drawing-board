// `drawing-board lint`: what code can find on the boards of a folder saved from the canvas, before a reviewer reads
// them. It reads every board in the folder (a board mapped `none` too) and writes nothing.
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { parse } from 'parse5'

import { DEFAULT_MASK_ATTRIBUTE, snapshotConfigs, type BoardRules, type Config, type LintSettings } from './config.ts'
import { attr, selectFrom } from './extra-checks.ts'
import { project, readFiles } from './project.ts'
import { SnapshotError } from './sample.ts'

type Node = { nodeName: string; tagName?: string; attrs?: { name: string; value: string }[]; childNodes?: Node[]; value?: string; content?: Node }

export type LintRule = 'size' | 'masked' | 'content' | 'unlabelled-field' | 'clickable-div' | 'email' | 'raw-value'
export type Finding = { board: string; rule: LintRule; message: string }

/** An element and the elements it is inside, outermost first. */
type Placed = { node: Node; ancestors: Node[] }

const placed = (node: Node, ancestors: Node[] = []): Placed[] =>
  [...(node.childNodes ?? []), ...(node.content?.childNodes ?? [])].flatMap(child => (child.tagName === undefined ? [] : [{ node: child, ancestors }, ...placed(child, [...ancestors, child])]))

const UNDRAWN = new Set(['style', 'script', 'title'])
/** Elements a browser starts on a line of their own. Every other one (`<time>`, `<wbr>`, a custom element) runs on from its neighbours, so a word split across it stays one word. */
const BLOCK = new Set('address article aside blockquote body br caption dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hr html legend li main menu nav ol optgroup option p pre search section summary table tbody td tfoot th thead tr ul'.split(' '))
const childrenOf = (node: Node): Node[] => [...(node.childNodes ?? []), ...(node.content?.childNodes ?? [])]
const collapsed = (text: string) => text.replace(/\s+/g, ' ').trim()
/** An element's drawn text, whitespace collapsed: never a style's, a script's or the document title's. */
const drawnText = (node: Node): string => {
  const read = (at: Node): string => {
    if (at.nodeName === '#text') return at.value ?? ''
    if (UNDRAWN.has(at.tagName ?? '')) return ' '
    const text = childrenOf(at).map(read).join('')
    return BLOCK.has(at.tagName ?? '') ? ` ${text} ` : text
  }
  return collapsed(read(node))
}
/** Whether something inside names it: drawn text, or the name of an image or an icon. */
const hasName = (node: Node): boolean => drawnText(node) !== '' || filled(attr(node, 'aria-label')) || filled(attr(node, 'alt')) || childrenOf(node).some(child => (child.tagName === 'svg' && childrenOf(child).some(part => part.tagName === 'title')) || hasName(child))
const rawText = (node: Node): string => (node.childNodes ?? []).map(child => child.value ?? '').join('')

// ---- CSS

const uncommented = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, ' ')
/** A declaration list with its quoted strings and `url()`s blanked, so a font name, an image or `url(#id)` is not read as a value. */
const unquoted = (css: string) => css.replace(/"[^"\n]*"|'[^'\n]*'/g, ' ').replace(/url\([^)]*\)/gi, ' ')

const declarations = (list: string): { property: string; value: string }[] =>
  list.split(';').flatMap(part => {
    const at = part.indexOf(':')
    return at === -1 ? [] : [{ property: part.slice(0, at).trim().toLowerCase(), value: part.slice(at + 1).trim() }]
  })

/** The innermost rules of a stylesheet: each selector list with its declarations. A media query's own condition is not one. */
const cssRules = (css: string): { selectors: string[]; body: string }[] => [...uncommented(css).matchAll(/([^{};]*)\{([^{}]*)\}/g)].map(m => ({ selectors: m[1]!.split(',').map(s => s.trim()), body: m[2]! }))

// ---- raw values

const NAMED_COLOURS = new Set(
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(
    ' ',
  ),
)
const COLOUR_PROPERTY = /^(--.*|color|background.*|border.*|outline.*|fill|stroke|stop-color|flood-color|box-shadow|text-shadow|text-decoration.*|caret-color|accent-color|column-rule.*)$/
const COLOUR_ATTRIBUTES = ['fill', 'stroke', 'stop-color', 'flood-color']

const hex = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')
/** A hex colour as eight lowercase digits, so `#FFF`, `#ffffff` and `rgb(255, 255, 255)` are one value. */
const longHex = (digits: string) => {
  const d = digits.toLowerCase()
  const full = d.length <= 4 ? [...d].map(c => c + c).join('') : d
  return `#${full.length === 6 ? `${full}ff` : full}`
}
const functionColour = (name: string, inside: string): string => {
  const parts = inside.split(/[\s,/]+/).filter(Boolean)
  const number = (part: string, whole: number) => (part.endsWith('%') ? (parseFloat(part) / 100) * whole : Number(part))
  if (name.startsWith('rgb') && (parts.length === 3 || parts.length === 4)) {
    const values = parts.map((part, at) => (at === 3 ? number(part, 1) * 255 : number(part, 255)))
    if (values.every(Number.isFinite)) return `#${values.map(hex).join('')}${values.length === 3 ? 'ff' : ''}`
  }
  return `${name}(${parts.join(' ')})`
}

/** A colour or size written out: `value` is its normal form, for comparing, `written` what the source says. */
export type RawValue = { value: string; written: string }

/** The colours (in a colour property) and the sizes (px, rem, em, pt, but not zero) a declaration's value writes out. */
const literals = (property: string, text: string): RawValue[] => {
  const found: RawValue[] = []
  const value = unquoted(text)
  for (const m of value.matchAll(/#([0-9a-f]+)(?![\w-])/gi)) if ([3, 4, 6, 8].includes(m[1]!.length)) found.push({ value: longHex(m[1]!), written: m[0] })
  for (const m of value.matchAll(/(?<![\w-])(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(([^()]*)\)/gi)) found.push({ value: functionColour(m[1]!.toLowerCase(), m[2]!.toLowerCase()), written: m[0] })
  if (COLOUR_PROPERTY.test(property))
    for (const m of value.matchAll(/(?<![\w#-])[a-z]+(?![\w(-])/gi)) {
      const name = m[0].toLowerCase()
      if (NAMED_COLOURS.has(name)) found.push({ value: name === 'white' ? longHex('fff') : name === 'black' ? longHex('000') : name, written: m[0] })
    }
  for (const m of value.matchAll(/(?<![\w.#-])-?(\d+(?:\.\d+)?|\.\d+)(px|rem|em|pt)(?![\w-])/gi)) if (Number(m[1]) !== 0) found.push({ value: `${Number(m[1])}${m[2]!.toLowerCase()}`, written: m[0] })
  return found
}

/** Every colour and size a board writes out: in its `<style>` rules, its `style` attributes and its SVG paint attributes. */
export const rawValues = (source: string): RawValue[] =>
  placed(parse(source) as unknown as Node).flatMap(({ node }) => {
    if (node.tagName === 'style') return cssRules(rawText(node)).flatMap(rule => declarations(unquoted(rule.body)).flatMap(d => literals(d.property, d.value)))
    return [...declarations(unquoted(attr(node, 'style') ?? '')).flatMap(d => literals(d.property, d.value)), ...COLOUR_ATTRIBUTES.flatMap(name => literals(name, attr(node, name) ?? ''))]
  })

const PROSE_KEYS = new Set(['name', 'id', 'title', 'usage', 'description', 'note', 'notes'])

/** The normal form of every colour and size in a tokens file, whatever its shape; names and prose are not read. */
export const tokenValues = (tokens: unknown): Set<string> => {
  const found = new Set<string>()
  const walk = (node: unknown): void => {
    if (typeof node === 'string') for (const literal of literals('color', node)) found.add(literal.value)
    else if (Array.isArray(node)) node.forEach(walk)
    else if (typeof node === 'object' && node !== null) for (const [key, child] of Object.entries(node)) if (!PROSE_KEYS.has(key)) walk(child)
  }
  walk(tokens)
  return found
}

// ---- general rules

const UNFIELDED = new Set(['hidden', 'submit', 'button', 'reset', 'image'])
const filled = (value: string | undefined) => value !== undefined && value.trim() !== ''

const unlabelledFields = (all: Placed[]): string[] => {
  const byId = new Map(all.flatMap(({ node }) => (filled(attr(node, 'id')) ? [[attr(node, 'id')!, node] as const] : [])))
  const labels = all.filter(({ node }) => node.tagName === 'label')
  return all.flatMap(({ node, ancestors }) => {
    const tag = node.tagName!
    const type = (attr(node, 'type') ?? '').toLowerCase()
    if (!['input', 'select', 'textarea'].includes(tag) || (tag === 'input' && UNFIELDED.has(type))) return []
    const id = attr(node, 'id')
    const labelled =
      filled(attr(node, 'aria-label')) ||
      filled(attr(node, 'title')) ||
      (attr(node, 'aria-labelledby') ?? '').split(/\s+/).some(ref => byId.has(ref)) ||
      (filled(id) && labels.some(label => attr(label.node, 'for') === id && hasName(label.node))) ||
      // An option's or a textarea's own text does not name its field.
      ancestors.some(a => a.tagName === 'label' && hasName(without(a, node)))
    if (labelled) return []
    const which = ['id', 'name', 'type', 'placeholder'].flatMap(name => (attr(node, name) === undefined ? [] : [`${name}="${attr(node, name)}"`])).slice(0, 2)
    return [`<${[tag, ...which].join(' ')}> has no label.`]
  })
}

/** A copy of an element's tree with one element left out. */
const without = (node: Node, left: Node): Node => ({ ...node, childNodes: (node.childNodes ?? []).filter(child => child !== left).map(child => without(child, left)) })

const clickableDivs = (all: Placed[]): string[] =>
  all.flatMap(({ node }) => {
    if (node.tagName !== 'div') return []
    const role = attr(node, 'role')
    if (attr(node, 'onclick') === undefined && role !== 'button' && role !== 'link') return []
    const what = drawnText(node).slice(0, 40)
    const classes = attr(node, 'class')
    return [`a clickable <div${classes === undefined ? '' : ` class="${classes}"`}>${what === '' ? '' : ` ("${what}")`}: use a <button> or an <a>.`]
  })

const EXAMPLE_DOMAINS = ['example.com', 'example.net', 'example.org', 'example', 'test', 'invalid', 'localhost']
// Starts only where a run of address characters starts, so a long run with no "@" is read once, not once per character.
const EMAIL = /(?<![\w.%+-])[\w.%+-]+@((?:[a-z0-9-]+\.)+[a-z]{2,})/gi
const IMAGE_NAME = /\.(png|jpe?g|gif|webp|avif|svg)$/i

const emails = (root: Node, allowed: readonly string[]): string[] => {
  const texts = (node: Node): string[] => {
    if (node.nodeName === '#text') return [node.value ?? '']
    if (node.tagName === 'style') return []
    return [...(node.attrs ?? []).map(a => a.value), ...[...(node.childNodes ?? []), ...(node.content?.childNodes ?? [])].flatMap(texts)]
  }
  const domains = [...EXAMPLE_DOMAINS, ...allowed].map(d => d.toLowerCase())
  return texts(root).flatMap(text =>
    [...text.matchAll(EMAIL)].flatMap(m => {
      const domain = m[1]!.toLowerCase()
      return IMAGE_NAME.test(domain) || domains.some(d => domain === d || domain.endsWith(`.${d}`)) ? [] : [`${m[0]} is not on an example domain.`]
    }),
  )
}

// ---- per-board rules

/** A stylesheet without its at-rules, whose rules may not apply to the board as it is drawn. */
const outsideAtRules = (css: string): string => {
  let kept = ''
  let depth = 0
  let skipping = false
  for (const c of uncommented(css)) {
    if (depth === 0 && c === '@') skipping = true
    if (!skipping) kept += c
    if (c === '{') depth++
    else if (c === '}') depth = Math.max(0, depth - 1)
    if (skipping && depth === 0 && (c === '}' || c === ';')) skipping = false
  }
  return kept
}

/** Whether a `style` attribute gives its element's text a colour of its own, which a mask on an element outside it does not reach. */
const coloursItself = (node: Node): boolean => declarations(attr(node, 'style') ?? '').some(d => d.property === 'color' && !/^(transparent|inherit|currentcolor)\b/i.test(d.value))

/** Whether a stylesheet hides what carries the mask attribute: its text transparent, on a background that is drawn. */
const masks = (css: string, attribute: string): boolean =>
  cssRules(outsideAtRules(css))
    .filter(rule => rule.selectors.includes(`[${attribute}]`))
    .some(rule => {
      const set = new Map(declarations(rule.body).map(d => [d.property, d.value.replace(/\s*!important$/i, '').toLowerCase()]))
      const background = set.get('background') ?? set.get('background-color')
      return set.get('color') === 'transparent' && background !== undefined && !['none', 'transparent'].includes(background)
    })

const boardRuleFindings = (input: { root: Node; all: Placed[]; rules: BoardRules; maskAttribute: string; frame: Frame | undefined; css: string }): { rule: LintRule; message: string }[] => {
  const { rules, all, root, maskAttribute, frame } = input
  const found: { rule: LintRule; message: string }[] = []
  const { size } = rules
  if (size !== undefined && (frame === undefined || frame.w !== size.w || frame.h !== size.h)) found.push({ rule: 'size', message: `the frame is ${frame === undefined ? 'not in canvas.json' : `${frame.w}x${frame.h}`}, not ${size.w}x${size.h}.` })
  const select = (selector: string) => selectFrom(root, selector)
  /** Whether the element is under a mask, and whether something between that mask and its text draws itself anyway. */
  const hidden = (node: Node): 'hidden' | 'unmarked' | 'recoloured' => {
    const path = [...all.find(p => p.node === node)!.ancestors, node]
    const mask = path.findIndex(n => attr(n, maskAttribute) !== undefined)
    if (mask === -1) return 'unmarked'
    return [...path.slice(mask + 1), ...placed(node).map(p => p.node)].some(coloursItself) ? 'recoloured' : 'hidden'
  }
  if (rules.masked !== undefined && !masks(input.css, maskAttribute)) found.push({ rule: 'masked', message: `no style rule for [${maskAttribute}] sets "color: transparent" and a background, so nothing marked is hidden.` })
  for (const selector of rules.masked ?? []) {
    const named = select(selector)
    if (named.length === 0) found.push({ rule: 'masked', message: `"${selector}" names no element.` })
    const states = named.map(hidden)
    const bare = states.filter(state => state === 'unmarked').length
    if (bare > 0) found.push({ rule: 'masked', message: `"${selector}": ${bare} of ${named.length} not inside [${maskAttribute}].` })
    const shown = states.filter(state => state === 'recoloured').length
    if (shown > 0) found.push({ rule: 'masked', message: `"${selector}": ${shown} of ${named.length} inside [${maskAttribute}] but drawn by a "color" in a style attribute.` })
  }
  for (const wanted of rules.content ?? []) {
    if (typeof wanted === 'string') {
      if (!drawnText(root).includes(collapsed(wanted))) found.push({ rule: 'content', message: `the text "${wanted}" is not on the board.` })
      continue
    }
    const named = select(wanted.selector)
    if (named.length === 0) found.push({ rule: 'content', message: `"${wanted.selector}" names no element.` })
    else if (wanted.matches !== undefined && !named.some(node => new RegExp(wanted.matches!).test(drawnText(node)))) found.push({ rule: 'content', message: `no "${wanted.selector}" has text matching /${wanted.matches}/.` })
  }
  return found
}

// ---- one board

/** Board text as it goes into a report: on one line, with no control character to forge another or drive a terminal, and cut short. */
const printable = (text: string, length = 200): string => {
  const line = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
  return line.length > length ? `${line.slice(0, length)}…` : line
}

export type Frame = { w: number; h: number }
export type BoardInput = {
  board: string
  source: string
  frame?: Frame
  rules?: BoardRules
  settings?: LintSettings
  tokens: Set<string>
  /** The board's committed copy, or undefined when the snapshot keeps none. */
  committed?: string
  /** The text of a stylesheet the board links, by its href; undefined for one that is not the folder's. */
  stylesheet?: (href: string) => string | undefined
}

/**
 * One board's findings, and its raw values that could not be compared: with a committed copy, a value that is no
 * token and not in the copy is a finding; with none there is nothing to tell new from old, so every value that is no
 * token is a warning (`uncompared`) instead.
 */
export const lintBoard = (input: BoardInput): { findings: Finding[]; uncompared: string[] } => {
  const root = parse(input.source) as unknown as Node
  const all = placed(root)
  // Read from the parsed tree, so a commented-out link hides nothing.
  const linked = all.flatMap(({ node }) => (node.tagName === 'link' && (attr(node, 'rel') ?? '').toLowerCase() === 'stylesheet' ? [input.stylesheet?.(attr(node, 'href') ?? '') ?? ''] : []))
  const css = [...linked, ...all.filter(({ node }) => node.tagName === 'style').map(({ node }) => rawText(node))].join('\n')
  const before = new Set(input.committed === undefined ? [] : rawValues(input.committed).map(v => v.value))
  const fresh = [...new Map(rawValues(input.source).filter(v => !input.tokens.has(v.value) && !before.has(v.value)).map(v => [v.value, v.written])).values()]
  const found: { rule: LintRule; message: string }[] = [
    ...(input.rules === undefined ? [] : boardRuleFindings({ root, all, rules: input.rules, maskAttribute: input.settings?.maskAttribute ?? DEFAULT_MASK_ATTRIBUTE, frame: input.frame, css })),
    ...unlabelledFields(all).map(message => ({ rule: 'unlabelled-field' as const, message })),
    ...clickableDivs(all).map(message => ({ rule: 'clickable-div' as const, message })),
    ...[...new Set(emails(root, input.settings?.emailDomains ?? []))].map(message => ({ rule: 'email' as const, message })),
    ...(input.committed === undefined ? [] : fresh.map(written => ({ rule: 'raw-value' as const, message: `${written} is not a token and not in the committed copy.` }))),
  ]
  return { findings: found.map(f => ({ board: printable(input.board), rule: f.rule, message: printable(f.message) })), uncompared: input.committed === undefined ? fresh.map(value => printable(value)) : [] }
}

// ---- a folder

/** `Board.TCK-1.dc.html`, a ticket's prototype of `Board.dc.html`. */
const PROTOTYPE_COPY = /\.[a-z]{2,6}-\d+(?=\.dc\.html$)/i
const baseName = (board: string) => board.replace(PROTOTYPE_COPY, '')

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A read of the folder, refused with the reason when it cannot be done. */
const reading = <T>(from: string, read: () => T): T => {
  try {
    return read()
  } catch (error) {
    throw new SnapshotError(`${from} cannot be read: ${(error as Error).message}`)
  }
}

const json = (text: string, name: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    throw new SnapshotError(`${name} is not JSON.`)
  }
}

export type LintResult = { boards: number; findings: Finding[]; warnings: string[] }

/**
 * The boards of a folder saved from the canvas (`project/canvas.json` and `project/<Board>.dc.html`): every board it
 * holds, or the ones named. Refuses, before checking any, a folder it cannot read, a board named that the folder does
 * not hold, and a board with rules that no canvas or snapshot knows.
 */
export const lintFolder = (config: Config, from: string, named?: readonly string[]): LintResult => {
  if (!existsSync(from)) throw new SnapshotError(`${from} was not found.`)
  // Only the folder's own regular files are read, so no name or link can lead out of it.
  const files = new Set(reading(from, () => readFiles(from)))
  if (!files.has('canvas.json')) throw new SnapshotError(`${from}/project/canvas.json was not read: save the canvas's page index and boards to the folder first.`)
  const read = (path: string) => reading(from, () => readFileSync(join(from, 'project', path), 'utf8'))
  const canvas = json(read('canvas.json'), `${from}/project/canvas.json`)
  if (!isRecord(canvas) || !isRecord(canvas.boards)) throw new SnapshotError(`${from}/project/canvas.json has no "boards" object.`)
  const frames = new Map(Object.entries(canvas.boards).flatMap(([file, entry]) => (isRecord(entry) && typeof entry.w === 'number' && typeof entry.h === 'number' ? [[file, { w: entry.w, h: entry.h }] as const] : [])))
  const listed = Object.keys(canvas.boards)
  const held = [...files].filter(path => !path.includes('/') && path.endsWith('.dc.html')).sort()

  const snapshots = snapshotConfigs(config).map(c => project(c))
  const recorded = snapshots.flatMap(p => p.metas().map(m => m.file))
  const rules = config.lint?.boards ?? {}
  // A rule for a new board may be known only by its prototype, before it is folded in.
  const known = new Set([...listed, ...held, ...recorded].flatMap(file => [file, baseName(file)]))
  const unknownRules = Object.keys(rules).filter(board => !known.has(board))
  if (unknownRules.length > 0) throw new SnapshotError(`"lint.boards" names ${unknownRules.join(', ')}: no such board on the canvas or in a snapshot.`)

  for (const board of named ?? [])
    if (!held.includes(board)) throw new SnapshotError(listed.includes(board) ? `${board} is on the canvas but ${from}/project/${board} was not read.` : `There is no board "${board}" in ${from}.`)
  const checked = named ?? held
  if (checked.length === 0) throw new SnapshotError(`${from}/project holds no board (*.dc.html), so there is nothing to check.`)

  const main = project(config)
  const tokensText = files.has(config.tokens) ? read(config.tokens) : existsSync(main.file('tokens.json')) ? main.read('tokens.json') : undefined
  if (tokensText === undefined) throw new SnapshotError(`There are no tokens to hold raw values to: ${from}/project/${config.tokens} was not read and the snapshot has no tokens.json.`)
  const tokens = tokenValues(json(tokensText, config.tokens))

  const warnings: string[] = []
  const findings = checked.flatMap(board => {
    const source = read(board)
    const committed = snapshots.map(p => p.copy(board) ?? p.copy(baseName(board))).find(copy => copy !== undefined)
    const stylesheet = (href: string) => (files.has(posix.normalize(href)) ? read(posix.normalize(href)) : undefined)
    const boardRules = rules[board] ?? rules[baseName(board)]
    const frame = frames.get(board)
    const result = lintBoard({ board, source, tokens, stylesheet, ...(frame === undefined ? {} : { frame }), ...(boardRules === undefined ? {} : { rules: boardRules }), ...(config.lint === undefined ? {} : { settings: config.lint }), ...(committed === undefined ? {} : { committed }) })
    if (result.uncompared.length > 0) warnings.push(`${board}: raw-value: there is no committed copy to compare with, so these may be new or old: ${result.uncompared.join(', ')}.`)
    return result.findings
  })
  if (named === undefined) {
    const unread = listed.filter(board => !held.includes(board))
    const ruled = unread.filter(board => (rules[board] ?? rules[baseName(board)]) !== undefined)
    if (ruled.length > 0) warnings.push(`not checked, though "lint.boards" has rules for them: ${ruled.join(', ')} (not read into the folder).`)
  }
  return { boards: checked.length, findings, warnings }
}
