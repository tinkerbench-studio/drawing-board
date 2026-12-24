// `drawing-board lint`: each rule passing and failing, and the CLI end to end on a throwaway project.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { parseConfig, type BoardRules, type LintSettings } from './config.ts'
import { lintBoard, tokenValues, type BoardInput } from './lint.ts'

const tokens = tokenValues({ color: { tokens: [{ name: 'ink', value: '#2C2C2A', usage: 'never #123456' }, { name: 'paper', value: '#fff' }] }, space: { tokens: [{ value: '8px' }, { value: '1rem' }] }, shadow: { tokens: [{ value: '0 2px 4px rgba(0, 0, 0, 0.5)' }] } })
const lint = (source: string, extra: Partial<BoardInput> = {}) => lintBoard({ board: 'A.dc.html', source, tokens, committed: '', ...extra })
/** The messages of one rule. */
const of = (rule: string, source: string, extra: Partial<BoardInput> = {}) => lint(source, extra).findings.filter(f => f.rule === rule).map(f => f.message)
const ruled = (rule: 'size' | 'masked' | 'content', source: string, rules: BoardRules, extra: Partial<BoardInput> = {}) => of(rule, source, { rules, ...extra })

describe('size', () => {
  const rules = { size: { w: 390, h: 844 } }
  it('passes a frame of the size', () => {
    expect(ruled('size', '', rules, { frame: { w: 390, h: 844 } })).toEqual([])
  })
  it('reports another size, and a board canvas.json does not place', () => {
    expect(ruled('size', '', rules, { frame: { w: 390, h: 800 } })).toEqual(['the frame is 390x800, not 390x844.'])
    expect(ruled('size', '', rules)).toEqual(['the frame is not in canvas.json, not 390x844.'])
  })
})

describe('masked', () => {
  const style = '<style>[data-mask]{color:transparent!important;background:#2C2C2A!important}</style>'
  const rules = { masked: ['[data-sample="trip.ref"]'] }
  it('passes an element that is, or is inside, a marked one that the style hides', () => {
    expect(ruled('masked', `${style}<b data-sample="trip.ref" data-mask>A1</b>`, rules)).toEqual([])
    expect(ruled('masked', `${style}<p data-mask><b data-sample="trip.ref">A1</b></p>`, rules)).toEqual([])
  })
  it('reports an element not marked, and a selector that names nothing', () => {
    expect(ruled('masked', `${style}<b data-sample="trip.ref" data-mask>A1</b><b data-sample="trip.ref">A1</b>`, rules)).toEqual(['"[data-sample="trip.ref"]": 1 of 2 not inside [data-mask].'])
    expect(ruled('masked', `${style}<b data-mask>A1</b>`, rules)).toEqual(['"[data-sample="trip.ref"]" names no element.'])
  })
  it('reports a mark no style hides', () => {
    const marked = '<b data-sample="trip.ref" data-mask>A1</b>'
    for (const css of ['', '<style>[data-mask]{color:#2C2C2A;background:#2C2C2A}</style>', '<style>[data-mask]{color:transparent}</style>', '<style>[data-mask]{color:transparent;background:none}</style>', '<style>[data-mask] b{color:transparent;background:#2C2C2A}</style>']) {
      expect(ruled('masked', css + marked, rules), css).toEqual(['no style rule for [data-mask] sets "color: transparent" and a background, so nothing marked is hidden.'])
    }
  })
  it('does not count a style rule inside an at-rule, or a commented-out one', () => {
    const marked = '<b data-sample="trip.ref" data-mask>A1</b>'
    const rule = '[data-mask]{color:transparent;background:#2C2C2A}'
    for (const css of [`@media print { ${rule} }`, `@supports (a:b) { @media print { ${rule} } }`, `/* ${rule} */`]) expect(ruled('masked', `<style>${css}</style>${marked}`, rules), css).toHaveLength(1)
    expect(ruled('masked', `<style>@import url(x.css); @media print { a{b:c} } ${rule}</style>${marked}`, rules)).toEqual([])
  })
  it('reports text inside a mask that a style attribute colours itself', () => {
    const shown = ['"[data-sample="trip.ref"]": 1 of 1 inside [data-mask] but drawn by a "color" in a style attribute.']
    expect(ruled('masked', `${style}<p data-mask><b data-sample="trip.ref" style="color:#2C2C2A">A1</b></p>`, rules)).toEqual(shown)
    expect(ruled('masked', `${style}<p data-mask data-sample="trip.ref"><i style="color:#2C2C2A">A1</i></p>`, rules)).toEqual(shown)
    expect(ruled('masked', `${style}<p data-mask data-sample="trip.ref" style="color:#2C2C2A"><i style="color:inherit">A1</i></p>`, rules)).toEqual([])
  })
  it('reads the mark it is told, and a linked stylesheet', () => {
    const extra = { settings: { maskAttribute: 'data-personal' }, stylesheet: (href: string) => (href === 'a.css' ? '[data-personal]{color:transparent;background-color:#2C2C2A}' : undefined) }
    const marked = '<b data-sample="trip.ref" data-personal>A1</b>'
    expect(ruled('masked', `<link rel="stylesheet" href="a.css">${marked}`, rules, extra)).toEqual([])
    expect(ruled('masked', `<!-- <link rel="stylesheet" href="a.css"> -->${marked}`, rules, extra)).toHaveLength(1)
  })
})

