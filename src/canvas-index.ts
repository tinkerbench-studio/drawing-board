// `drawing-board prototype | fold-in | clean-up`: the edits a design change makes to a canvas's page index,
// `project/canvas.json`, on a folder read from the canvas. Each plans the files to write and delete, checks the
// result and refuses before anything is written. Nothing here publishes: the session does, with what it prints.
// Pure; cli.ts reads and writes.
import { entries, indentOf, member, render, splice } from './json-splice.ts'
import { SnapshotError } from './sample.ts'
import { countCanvasFiles } from './snapshot.ts'

/** A folder read from a canvas: the files under its `project/`, and the text of one of them. */
export type ReadFolder = { paths: readonly string[]; read: (path: string) => string }
/** What a command changes, as paths under `project/`: the files to write and publish, and the files to delete. */
export type IndexPlan = { write: Record<string, string>; publish: string[]; delete: string[] }

type Json = Record<string, unknown>
type Board = Json & { page?: string; x?: number; y?: number; w?: number; h?: number }
type Page = Json & { id: string; name?: string }
type Index = { text: string; boards: Record<string, Board>; pages: Page[]; notes: Record<string, Json>; order: string[] }

const INDEX = 'canvas.json'
const GAP = 120

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A board name that is a file in `project/` itself: no folder, so it can never be written or deleted elsewhere. */
const BOARD_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*\.dc\.html$/
const TICKET_KEY = /^[A-Za-z]{2,6}-\d+$/
const SUFFIX = /\.([A-Za-z]{2,6}-\d+)\.dc\.html$/

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** `key` as a word of `text`: `TCK-4` is not in `TCK-45`. */
const names = (text: string, key: string) => new RegExp(`(?<![A-Za-z0-9])${escape(key)}(?!\\d)`, 'i').test(text)
const ticketsIn = (text: string) => [...text.matchAll(/(?<![A-Za-z0-9])[A-Za-z]{2,6}-\d+/g)].map(m => m[0].toUpperCase())
const prefixOf = (key: string) => key.split('-')[0]!.toUpperCase()

const checkTicket = (ticket: string) => {
  if (!TICKET_KEY.test(ticket)) throw new SnapshotError(`"${ticket}" is not a ticket key, such as TCK-45.`)
}
const checkName = (file: string) => {
  if (!BOARD_NAME.test(file)) throw new SnapshotError(`"${file}" is not a board file name (<Board>.dc.html, with no folder).`)
  return file
}

const copyName = (file: string, ticket: string) => `${baseName(file, ticket).replace(/\.dc\.html$/, '')}.${ticket}.dc.html`
const baseName = (file: string, ticket: string) => file.replace(new RegExp(`\\.${escape(ticket)}(?=\\.dc\\.html$)`), '')

/** The index of a folder read from a canvas. */
const readIndex = (folder: ReadFolder, from: string): Index => {
  if (!folder.paths.includes(INDEX)) throw new SnapshotError(`${from}/project/${INDEX} was not found: read the canvas into ${from} first.`)
  const text = folder.read(INDEX)
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new SnapshotError(`${from}/project/${INDEX} is not JSON.`)
  }
  if (!isRecord(raw) || !isRecord(raw.boards) || !Object.values(raw.boards).every(isRecord)) throw new SnapshotError(`${from}/project/${INDEX} has no "boards" object.`)
  for (const [key, fits, what] of [['pages', Array.isArray, 'list'], ['order', Array.isArray, 'list'], ['notes', isRecord, 'object']] as const) {
    if (raw[key] !== undefined && !fits(raw[key])) throw new SnapshotError(`${from}/project/${INDEX}: "${key}" is not a ${what}.`)
  }
  return {
    text,
    boards: raw.boards as Record<string, Board>,
    pages: ((raw.pages ?? []) as unknown[]).filter(isRecord) as Page[],
    notes: Object.fromEntries(Object.entries((raw.notes ?? {}) as Json).filter(([, n]) => isRecord(n))) as Record<string, Json>,
    order: ((raw.order ?? []) as unknown[]).filter((f): f is string => typeof f === 'string'),
  }
}

/** Changes to the index's text. A board in `boards` is added whole, or has only the fields given set. */
type Change = { boards?: Record<string, Board>; dropBoards?: ReadonlySet<string>; addPage?: Page; dropPage?: string; dropNotes?: ReadonlySet<string> }

