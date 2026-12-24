// The frame of every page: the header, the documentation's navigation and the footer.
import { escaped, REPOSITORY, up } from './render.ts'
import { FILE_PAGES, README_PAGES } from './pages.ts'

const link = (folder: string, to: string, name: string, current: boolean) => `<a href="${up(folder)}${to}"${current ? ' aria-current="page"' : ''}>${escaped(name)}</a>`

const navigation = (folder: string, skills: readonly string[]) => {
  const group = (title: string, pages: readonly (readonly [string, string])[]) => `<b>${title}</b>${pages.map(([to, name]) => link(folder, to, name, to === folder)).join('')}`
  return `<nav class="docs-nav" aria-label="Documentation">
${group('The package', [...README_PAGES, ...FILE_PAGES].map(page => [`docs/${page.slug}/`, page.name] as const))}
${group('The plugin’s skills', skills.map(name => [`skills/${name}/`, name] as const))}
</nav>`
}

export type Page = { folder: string; title: string; description: string; content: string; skills?: readonly string[] }

export const html = ({ folder, title, description, content, skills }: Page): string => {
  const root = up(folder)
  const top = (to: string, name: string, current: boolean) => link(folder, to, name, current)
  const main = `<main id="content">\n${content}\n</main>`
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escaped(title)}</title>
<meta name="description" content="${escaped(description)}">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="${root}styles.css">
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header><a class="brand" href="${root === '' ? './' : root}">drawing-board</a><nav aria-label="Site">${top('examples/', 'Examples', folder === 'examples/')}${top('docs/start/', 'Docs', skills !== undefined)}</nav><a href="${REPOSITORY}">GitHub</a></header>
${skills === undefined ? main : `<div class="docs">\n${navigation(folder, skills)}\n${main}\n</div>`}
<footer>MIT licensed · <a href="${REPOSITORY}">Source</a> · <a href="${REPOSITORY}/issues">Report a problem</a></footer>
</body>
</html>
`
}