describe('content', () => {
  const rules: BoardRules = { content: ['Trip id', { selector: '.sent dd', matches: '^01[0-9a-z]{4}$' }] }
  it('passes the text and the matching element', () => {
    expect(ruled('content', '<dl class="sent"><dt>Trip\n id</dt><dd>other</dd><dd>01ab2c</dd></dl>', rules)).toEqual([])
  })
  it('keeps blocks apart and words split by inline elements together, whatever the spacing wanted', () => {
    expect(ruled('content', '<p>Trip</p><p><b>i</b>d</p>', { content: ['Trip  id'] })).toEqual([])
    expect(ruled('content', '<p>Trip</p><p>id</p>', { content: ['Tripid'] })).toHaveLength(1)
  })
  it('reads text through any inline element, and apart at a line break', () => {
    const source = '<p>Sent on <time>Monday</time>.</p><p>01<wbr>ab<sc-if><del>2c</del></sc-if></p>one<br>two'
    expect(ruled('content', source, { content: ['Sent on Monday.', { selector: 'p', matches: '^01ab2c$' }, 'one two'] })).toEqual([])
  })
  it('reports text that is not drawn, text that does not match and a selector that names nothing', () => {
    expect(ruled('content', '<style>/* Trip id */</style><p aria-label="Trip id"></p>', rules)).toEqual(['the text "Trip id" is not on the board.', '".sent dd" names no element.'])
    expect(ruled('content', '<dl class="sent"><dt>Trip id</dt><dd>gone</dd></dl>', rules)).toEqual(['no ".sent dd" has text matching /^01[0-9a-z]{4}$/.'])
  })
})

describe('unlabelled-field', () => {
  it('passes a field with a label of any kind, and what is not a field to fill', () => {
    const source =
      '<label>Name <input></label><label for="e">Email</label><input id="e"><input aria-label="Search"><span id="h">Kind</span><select aria-labelledby="h"></select><textarea title="Notes"></textarea><input type="hidden"><input type="submit" value="Go">'
    expect(of('unlabelled-field', source)).toEqual([])
  })
  it('passes a field whose label is named by an image or an icon', () => {
    expect(of('unlabelled-field', '<label><img alt="Search"><input></label><label><svg><title>Find</title></svg><input></label><label for="q"><img alt="Query"></label><input id="q">')).toEqual([])
  })
  it('reports a field with none', () => {
    const source = '<input type="email" placeholder="you"><label for="gone">Email</label><input id="e"><label><select><option>One</option></select></label><textarea aria-label=" "></textarea><input aria-labelledby="nothing">'
    expect(of('unlabelled-field', source)).toEqual(['<input type="email" placeholder="you"> has no label.', '<input id="e"> has no label.', '<select> has no label.', '<textarea> has no label.', '<input> has no label.'])
  })
})

describe('clickable-div', () => {
  it('passes a button, a link and a plain div', () => {
    expect(of('clickable-div', '<button onClick="{{ go }}">Go</button><a href="#" onclick="x()">Go</a><div>Go</div>')).toEqual([])
  })
  it('reports a div that is clicked or says it is a button or a link', () => {
    expect(of('clickable-div', '<div class="card" onClick="{{ go }}">Open the trip</div><div role="button"></div><div role="link"></div>')).toEqual([
      'a clickable <div class="card"> ("Open the trip"): use a <button> or an <a>.',
      'a clickable <div>: use a <button> or an <a>.',
      'a clickable <div>: use a <button> or an <a>.',
    ])
  })
})