const editIndex = (index: Index, change: Change): string => {
  const start = index.text.indexOf('{')
  const end = index.text.lastIndexOf('}') + 1
  const top = index.text.slice(start, end)
  const unit = indentOf(index.text)
  const set = new Map<string, string>()
  const add: string[] = []
  const found = new Map(entries(top).map(e => [e.id, top.slice(e.at, e.end)]))
  const edit = (key: string, empty: '{}' | '[]', how: (text: string) => string) => {
    const before = found.get(key)
    const after = how(before ?? empty)
    if (before === undefined) {
      if (after !== empty) add.push(member(key, after, unit))
    } else if (after !== before) set.set(key, after)
  }
  const changed = change.boards ?? {}
  const dropped = change.dropBoards ?? new Set<string>()

  edit('boards', '{}', text => {
    const fields = new Map<string, string>()
    const added: string[] = []
    const old = new Map(entries(text).map(e => [e.id, text.slice(e.at, e.end)]))
    for (const [file, board] of Object.entries(changed)) {
      const entry = old.get(file)
      if (entry === undefined) {
        added.push(member(file, render(board, unit, 2), unit))
        continue
      }
      const have = new Set(entries(entry).map(e => e.id))
      const replaced = new Map<string, string>()
      const more: string[] = []
      for (const [key, value] of Object.entries(board)) {
        if (!have.has(key)) more.push(member(key, render(value, unit, 3), unit))
        else if (JSON.stringify(index.boards[file]![key]) !== JSON.stringify(value)) replaced.set(key, render(value, unit, 3))
      }
      if (replaced.size > 0 || more.length > 0) fields.set(file, splice(entry, unit, 2, { set: replaced, add: more }))
    }
    return fields.size === 0 && added.length === 0 && dropped.size === 0 ? text : splice(text, unit, 1, { set: fields, add: added, drop: dropped })
  })

  // A canvas with no order gets none: one listing only the new boards would not be the canvas's order.
  if (found.has('order')) edit('order', '[]', text => {
    const list = JSON.parse(text) as unknown[]
    const added = Object.keys(changed).filter(f => index.boards[f] === undefined && !list.includes(f))
    const drop = new Set(list.flatMap((f, at) => (dropped.has(f as string) ? [at] : [])))
    return added.length === 0 && drop.size === 0 ? text : splice(text, unit, 1, { drop, add: added.map(f => render(f, unit, 2)) })
  })

  edit('pages', '[]', text => {
    const list = JSON.parse(text) as unknown[]
    const drop = new Set(list.flatMap((p, at) => (isRecord(p) && p.id === change.dropPage ? [at] : [])))
    return change.addPage === undefined && drop.size === 0 ? text : splice(text, unit, 1, { drop, add: change.addPage === undefined ? [] : [render(change.addPage, unit, 2)] })
  })

  edit('notes', '{}', text => ((change.dropNotes?.size ?? 0) === 0 ? text : splice(text, unit, 1, { drop: change.dropNotes! })))

  if (set.size === 0 && add.length === 0) return index.text
  return index.text.slice(0, start) + splice(top, unit, 0, { set, add }) + index.text.slice(end)
}

/**
 * The checks every command runs on its result, before anything is written: each board new to the index has a file,
 * no two boards' names differ only in case, a new page takes no other page's name, and the canvas holds no more
 * than `limit` files (counted as `status` counts them, from the index and the files read).
 */
const checkResult = (input: { before: Index; after: string; folder: ReadFolder; write: Record<string, string>; deleted: readonly string[]; tokens: string; limit: number }) => {
  const canvas = JSON.parse(input.after) as { boards: Json; pages?: Page[] }
  const gone = new Set(input.deleted)
  const paths = [...new Set([...input.folder.paths, ...Object.keys(input.write)])].filter(p => !gone.has(p))
  const boards = Object.keys(canvas.boards)
  const added = boards.filter(f => input.before.boards[f] === undefined)
  for (const file of added) if (!paths.includes(file)) throw new SnapshotError(`Missing board file: ${file} would be listed, but project/${file} is not there.`)
  for (const file of added) {
    const other = boards.find(f => f !== file && f.toLowerCase() === file.toLowerCase())
    if (other !== undefined) throw new SnapshotError(`Name clash: ${file} and ${other} differ only in case.`)
  }
  const pages = canvas.pages ?? []
  for (const page of pages.filter(p => !input.before.pages.some(b => b.id === p.id))) {
    const name = String(page.name ?? page.id).toLowerCase()
    const other = pages.find(p => p.id !== page.id && String(p.name ?? p.id).toLowerCase() === name)
    if (other !== undefined) throw new SnapshotError(`Name clash: the page "${other.id}" is already named "${page.name ?? page.id}".`)
  }
  const { files } = countCanvasFiles(canvas, input.tokens, paths)
  if (files > input.limit) throw new SnapshotError(`Too many files: the canvas would hold ${files}, over its limit of ${input.limit}.`)
}

