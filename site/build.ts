// Builds the documentation site into dist-site: `npm run site:build`. It needs the package built (dist/) and a
// Chromium for the examples' pictures.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { examplesContent } from './examples.ts'
import { home } from './home.ts'
import { html, type Page } from './layout.ts'
import { brokenLinks, emptyOutput } from './output.ts'
import { FILE_PAGES, README_PAGES } from './pages.ts'
import { escaped, markdownHtml, readmePages, sitePaths, skillParts } from './render.ts'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = resolve(ROOT, process.argv[2] ?? 'dist-site')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')

const write = (page: Page) => {
  mkdirSync(join(OUT, page.folder), { recursive: true })
  writeFileSync(join(OUT, page.folder, 'index.html'), html(page))
}

emptyOutput(OUT, ROOT)
copyFileSync(join(ROOT, 'site/styles.css'), join(OUT, 'styles.css'))

const skills = readdirSync(join(ROOT, 'plugin/skills')).sort()
const paths = sitePaths(skills)

const readme = readmePages(read('README.md'))
for (const { slug, name } of README_PAGES) {
  const folder = `docs/${slug}/`
  write({ folder, title: `${name} · drawing-board`, description: `drawing-board documentation: ${name}.`, skills, content: `<h1>${escaped(name)}</h1>\n${markdownHtml(readme.get(slug)!, 'README.md', folder, paths)}` })
}
for (const { slug, name, file } of FILE_PAGES) {
  const folder = `docs/${slug}/`
  write({ folder, title: `${name} · drawing-board`, description: `drawing-board documentation: ${name}.`, skills, content: markdownHtml(read(file), file, folder, paths) })
}
for (const name of skills) {
  const file = `plugin/skills/${name}/SKILL.md`
  const folder = `skills/${name}/`
  const { description, body } = skillParts(read(file))
  write({ folder, title: `${name} skill · drawing-board`, description, skills, content: `<p class="lead">${escaped(description)}</p>\n${markdownHtml(body, file, folder, paths)}` })
}
write({ folder: 'examples/', title: 'Examples · drawing-board', description: 'What drawing-board’s commands print and the pictures they make.', content: examplesContent(OUT) })
write({ folder: '', title: 'drawing-board: keep a design canvas and Storybook in step', description: 'A Claude Code plugin and npm package that keep a design canvas and Storybook in step.', content: home(read('README.md'), paths) })
const broken = brokenLinks(OUT)
if (broken.length > 0) throw new Error(`Links that lead nowhere on the site:\n${broken.join('\n')}`)
console.log(`Built ${OUT}.`)