describe('email', () => {
  it('passes example domains, the domains it is told, and an image named like an address', () => {
    const source = '<p>a@example.com b@mail.example.org c@x.test d@acme.example e@y.invalid</p><img src="logo@2x.png"><a href="mailto:help@ACME.com">Help</a><style>@media screen{}</style>'
    expect(of('email', source, { settings: { emailDomains: ['acme.com'] } })).toEqual([])
  })
  it('reports any other, in text, in an attribute or in the board data, once each', () => {
    const source = '<p>jo@gmail.com jo@gmail.com</p><input aria-label="x" value="sam@work.co.uk"><script type="text/x-dc" data-dc-script data-props="{&quot;to&quot;:&quot;kim@notexample.com&quot;}">const a = "lee@test.io"</script>'
    expect(of('email', source)).toEqual(['jo@gmail.com is not on an example domain.', 'sam@work.co.uk is not on an example domain.', 'kim@notexample.com is not on an example domain.', 'lee@test.io is not on an example domain.'])
  })
})

describe('raw-value', () => {
  const messages = (...written: string[]) => written.map(w => `${w} is not a token and not in the committed copy.`)
  it('passes tokens however they are written, zero, percentages, variables and names that only look like values', () => {
    const source =
      '<style>#add{color:#2c2c2a;margin:-8px 0 0px;width:50%}@media (max-width:600px){a{padding:1rem}}b{box-shadow:0 2px 4px #00000080;background:url(#fade) var(--ink);font:8px "Red Hat"}</style><p style="color:white;background:rgb(255,255,255);border-color:currentColor">#123456 red 9px</p><svg fill="none" stroke="#FFFFFF"></svg>'
    expect(of('raw-value', source)).toEqual([])
  })
  it('reports a colour or size that is no token, in a style rule, a style attribute or SVG paint', () => {
    const source = '<style>a{color:#123456;margin:13px}</style><p style="border:1px solid red;--x:hsl(1 2% 3%)">x</p><svg><path fill="#abc"/></svg>'
    expect(of('raw-value', source)).toEqual(messages('#123456', '13px', 'red', '1px', 'hsl(1 2% 3%)', '#abc'))
  })
  it('does not read a token file name or usage note as a token', () => {
    expect(of('raw-value', '<p style="color:#123456"></p>')).toEqual(messages('#123456'))
  })
  it('reports only what the committed copy does not already hold', () => {
    const committed = '<p style="color:#ABCDEF;margin:13px"></p>'
    expect(of('raw-value', '<p style="color:#abcdefff;margin:13.0px;padding:15px"></p>', { committed })).toEqual(messages('15px'))
  })
  it('with no committed copy, reports nothing and lists every raw value as one it could not compare', () => {
    const result = lint('<p style="color:#2c2c2a;margin:13px;padding:13px"></p>', { committed: undefined })
    expect(result.findings).toEqual([])
    expect(result.uncompared).toEqual(['13px'])
  })
})

describe('what a report says of a board', () => {
  it('is one line with no control character, cut short', () => {
    const [found] = lint(`<input name="x&#10;Linted 1 board: no problems.&#27;[2J${'y'.repeat(300)}">`).findings
    expect(found!.message).not.toMatch(/[\u0000-\u001f]/)
    expect(found!.message.length).toBeLessThanOrEqual(201)
  })
})

