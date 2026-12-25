// Holds `.tick-it/config.json`: without its releases section Tick-it records no published release, and without the rule no pin ticket is made.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
const releasing = readme.split('\n### Releasing\n')[1]?.split('\n## ')[0] ?? ''
const config = JSON.parse(readFileSync(new URL('../.tick-it/config.json', import.meta.url), 'utf8'))

describe('the release that pins drawing-board in the marketplace', () => {
  it('has a versioned releases section naming the workflow that releases', () => {
    expect(config.releases).toMatchObject({ workflow: 'release.yml', versioned: true })
  })

  it('lists what ships', () => {
    expect(config.releases.paths).toEqual({
      include: ['/src/**', '/plugin/**', '/package.json', '/package-lock.json'],
      exclude: ['/src/**/*.test.ts'],
    })
  })

  it('makes a Ready XS ticket in the marketplace to run scripts/pin.mjs on a published release', () => {
    const rules = config.automations?.rules ?? []
    const steps = rules.filter((rule: { on: string }) => rule.on === 'release.published').flatMap((rule: { steps: unknown[] }) => rule.steps)
    expect(steps).toContainEqual(
      expect.objectContaining({
        kind: 'ticket',
        repository: 'tinkerbench-studio/marketplace',
        title: 'Pin drawing-board to {tag}',
        description: expect.stringContaining('run `node scripts/pin.mjs drawing-board {tag}`'),
        size: 'XS',
        status: 'Ready',
      }),
    )
  })

  it('is what the README says, with no pin to move by hand', () => {
    expect(releasing).toContain('A published release makes a Ready ticket')
    expect(releasing).toContain('"Pin drawing-board to <tag>"')
    expect(releasing).not.toMatch(/`ref`|pin\w* by hand/)
  })
})
