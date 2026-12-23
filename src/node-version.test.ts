// Holds `@types/node` to the oldest Node that `engines` allows: newer types let typecheck pass on an API that Node does not have.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const dependabot = readFileSync(new URL('../.github/dependabot.yml', import.meta.url), 'utf8')

describe('the Node version the code is typed against', () => {
  it('has the @types/node major of the oldest Node that engines allows', () => {
    const oldest = /^>=(\d+)$/.exec(pkg.engines.node)?.[1]
    expect(oldest).toBeDefined()
    expect(pkg.devDependencies['@types/node'].split('.')[0]).toBe(oldest)
  })

  it('tells Dependabot not to propose a new major of @types/node', () => {
    const npm = dependabot.split('- package-ecosystem: ').find((block) => block.startsWith('npm\n'))
    expect(npm).toMatch(/\n    ignore:\n(?:      #.*\n)*      - dependency-name: '@types\/node'\n        update-types:\n          - version-update:semver-major\n/)
  })
})
