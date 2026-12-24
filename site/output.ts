// The folder the site is built into, and what must hold of the pages in it.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

/** Marks a folder this build made, so only such a folder is ever emptied. */
export const MARK = '.drawing-board-site'

/** An empty folder at `out`. Refuses the repository, a folder holding it, and one with files this build did not make. */
export const emptyOutput = (out: string, root: string): void => {
  if (`${resolve(root)}${sep}`.startsWith(`${resolve(out)}${sep}`)) throw new Error(`The site cannot be built into ${out}: it holds the repository.`)
  if (existsSync(out) && readdirSync(out).length > 0 && !existsSync(join(out, MARK))) throw new Error(`The site cannot be built into ${out}: it has files this build did not make. Name an empty or new folder.`)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, MARK), '')
}

/** Each link between the built pages that leads to no file, or to no id on the page it names. */
export const brokenLinks = (out: string): string[] => {
  const pages = readdirSync(out, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.html'))
  return pages.flatMap(page => {
    const from = join(out, page)
    return [...readFileSync(from, 'utf8').matchAll(/(?:href|src)="([^"]*)"/g)]
      .map(match => match[1]!)
      .filter(href => !/^[a-z][a-z0-9+.-]*:/i.test(href))
      .filter(href => {
        const [path = '', hash] = href.split('#')
        let target = path === '' ? from : resolve(dirname(from), path)
        if (path === './' || path.endsWith('/')) target = join(target, 'index.html')
        if (!existsSync(target)) return true
        return hash !== undefined && !readFileSync(target, 'utf8').includes(`id="${decodeURIComponent(hash)}"`)
      })
      .map(href => `${page}: ${href}`)
  })
}
