import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { markdownHtml, readmePages, siteLink, sitePaths, skillParts } from './render.ts'

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')

describe('the documentation pages', () => {
  it('put every README section on a page', () => {
    const pages = readmePages(readme)
    expect(pages.get('lint')).toContain('### Linting boards')
    expect(pages.get('releasing')).toContain('## Releasing')
  })

  it('refuse a README heading no page lists', () => {
    expect(() => readmePages(`${readme}\n## Something new\n`)).toThrow(/Something new/)
  })

  it('refuse a listed heading the README lacks', () => {
    expect(() => readmePages(readme.replace('## Releasing', '#### Releasing'))).toThrow(/not there: Releasing/)
  })

  it('link to a page of the site, else to the file on GitHub', () => {
    const paths = sitePaths(['ux-picture'])
    expect(siteLink('plugin/skills/ux-picture/SKILL.md', 'README.md', 'docs/start/', paths)).toBe('../../skills/ux-picture/')
    expect(siteLink('../../templates/drawing-board.md', 'plugin/skills/ux-picture/SKILL.md', 'skills/ux-picture/', paths)).toBe(
      'https://github.com/tinkerbench-studio/drawing-board/blob/main/plugin/templates/drawing-board.md',
    )
    expect(siteLink('https://example.com/a', 'README.md', '', paths)).toBe('https://example.com/a')
  })

  it('show HTML written in markdown as text', () => {
    expect(markdownHtml('<script>x()</script>', 'README.md', '', new Map())).not.toContain('<script>')
    expect(markdownHtml('a <img src=x onerror=y> b', 'README.md', '', new Map())).not.toContain('<img')
  })

  it('read a skill’s description from its front matter', () => {
    expect(skillParts('---\nname: a\ndescription: Does a thing.\n---\n# A\n')).toEqual({ description: 'Does a thing.', body: '# A\n' })
  })
})
