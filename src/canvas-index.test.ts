// `prototype`, `fold-in` and `clean-up` through the CLI, on throwaway folders read from a canvas.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const cli = fileURLToPath(new URL('./cli.ts', import.meta.url))
const run = (cwd: string, args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' })

/** A folder read from a canvas, its `project/` holding these files. */
const folder = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'drawing-board-index-'))
  mkdirSync(join(dir, 'project'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'project', name), text)
  return dir
}
const files = (dir: string) => Object.fromEntries(readdirSync(join(dir, 'project')).sort().map(n => [n, readFileSync(join(dir, 'project', n), 'utf8')]))
const index = (dir: string) => JSON.parse(files(dir)['canvas.json']!)
const json = (value: unknown) => JSON.stringify(value, null, 1)
const body = (text: string) => `<x-dc><p>${text} SECRET-CONTENT</p></x-dc>`

const main = () =>
  folder({
    'canvas.json': json({ v: 3, boards: { 'Settings.dc.html': { x: 0, y: 0, w: 800, h: 600, page: 'account', title: 'Settings' }, 'Help.dc.html': { x: 0, y: 720, w: 800, h: 400, page: 'account' } }, order: ['Settings.dc.html', 'Help.dc.html'], pages: [{ id: 'account', name: 'Account' }] }),
    'Settings.dc.html': body('old settings'),
  })

const prototypes = () => folder({ 'canvas.json': json({ v: 3, boards: {}, order: [], pages: [{ id: 'TCK-0', name: 'TCK-0 (naming)' }] }) })

/** Runs a command that must refuse: exit 1, the cause on stderr, nothing printed and every file of each folder as it was. */
const refuses = (args: string[], cause: RegExp, dirs: string[]) => {
  const before = dirs.map(files)
  const out = run(dirs[0]!, args)
  expect(out.stderr).toMatch(cause)
  expect(out.status).toBe(1)
  expect(out.stdout).toBe('')
  expect(dirs.map(files)).toEqual(before)
}

/** A canvas.json of `count` boards, none of them read. */
const many = (count: number, extra: Record<string, unknown> = {}) => ({ ...Object.fromEntries(Array.from({ length: count }, (_, n) => [`B${n}.dc.html`, { x: 0, y: n, w: 1, h: 1, page: 'account' }])), ...extra })

