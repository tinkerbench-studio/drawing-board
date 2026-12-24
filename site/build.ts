// `npm run site:build`: the documentation and examples site, written to dist-site. Its pages are README.md (as
// site/pages.ts shares it out), one for each plugin skill, and the examples (site/examples.ts). Links are relative, so
// the site works under whatever path GitHub Pages serves it from.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { examples } from './examples.ts'
import { escaped, render, sectionsOf, slug, type Section } from './markdown.ts'
import { README_PAGES, type ReadmePage } from './pages.ts'

/** Refuses a README section no page lists, a listed section README.md lacks, and one listed or written twice. */
export const checkSections = (sections: readonly Section[], pages: readonly ReadmePage[] = README_PAGES): void => {
  const written = sections.map(section => section.heading)
  const listed = pages.flatMap(page => page.sections)
  const twice = (list: readonly string[]) => [...new Set(list.filter((item, at) => list.indexOf(item) !== at))]
  const problems = [
    ...written.filter(heading => !listed.includes(heading)).map(heading => `README.md's section "${heading}" is on no page: list it in site/pages.ts.`),
    ...listed.filter(heading => !written.includes(heading)).map(heading => `site/pages.ts lists "${heading}", which README.md does not have.`),
    ...twice(written).map(heading => `README.md has two sections "${heading}".`),
    ...twice(listed).map(heading => `site/pages.ts lists "${heading}" twice.`),
  ]
  if (problems.length > 0) throw new Error(problems.join('\n'))
}

type Skill = { file: string; name: string; description: string; from: string; body: string }

const skillsOf = (root: string): Skill[] =>
  readdirSync(join(root, 'plugin/skills'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort()
    .map(folder => {
      const from = `plugin/skills/${folder}/SKILL.md`
      const [, front = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readFileSync(join(root, from), 'utf8')) ?? []
      const field = (name: string) => new RegExp(`^${name}: *(.+)$`, 'm').exec(front)?.[1]
      const name = field('name')
      const description = field('description')
      if (name === undefined || description === undefined) throw new Error(`${from} has no name and description`)
      return { file: `skill-${folder}.html`, name, description, from, body }
    })

type Link = { file: string; title: string }

const layout = (nav: readonly { group: string; links: readonly Link[] }[], { file, title }: Link, content: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<title>${escaped(file === 'index.html' ? 'drawing-board' : `${title} · drawing-board`)}</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<nav aria-label="Site">
${nav.map(({ group, links }) => `<b>${escaped(group)}</b>\n${links.map(link => `<a href="${link.file}"${link.file === file ? ' aria-current="page"' : ''}>${escaped(link.title)}</a>`).join('\n')}`).join('\n')}
<b>Source</b>
<a href="https://github.com/tinkerbench-studio/drawing-board">GitHub</a>
</nav>
<main>
${content}</main>
</body>
</html>
`

/** Builds the site of the repository at `root` into `out`, which is replaced. `cli` is the CLI the examples run. */
export const build = ({ root, out, cli }: { root: string; out: string; cli: string }): void => {
  const sections = sectionsOf(readFileSync(join(root, 'README.md'), 'utf8'))
  checkSections(sections)
  const anchors = new Map(README_PAGES.flatMap(page => page.sections.map(heading => [slug(heading), page.file] as const)))
  const skills = skillsOf(root)
  const nav = [
    { group: 'Docs', links: README_PAGES },
    { group: 'Plugin skills', links: skills.map(skill => ({ file: skill.file, title: skill.name })) },
    { group: 'Try it', links: [{ file: 'examples.html', title: 'Examples' }] },
  ]

  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const write = (page: Link, content: string) => writeFileSync(join(out, page.file), layout(nav, page, content))
  for (const page of README_PAGES) {
    const tokens = sections.filter(section => page.sections.includes(section.heading)).flatMap(section => section.tokens)
    const heading = page.file === 'index.html' ? '' : `<h1>${escaped(page.title)}</h1>\n`
    write(page, heading + render(root, 'README.md', tokens, anchors))
  }
  for (const skill of skills) {
    const tokens = sectionsOf(skill.body).flatMap(section => section.tokens)
    write({ file: skill.file, title: skill.name }, `<p class="lead">${escaped(skill.description)}</p>\n${render(root, skill.from, tokens, anchors)}`)
  }
  write({ file: 'examples.html', title: 'Examples' }, examples({ root, out, cli }))
  copyFileSync(join(root, 'site/style.css'), join(out, 'style.css'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = resolve(import.meta.dirname, '..')
  build({ root, out: join(root, 'dist-site'), cli: join(root, 'dist/cli.js') })
  console.log('Wrote the site to dist-site.')
}
