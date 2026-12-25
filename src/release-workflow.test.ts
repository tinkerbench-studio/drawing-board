// Holds .github/workflows/release.yml: a pull request changes no version, a merge only publishes a prerelease, and a full release is cut on demand.
// And every workflow's checkout: pinned to a commit of 7.0.1 or later, whose credentials the release jobs push with.
// The version steps are run for real, on a throwaway repository, because the tag list, the check for a change and the plugin's version are shell.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

const config = read('.tick-it/config.json')

/** A throwaway repository holding this repository's Tick-it config, or the one given. */
const repository = (tickIt: string | null = config) => {
  const cwd = folder()
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true })
    writeFileSync(join(cwd, path), text)
  }
  const commit = (...paths: string[]) => {
    const since = git('rev-parse', 'HEAD')
    for (const path of paths) write(path, since)
    git('add', '-A')
    git('commit', '-q', '--allow-empty', '-m', 'change')
    return since
  }
  git('init', '-q')
  if (tickIt !== null) write('.tick-it/config.json', tickIt)
  git('add', '-A')
  git('commit', '-q', '--allow-empty', '-m', 'start')
  return { cwd, git, commit }
}

/** Runs a step's script as the runner does, and gives how it ended, what it printed and what it wrote to its outputs. */
const run = (name: string, step: string, cwd: string, env: Record<string, string>) => {
  const output = join(folder(), 'output')
  writeFileSync(output, '')
  const { status, stdout, stderr } = spawnSync('bash', ['-e', '-c', script(name, step)], {
    cwd,
    env: { ...process.env, ...env, GITHUB_OUTPUT: output },
    encoding: 'utf8',
  })
  return { status, printed: stdout + stderr, output: readFileSync(output, 'utf8') }
}

const nothing = 'tick-it-nothing-to-release'
const refusal = 'Refuse when nothing changed or the tag exists'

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
    expect([...job('prerelease').matchAll(/npm publish.*/g)].map((m) => m[0])).toEqual(['npm publish --ignore-scripts --tag pre'])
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
    refusals.push(job('dispatch').indexOf(`::notice title=${nothing}::`))
    expect(refusals.at(-1)).toBeGreaterThan(0)
    for (const at of refusals) expect(at).toBeLessThan(commit)
  })

  it('pushes main, then publishes, then releases, so a failed publish leaves no release', () => {
    const at = ['git push origin HEAD:main', 'run: npm publish --ignore-scripts\n', 'gh release create'].map((words) => job('dispatch').indexOf(words))
    expect(at.every((n) => n > 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })
})

describe('both', () => {
  it.each(['prerelease', 'dispatch'])('%s waits for the tests and the build', (name) => {
    expect(job(name)).toContain('\n    needs: [test, build]\n')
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
    const { cwd, commit } = repository()
    const changed = (...paths: string[]) => {
      const result = run(name, 'Look for a change to what ships', cwd, { SINCE: commit(...paths) })
      expect(result.status, result.printed).toBe(0)
      return result.output.includes('changed=true')
    }
    expect(changed('src/cli.test.ts', 'src/deep/er.test.ts', 'README.md', '.github/workflows/release.yml', 'docs/src/a.ts', 'docs/plugin/a.md', 'site/package.json')).toBe(false)
    for (const path of ['src/cli.ts', 'src/deep/er.ts', 'src/fixtures/a.html', 'plugin/skills/a/SKILL.md', 'package.json', 'package-lock.json'])
      expect(changed(path), path).toBe(true)
    expect(job(name)).toMatch(/id: package\n {8}if: steps\.ships\.outputs\.changed == 'true'/)
  })

  it.each(['prerelease', 'dispatch'])('%s takes what ships from the Tick-it config', (name) => {
    // Another list than this repository's: a root pattern, one for any depth, and an exclusion.
    const { cwd, commit } = repository(JSON.stringify({ releases: { paths: { include: ['/lib/**', '*.md'], exclude: ['/lib/skip/**'] } } }))
    const changed = (path: string) => run(name, 'Look for a change to what ships', cwd, { SINCE: commit(path) }).output.includes('changed=true')
    for (const path of ['lib/a.ts', 'README.md', 'docs/deep/a.md']) expect(changed(path), path).toBe(true)
    for (const path of ['src/cli.ts', 'package.json', 'lib/skip/a.ts', 'docs/lib/a.ts']) expect(changed(path), path).toBe(false)
  })

  it.each([
    ['no config file', null],
    ['no paths', '{ "releases": { "workflow": "release.yml" } }'],
    ['an empty include', '{ "releases": { "paths": { "include": [], "exclude": ["/a"] } } }'],
  ])('fails, rather than finding nothing, with %s', (_, tickIt) => {
    for (const name of ['prerelease', 'dispatch']) {
      const { cwd, commit } = repository(tickIt)
      const result = run(name, 'Look for a change to what ships', cwd, { SINCE: commit('src/cli.ts') })
      expect(result.status, name).not.toBe(0)
      expect(result.printed).not.toContain(nothing)
    }
  })

  it('puts no expression inside a script', () => {
    for (const name of jobs.keys())
      for (const step of steps(name)) expect(/^ {8}run: ([\s\S]*?)(?=^ {8}\w|(?![\s\S]))/m.exec(step)?.[1] ?? '').not.toContain('${{')
  })
})