describe('prototype', () => {
  it("adds the ticket's page and a copy of each board, taking it and its size from the canvas read", () => {
    const from = prototypes()
    const source = main()
    const out = run(from, ['prototype', '--from', from, '--source', source, '--ticket', 'TCK-45', '--boards', 'Settings.dc.html', '--name', 'TCK-45 Settings'])
    expect(out.stderr).toBe('')
    expect(out.stdout).toBe('publish project/canvas.json\npublish project/Settings.TCK-45.dc.html\n')
    expect(index(from).pages).toEqual([
      { id: 'TCK-0', name: 'TCK-0 (naming)' },
      { id: 'TCK-45', name: 'TCK-45 Settings' },
    ])
    expect(index(from).boards).toEqual({ 'Settings.TCK-45.dc.html': { x: 0, y: 0, w: 800, h: 600, page: 'TCK-45', title: 'Settings' } })
    expect(index(from).order).toEqual(['Settings.TCK-45.dc.html'])
    expect(files(from)['Settings.TCK-45.dc.html']).toBe(body('old settings'))
    expect(files(source)).toEqual(files(main()))
  })

  it('keeps a copy already drawn, adds a new screen at the size given, under the last, and changes nothing the second time', () => {
    const from = prototypes()
    writeFileSync(join(from, 'project/Settings.TCK-45.dc.html'), body('drawn'))
    writeFileSync(join(from, 'project/New.TCK-45.dc.html'), body('new screen'))
    const args = ['prototype', '--from', from, '--source', main(), '--ticket', 'TCK-45', '--boards', 'Settings.dc.html,New.TCK-45.dc.html', '--size', '390x800']
    expect(run(from, args).stderr).toBe('')
    expect(files(from)['Settings.TCK-45.dc.html']).toBe(body('drawn'))
    expect(index(from).boards['New.TCK-45.dc.html']).toEqual({ x: 0, y: 720, w: 390, h: 800, page: 'TCK-45' })
    const once = files(from)
    expect(run(from, args).stdout).toBe('publish project/Settings.TCK-45.dc.html\npublish project/New.TCK-45.dc.html\n')
    expect(files(from)).toEqual(once)
  })

  it('never copies the board over a drawn copy the index already lists, read or not', () => {
    const from = folder({ 'canvas.json': json({ boards: { 'Settings.TCK-45.dc.html': { x: 0, y: 0, w: 800, h: 600, page: 'TCK-45' } }, pages: [{ id: 'TCK-45' }] }) })
    const source = main()
    writeFileSync(join(source, 'project/Help.dc.html'), body('help'))
    const out = run(from, ['prototype', '--from', from, '--source', source, '--ticket', 'TCK-45', '--boards', 'Settings.dc.html,Help.dc.html'])
    expect(out.stderr).toBe('')
    expect(out.stdout).toBe('publish project/canvas.json\npublish project/Help.TCK-45.dc.html\n')
    expect(Object.keys(files(from))).toEqual(['Help.TCK-45.dc.html', 'canvas.json'])
  })

  it('works on the main canvas itself, and on a shared page with --page', () => {
    const from = main()
    expect(run(from, ['prototype', '--from', from, '--ticket', 'TCK-45', '--page', 'prototypes', '--boards', 'Settings.dc.html']).stderr).toBe('')
    expect(index(from).boards['Settings.TCK-45.dc.html']).toMatchObject({ page: 'prototypes', w: 800 })
    expect(index(from).pages.at(-1)).toEqual({ id: 'prototypes', name: 'prototypes' })
  })

  it('refuses a board it has no file for', () => {
    const from = prototypes()
    refuses(['prototype', '--from', from, '--ticket', 'TCK-45', '--boards', 'Gone.dc.html', '--size', '1x1'], /Missing board file.*Gone\.TCK-45\.dc\.html/, [from])
  })

  it("refuses a name clash: a copy on another page, a page that already names the ticket, a name that differs only in case, a page's name taken", () => {
    const listed = folder({ 'canvas.json': json({ boards: { 'Settings.TCK-45.dc.html': { w: 1, h: 1, page: 'other' } } }), 'Settings.TCK-45.dc.html': body('a') })
    refuses(['prototype', '--from', listed, '--ticket', 'TCK-45', '--boards', 'Settings.dc.html'], /Name clash: Settings\.TCK-45\.dc\.html is already on the page "other"/, [listed])
    const paged = folder({ 'canvas.json': json({ boards: {}, pages: [{ id: 'p1', name: 'TCK-45 old' }] }), 'S.TCK-45.dc.html': body('a') })
    refuses(['prototype', '--from', paged, '--ticket', 'TCK-45', '--boards', 'S.dc.html', '--size', '1x1'], /Name clash: the page "p1" already names TCK-45/, [paged])
    const cased = folder({ 'canvas.json': json({ boards: { 'settings.TCK-45.dc.html': { w: 1, h: 1, page: 'TCK-45' } }, pages: [{ id: 'TCK-45' }] }), 'Settings.TCK-45.dc.html': body('a') })
    refuses(['prototype', '--from', cased, '--ticket', 'TCK-45', '--boards', 'Settings.dc.html', '--size', '1x1'], /differ only in case/, [cased])
    const mentioned = folder({ 'canvas.json': json({ boards: {}, pages: [{ id: 'TCK-9', name: 'TCK-9 follows TCK-45' }] }), 'S.TCK-45.dc.html': body('a') })
    expect(run(mentioned, ['prototype', '--from', mentioned, '--ticket', 'TCK-45', '--boards', 'S.dc.html', '--size', '1x1']).stderr).toBe('')
    const titled = prototypes()
    writeFileSync(join(titled, 'project/S.TCK-45.dc.html'), body('a'))
    refuses(['prototype', '--from', titled, '--ticket', 'TCK-45', '--boards', 'S.dc.html', '--size', '1x1', '--name', 'tck-0 (NAMING)'], /Name clash: the page "TCK-0" is already named/, [titled])
  })

  it('refuses a result over 512 files, and takes one of exactly 512', () => {
    // canvas.json and the tokens count too: 509 boards and the new one make 512.
    const at = (count: number) => folder({ 'canvas.json': json({ boards: many(count) }), 'S.TCK-45.dc.html': body('a') })
    const args = (from: string) => ['prototype', '--from', from, '--ticket', 'TCK-45', '--boards', 'S.dc.html', '--size', '1x1']
    const fits = at(509)
    expect(run(fits, args(fits)).stderr).toBe('')
    const over = at(510)
    refuses(args(over), /Too many files: the canvas would hold 513, over its limit of 512/, [over])
  })

  it('refuses a board name or a ticket key that could leave the folder, and a board it cannot size', () => {
    const from = prototypes()
    writeFileSync(join(from, 'project/S.TCK-45.dc.html'), body('a'))
    for (const name of ['../../etc/passwd', '../x.dc.html', '/tmp/x.dc.html', 'a/b.dc.html']) refuses(['prototype', '--from', from, '--ticket', 'TCK-45', '--boards', name], /is not a board file name/, [from])
    refuses(['prototype', '--from', from, '--ticket', '../TCK-45', '--boards', 'S.dc.html'], /is not a ticket key/, [from])
    refuses(['prototype', '--from', from, '--ticket', 'TCK-45', '--boards', 'S.dc.html'], /pass --size/, [from])
  })

  it('runs on a prototypes canvas that the config names', () => {
    const from = prototypes()
    writeFileSync(join(from, 'drawing-board.config.json'), json({ canvases: [{ id: 'main', role: 'main', artifact: 'https://claude.ai/artifact/m' }, { id: 'prototypes', role: 'prototypes', artifact: 'https://claude.ai/artifact/p' }] }))
    writeFileSync(join(from, 'project/S.TCK-45.dc.html'), body('a'))
    for (const args of [['prototype', '--boards', 'S.dc.html', '--size', '1x1'], ['clean-up']]) expect(run(from, [...args, '--from', from, '--ticket', 'TCK-45']).stderr).toBe('')
  })

  it('refuses a flag it does not take, and an index whose lists are not lists', () => {
    const from = shared()
    for (const flag of ['--page=prototypes', '--pgae', '--canvas']) refuses(['clean-up', '--from', from, '--ticket', 'TCK-45', flag, 'prototypes'], /is not a flag here/, [from])
    for (const [key, value] of [['pages', null], ['order', {}], ['notes', []]] as const) {
      const bad = folder({ 'canvas.json': json({ boards: { 'S.TCK-45.dc.html': { w: 1, h: 1, page: 'TCK-45' } }, [key]: value }) })
      refuses(['clean-up', '--from', bad, '--ticket', 'TCK-45'], new RegExp(`"${key}" is not a`), [bad])
    }
  })

  it('never reads or writes through a link in the folder', () => {
    const outside = join(folder({ 'secret.dc.html': 'outside' }), 'project/secret.dc.html')
    const source = folder({ 'canvas.json': json({ boards: { 'S.dc.html': { w: 1, h: 1 } } }) })
    symlinkSync(outside, join(source, 'project/S.dc.html'))
    const from = prototypes()
    refuses(['prototype', '--from', from, '--source', source, '--ticket', 'TCK-45', '--boards', 'S.dc.html'], /Missing board file/, [from])
    symlinkSync(outside, join(from, 'project/T.TCK-45.dc.html'))
    writeFileSync(join(source, 'project/T.dc.html'), body('t'))
    expect(run(from, ['prototype', '--from', from, '--source', source, '--ticket', 'TCK-45', '--boards', 'T.dc.html', '--size', '1x1']).stderr).toBe('')
    expect(readFileSync(outside, 'utf8')).toBe('outside')
  })
})

