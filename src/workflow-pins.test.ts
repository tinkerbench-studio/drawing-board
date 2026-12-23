// Holds the actions/setup-node pins in .github/workflows: a commit, at v7.2.0 or later. The version is read from the comment Dependabot writes.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const folder = new URL('../.github/workflows/', import.meta.url)

describe('the workflows', () => {
  it('pin every setup-node step to a commit of v7.2.0 or later', () => {
    const uses = readdirSync(folder).flatMap((file) =>
      [...readFileSync(new URL(file, folder), 'utf8').matchAll(/uses:\s*actions\/setup-node@.*/g)].map((m) => ({ file, line: m[0] })),
    )
    expect(uses.length).toBeGreaterThan(0)
    for (const { file, line } of uses) {
      const pin = /@[0-9a-f]{40} # v(\d+)\.(\d+)\.\d+$/.exec(line)
      expect(pin, `${file}: ${line}`).not.toBeNull()
      const [major, minor] = [Number(pin?.[1]), Number(pin?.[2])]
      expect(major > 7 || (major === 7 && minor >= 2), `${file}: ${line}`).toBe(true)
    }
  })
})
