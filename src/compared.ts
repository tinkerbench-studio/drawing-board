// What `compare-pictures` found the same, kept for `required-pictures` to mark `unchanged`. One file per picture name
// under node_modules/.cache: a fingerprint of the files its story or page is drawn from, as they were when it was
// compared. A picture is marked only while those files still give that fingerprint.
import { createHash } from 'node:crypto'
import { existsSync, globSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'

import type { Config } from './config.ts'
import { hookModule } from './hooks.ts'
import { importsOf, pictureNames, stories, walk, type RequiredPictures } from './required-pictures.ts'

type Pages = Readonly<Record<string, readonly string[]>>
/** A before and after pair `compare-pictures` looked at: its name, whether every pixel is the same, and the after picture. */
export type Compared = { name: string; identical: boolean; after: string }

const LOCKFILES = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb']

const recordFile = (root: string, name: string) => join(root, 'node_modules/.cache/drawing-board/compared', `${name}.sha256`)

/** Forgets what an earlier comparison found for this picture. */
export const forgetComparison = (root: string, name: string): void => rmSync(recordFile(root, name), { force: true })

/**
 * The files each picture name is drawn from. A story's: its file, every file of a `.storybook` folder (the preview and
 * what it imports change how every story looks) and what those import. A page's: its `pageSources()` entries, the hooks
 * module (its `pages()` is what draws the page) and what they import. Both: the project's package.json and lockfile, so
 * a new version of a package counts too.
 */
const viewFiles = (config: Config, pages: Pages): ((name: string) => string[] | undefined) => {
  const root = config.root
  const views = new Map<string, string[]>()
  const add = (names: string[], entries: string[]) => names.forEach(name => views.set(name, [...(views.get(name) ?? []), ...entries]))
  const storybook = globSync('**/.storybook/**', { cwd: root, exclude: (path: string) => basename(path) === 'node_modules' })
    .map(path => join(root, path))
    .filter(path => statSync(path).isFile())
  for (const story of stories(config)) add(pictureNames('story', story.id, config.themes), [join(root, story.file), ...storybook])
  const hooks = hookModule(config)
  for (const [page, entries] of Object.entries(pages)) add(pictureNames('page', page, config.themes), [...entries.map(e => resolve(root, e)), ...(hooks === undefined ? [] : [hooks])])
  const locks = LOCKFILES.map(f => join(root, f)).filter(existsSync)
  // Many views share most of their files: each file's imports are read once.
  const cache = new Map<string, string[]>()
  const imports = (file: string) => cache.get(file) ?? cache.set(file, importsOf(file, root)).get(file)!
  return name => {
    const entries = views.get(name)
    return entries === undefined ? undefined : [...new Set([...walk(entries, imports), ...locks])].sort()
  }
}

const fingerprints = (root: string) => {
  const cache = new Map<string, string>()
  const hash = (file: string) => cache.get(file) ?? cache.set(file, createHash('sha256').update(readFileSync(file)).digest('hex')).get(file)!
  return (files: readonly string[]) => createHash('sha256').update(files.map(f => `${relative(root, f)}\0${hash(f)}\n`).join('')).digest('hex')
}

/**
 * Keeps the identical pairs that show a story or page of the project. One whose after picture is older than a file it
 * is drawn from is not kept, and is returned: that picture does not show the file as it is now.
 */
export const recordComparisons = (config: Config, compared: readonly Compared[], pages: Pages): string[] => {
  const filesOf = viewFiles(config, pages)
  const fingerprint = fingerprints(config.root)
  const stale: string[] = []
  for (const { name, identical, after } of compared) {
    forgetComparison(config.root, name)
    const files = identical ? filesOf(name) : undefined
    if (files === undefined) continue
    const taken = statSync(after).mtimeMs
    if (files.some(f => statSync(f).mtimeMs > taken)) {
      stale.push(name)
      continue
    }
    const file = recordFile(config.root, name)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, fingerprint(files))
  }
  return stale
}

/** `found` with `unchanged: true` on each picture compared the same while its files were as they are now. */
export const markUnchanged = (config: Config, found: RequiredPictures, pages: Pages): RequiredPictures => {
  if (!found.required.some(r => existsSync(recordFile(config.root, r.name)))) return found
  const filesOf = viewFiles(config, pages)
  const fingerprint = fingerprints(config.root)
  const same = (name: string) => {
    const file = recordFile(config.root, name)
    const files = existsSync(file) ? filesOf(name) : undefined
    return files !== undefined && readFileSync(file, 'utf8') === fingerprint(files)
  }
  return { ...found, required: found.required.map(r => (same(r.name) ? { ...r, unchanged: true as const } : r)) }
}