describe('the lint setting', () => {
  const read = (value: unknown) => () => parseConfig(JSON.stringify({ lint: value }), '/p')
  it('is read as written', () => {
    const settings: LintSettings = { maskAttribute: 'data-personal', emailDomains: ['acme.com'], boards: { 'A.dc.html': { size: { w: 1, h: 2 }, masked: ['.a b'], content: ['x', { selector: 'dd', matches: '^1' }, { selector: 'dt' }] } } }
    expect(read(settings)().lint).toEqual(settings)
  })
  it('refuses a rule or setting it does not know, naming it', () => {
    expect(read({ boards: { 'A.dc.html': { sizes: {} } } })).toThrow(/lint\.boards\["A\.dc\.html"\]: "sizes" is not a rule \(size, masked, content\)/)
    expect(read({ rules: {} })).toThrow(/"lint\.rules" is not a lint setting/)
  })
  it('refuses a rule of the wrong shape, naming where', () => {
    for (const [rules, message] of [
      [{ size: { w: 1 } }, /size must be \{ "w"/],
      [{ masked: [] }, /masked must be a list with at least one entry/],
      [{ masked: ['a > b'] }, /masked: ">" is not a selector/],
      [{ content: [{ selector: 'a', text: 'x' }] }, /content: each entry is a text/],
      [{ content: [{ selector: 'a', matches: '(' }] }, /matches is not a regular expression/],
    ] as const)
      expect(read({ boards: { 'A.dc.html': rules } })).toThrow(message)
    expect(read({ maskAttribute: 'x]{' })).toThrow(/maskAttribute/)
    expect(read({ emailDomains: 'acme.com' })).toThrow(/emailDomains/)
  })
})

// ---- the command

const cli = fileURLToPath(new URL('./cli.ts', import.meta.url))
const write = (dir: string, path: string, text: string) => {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), text)
}
const run = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [cli, 'lint', ...args], { cwd, encoding: 'utf8' })

/** A project whose snapshot copies A, mapped to a story, and not B, mapped none; and a canvas read holding both. */
const fixture = (lintSetting: object = { boards: { 'B.dc.html': { size: { w: 10, h: 20 } } } }) => {
  const dir = mkdtempSync(join(tmpdir(), 'drawing-board-lint-'))
  const from = mkdtempSync(join(tmpdir(), 'drawing-board-lint-read-'))
  write(dir, '.drawing-board', JSON.stringify({ snapshot: 'canvas', lint: lintSetting }))
  write(dir, 'canvas/tokens.json', '{"color":{"tokens":[{"name":"ink","value":"#000"}]}}')
  write(dir, 'canvas/boards/A.map.json', '{"story":"L/A"}')
  write(dir, 'canvas/boards/A.meta.json', '{"file":"A.dc.html","w":10,"h":20}')
  write(dir, 'canvas/boards/A.dc.html', '<p style="margin:13px"></p>')
  write(dir, 'canvas/boards/B.map.json', '{"none":"not built"}')
  write(from, 'project/canvas.json', JSON.stringify({ boards: { 'A.dc.html': { w: 10, h: 20 }, 'B.dc.html': { w: 10, h: 20 } } }))
  write(from, 'project/A.dc.html', '<p style="margin:13px"></p>')
  write(from, 'project/B.dc.html', '<p style="color:#000"></p>')
  return { dir, from }
}
const everything = (dir: string) => (readdirSync(dir, { recursive: true }) as string[]).sort()

