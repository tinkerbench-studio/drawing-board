import { describe, expect, it } from 'vitest'

import { oneLine, renderCheckOptions, renderReport } from './render-check.ts'

describe('renderCheckOptions', () => {
  it('reads the boards and the flags', () => {
    expect(renderCheckOptions(['--boards', 'A.dc.html, B.dc.html,A.dc.html'])).toEqual({ boards: ['A.dc.html', 'B.dc.html'] })
    expect(renderCheckOptions(['--boards', 'A.dc.html', '--width', '1440', '--theme', 'light', '--storybook', 'sb', '--boards-dir', 'b', '--canvas', 'main', '--config', 'c.json'])).toEqual({ boards: ['A.dc.html'], width: 1440, theme: 'light', storybook: 'sb', boardsDir: 'b' })
  })

  it('refuses what it does not take, with the reason', () => {
    expect(() => renderCheckOptions([])).toThrow(/Name the boards to check/)
    expect(() => renderCheckOptions(['--boards', ','])).toThrow(/Name the boards to check/)
    expect(() => renderCheckOptions(['--boards'])).toThrow(/--boards needs a value/)
    expect(() => renderCheckOptions(['--boards', 'A.dc.html', '--storybok', 'x'])).toThrow(/"--storybok" is not a flag/)
    expect(() => renderCheckOptions(['A.dc.html'])).toThrow(/is not a flag or argument/)
    expect(() => renderCheckOptions(['--boards', 'A.dc.html', '--width', '390'])).toThrow(/--width is the desktop width/)
    expect(() => renderCheckOptions(['--boards', 'A.dc.html', '--theme', 'blue'])).toThrow(/--theme is light or dark/)
  })
})

describe('renderReport', () => {
  it('names the subject, the width and the element on each line, counting identical ones once', () => {
    const findings = [
      { kind: 'scroll' as const, detail: 'the page is 900px wide; widest: div.wide' },
      { kind: 'target' as const, detail: 'button "Go" is 20×20' },
      { kind: 'target' as const, detail: 'button "Go" is 20×20' },
      { kind: 'contrast' as const, detail: 'p is 1.5:1, needs 4.5:1' },
      { kind: 'label' as const, detail: 'input#q (no label)' },
    ]
    const { report, passed } = renderReport([{ subject: 'A.dc.html', width: 390, findings }], ['B.dc.html: no story to check.'])
    expect(report.split('\n')).toEqual([
      'A.dc.html at 390px: sideways scroll: the page is 900px wide; widest: div.wide',
      'A.dc.html at 390px: target under 44px: button "Go" is 20×20 (×2)',
      'A.dc.html at 390px: low contrast: p is 1.5:1, needs 4.5:1',
      'A.dc.html at 390px: unlabelled control: input#q (no label)',
      'B.dc.html: no story to check.',
      'Checked 1 of 1 render: 5 findings.',
    ])
    expect(passed).toBe(false)
  })

  it('passes only when every render was checked and nothing was found', () => {
    expect(renderReport([{ subject: 'A.dc.html', width: 1280, findings: [] }])).toEqual({ report: 'Checked 1 of 1 render: nothing found.', passed: true })
    const unchecked = renderReport([{ subject: 'story a--b', width: 390, reason: 'nothing was drawn' }])
    expect(unchecked).toEqual({ report: 'story a--b at 390px: not checked: nothing was drawn\nChecked 0 of 1 render: nothing found, 1 not checked.', passed: false })
  })

  it('lists what could not be measured without failing on it', () => {
    const { report, passed } = renderReport([{ subject: 'A.dc.html', width: 390, findings: [{ kind: 'unmeasured', detail: 'contrast of p (bgImage)' }] }])
    expect(report).toContain('A.dc.html at 390px: not measured: contrast of p (bgImage)')
    expect(report).toContain('1 not measured.')
    expect(passed).toBe(true)
  })

  it('keeps text from a board on one plain line', () => {
    expect(oneLine('a\n\u001b[31mb\u2028c', 100)).toBe('a [31mb c')
    expect(oneLine('x'.repeat(20), 10)).toBe(`${'x'.repeat(9)}…`)
  })
})
