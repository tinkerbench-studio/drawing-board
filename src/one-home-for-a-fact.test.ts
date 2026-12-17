// Holds the ways-of-working pin, the rules file that says this repository uses it, and the overlay the rules file points to.
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const OVERLAY = '.claude/skills/one-home-for-a-fact/SKILL.md'
/** Named by the overlay as not written yet: the first change that keeps a copy makes it. */
const NOT_YET = new Set(['.claude/skills/one-home-for-a-fact/kept-copies.md'])
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/

/** The `ref` of the ways-of-working marketplace in a settings file. */
export const refOf = (settings: string): unknown => JSON.parse(settings).extraKnownMarketplaces?.['tinkerbench-ways-of-working']?.source?.ref
/** A release number written in a text: v0.5.0, 0.5.0 or a tag with a prerelease part. */
export const releaseIn = (text: string) => /\bv?\d+\.\d+\.\d+(?:-[\w.]+)?\b/.exec(text)?.[0]
/** The files and folders a text names in backticks (a path with a slash; no glob, placeholder, line or URL). */
export const pathsIn = (text: string) =>
  [...text.matchAll(/`([^`\s]+)`/g)]
    .map((m) => (m[1] ?? '').replace(/:\d+$/, ''))
    .filter((p) => /^[.\w-][\w./-]*$/.test(p) && p.includes('/') && !/^\d/.test(p))

describe('the ways-of-working pin', () => {
  it('pins the marketplace to a release tag and enables the plugin', () => {
    const settings = read('.claude/settings.json')
    expect(String(refOf(settings))).toMatch(RELEASE_TAG)
    expect(JSON.parse(settings).enabledPlugins['ways-of-working@tinkerbench-ways-of-working']).toBe(true)
  })

  it('refuses a branch, a short name, a prerelease and a missing ref', () => {
    const pinned = (ref?: string) => JSON.stringify({ extraKnownMarketplaces: { 'tinkerbench-ways-of-working': { source: { ref } } } })
    for (const bad of ['main', 'v0.5', '0.5.0', 'v0.5.0-pre.1', undefined]) expect(String(refOf(pinned(bad)))).not.toMatch(RELEASE_TAG)
    expect(String(refOf(pinned('v0.5.0')))).toMatch(RELEASE_TAG)
  })
})

describe('CLAUDE.md', () => {
  it('says the repository uses the plugin, that a shared skill is changed in the shared repository, and that the ref is the release', () => {
    const rules = read('CLAUDE.md')
    for (const words of [
      'uses the `ways-of-working` plugin',
      'tinkerbench-studio/ways-of-working',
      'is changed in that repository, not here',
      'the `ref` of the `tinkerbench-ways-of-working` marketplace in `.claude/settings.json`',
    ])
      expect(rules, `CLAUDE.md no longer says "${words}"`).toContain(words)
  })

  it('states no ways-of-working release number, and releaseIn finds one', () => {
    // The version rule's own words name `version`, never a number; a release number here would be a second home for the ref.
    expect(releaseIn(read('CLAUDE.md'))).toBeUndefined()
    for (const text of ['takes v0.5.0', 'takes 0.5.0', 'v0.5.0-pre.1']) expect(releaseIn(text), text).toBeDefined()
  })

  it('points to the overlay', () => {
    expect(read('CLAUDE.md')).toContain(`\`${OVERLAY}\``)
  })
})

describe('the overlay', () => {
  it('names the shared skill, says to follow it first, lists the copies written by hand and names the register', () => {
    const overlay = read(OVERLAY)
    for (const words of ['`ways-of-working:one-home-for-a-fact`', 'Follow that skill first', '## Copies still written by hand', '`.claude/skills/one-home-for-a-fact/kept-copies.md`'])
      expect(overlay, `the overlay no longer says "${words}"`).toContain(words)
    expect(overlay).not.toMatch(/ways-of-working-one-home-for-a-fact/)
  })

  it('names only files and folders that exist, except the register not written yet', () => {
    const missing = [...pathsIn(read(OVERLAY)), ...pathsIn(read('CLAUDE.md'))].filter((p) => !NOT_YET.has(p) && !existsSync(new URL(`../${p}`, import.meta.url)))
    expect(missing).toEqual([])
  })

  it('pathsIn finds a missing path and skips a glob, a placeholder and a command', () => {
    expect(pathsIn('`src/nope.ts`, `plugin/skills/<name>/SKILL.md:12`, `/x`, `src/cli.ts:30`, `src/*.test.ts`')).toEqual(['src/nope.ts', 'src/cli.ts'])
  })
})
