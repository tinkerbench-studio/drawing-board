// Markdown of this repository as pages of the site. Pure: build.ts reads the files and writes the pages.
import { posix } from 'node:path'
import { Marked, type Token, type Tokens } from 'marked'

import { FILE_PAGES, LEFT_OUT, README_PAGES } from './pages.ts'

export const REPOSITORY = 'https://github.com/tinkerbench-studio/drawing-board'

export const escaped = (text: string): string => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

/** A heading's id, as GitHub makes it: lower case, punctuation dropped, spaces to dashes. */
export const anchor = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replaceAll(' ', '-')

/** The sections of a markdown file: the text before the first ## heading under '', then each ## or ### heading with what follows it. */
export const sections = (markdown: string): Map<string, string> => {
  const found = new Map<string, string>([['', '']])
  let current = ''
  for (const token of new Marked().lexer(markdown)) {
    if (token.type === 'heading' && (token.depth === 2 || token.depth === 3)) {
      current = (token as Tokens.Heading).text
      if (found.has(current)) throw new Error(`Two headings "${current}"`)
      found.set(current, '')
    }
    found.set(current, found.get(current) + token.raw)
  }
  return found
}

/** The markdown of each README page. Refuses a heading no page lists, and a listed one the README lacks. */
export const readmePages = (readme: string): Map<string, string> => {
  const found = sections(readme)
  const listed = new Set([...README_PAGES.flatMap(page => page.sections), ...LEFT_OUT, ''])
  const unlisted = [...found.keys()].filter(heading => !listed.has(heading))
  if (unlisted.length > 0) throw new Error(`Add to site/pages.ts these README headings: ${unlisted.join(', ')}`)
  return new Map(
    README_PAGES.map(page => [
      page.slug,
      page.sections
        .map(heading => {
          const text = found.get(heading)
          if (text === undefined) throw new Error(`site/pages.ts names a README heading that is not there: ${heading}`)
          return text
        })
        .join('\n'),
    ]),
  )
}

/** A skill's front matter description and the rest of the file. */
export const skillParts = (markdown: string): { description: string; body: string } => {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(markdown)
  const description = /^description: *(.+)$/m.exec(match?.[1] ?? '')?.[1]
  if (!match || !description) throw new Error('A skill has no front matter description')
  return { description: description.replace(/^(["'])(.*)\1$/, '$2'), body: markdown.slice(match[0].length) }
}

/** The folder of the site each repository file is shown at. */
export const sitePaths = (skills: readonly string[]): Map<string, string> =>
  new Map([
    ['README.md', 'docs/start/'],
    ...FILE_PAGES.map(page => [page.file, `docs/${page.slug}/`] as const),
    ...skills.map(name => [`plugin/skills/${name}/SKILL.md`, `skills/${name}/`] as const),
  ])

/** A link as the file `source` writes it, as the page in folder `from` needs it. A file the site does not show is read on GitHub. */
export const siteLink = (href: string, source: string, from: string, paths: Map<string, string>): string => {
  if (/^(https?|mailto):/i.test(href) || href.startsWith('#')) return href
  const [file = '', hash] = href.split('#')
  const path = posix.join(posix.dirname(source), file)
  const fragment = hash === undefined ? '' : `#${hash}`
  const page = paths.get(path)
  return page === undefined ? `${REPOSITORY}/blob/main/${path}${fragment}` : `${up(from)}${page}${fragment}`
}

/** From a page's folder ('' for the root, else ending in /) back to the site's root. */
export const up = (folder: string): string => '../'.repeat(folder.split('/').length - 1)

/** Markdown of the file `source` as the HTML of a page in folder `from`. HTML written in it is shown as text. */
export const markdownHtml = (markdown: string, source: string, from: string, paths: Map<string, string>): string => {
  const marked = new Marked({
    walkTokens(token: Token) {
      if (token.type === 'link') token.href = siteLink(token.href as string, source, from, paths)
    },
    renderer: {
      heading({ tokens, depth, text }) {
        return `<h${depth} id="${anchor(text)}">${this.parser.parseInline(tokens)}</h${depth}>\n`
      },
      html({ text }) {
        return text.startsWith('<!--') ? '' : escaped(text)
      },
    },
  })
  // A table or a block of code wider than a phone scrolls, and a keyboard can scroll it.
  return (marked.parse(markdown, { async: false }) as string)
    .replaceAll('<table>', '<div class="scroll" tabindex="0"><table>')
    .replaceAll('</table>', '</table></div>')
    .replaceAll('<pre>', '<pre tabindex="0">')
}
