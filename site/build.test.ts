import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { run } from './examples.ts'
import { brokenLinks, emptyOutput } from './output.ts'
import { FILE_PAGES, README_PAGES } from './pages.ts'
import { markdownHtml, sections, readmePages, siteLink, sitePaths, skillParts } from './render.ts'

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')

describe('the documentation pages', () => {
  it('put every README section on a page', () => {
    const pages = readmePages(readme)
    expect(pages.get('lint')).toContain('### Linting boards')
    expect(pages.get('releasing')).toContain('## Releasing')
    const all = [...pages.values()].join('\n')
    for (const heading of sections(readme).keys()) expect(all).toContain(heading)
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

describe('a build that must fail', () => {
  const folder = () => mkdtempSync(join(tmpdir(), 'drawing-board-site-'))

  it('refuses two headings with the same text', () => {
    expect(() => sections('## A\n\n## A\n')).toThrow(/Two headings "A"/)
  })

  it('refuses a skill with no description', () => {
    expect(() => skillParts('---\nname: a\n---\n# A\n')).toThrow(/no front matter description/)
  })

  it('refuses an example that exits with another code', () => {
    expect(() => run(tmpdir(), ['nonsense'], {}, 9)).toThrow(/nonsense exited \d+, not 9/)
  })

  it('leaves alone the repository, a folder holding it and files it did not make', () => {
    const root = folder()
    try {
      writeFileSync(join(root, 'kept'), '')
      expect(() => emptyOutput(root, root)).toThrow(/holds the repository/)
      expect(() => emptyOutput(tmpdir(), root)).toThrow(/holds the repository/)
      expect(() => emptyOutput(root, join(root, 'repo'))).toThrow(/holds the repository/)
      expect(() => emptyOutput(root, folder())).toThrow(/did not make/)
      expect(existsSync(join(root, 'kept'))).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('empties a folder it made before', () => {
    const out = join(folder(), 'out')
    emptyOutput(out, '/repository')
    writeFileSync(join(out, 'old'), '')
    emptyOutput(out, '/repository')
    expect(existsSync(join(out, 'old'))).toBe(false)
  })

  it('finds a link to no page and to no anchor', () => {
    const out = folder()
    try {
      writeFileSync(join(out, 'index.html'), '<h2 id="here"></h2><a href="#here"></a><a href="#gone"></a><a href="nowhere/"></a><a href="https://example.com/"></a>')
      expect(brokenLinks(out)).toEqual(['index.html: #gone', 'index.html: nowhere/'])
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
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

  it('build the released tag and deploy what was built, from main only', () => {
    const workflow = read('.github/workflows/pages.yml')
    expect(workflow).toMatch(/^ {2}workflow_call:\n {4}inputs:\n {6}ref:\n/m)
    const [build = '', deploy = ''] = workflow.split(/^ {2}build:\n/m)[1]!.split(/^ {2}deploy:\n/m)
    expect(build).toContain('ref: ${{ inputs.ref || github.ref }}')
    expect(build).toContain('run: npm run site:build')
    expect(build).toMatch(/uses: actions\/upload-pages-artifact@[0-9a-f]{40}.*\n {8}with:\n {10}path: dist-site\n/)
    expect(deploy).toContain('needs: build')
    expect(deploy).toContain("if: github.ref == 'refs/heads/main'")
    expect(deploy).toMatch(/uses: actions\/deploy-pages@[0-9a-f]{40}/)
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
      for (const { slug } of [...README_PAGES, ...FILE_PAGES]) expect(page(`docs/${slug}`)).toContain('<h1')
      for (const skill of readdirSync(new URL('../plugin/skills', import.meta.url))) expect(page(`skills/${skill}`)).toContain('class="lead"')
      expect(brokenLinks(out)).toEqual([])
      for (const picture of ['Loans-side-by-side.png', 'loan-desktop-before-after.png']) {
        expect(page('examples')).toContain(`src="${picture}"`)
        expect(existsSync(join(out, 'examples', picture))).toBe(true)
      }
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })
})