/** The prototypes canvas once TCK-45 is agreed: a changed board and a new screen. */
const agreed = () =>
  folder({
    'canvas.json': json({
      boards: { 'Settings.TCK-45.dc.html': { x: 0, y: 0, w: 800, h: 640, page: 'TCK-45', title: 'Settings draft' }, 'Keys.TCK-45.dc.html': { x: 0, y: 760, w: 390, h: 500, page: 'TCK-45', title: 'Keys', is_interactive: true } },
      pages: [{ id: 'TCK-45', name: 'TCK-45' }],
    }),
    'Settings.TCK-45.dc.html': body('new settings'),
    'Keys.TCK-45.dc.html': body('keys'),
  })

const foldIn = (from: string, source: string, boards: string, more: string[] = []) => ['fold-in', '--from', from, '--source', source, '--ticket', 'TCK-45', '--page', 'account', '--boards', boards, ...more]

describe('fold-in', () => {
  it("gives a board already there the copy's text and size, keeping its place and title", () => {
    const from = folder({ 'canvas.json': json({ boards: { 'Settings.dc.html': { x: 900, y: 40, w: 800, h: 600, page: 'account', title: 'Settings' } }, order: ['Settings.dc.html'], pages: [{ id: 'account' }] }), 'Settings.dc.html': body('old') })
    const source = agreed()
    const out = run(from, foldIn(from, source, 'Settings.dc.html'))
    expect(out.stderr).toBe('')
    expect(out.stdout).toBe('publish project/canvas.json\npublish project/Settings.dc.html\n')
    expect(index(from).boards).toEqual({ 'Settings.dc.html': { x: 900, y: 40, w: 800, h: 640, page: 'account', title: 'Settings' } })
    expect(index(from).order).toEqual(['Settings.dc.html'])
    expect(files(from)['Settings.dc.html']).toBe(body('new settings'))
    expect(files(source)).toEqual(files(agreed()))
  })

  it('puts a new board on the page, under what it holds, and moves a grown board that would cover another', () => {
    const from = main()
    const out = run(from, foldIn(from, agreed(), 'Keys.dc.html,Settings.TCK-45.dc.html'))
    expect(out.stderr).toBe('')
    expect(out.stdout).toBe('publish project/canvas.json\npublish project/Keys.dc.html\npublish project/Settings.dc.html\n')
    expect(index(from).boards['Keys.dc.html']).toEqual({ x: 0, y: 1240, w: 390, h: 500, page: 'account', title: 'Keys', is_interactive: true })
    expect(index(from).boards['Settings.dc.html']).toEqual({ x: 0, y: 0, w: 800, h: 640, page: 'account', title: 'Settings' })
    expect(index(from).order).toEqual(['Settings.dc.html', 'Help.dc.html', 'Keys.dc.html'])
    const grown = folder({ 'canvas.json': json({ boards: { 'Settings.dc.html': { x: 0, y: 0, w: 800, h: 600, page: 'account' }, 'Help.dc.html': { x: 0, y: 620, w: 800, h: 400, page: 'account' } }, pages: [{ id: 'account' }] }) })
    expect(run(grown, foldIn(grown, agreed(), 'Settings.dc.html')).stderr).toBe('')
    expect(index(grown).boards['Settings.dc.html']).toMatchObject({ x: 0, y: 1140, h: 640 })
  })

  it('moves a board from another page, adds a new flow page with --name, and folds from the same canvas', () => {
    const from = folder({
      'canvas.json': json({ boards: { 'S.dc.html': { x: 5, y: 5, w: 1, h: 1, page: 'old' }, 'S.TCK-45.dc.html': { x: 0, y: 0, w: 2, h: 3, page: 'TCK-45' } }, pages: [{ id: 'old' }, { id: 'TCK-45' }] }),
      'S.dc.html': body('old'),
      'S.TCK-45.dc.html': body('new'),
    })
    const out = run(from, ['fold-in', '--from', from, '--ticket', 'TCK-45', '--page', 'keys', '--name', 'Your keys', '--boards', 'S.dc.html'])
    expect(out.stderr).toBe('')
    expect(index(from).boards['S.dc.html']).toEqual({ x: 0, y: 0, w: 2, h: 3, page: 'keys' })
    expect(index(from).boards['S.TCK-45.dc.html']).toEqual({ x: 0, y: 0, w: 2, h: 3, page: 'TCK-45' })
    expect(index(from).pages.at(-1)).toEqual({ id: 'keys', name: 'Your keys' })
    expect(files(from)['S.dc.html']).toBe(body('new'))
  })

  it('refuses a board with no agreed copy, and a copy that imports a copy', () => {
    const from = main()
    refuses(foldIn(from, agreed(), 'Settings.dc.html,Help.dc.html'), /Missing board file: project\/Help\.TCK-45\.dc\.html/, [from])
    const source = agreed()
    writeFileSync(join(source, 'project/Settings.TCK-45.dc.html'), '<dc-import name="Keys.TCK-45"></dc-import>')
    refuses(foldIn(from, source, 'Settings.dc.html'), /Missing board file: Settings\.TCK-45\.dc\.html imports Keys\.TCK-45/, [from])
  })

  it("refuses a name clash: a page's name taken, a board of another canvas, a board on another ticket's prototype page", () => {
    const from = main()
    refuses(['fold-in', '--from', from, '--source', agreed(), '--ticket', 'TCK-45', '--page', 'keys', '--name', 'Account', '--boards', 'Keys.dc.html'], /Name clash: the page "account" is already named "Account"/, [from])
    const theirs = folder({ 'canvas.json': json({ boards: { 'Keys.dc.html': { w: 1, h: 1, page: 'TCK-9' } }, pages: [{ id: 'account' }, { id: 'TCK-9' }] }) })
    refuses(foldIn(theirs, agreed(), 'Keys.dc.html'), /Name clash: Keys\.dc\.html is on the prototype page "TCK-9"/, [theirs])
    const project = main()
    mkdirSync(join(project, 'ref/boards'), { recursive: true })
    writeFileSync(join(project, 'ref/boards/Keys.meta.json'), json({ file: 'Keys.dc.html', w: 1, h: 1 }))
    writeFileSync(join(project, 'drawing-board.config.json'), json({ canvases: [{ id: 'main', role: 'main', artifact: 'https://claude.ai/artifact/m' }, { id: 'reference', role: 'reference', artifact: 'https://claude.ai/artifact/r', snapshot: 'ref' }] }))
    refuses(foldIn(project, agreed(), 'Keys.dc.html'), /Name clash: Keys\.dc\.html is already a board of the canvas "reference"/, [project])
  })

  it('refuses a result over 512 files', () => {
    const from = folder({ 'canvas.json': json({ boards: many(510), pages: [{ id: 'account' }] }) })
    refuses(foldIn(from, agreed(), 'Keys.dc.html'), /Too many files: the canvas would hold 513/, [from])
  })

  it('refuses a prototype page, an unknown page with no --name, and no --page', () => {
    const from = main()
    refuses(['fold-in', '--from', from, '--source', agreed(), '--ticket', 'TCK-45', '--page', 'TCK-9', '--name', 'x', '--boards', 'Keys.dc.html'], /is a prototype page/, [from])
    refuses(['fold-in', '--from', from, '--source', agreed(), '--ticket', 'TCK-45', '--page', 'keys', '--boards', 'Keys.dc.html'], /no page "keys"/, [from])
    refuses(['fold-in', '--from', from, '--source', agreed(), '--ticket', 'TCK-45', '--boards', 'Keys.dc.html'], /Usage: drawing-board fold-in/, [from])
  })
})