describe('nothing to release', () => {
  it('writes the annotation and fails when nothing that ships changed, publishing and tagging nothing', () => {
    const { cwd, git, commit } = repository()
    git('tag', 'v0.10.3')
    const since = git('rev-parse', 'HEAD')
    commit('README.md', 'src/cli.test.ts')
    const ships = run('dispatch', 'Look for a change to what ships', cwd, { SINCE: since })
    expect(ships.status).toBe(0)
    expect(ships.output).toBe('')
    const before = [git('rev-parse', 'HEAD'), git('tag', '--list'), git('status', '--porcelain')]
    // The raise is skipped, so it has no outputs.
    const result = run('dispatch', refusal, cwd, { CHANGED: '', RAISED: '', VERSION: '', LAST: 'v0.10.3' })
    expect(result.status).toBe(1)
    expect(result.printed).toBe(`::notice title=${nothing}::Nothing that ships changed since v0.10.3.\n`)
    expect([git('rev-parse', 'HEAD'), git('tag', '--list'), git('status', '--porcelain')]).toEqual(before)
  })

  it('ends the run there: the step is given what the check found, and nothing after it runs on a failure', () => {
    const all = steps('dispatch')
    const at = all.findIndex((s) => s.startsWith(`name: ${refusal}\n`))
    expect(all[at]).toContain('CHANGED: ${{ steps.ships.outputs.changed }}\n')
    const acting = all.filter((s) => /git (commit|push)|npm publish|gh release create/.test(s))
    expect(acting).toHaveLength(3)
    for (const step of acting) expect(all.indexOf(step)).toBeGreaterThan(at)
    expect(job('dispatch')).not.toMatch(/always\(\)|failure\(\)|cancelled\(\)|continue-on-error/)
    expect(job('pages')).not.toMatch(/\bif:/)
  })

  it('is written in that one place only', () => {
    const all = readdirSync(new URL('../.github/workflows', import.meta.url)).map((file) => read(`.github/workflows/${file}`))
    expect(all.join('').split(`title=${nothing}`)).toHaveLength(2)
    expect(script('dispatch', refusal)).toContain(`title=${nothing}`)
  })

  it.each([
    ['a run that is not on main', 'Refuse a run that is not on main', { REF: 'refs/heads/other' }],
    ['a sha that is not main’s head', "Refuse a commit that is not main's head", { SHA: '0'.repeat(40), TESTED: 'HEAD' }],
    ['a main that moved', "Refuse a commit that is not main's head", { SHA: '', TESTED: '0'.repeat(40) }],
    ['no full release tag', 'Find the last full release', {}],
    ['a version that was not raised', refusal, { CHANGED: 'true', RAISED: 'false', VERSION: '', LAST: 'v0.10.3' }],
    ['a tag that exists', refusal, { CHANGED: 'true', RAISED: 'true', VERSION: '0.10.4', LAST: 'v0.10.3' }],
  ])('is not written for %s', (_, step, env) => {
    const { cwd, git } = repository()
    if ('VERSION' in env && env.VERSION) git('tag', `v${env.VERSION}`)
    const result = run('dispatch', step, cwd, 'TESTED' in env && env.TESTED === 'HEAD' ? { ...env, TESTED: git('rev-parse', 'HEAD') } : env)
    expect(result.status, result.printed).toBe(1)
    expect(result.printed).toContain('::error::Refused')
    expect(result.printed).not.toContain(nothing)
  })
})

describe('the queue', () => {
  it('runs merges and releases one behind another, and cancels none that waits', () => {
    expect(header).toContain(
      "\nconcurrency:\n  group: ${{ github.event_name == 'pull_request' && format('release-version-{0}', github.run_id) || 'release' }}\n  queue: max\n  cancel-in-progress: false\n",
    )
    // A job's own group would keep one waiting job only, and one named `release` would wait for its own run.
    expect(body).not.toContain('concurrency:')
  })
})

