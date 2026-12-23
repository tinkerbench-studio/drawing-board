// Holds .github/workflows/release.yml: a pull request changes no version, a merge only publishes a prerelease, and a full release is cut on demand.
// And every workflow's checkout: pinned to a commit of 7.0.1 or later, whose credentials the release jobs push with.
// The version steps are run for real, on a throwaway repository, because the tag list, the check for a change and the plugin's version are shell.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const workflow = read('.github/workflows/release.yml')
const [header = '', body = ''] = workflow.split(/^jobs:\n/m)
const jobs = new Map(
  body
    .split(/^ {2}(?=[a-z]+:\n)/m)
    .filter((j) => /^[a-z]+:\n/.test(j))
    .map((j) => [j.slice(0, j.indexOf(':')), j]),
)
const job = (name: string) => jobs.get(name) ?? ''
const steps = (name: string) => job(name).split(/^ {6}- /m).slice(1)
/** The shell of the step with this name. */
const script = (name: string, step: string) => {
  const text = steps(name).find((s) => s.startsWith(`name: ${step}\n`)) ?? ''
  const block = /^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(text)?.[1]?.replace(/^ {10}/gm, '')
  const found = block ?? /^ {8}run: (.*)$/m.exec(text)?.[1]
  if (!found) throw new Error(`no step "${step}" with a script in ${name}`)
  return found
}

const made: string[] = []
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-workflow-'))
  made.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('the pull request check', () => {
  it('checks each of the two versions in a step of its own', () => {
    expect(job('version')).toContain("if: github.event_name == 'pull_request'")
    expect([...job('version').matchAll(/copies: (.*)/g)].map((m) => m[1])).toEqual(['package.json', 'plugin/.claude-plugin/plugin.json'])
  })
})

describe('a merge', () => {
  it('pushes the tag and nothing to main', () => {
    expect([...job('prerelease').matchAll(/git push .*/g)].map((m) => m[0])).toEqual(['git push origin "refs/tags/v$VERSION"'])
  })

  it('publishes under pre and releases a prerelease that is not the latest', () => {
    expect([...job('prerelease').matchAll(/npm publish.*/g)].map((m) => m[0])).toEqual(['npm publish --tag pre'])
    expect(job('prerelease')).toMatch(/gh release create .* --prerelease --latest=false/)
  })

  it('commits, publishes and releases only when the version was written', () => {
    const acting = steps('prerelease').filter((s) => /git (commit|push)|npm publish|gh release create/.test(s))
    expect(acting).toHaveLength(3)
    for (const step of acting) expect(step).toContain("if: steps.package.outputs.raised == 'true'")
  })
})