/** Two tickets on one prototypes canvas, written unevenly, so a rewrite of the whole file would show. */
const OTHER = {
  board: '"Settings.TCK-46.dc.html":{"w":1,  "h":2,"page":"TCK-46","title":"Caf\\u00e9 1.50","x":0.0,"y":0}',
  shared: '"Old.TCK-46.dc.html": { "page": "prototypes", "w": 1e2, "h": 2 }',
  note: '"theirs": {"page":"TCK-46","text":"Differs from TCK-45"}',
  sharedNote: '"both": { "page": "prototypes", "text": "TCK-45 and tck-46" }',
  quoted: '"said": {"page":"TCK-46","text":"a \\"} ] , {\\" b"}',
  page: '{ "id":"TCK-46" , "name":"TCK-46 theirs" }',
}
const shared = () =>
  folder({
    'canvas.json': `{
  "v": 3,
  "boards": {
    "Settings.TCK-45.dc.html": {"w": 1, "h": 1, "page": "TCK-45"},
    ${OTHER.board},
    "NewScreen.dc.html": {"w": 1, "h": 1, "page": "TCK-45"},
    ${OTHER.shared},
    "Mine.TCK-45.dc.html": {"w": 1, "h": 1, "page": "prototypes"}
  },
  "order": ["Settings.TCK-45.dc.html", "Settings.TCK-46.dc.html", "NewScreen.dc.html", "Old.TCK-46.dc.html", "Mine.TCK-45.dc.html"],
  "pages": [
    {"id": "TCK-45"},
    ${OTHER.page},
    {"id": "prototypes"}
  ],
  "notes": {
    "mine": {"page": "TCK-45", "text": "draft"},
    ${OTHER.note},
    "pointer": {"page": "prototypes", "text": "See Mine.TCK-45 for TCK-45"},
    "screen": {"page": "prototypes", "text": "NewScreen is a draft"},
    ${OTHER.sharedNote},
    ${OTHER.quoted}
  }
}
`,
    'Settings.TCK-45.dc.html': body('mine'),
    'Mine.TCK-45.dc.html': body('mine'),
    'Settings.TCK-46.dc.html': body('theirs'),
  })