/** What a tag holds after its name, up to its closing `>`: one inside a quoted value does not end it, and a stray quote elsewhere starts none. */
const TAG_BODY = `(?:=\\s*(?:"[^"]*"|'[^']*')|=(?!\\s*["'])|[^>=])*`

/** The boards a board's source imports, by name: what its `dc-import` and `x-import` tags point at, outside comments. */
const importedBy = (source: string): string[] =>
  [...source.replace(/<!--[\s\S]*?-->/g, '').matchAll(new RegExp(`<(?:dc|x)-import\\b(${TAG_BODY})>`, 'g'))].flatMap(tag =>
    [...tag[1]!.matchAll(/(?<![\w-])(?:name|from|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(a => (a[1] ?? a[2])!.replace(/^\.\//, '').replace(/\.dc\.html$/, '')),
  )

/** Where a board of this size goes on a page: under everything already on it. */
const below = (boards: Record<string, Board>, page: string) => {
  const bottoms = Object.values(boards)
    .filter(b => b.page === page)
    .map(b => (b.y ?? 0) + (b.h ?? 0))
  return { x: 0, y: bottoms.length === 0 ? 0 : Math.max(...bottoms) + GAP }
}

type Common = { from: string; folder: ReadFolder; ticket: string; tokens: string; limit: number; prototype: RegExp }

/** Whether a page is for prototypes, by its id and name, as a snapshot decides it. */
const isPrototype = (pages: readonly Page[], id: string, prototype: RegExp) => prototype.test(`${id} ${pages.find(p => p.id === id)?.name ?? ''}`)

/**
 * Adds the ticket's page (its id the ticket key, or the shared page `page`) and a `<Board>.<KEY>.dc.html` for each
 * board to the index. A copy already in the folder is used as it is; one that is not is copied from `source` (a read
 * of the canvas holding the board; the folder itself when left out). Its size is the source board's, else `size`.
 */
export const prototypePlan = (input: Common & { source?: { from: string; folder: ReadFolder }; boards: readonly string[]; page?: string; name?: string; size?: { w: number; h: number } }): IndexPlan => {
  checkTicket(input.ticket)
  const index = readIndex(input.folder, input.from)
  const source = input.source === undefined ? { index, folder: input.folder } : { index: readIndex(input.source.folder, input.source.from), folder: input.source.folder }
  const pageId = input.page ?? input.ticket
  const hasPage = index.pages.some(p => p.id === pageId)
  if (input.page === undefined && !hasPage) {
    // Its id names the ticket, or its name opens with it: a name that only mentions the ticket is another's page.
    const other = index.pages.find(p => names(p.id, input.ticket) || names(String(p.name ?? '').split(/\s/)[0]!, input.ticket))
    if (other !== undefined) throw new SnapshotError(`Name clash: the page "${other.id}" already names ${input.ticket}.`)
  }
  const boards: Record<string, Board> = {}
  const write: Record<string, string> = {}
  const publish: string[] = []
  const placed = { ...index.boards }
  for (const file of new Set(input.boards.map(f => copyName(checkName(f), input.ticket)))) {
    const base = baseName(file, input.ticket)
    const listed = index.boards[file]
    if (listed !== undefined && listed.page !== pageId) throw new SnapshotError(`Name clash: ${file} is already on the page "${listed.page ?? 'none'}".`)
    // A copy the index already lists is the canvas's drawn one, read or not: copying the board again would undo it.
    if (!input.folder.paths.includes(file) && listed === undefined) {
      if (source.folder.paths.includes(base)) write[file] = source.folder.read(base)
      else throw new SnapshotError(`Missing board file: neither project/${file} nor ${base} to copy it from is there.`)
    }
    if (input.folder.paths.includes(file) || write[file] !== undefined) publish.push(file)
    if (listed !== undefined) continue
    const like = source.index.boards[base] ?? index.boards[base]
    const w = like?.w ?? input.size?.w
    const h = like?.h ?? input.size?.h
    if (w === undefined || h === undefined) throw new SnapshotError(`${file} has no size: ${base} is not in the index read, so pass --size <width>x<height>.`)
    const title = typeof like?.title === 'string' ? { title: like.title } : {}
    const interactive = like?.is_interactive === undefined ? {} : { is_interactive: like.is_interactive }
    const board = { ...below(placed, pageId), w, h, page: pageId, ...title, ...interactive }
    boards[file] = board
    placed[file] = board
  }
  const addPage = hasPage ? undefined : { id: pageId, name: input.name ?? pageId }
  const after = editIndex(index, { boards, ...(addPage === undefined ? {} : { addPage }) })
  if (after !== index.text) {
    write[INDEX] = after
    publish.unshift(INDEX)
  }
  checkResult({ before: index, after, folder: input.folder, write, deleted: [], tokens: input.tokens, limit: input.limit })
  return { write, publish, delete: [] }
}

/**
 * Puts the agreed boards on the page `page` of the main canvas's index, each under its own name, from the ticket's
 * copy in `source` (the read of the prototypes canvas; the folder itself when left out). A board already on the
 * canvas takes the copy's text and size and keeps its place on that page unless it would then cover another; a new
 * one goes under what the page holds. `elsewhere` is the board names of the other canvases, by canvas id.
 */
export const foldInPlan = (input: Common & { source?: { from: string; folder: ReadFolder }; boards: readonly string[]; page: string; name?: string; elsewhere?: Record<string, readonly string[]> }): IndexPlan => {
  checkTicket(input.ticket)
  const index = readIndex(input.folder, input.from)
  const source = input.source === undefined ? { index, folder: input.folder } : { index: readIndex(input.source.folder, input.source.from), folder: input.source.folder }
  const hasPage = index.pages.some(p => p.id === input.page)
  if (!hasPage && input.name === undefined) throw new SnapshotError(`The index has no page "${input.page}": name a page it has, or pass --name <title> to add it.`)
  const addPage = hasPage ? undefined : { id: input.page, name: input.name! }
  if (isPrototype(addPage === undefined ? index.pages : [...index.pages, addPage], input.page, input.prototype)) throw new SnapshotError(`"${input.page}" is a prototype page: fold the boards into their flow's page.`)
  const boards: Record<string, Board> = {}
  const write: Record<string, string> = {}
  const publish: string[] = []
  const placed = { ...index.boards }
  for (const file of new Set(input.boards.map(f => baseName(checkName(f), input.ticket)))) {
    const copy = copyName(file, input.ticket)
    const from = source.folder.paths.includes(copy) ? copy : source.index.boards[file]?.page === input.ticket && source.folder.paths.includes(file) ? file : undefined
    if (from === undefined) throw new SnapshotError(`Missing board file: project/${copy} is not in ${input.source?.from ?? input.from}.`)
    const listed = index.boards[file]
    if (listed === undefined) {
      const other = Object.entries(input.elsewhere ?? {}).find(([, files]) => files.includes(file))
      if (other !== undefined) throw new SnapshotError(`Name clash: ${file} is already a board of the canvas "${other[0]}".`)
    } else if (listed.page !== undefined && listed.page !== input.ticket && isPrototype(index.pages, listed.page, input.prototype)) throw new SnapshotError(`Name clash: ${file} is on the prototype page "${listed.page}".`)
    const text = source.folder.read(from)
    const imported = importedBy(text).find(name => name.endsWith(`.${input.ticket}`))
    if (imported !== undefined) throw new SnapshotError(`Missing board file: ${from} imports ${imported}, a prototype copy that will not be there: import it under its own name.`)
    if (!input.folder.paths.includes(file) || input.folder.read(file) !== text) {
      write[file] = text
      publish.push(file)
    }
    const like = source.index.boards[from] ?? listed
    if (typeof like?.w !== 'number' || typeof like.h !== 'number') throw new SnapshotError(`${from} is not in the index of ${input.source?.from ?? input.from}, so its size is not known.`)
    const { w, h } = like
    const here = listed?.page === input.page
    const covers = here && Object.entries(placed).some(([other, b]) => other !== file && b.page === input.page && (listed.x ?? 0) < (b.x ?? 0) + (b.w ?? 0) && (b.x ?? 0) < (listed.x ?? 0) + w && (listed.y ?? 0) < (b.y ?? 0) + (b.h ?? 0) && (b.y ?? 0) < (listed.y ?? 0) + h)
    const place = here && !covers ? { x: listed.x ?? 0, y: listed.y ?? 0 } : below(Object.fromEntries(Object.entries(placed).filter(([other]) => other !== file)), input.page)
    const interactive = like.is_interactive === undefined ? {} : { is_interactive: like.is_interactive }
    const title = listed === undefined && typeof like.title === 'string' ? { title: like.title } : {}
    const board = { ...place, w, h, page: input.page, ...title, ...interactive }
    boards[file] = board
    placed[file] = { ...listed, ...board }
  }
  const after = editIndex(index, { boards, ...(addPage === undefined ? {} : { addPage }) })
  if (after !== index.text) {
    write[INDEX] = after
    publish.unshift(INDEX)
  }
  checkResult({ before: index, after, folder: input.folder, write, deleted: [], tokens: input.tokens, limit: input.limit })
  return { write, publish, delete: [] }
}

/**
 * Takes the ticket's work out of an index: its page, the boards on it, its `.<KEY>.dc.html` copies wherever they are,
 * and the notes on its page. On the shared page `page`, which stays, also the notes that name the ticket or one of
 * its copies and no other ticket. Every other entry is left byte for byte.
 */
export const cleanUpPlan = (input: Common & { page?: string }): IndexPlan => {
  checkTicket(input.ticket)
  const index = readIndex(input.folder, input.from)
  const own = (file: string) => SUFFIX.exec(file)?.[1]
  // A word such as `col-4` is shaped like a key: it is another ticket's only under the prefix of a ticket the canvas knows.
  // It knows the tickets its pages name and its copies are named for (in capitals, as keys are written: `.col-4` is no copy).
  const copies = Object.keys(index.boards).flatMap(f => own(f) ?? []).filter(key => key === key.toUpperCase())
  const prefixes = new Set([input.ticket, ...copies, ...index.pages.flatMap(p => ticketsIn(`${p.id} ${String(p.name ?? '').split(/\s/)[0]}`))].map(prefixOf))
  const anothers = (key: string) => key.toUpperCase() !== input.ticket.toUpperCase() && prefixes.has(prefixOf(key))
  const drop = new Set<string>()
  for (const [file, board] of Object.entries(index.boards)) {
    const ticket = own(file)
    if (board.page === input.ticket && ticket !== undefined && anothers(ticket)) throw new SnapshotError(`Name clash: ${file} is ${ticket}'s copy but is on ${input.ticket}'s page: move it off first.`)
    if (ticket === input.ticket || board.page === input.ticket) drop.add(checkName(file))
  }
  const dropNotes = new Set(
    Object.entries(index.notes).flatMap(([id, note]) => {
      if (note.page === input.ticket) return [id]
      if (input.page === undefined || note.page !== input.page) return []
      const text = typeof note.text === 'string' ? note.text : ''
      const named = names(text, input.ticket) || [...drop].some(f => text.includes(f.replace(/\.dc\.html$/, '')))
      return named && !ticketsIn(text).some(anothers) ? [id] : []
    }),
  )
  const hasPage = index.pages.some(p => p.id === input.ticket)
  if (drop.size === 0 && dropNotes.size === 0 && !hasPage) throw new SnapshotError(`The index holds nothing of ${input.ticket}.`)
  for (const file of Object.keys(index.boards)) {
    if (drop.has(file) || !input.folder.paths.includes(file)) continue
    const imported = new Set(importedBy(input.folder.read(file)))
    for (const gone of drop) if (imported.has(gone.replace(/\.dc\.html$/, ''))) throw new SnapshotError(`Missing board file: ${file} imports ${gone}, which would be removed.`)
  }
  const after = editIndex(index, { dropBoards: drop, dropNotes, ...(hasPage ? { dropPage: input.ticket } : {}) })
  const deleted = [...drop].sort()
  const write = { [INDEX]: after }
  checkResult({ before: index, after, folder: input.folder, write, deleted, tokens: input.tokens, limit: input.limit })
  return { write, publish: [INDEX], delete: deleted }
}

/** What a command prints: the files to publish and to delete, a line each, as paths on the canvas. */
export const planLines = (plan: IndexPlan): string[] => [...plan.publish.map(f => `publish project/${f}`), ...plan.delete.map(f => `delete project/${f}`)]