describe('a release on demand', () => {
  it('takes the inputs Tick-it sends, with the three parts', () => {
    expect(header).toContain('options: [patch, minor, major]')
    for (const input of ['part', 'sha', 'release']) expect(header).toMatch(new RegExp(`^ {6}${input}:$`, 'm'))
    expect(header).toMatch(/^run-name: .*inputs\.release/m)
  })

  it('makes every refusal before it commits', () => {
    const commit = job('dispatch').indexOf('git commit')
    const refusals = [...job('dispatch').matchAll(/::error::Refused/g)].map((m) => m.index)
    expect(refusals).toHaveLength(6)
    for (const at of refusals) expect(at).toBeLessThan(commit)
  })

  it('pushes main, then publishes, then releases, so a failed publish leaves no release', () => {
    const at = ['git push origin HEAD:main', 'run: npm publish\n', 'gh release create'].map((words) => job('dispatch').indexOf(words))
    expect(at.every((n) => n > 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })
})

describe('both', () => {
  it.each(['prerelease', 'dispatch'])('%s waits for the tests and runs one at a time', (name) => {
    expect(job(name)).toContain('needs: test')
    expect(job(name)).toMatch(/concurrency:\n {6}group: release\n {6}cancel-in-progress: false/)
  })

  it.each(['prerelease', 'dispatch'])('%s raises from the last full release, whatever prereleases there are', (name) => {
    const cwd = folder()
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
    git('init', '-q')
    for (const tag of ['v0.9.0', 'v0.10.0', 'v0.10.1-pre.1', 'v0.10.1-pre.10']) {
      git('commit', '-q', '--allow-empty', '-m', tag)
      git('tag', tag)
    }
    const output = join(cwd, 'output')
    execFileSync('bash', ['-euo', 'pipefail', '-c', script(name, 'Find the last full release')], { cwd, env: { ...process.env, GITHUB_OUTPUT: output } })
    expect(readFileSync(output, 'utf8')).toContain(`commit=${git('rev-list', '-n', '1', 'v0.10.0')}`)
  })

  it.each(['prerelease', 'dispatch'])("%s gives the plugin the package's version", (name) => {
    const cwd = folder()
    execFileSync('mkdir', ['-p', join(cwd, 'plugin/.claude-plugin')])
    const manifest = join(cwd, 'plugin/.claude-plugin/plugin.json')
    writeFileSync(manifest, read('plugin/.claude-plugin/plugin.json'))
    execFileSync('bash', ['-euo', 'pipefail', '-c', script(name, "Give the plugin the package's version")], {
      cwd,
      env: { ...process.env, VERSION: '0.9.2-pre.12' },
    })
    expect(JSON.parse(readFileSync(manifest, 'utf8'))).toEqual({ ...JSON.parse(read('plugin/.claude-plugin/plugin.json')), version: '0.9.2-pre.12' })
  })

  it.each(['prerelease', 'dispatch'])('%s fails when there is no plugin version to write', (name) => {
    const cwd = folder()
    execFileSync('mkdir', ['-p', join(cwd, 'plugin/.claude-plugin')])
    writeFileSync(join(cwd, 'plugin/.claude-plugin/plugin.json'), '{ "name": "drawing-board" }')
    const run = () => execFileSync('bash', ['-euo', 'pipefail', '-c', script(name, "Give the plugin the package's version")], { cwd, env: { ...process.env, VERSION: '0.9.2' } })
    expect(run).toThrow()
  })

  it.each([
    ['prerelease', 'github.event.before'],
    ['dispatch', 'steps.last.outputs.commit'],
  ])('%s looks since %s, and writes the plugin version before it commits', (name, since) => {
    expect(job(name)).toContain(`SINCE: \${{ ${since} }}`)
    const at = ["name: Give the plugin the package's version", 'git commit'].map((words) => job(name).indexOf(words))
    expect(at[0]).toBeGreaterThan(0)
    expect(at[1]).toBeGreaterThan(at[0] ?? 0)
  })

  it.each(['prerelease', 'dispatch'])('%s raises a version only when something that ships changed', (name) => {
    const cwd = folder()
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
    const changed = (...paths: string[]) => {
      const since = git('rev-parse', 'HEAD')
      for (const path of paths) {
        execFileSync('mkdir', ['-p', dirname(join(cwd, path))])
        writeFileSync(join(cwd, path), since)
      }
      git('add', '-A')
      git('commit', '-q', '-m', 'change')
      const output = join(folder(), 'output')
      writeFileSync(output, '')
      execFileSync('bash', ['-euo', 'pipefail', '-c', script(name, 'Look for a change to what ships')], { cwd, env: { ...process.env, SINCE: since, GITHUB_OUTPUT: output } })
      return readFileSync(output, 'utf8').includes('changed=true')
    }
    git('init', '-q')
    git('commit', '-q', '--allow-empty', '-m', 'start')
    expect(changed('src/cli.test.ts', 'src/deep/er.test.ts', 'README.md', '.github/workflows/release.yml', 'docs/src/a.ts')).toBe(false)
    for (const path of ['src/cli.ts', 'plugin/skills/a/SKILL.md', 'package.json', 'package-lock.json']) expect(changed(path), path).toBe(true)
    expect(job(name)).toMatch(/id: package\n {8}if: steps\.ships\.outputs\.changed == 'true'/)
  })

  it('puts no expression inside a script', () => {
    for (const name of jobs.keys())
      for (const step of steps(name)) expect(/^ {8}run: ([\s\S]*?)(?=^ {8}\w|(?![\s\S]))/m.exec(step)?.[1] ?? '').not.toContain('${{')
  })
})

describe('the shared version actions', () => {
  // The release jobs do not run on a pull request, so nothing else reads their pins there.
  it('are each pinned to a full commit of v1.8.0 or later', () => {
    const uses = workflow.split('\n').filter((line) => /uses: \S+\/version-(check|raise)@/.test(line))
    expect(uses).toHaveLength(4)
    for (const line of uses) {
      const [, major, minor] = /@[0-9a-f]{40} # v(\d+)\.(\d+)\.\d+$/.exec(line) ?? []
      expect(Number(major) > 1 || (Number(major) === 1 && Number(minor) >= 8), line).toBe(true)
    }
  })
})

describe('every checkout', () => {
  it('is pinned to a commit of v7.0.1 or later', () => {
    const uses = readdirSync(new URL('../.github/workflows', import.meta.url)).flatMap((file) =>
      [...read(`.github/workflows/${file}`).matchAll(/uses: *(actions\/checkout@.*)$/gm)].map((m) => `${file}: ${m[1]}`),
    )
    expect(uses.length).toBeGreaterThan(0)
    for (const use of uses) {
      const [, major, minor, patch] = /@[0-9a-f]{40} # v(\d+)\.(\d+)\.(\d+)$/.exec(use)?.map(Number) ?? []
      expect((major ?? 0) * 1e6 + (minor ?? 0) * 1e3 + (patch ?? 0), use).toBeGreaterThanOrEqual(7_000_001)
    }
  })
})

describe('the README', () => {
  it('says what a pull request, a merge and a release each do', () => {
    const releasing = read('README.md').split('\n### Releasing\n')[1]?.split('\n## ')[0] ?? ''
    for (const words of ['A pull request leaves both versions as they are', 'A merge publishes a prerelease', 'A release is cut on demand', '`main` keeps the last full release'])
      expect(releasing).toContain(words)
  })

  it('describes one released version, and no two separate ones', () => {
    expect(read('README.md')).toContain('released under one version')
    for (const path of ['README.md', 'CLAUDE.md', '.claude/skills/one-home-for-a-fact/SKILL.md']) expect(read(path), path).not.toMatch(/separate versions|two versions/i)
  })
})