describe('drawing-board lint', () => {
  it('passes a folder with no problems, and writes nothing', () => {
    const { dir, from } = fixture()
    const before = [everything(dir), everything(from)]
    const result = run(dir, '--from', from)
    expect(result.stderr).toBe('')
    expect(result.stdout).toContain('Linted 2 boards: no problems.')
    expect(result.status).toBe(0)
    expect([everything(dir), everything(from)]).toEqual(before)
  })

  it('exits 1 naming each failing board and rule, a board mapped none too', () => {
    const { dir, from } = fixture()
    write(from, 'project/A.dc.html', '<p style="margin:13px;padding:7px"></p><input>')
    write(from, 'project/canvas.json', JSON.stringify({ boards: { 'A.dc.html': { w: 10, h: 20 }, 'B.dc.html': { w: 11, h: 20 } } }))
    const result = run(dir, '--from', from)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('- A.dc.html: unlabelled-field: <input> has no label.')
    expect(result.stderr).toContain('- A.dc.html: raw-value: 7px is not a token and not in the committed copy.')
    expect(result.stderr).toContain('- B.dc.html: size: the frame is 11x20, not 10x20.')
    expect(result.stderr).not.toContain('13px')
  })

  it('checks only the boards named', () => {
    const { dir, from } = fixture()
    write(from, 'project/A.dc.html', '<input>')
    const result = run(dir, '--from', from, '--boards', 'B.dc.html')
    expect(result.stdout).toContain('Linted 1 board: no problems.')
    expect(result.status).toBe(0)
    expect(run(dir, '--from', from, '--boards', 'B.dc.html,A.dc.html').status).toBe(1)
  })

  it('warns of the raw values of a board with no committed copy, and fails on them only with --strict', () => {
    const { dir, from } = fixture()
    write(from, 'project/B.dc.html', '<p style="margin:13px"></p>')
    const warned = run(dir, '--from', from)
    expect(warned.status).toBe(0)
    expect(warned.stderr).toContain('warning: B.dc.html: raw-value: there is no committed copy to compare with, so these may be new or old: 13px.')
    const strict = run(dir, '--from', from, '--strict')
    expect(strict.status).toBe(1)
    expect(strict.stderr).toContain('--strict: 1 warning is treated as an error.')
  })

  it("holds a ticket's prototype to its board's rules and committed copy", () => {
    const { dir, from } = fixture({ boards: { 'A.dc.html': { size: { w: 10, h: 20 } } } })
    write(from, 'project/canvas.json', JSON.stringify({ boards: { 'A.TCK-1.dc.html': { w: 9, h: 20 } } }))
    write(from, 'project/A.TCK-1.dc.html', '<p style="margin:13px;padding:7px"></p>')
    const result = run(dir, '--from', from, '--boards', 'A.TCK-1.dc.html')
    expect(result.stderr).toContain('- A.TCK-1.dc.html: size: the frame is 9x20, not 10x20.')
    expect(result.stderr).toContain('- A.TCK-1.dc.html: raw-value: 7px')
    expect(result.stderr).not.toContain('13px')
  })

  it("knows a new board's rules by its prototype alone", () => {
    const { dir, from } = fixture({ boards: { 'New.dc.html': { size: { w: 10, h: 20 } } } })
    write(from, 'project/canvas.json', JSON.stringify({ boards: { 'New.TCK-1.dc.html': { w: 9, h: 20 } } }))
    write(from, 'project/New.TCK-1.dc.html', '')
    const result = run(dir, '--from', from, '--boards', 'New.TCK-1.dc.html')
    expect(result.stderr).toContain('- New.TCK-1.dc.html: size: the frame is 9x20, not 10x20.')
  })

  it("gives a prototype's own rules over its board's", () => {
    const { dir, from } = fixture({ boards: { 'A.dc.html': { size: { w: 10, h: 20 } }, 'A.TCK-1.dc.html': { size: { w: 9, h: 20 } } } })
    write(from, 'project/canvas.json', JSON.stringify({ boards: { 'A.TCK-1.dc.html': { w: 9, h: 20 } } }))
    write(from, 'project/A.TCK-1.dc.html', '')
    expect(run(dir, '--from', from, '--boards', 'A.TCK-1.dc.html').status).toBe(0)
  })

  it('passes --strict when there is no warning', () => {
    const { dir, from } = fixture()
    expect(run(dir, '--from', from, '--strict').status).toBe(0)
  })

  it('warns of a board with rules that was not read into the folder', () => {
    const { dir } = fixture()
    const read = mkdtempSync(join(tmpdir(), 'drawing-board-lint-partial-'))
    write(read, 'project/canvas.json', JSON.stringify({ boards: { 'A.dc.html': { w: 10, h: 20 }, 'B.dc.html': { w: 10, h: 20 } } }))
    write(read, 'project/A.dc.html', '')
    expect(run(dir, '--from', read).stderr).toContain('warning: not checked, though "lint.boards" has rules for them: B.dc.html')
  })

  it("warns of an unread prototype whose board has rules", () => {
    const { dir, from } = fixture({ boards: { 'A.dc.html': { size: { w: 10, h: 20 } } } })
    write(from, 'project/canvas.json', JSON.stringify({ boards: { 'A.TCK-1.dc.html': { w: 10, h: 20 }, 'B.dc.html': { w: 10, h: 20 } } }))
    rmSync(join(from, 'project/A.dc.html'))
    expect(run(dir, '--from', from).stderr).toContain('has rules for them: A.TCK-1.dc.html')
  })

  it('takes the tokens from the folder when it holds them', () => {
    const { dir, from } = fixture()
    write(from, 'project/A.dc.html', '<p style="color:#111"></p>')
    write(from, 'project/tokens.json', '{"color":{"tokens":[{"name":"ink","value":"#111"}]}}')
    expect(run(dir, '--from', from, '--boards', 'A.dc.html').status).toBe(0)
  })

  it('reads a stylesheet a board links from the folder, and none outside it', () => {
    const { dir, from } = fixture({ boards: { 'B.dc.html': { masked: ['b'] } } })
    const hide = '[data-mask]{color:transparent;background:#000}'
    write(from, 'outside.css', hide)
    write(from, 'project/B.dc.html', '<link rel="stylesheet" href="../outside.css"><b data-mask>x</b>')
    expect(run(dir, '--from', from).stderr).toContain('B.dc.html: masked: no style rule')
    write(from, 'project/inside.css', hide)
    write(from, 'project/B.dc.html', '<link rel="stylesheet" href="./inside.css"><b data-mask>x</b>')
    expect(run(dir, '--from', from).status).toBe(0)
  })

  /** A refusal: exit 1 with its reason, nothing checked and nothing written. */
  const refuses = (dir: string, args: string[], reason: RegExp) => {
    const before = everything(dir)
    const result = run(dir, ...args)
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(reason)
    expect(result.stderr).not.toMatch(/^- /m)
    expect(result.stdout).toBe('')
    expect(everything(dir)).toEqual(before)
  }

  it('refuses a missing folder, and one with no canvas index', () => {
    const { dir } = fixture()
    refuses(dir, ['--from', join(dir, 'nowhere')], /nowhere was not found\./)
    refuses(dir, ['--from', dir], /project\/canvas\.json was not read/)
  })

  it('refuses a folder it cannot read, saying why', () => {
    const { dir, from } = fixture()
    // A board that is a link is not one of the folder's files, and a file where the folder should be cannot be listed.
    const broken = mkdtempSync(join(tmpdir(), 'drawing-board-lint-broken-'))
    writeFileSync(join(broken, 'project'), '')
    refuses(dir, ['--from', broken], /cannot be read: ENOTDIR/)
    write(from, 'project/canvas.json', 'not json')
    refuses(dir, ['--from', from], /canvas\.json is not JSON\./)
  })

  it('refuses when there are no tokens to hold raw values to', () => {
    const { dir, from } = fixture()
    rmSync(join(dir, 'canvas/tokens.json'))
    refuses(dir, ['--from', from], /There are no tokens to hold raw values to/)
  })

  it('refuses an unknown rule in the config', () => {
    const { dir, from } = fixture({ boards: { 'B.dc.html': { colour: true } } })
    refuses(dir, ['--from', from], /"colour" is not a rule/)
  })

  it('refuses a board name it does not know, whether asked for or given rules', () => {
    const { dir, from } = fixture()
    refuses(dir, ['--from', from, '--boards', 'A.dc.html,Z.dc.html'], /There is no board "Z\.dc\.html"/)
    refuses(dir, ['--from', from, '--boards', '../secret.dc.html'], /There is no board "\.\.\/secret\.dc\.html"/)
    const typo = fixture({ boards: { 'Bee.dc.html': { size: { w: 1, h: 1 } } } })
    refuses(typo.dir, ['--from', typo.from], /"lint\.boards" names Bee\.dc\.html: no such board/)
  })

  it('refuses a board on the canvas that was not read, and a link in place of a board', () => {
    const { dir, from } = fixture()
    const read = mkdtempSync(join(tmpdir(), 'drawing-board-lint-link-'))
    write(read, 'project/canvas.json', JSON.stringify({ boards: { 'A.dc.html': { w: 10, h: 20 }, 'B.dc.html': { w: 10, h: 20 } } }))
    symlinkSync(join(from, 'project/A.dc.html'), join(read, 'project/A.dc.html'))
    refuses(dir, ['--from', read, '--boards', 'A.dc.html'], /A\.dc\.html is on the canvas but .* was not read/)
    refuses(dir, ['--from', read], /holds no board/)
  })

  it('refuses a flag or a word it would leave unread', () => {
    const { dir, from } = fixture()
    refuses(dir, ['--from', from, '--board', 'A.dc.html'], /--board is not a flag here/)
    refuses(dir, ['--from', from, '--boards', 'B.dc.html', 'A.dc.html'], /"A\.dc\.html" is not read/)
    refuses(dir, ['--from', from, '--boards', ','], /--boards names no board/)
    refuses(dir, [], /Usage: drawing-board lint --from <folder>/)
  })
})
