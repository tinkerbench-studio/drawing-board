import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { changeNote, compareFile, compareOptions, groupSummary, pairPictures, storybookBase, storyIds, storyShotOptions, storyUrl, storyVariants } from './pictures.ts'

describe('story-shot', () => {
  it("addresses a story's own page, with the theme as a Storybook global", () => {
    expect(storyUrl('http://h', 'pages-ticket--pickup')).toBe('http://h/iframe.html?id=pages-ticket--pickup&viewMode=story')
    expect(storyUrl('http://h', 'pages-ticket--pickup', 'light')).toBe('http://h/iframe.html?id=pages-ticket--pickup&viewMode=story&globals=theme:light')
    expect(() => storyUrl('http://h', 'Pages/Ticket')).toThrow(/not a story id/)
  })

  it('lists the stories of an index, not its docs pages, sorted', () => {
    expect(storyIds({ entries: { b: { id: 'b--two' }, d: { id: 'b--docs', type: 'docs' }, a: { id: 'a--one', type: 'story' } } })).toEqual(['a--one', 'b--two'])
    expect(storyIds({ stories: { a: { id: 'a--one' } } })).toEqual(['a--one'])
  })

  it('takes dark, light and phone by default, or only the variant asked for', () => {
    expect(storyVariants({}, 'shots/x.png')).toEqual([
      { theme: 'dark', width: 1100, out: 'shots/x-dark.png' },
      { theme: 'light', width: 1100, out: 'shots/x-light.png' },
      { theme: 'dark', width: 390, out: 'shots/x-phone.png' },
    ])
    expect(storyVariants({ theme: 'light' }, 'x.png')).toEqual([{ theme: 'light', width: 1100, out: 'x.png' }])
    expect(storyVariants({ width: 390 }, 'x.png')).toEqual([{ width: 390, out: 'x.png' }])
  })

  it('reads its arguments, or --list, and refuses what it cannot use', () => {
    expect(storyShotOptions(['sb', 'a--b', 'o.png', '--width', '800', '--theme', 'dark'])).toEqual({ dir: 'sb', id: 'a--b', out: 'o.png', width: 800, theme: 'dark', list: false })
    expect(storyShotOptions(['sb', '--list'])).toEqual({ dir: 'sb', list: true })
    expect(() => storyShotOptions(['sb', 'a--b'])).toThrow(/Usage/)
    expect(() => storyShotOptions(['sb', 'a--b', 'o.png', '--width', '100'])).toThrow(/--width/)
    expect(() => storyShotOptions(['sb', 'a--b', 'o.png', '--theme', 'blue'])).toThrow(/--theme/)
  })
})

describe('compare-pictures', () => {
  it('pairs the pictures in both folders by name, skipping the rest', () => {
    expect(pairPictures(['b.png', 'a.png', 'only-before.png', 'notes.txt'], ['a.png', 'b.png', 'only-after.png'])).toEqual(['a.png', 'b.png'])
    expect(compareFile('page-dark.png')).toBe('page-dark-before-after.png')
  })

  it('reads its folders, the columns to leave out and the banner labels', () => {
    expect(compareOptions(['a', 'b', 'out'])).toEqual({ before: 'a', after: 'b', out: 'out', fromX: 0, left: 'BEFORE', right: 'AFTER' })
    expect(compareOptions(['a', 'b', 'out', '--from-x', '240', '--left', 'BOARD', '--right', 'STORY'])).toEqual({ before: 'a', after: 'b', out: 'out', fromX: 240, left: 'BOARD', right: 'STORY' })
    expect(() => compareOptions(['a', 'b'])).toThrow(/Usage/)
    expect(() => compareOptions(['a', 'b', 'out', '--from-x', '-1'])).toThrow(/--from-x/)
  })

  it('is documented as writing no image for an identical pair, so nobody moves one out by hand', () => {
    const doc = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\s+/g, ' ')
    expect(doc('README.md')).toContain('A pair that is identical, pixel for pixel, gets no image')
    expect(doc('plugin/skills/ux-picture/SKILL.md')).toContain('a pair that is identical gets no image')
    expect(doc('plugin/templates/drawing-board.md')).toContain('an identical pair gets no image')
  })

  it('says no visible change, or how many regions changed', () => {
    expect([changeNote(0), changeNote(1), changeNote(3)]).toEqual(['no visible change', '1 region changed, outlined in red', '3 regions changed, outlined in red'])
  })
})

describe('storybookBase', () => {
  it('reads the path a Storybook was built under, from its iframe.html', () => {
    expect(storybookBase('<link href="/storybook/assets/iframe-8y.css"><script src="/storybook/assets/iframe-Q.js"></script>')).toBe('/storybook/')
    expect(storybookBase('<script type="module" src="/docs/sb/assets/iframe.js"></script>')).toBe('/docs/sb/')
  })

  it('is / for a usual build, a relative one, or one from another host', () => {
    expect(storybookBase('<script src="./assets/iframe.js"></script>')).toBe('/')
    expect(storybookBase('<script src="/assets/iframe.js"></script>')).toBe('/')
    expect(storybookBase('<script src="//cdn.example.com/assets/x.js"></script>')).toBe('/')
    expect(storybookBase('<p>no scripts</p>')).toBe('/')
  })
})

describe('groupSummary', () => {
  it('puts every changed pair in exactly one group, those with the same change together, and names a crop to open', () => {
    const summary = groupSummary([
      { name: 'a', change: 'x' },
      { name: 'b', change: 'y' },
      { name: 'c', change: 'x' },
      { name: 'd', change: null },
      { name: 'e', change: null },
    ])
    expect(summary).toBe(
      [
        '5 changed pictures in 4 groups.',
        'Group 1 (2 pictures): open crops/a-crop.png\n  a\n  c',
        'Group 2 (1 picture): open crops/b-crop.png\n  b',
        'Group 3 (1 picture): open d-before-after.png (it has no crop)\n  d',
        'Group 4 (1 picture): open e-before-after.png (it has no crop)\n  e',
      ].join('\n\n') + '\n',
    )
  })

  it('is empty when nothing changed', () => {
    expect(groupSummary([])).toBe('')
  })
})
