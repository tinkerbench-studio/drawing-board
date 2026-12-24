import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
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

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('the workflows', () => {
  it('deploy by hand and for a full release, and build on a pull request', () => {
    expect(read('.github/workflows/pages.yml')).toMatch(/^ {2}workflow_dispatch:\n/m)
    const pages = read('.github/workflows/release.yml').split(/^ {2}pages:\n/m)[1]
    expect(pages).toContain('needs: dispatch')
    expect(pages).toContain('uses: ./.github/workflows/pages.yml')
    expect(pages).toContain('ref: v${{ needs.dispatch.outputs.version }}')
    expect(read('.github/workflows/ci.yml')).toContain('run: npm run site:build')
  })
})

describe.skipIf(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH === undefined)('the built site, in Chromium', () => {
  it('has the home page, the documentation, the skills and the examples with their output and pictures', { timeout: 120_000 }, () => {
    const out = mkdtempSync(join(tmpdir(), 'drawing-board-site-'))
    try {
      execFileSync(process.execPath, [fileURLToPath(new URL('./build.ts', import.meta.url)), out], { stdio: 'pipe' })
      const page = (folder: string) => readFileSync(join(out, folder, 'index.html'), 'utf8')
      expect(page('')).toContain('href="docs/start/"')
      expect(page('docs/lint')).toContain('unlabelled-field')
      expect(page('skills/ux-picture')).toContain('Showing a UX bug or fix with a picture')
      expect(page('examples')).toContain('$ drawing-board check\nThe design canvas snapshot is in step.')
      for (const picture of ['Loans-side-by-side.png', 'loan-desktop-before-after.png']) {
        expect(page('examples')).toContain(`src="${picture}"`)
        expect(existsSync(join(out, 'examples', picture))).toBe(true)
      }
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })
})