describe('clean-up', () => {
  it("removes the ticket's page, copies and notes and leaves every other entry byte for byte", () => {
    const from = shared()
    const out = run(from, ['clean-up', '--from', from, '--ticket', 'TCK-45', '--page', 'prototypes'])
    expect(out.stderr).toBe('')
    expect(out.stdout).toBe('publish project/canvas.json\ndelete project/Mine.TCK-45.dc.html\ndelete project/NewScreen.dc.html\ndelete project/Settings.TCK-45.dc.html\n')
    expect(files(from)).toEqual({
      'Settings.TCK-46.dc.html': body('theirs'),
      'canvas.json': `{
  "v": 3,
  "boards": {
    ${OTHER.board},
    ${OTHER.shared}
  },
  "order": ["Settings.TCK-46.dc.html", "Old.TCK-46.dc.html"],
  "pages": [
    ${OTHER.page},
    {"id": "prototypes"}
  ],
  "notes": {
    ${OTHER.note},
    ${OTHER.sharedNote},
    ${OTHER.quoted}
  }
}
`,
    })
  })

  it('leaves a shared page’s notes alone with no --page, and empties a list it takes everything from', () => {
    const from = shared()
    expect(run(from, ['clean-up', '--from', from, '--ticket', 'TCK-45']).stderr).toBe('')
    expect(Object.keys(index(from).notes)).toEqual(['theirs', 'pointer', 'screen', 'both', 'said'])
    const only = folder({ 'canvas.json': json({ boards: { 'S.TCK-45.dc.html': { w: 1, h: 1, page: 'TCK-45' } }, order: ['S.TCK-45.dc.html'], pages: [{ id: 'TCK-45' }] }) })
    expect(run(only, ['clean-up', '--from', only, '--ticket', 'TCK-45']).stderr).toBe('')
    expect(index(only)).toEqual({ boards: {}, order: [], pages: [] })
  })

  it('does not take TCK-4 for TCK-45', () => {
    const from = shared()
    refuses(['clean-up', '--from', from, '--ticket', 'TCK-4', '--page', 'prototypes'], /holds nothing of TCK-4\./, [from])
  })

  it('refuses when a board that stays imports one it would remove', () => {
    const from = shared()
    writeFileSync(join(from, 'project/Settings.TCK-46.dc.html'), '<dc-import name="NewScreen"></dc-import>')
    refuses(['clean-up', '--from', from, '--ticket', 'TCK-45'], /Missing board file: Settings\.TCK-46\.dc\.html imports NewScreen\.dc\.html/, [from])
  })

  it('sees an import behind an attribute that holds a >, and none in a comment', () => {
    const from = shared()
    writeFileSync(join(from, 'project/Settings.TCK-46.dc.html'), '<dc-import hint="a > b" name="NewScreen"></dc-import>')
    refuses(['clean-up', '--from', from, '--ticket', 'TCK-45'], /Settings\.TCK-46\.dc\.html imports NewScreen\.dc\.html/, [from])
    const source = agreed()
    writeFileSync(join(source, 'project/Settings.TCK-45.dc.html'), "<dc-import hint='a > b' name='Keys.TCK-45'></dc-import>")
    const to = main()
    refuses(foldIn(to, source, 'Settings.dc.html'), /imports Keys\.TCK-45,/, [to])
    writeFileSync(join(from, 'project/Settings.TCK-46.dc.html'), '<!-- <dc-import name="NewScreen"> -->')
    expect(run(from, ['clean-up', '--from', from, '--ticket', 'TCK-45']).stderr).toBe('')
  })

  it('takes a token such as col-4 for no ticket, in a note or a file name', () => {
    const from = folder({
      'canvas.json': json({
        boards: { 'Grid.col-4.dc.html': { w: 1, h: 1, page: 'TCK-45' } },
        pages: [{ id: 'TCK-45' }, { id: 'shared' }],
        notes: { gap: { page: 'shared', text: 'TCK-45: gap is space-4, was step-2, utf-8' } },
      }),
    })
    expect(run(from, ['clean-up', '--from', from, '--ticket', 'TCK-45', '--page', 'shared']).stderr).toBe('')
    expect(index(from)).toEqual({ boards: {}, pages: [{ id: 'shared' }], notes: {} })
  })

  it('knows another project’s ticket from a copy alone', () => {
    const canvas = (page: string) => folder({ 'canvas.json': json({ boards: { 'A.TCK-45.dc.html': { w: 1, h: 1, page: 'TCK-45' }, 'B.NOK-12.dc.html': { w: 1, h: 1, page } }, pages: [{ id: 'TCK-45' }, { id: 'shared' }], notes: { waits: { page: 'shared', text: 'TCK-45 waits for NOK-12' } } }) })
    const from = canvas('shared')
    expect(run(from, ['clean-up', '--from', from, '--ticket', 'TCK-45', '--page', 'shared']).stderr).toBe('')
    expect(Object.keys(index(from).notes)).toEqual(['waits'])
    const mixed = canvas('TCK-45')
    refuses(['clean-up', '--from', mixed, '--ticket', 'TCK-45'], /Name clash: B\.NOK-12\.dc\.html is NOK-12's copy/, [mixed])
  })

  it('reads an import beside an unpaired apostrophe', () => {
    const from = shared()
    writeFileSync(join(from, 'project/Settings.TCK-46.dc.html'), "<dc-import data-x=it's name=\"NewScreen\"></dc-import>")
    refuses(['clean-up', '--from', from, '--ticket', 'TCK-45'], /imports NewScreen\.dc\.html/, [from])
  })

  it('takes a title for no import, and lets a removed board import another', () => {
    const from = shared()
    writeFileSync(join(from, 'project/Settings.TCK-46.dc.html'), '<div title="NewScreen" class="NewScreen">x</div>')
    writeFileSync(join(from, 'project/Mine.TCK-45.dc.html'), '<dc-import name="./NewScreen"></dc-import>')
    expect(run(from, ['clean-up', '--from', from, '--ticket', 'TCK-45']).stderr).toBe('')
  })

  it("refuses a name clash: another ticket's copy on the ticket's page", () => {
    const from = folder({ 'canvas.json': json({ boards: { 'S.TCK-46.dc.html': { w: 1, h: 1, page: 'TCK-45' } } }) })
    refuses(['clean-up', '--from', from, '--ticket', 'TCK-45'], /Name clash: S\.TCK-46\.dc\.html is TCK-46's copy/, [from])
  })

  it('refuses a result still over 512 files', () => {
    const from = folder({ 'canvas.json': json({ boards: many(511, { 'S.TCK-45.dc.html': { w: 1, h: 1, page: 'TCK-45' } }) }), 'S.TCK-45.dc.html': body('a') })
    refuses(['clean-up', '--from', from, '--ticket', 'TCK-45'], /Too many files: the canvas would hold 513/, [from])
  })

  it('refuses to delete a board whose name is a path, and a folder with no index', () => {
    const from = folder({ 'canvas.json': json({ boards: { '../../x.dc.html': { w: 1, h: 1, page: 'TCK-45' } } }) })
    refuses(['clean-up', '--from', from, '--ticket', 'TCK-45'], /is not a board file name/, [from])
    const empty = folder({})
    refuses(['clean-up', '--from', empty, '--ticket', 'TCK-45'], /canvas\.json was not found/, [empty])
  })
})

describe('the index commands', () => {
  it('never publish: their code reaches the disk only, with no network or process to do it with', () => {
    for (const name of ['canvas-index.ts', 'json-splice.ts']) {
      const source = readFileSync(new URL(name, import.meta.url), 'utf8')
      expect([...source.matchAll(/from '([^']+)'/g)].map(m => m[1]).filter(m => !m!.startsWith('./')), name).toEqual([])
      expect(source, name).not.toMatch(/\bfetch\(|\bimport\(/)
    }
  })

  it('are in the usage text', () => {
    const usage = run(tmpdir(), []).stderr
    for (const command of ['prototype', 'fold-in', 'clean-up']) expect(usage).toContain(`drawing-board ${command} --from <folder>`)
  })
})