describe('dependency code runs apart from the tokens', () => {
  const code = (text: string) => text.replace(/^ *#.*\n/gm, '')
  const privileged = /: write\b|write-all|secrets|^ {4}environment:/m

  it('only the publishing jobs and the site deployment hold a write token or a secret', () => {
    // What is set for the whole workflow reaches every job: the whole permissions block, and no variable or secret.
    expect(code(header)).toContain('\npermissions:\n  contents: read\n\n')
    expect(code(header)).not.toMatch(privileged)
    expect(code(header)).not.toMatch(/^env:/m)
    expect([...jobs.keys()].filter((name) => privileged.test(code(job(name))))).toEqual(['prerelease', 'dispatch', 'pages'])
  })

  it('the job that installs and builds has only the read token and keeps no credentials', () => {
    expect(code(job('build'))).not.toMatch(/permissions:|environment:|secrets|token|env:/i)
    expect(job('build')).toContain('persist-credentials: false\n')
    expect([...code(job('build')).matchAll(/run: (.*)$/gm)].map((m) => m[1])).toEqual(['npm ci --ignore-scripts', 'npm run build'])
  })

  it.each(['prerelease', 'dispatch'])('%s runs nothing from node_modules', (name) => {
    const commands = [...code(job(name)).matchAll(/\b(?:npm|npx|node|yarn|pnpm) .*$/gm)].map((m) => m[0])
    expect(code(job(name))).not.toContain('node_modules')
    expect(commands).toHaveLength(1)
    expect(commands[0]).toMatch(/^npm publish --ignore-scripts\b/)
    expect([...job(name).matchAll(/uses: (\S+)@/g)].map((m) => m[1])).toEqual([
      'actions/checkout',
      'actions/setup-node',
      'tinkerbench-studio/github-actions/version-raise',
      'actions/download-artifact',
    ])
  })

  // With nothing installed, `prepare` would fail the publish, and npm 10 runs it even with --ignore-scripts.
  it.each(['prerelease', 'dispatch'])('%s publishes with an npm that runs no script', (name) => {
    expect(job(name)).toMatch(/uses: actions\/setup-node@.*\n {8}with:\n {10}node-version: 24\n/)
  })

  it('publishes what the build job uploaded, taken before anything is committed', () => {
    expect(job('build')).toMatch(/uses: actions\/upload-artifact@[0-9a-f]{40} .*\n {8}with:\n {10}name: dist\n {10}path: dist\n {10}if-no-files-found: error\n/)
    for (const name of ['prerelease', 'dispatch']) {
      expect(job(name)).toMatch(/uses: actions\/download-artifact@[0-9a-f]{40} .*\n {8}with:\n {10}name: dist\n {10}path: dist\n/)
      expect(job(name).indexOf('actions/download-artifact@')).toBeLessThan(job(name).indexOf('git commit'))
    }
  })

  // The tests and the site are other workflows, called from here: what they install must be as bare of tokens.
  it('the tests are called with no write token and no secret', () => {
    expect(code(job('test'))).not.toMatch(/permissions:|secrets/)
    const ci = code(read('.github/workflows/ci.yml'))
    expect(ci).toContain('\npermissions:\n  contents: read\n')
    expect(ci).not.toMatch(privileged)
  })

  it('the site is built with the read token, and only deployed with a write token', () => {
    expect(code(job('pages'))).not.toContain('secrets')
    const [top = '', rest = ''] = code(read('.github/workflows/pages.yml')).split(/^jobs:\n/m)
    expect(top).toContain('\npermissions:\n  contents: read\n')
    expect(top).not.toMatch(privileged)
    const [build = '', deploy = ''] = rest.split(/^ {2}deploy:\n/m)
    expect(build).not.toMatch(/permissions:|environment:|secrets/)
    expect(deploy).not.toMatch(/\brun:/)
    expect([...deploy.matchAll(/uses: (\S+)@/g)].map((m) => m[1])).toEqual(['actions/deploy-pages'])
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

  it('says where what ships is listed, and does not list it again', () => {
    const releasing = read('README.md').split('\n### Releasing\n')[1]?.split('\n## ')[0] ?? ''
    expect(releasing).toContain('What ships is listed in `releases.paths` of `.tick-it/config.json`')
    expect(releasing).not.toMatch(/package-lock\.json|test files aside/)
  })

  it('describes one released version, and no two separate ones', () => {
    expect(read('README.md')).toContain('released under one version')
    for (const path of ['README.md', 'CLAUDE.md', '.claude/skills/one-home-for-a-fact/SKILL.md']) expect(read(path), path).not.toMatch(/separate versions|two versions/i)
  })
})
