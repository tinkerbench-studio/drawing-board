// Edits one container of a JSON text in place: the entries it does not touch keep their bytes, however they were
// written, which parsing and writing the whole document again would not. The text must already have parsed. Pure.

/** One entry of an object or array: its key or index, where it starts (at its key), where its value starts and ends. */
export type Entry = { id: string | number; from: number; at: number; end: number }

const space = (text: string, at: number) => {
  while (/\s/.test(text[at] ?? '')) at++
  return at
}

const stringEnd = (text: string, at: number) => {
  for (at++; text[at] !== '"'; at++) if (text[at] === '\\') at++
  return at + 1
}

const valueEnd = (text: string, at: number) => {
  if (text[at] === '"') return stringEnd(text, at)
  if (text[at] !== '{' && text[at] !== '[') {
    while (at < text.length && !/[\s,\]}]/.test(text[at]!)) at++
    return at
  }
  let depth = 0
  do {
    if (text[at] === '"') at = stringEnd(text, at) - 1
    else if (text[at] === '{' || text[at] === '[') depth++
    else if (text[at] === '}' || text[at] === ']') depth--
    at++
  } while (depth > 0)
  return at
}

/** The entries of `text`, the text of one object or array, from its opening bracket to its closing one. */
export const entries = (text: string): Entry[] => {
  const object = text[0] === '{'
  const found: Entry[] = []
  let at = space(text, 1)
  while (at < text.length - 1) {
    const from = at
    let id: string | number = found.length
    if (object) {
      const keyEnd = stringEnd(text, at)
      id = JSON.parse(text.slice(at, keyEnd)) as string
      at = space(text, space(text, keyEnd) + 1)
    }
    const end = valueEnd(text, at)
    found.push({ id, from, at, end })
    at = space(text, end)
    if (text[at] === ',') at = space(text, at + 1)
  }
  return found
}

/** How a document is indented: its unit (empty for a compact one), so new entries look like the old ones. */
export const indentOf = (text: string): string => /^([ \t]+)\S/m.exec(text)?.[1] ?? ''

/** A value written as the document writes one, for a place `depth` containers deep. */
export const render = (value: unknown, unit: string, depth: number): string => JSON.stringify(value, null, unit).replace(/\n/g, `\n${unit.repeat(depth)}`)

/** One `"key": value` entry of an object. */
export const member = (key: string, value: string, unit: string): string => `${JSON.stringify(key)}:${unit === '' ? '' : ' '}${value}`

/**
 * `text` (an object or array, `depth` containers deep) without the entries `drop` names, with the values `set` gives
 * and the entries `add` (each a value, or a `member`) at the end. Every other entry is copied as it was written.
 */
export const splice = (text: string, unit: string, depth: number, change: { drop?: ReadonlySet<string | number>; set?: ReadonlyMap<string | number, string>; add?: readonly string[] }): string => {
  const { drop, set, add = [] } = change
  const found = entries(text)
  const newline = (at: number) => (unit === '' ? '' : `\n${unit.repeat(at)}`)
  const first = found[0]
  const lead = first === undefined ? newline(depth + 1) : text.slice(1, first.from)
  const tail = first === undefined ? newline(depth) : text.slice(found.at(-1)!.end, -1)
  const between = found.length > 1 ? text.slice(found[0]!.end, found[1]!.from) : `,${lead}`
  const kept = found.flatMap(e => {
    if (drop?.has(e.id)) return []
    const value = set?.get(e.id)
    return [value === undefined ? text.slice(e.from, e.end) : text.slice(e.from, e.at) + value]
  })
  const all = [...kept, ...add]
  return all.length === 0 ? `${text[0]}${text.at(-1)}` : `${text[0]}${lead}${all.join(between)}${tail}${text.at(-1)}`
}
