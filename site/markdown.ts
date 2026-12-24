// The repository's markdown as the site's HTML. The words come from the files and nowhere else.
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { Marked, type Token, type Tokens } from 'marked'

/** Where a file of the repository that the site has no page for is read. */
const REPOSITORY = 'https://github.com/tinkerbench-studio/drawing-board/blob/main/'

export const escaped = (text: string): string => text.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`)

/** A heading's anchor, as GitHub makes it. */
export const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-')

export type Section = { heading: string; tokens: Token[] }

/** A file's sections, at its headings of level 1 to 3; a `#` inside a code block is not one. Text before the first is under ''. */
export const sectionsOf = (source: string): Section[] => {
  const sections: Section[] = [{ heading: '', tokens: [] }]
  for (const token of new Marked().lexer(source)) {
    if (token.type === 'heading' && (token as Tokens.Heading).depth <= 3) sections.push({ heading: (token as Tokens.Heading).text, tokens: [] })
    sections.at(-1)!.tokens.push(token)
  }
  return sections.filter(section => section.heading !== '' || section.tokens.some(token => token.type !== 'space'))
}

/**
 * A link as the file `from` (a path in the repository) writes it, as the built page needs it. `anchors` is the page
 * of each README heading, by anchor. A link that would not work on the site is refused.
 */
export const siteLink = (root: string, from: string, href: string, anchors: ReadonlyMap<string, string>): string => {
  if (/^(https?|mailto):/i.test(href)) return href
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('/')) throw new Error(`${from} links to ${href}`)
  const [file = '', anchor] = href.split('#')
  const path = file === '' ? from : posix.join(posix.dirname(from), file)
  if (path === 'README.md') {
    const page = anchor === undefined ? 'index.html' : anchors.get(anchor)
    if (page === undefined) throw new Error(`${from} links to ${href}, which is no README heading`)
    return anchor === undefined ? page : `${page}#${anchor}`
  }
  if (path.startsWith('..') || !existsSync(join(root, path))) throw new Error(`${from} links to ${href}, which is not in the repository`)
  return `${REPOSITORY}${path}${anchor === undefined ? '' : `#${anchor}`}`
}

/** Tokens of the file `from` as HTML. HTML written in the file is shown as text, not run; a comment is not shown. */
export const render = (root: string, from: string, tokens: Token[], anchors: ReadonlyMap<string, string> = new Map()): string => {
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth, text }) {
        return `<h${depth} id="${escaped(slug(text))}">${this.parser.parseInline(tokens)}</h${depth}>\n`
      },
      html({ text, block }) {
        const rest = text.replace(/<!--[\s\S]*?-->/g, '')
        if (!rest.trim()) return ''
        return block ? `<p>${escaped(rest.trim())}</p>\n` : escaped(rest)
      },
    },
  })
  marked.walkTokens(tokens, token => {
    // Inside an inline <code>, <pre>, <kbd> or <script> tag, marked passes text on unescaped.
    if (token.type === 'text') (token as Tokens.Text).escaped = false
    if (token.type === 'link') (token as Tokens.Link).href = siteLink(root, from, (token as Tokens.Link).href, anchors)
    if (token.type === 'image') throw new Error(`${from} shows an image, which the site does not serve`)
  })
  // A table or a block of code wider than a phone scrolls, and a keyboard can scroll it.
  return marked
    .parser(tokens)
    .replaceAll('<table>', '<div class="scroll" tabindex="0"><table>')
    .replaceAll('</table>', '</table></div>')
    .replaceAll('<pre><code', '<pre tabindex="0"><code')
}
