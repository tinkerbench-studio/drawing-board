#!/usr/bin/env node
// drawing-board <snapshot|check|index|report|status|find> [--config <file>] [--canvas <id>]: the committed snapshot of a design canvas.
// drawing-board <prototype|fold-in|clean-up> …: edits to a read canvas's page index, on disk only.
// drawing-board <story-shot|compare-pictures> …: pictures for a UX change, with no config.
// drawing-board render-check …: what can be measured on the named boards and their stories once rendered.
// drawing-board lint --from <folder> …: what code can find on the boards of a folder read from the canvas.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { cleanUpPlan, foldInPlan, planLines, prototypePlan, type IndexPlan, type ReadFolder } from './canvas-index.ts'
import { forgetComparison, markUnchanged, recordComparisons, type Compared } from './compared.ts'
import { canvasOption, CONFIG_FILE, LEGACY_CONFIG_FILE, loadConfig, snapshotConfigs, type Config } from './config.ts'
import { findBoards } from './find.ts'
import { parseChanged, requiredPictures } from './required-pictures.ts'
import { compareOptions, storyShotOptions } from './pictures.ts'
import { loadHooks } from './hooks.ts'
import { renderCheckOptions } from './render-check.ts'
import { lintFolder } from './lint.ts'
import { boardNameProblems, canvasFiles, checkProblems, checkWarnings, project, readFiles, storyTitles } from './project.ts'
import { SnapshotError } from './sample.ts'
import { DS_ASSUMPTION, unreadBound } from './check.ts'
import { ARTIFACT_RECORD, boardList, boardsOf, buildSnapshot, countCanvasFiles, designSystemsOf, metaPath, notCopiedNotes, recordOf, refreshedNames, screensOf, snapshotOptions, STORY_INDEX, storyIndexOf, unrecordedBoards } from './snapshot.ts'
import { canvasStatus } from './status.ts'

const flag = (argv: readonly string[], name: string) => {
  const at = argv.indexOf(`--${name}`)
  return at === -1 ? undefined : argv[at + 1]
}

/** The text of a path under `<from>/project`, or undefined when the folder does not hold it. */
const reader = (from: string) => (path: string) => (existsSync(join(from, 'project', path)) ? readFileSync(join(from, 'project', path), 'utf8') : undefined)

const snapshot = (config: Config, argv: readonly string[]) => {
  const { from, version, only, tokens } = snapshotOptions(argv)
  if (config.artifact === null) throw new SnapshotError(`No canvas link yet: set "artifact" in ${CONFIG_FILE} (or ${LEGACY_CONFIG_FILE}) for the first snapshot (later ones read it from artifact.json).`)
  const p = project(config)
  const map = p.map()
  const read = reader(from)
  const canvasText = read('canvas.json')
  if (canvasText === undefined) throw new SnapshotError(`${from}/project/canvas.json was not read.`)
  const tokensText = read(config.tokens)
  if (tokensText === undefined) throw new SnapshotError(`${from}/project/${config.tokens} was not read.`)
  for (const note of notCopiedNotes(only ?? [], map)) console.warn(`warning: ${note}`)
  const canvas: unknown = JSON.parse(canvasText)
  const before = new Map(p.metas().map(m => [m.file, m]))
  const snap = buildSnapshot({ canvas, tokensText, version, map, read, previous: f => before.get(f), only, tokens, existing: [...before.values()], prototype: config.prototypePages })
  const onCanvas = boardsOf(canvas, config.prototypePages).map(b => b.file)
  // Only the boards the snapshot holds: a partial refresh of a shared canvas must not record the boards other changes published.
  const held = new Set(snap.metas.map(m => m.file))
  const count = countCanvasFiles(canvas, config.tokens, readFiles(from))
  const record = recordOf({ canvas: config.canvas.id, artifact: config.artifact, version, full: only === undefined, previous: p.record(), files: count, boards: onCanvas.filter(f => held.has(f)), designSystems: designSystemsOf(canvas) })
  const runtime = join(from, 'artifact-type/dc-runtime.js')
  if (only === undefined && !existsSync(runtime)) throw new SnapshotError(`${runtime} was not read: boards render offline only with the canvas runtime.`)
  // The snapshot is only touched once everything above has been read, so a refusal there leaves the old one.
  // The map entries are kept by hand, not read from the canvas: the refresh leaves them.
  // A partial refresh clears only the named boards' files; every other board's files are left byte for byte.
  const stale = (only ?? []).flatMap(f => [f, metaPath(f).replace(/^boards\//, '')])
  const boards = existsSync(p.file('boards')) ? readdirSync(p.file('boards')) : []
  for (const name of only === undefined ? refreshedNames(boards) : stale) rmSync(p.file(`boards/${name}`), { recursive: true, force: true })
  mkdirSync(p.file('boards'), { recursive: true })
  for (const [path, text] of Object.entries({ ...snap.files, [ARTIFACT_RECORD]: JSON.stringify(record, null, 2) + '\n', [STORY_INDEX]: JSON.stringify(storyIndexOf(map), null, 2) + '\n' })) {
    mkdirSync(dirname(p.file(path)), { recursive: true })
    writeFileSync(p.file(path), text)
  }
  if (only === undefined) writeFileSync(p.file('boards/support.js'), readFileSync(runtime))
  const moved = snap.metas.filter(m => m.copy !== undefined && before.get(m.file)?.copy?.hash !== m.copy.hash).length
  if (only !== undefined) {
    console.log(`Partial snapshot of ${config.artifact} version ${version}: ${only.length} named boards rewritten, ${moved} of them changed (and now at ${version}); every other board left as committed.`)
    const missing = unrecordedBoards(onCanvas, snap.metas.map(m => m.file), only)
    if (missing.length > 0) console.log(`On the canvas but not in the snapshot, and not named: ${missing.join(', ')}. A full refresh adds them.`)
  } else console.log(`Snapshot of ${config.artifact} version ${version}: ${snap.boards.boards.length} boards, ${screensOf(map).length} copied, ${moved} of them changed (and now at ${version}).`)
  if (record.unread !== undefined) console.log(`The canvas holds at least ${record.files} files: ${unreadBound(record.unread)}. Read them too for the full count.`)
  if (Object.keys(designSystemsOf(canvas)).length > 0) console.log(DS_ASSUMPTION)
}

/** The configs a command reads: the canvas named with --canvas, else every canvas that has a snapshot. */
const chosenConfigs = (path: string | undefined, canvasId: string | undefined): Config[] => (canvasId === undefined ? snapshotConfigs(loadConfig(path)) : [loadConfig(path, canvasId)])

/**
 * The package's checks on each canvas (its id before each line when there are several), board names across them,
 * then the project's own from its `checks()` hook, once, with the main canvas's config. Then the canvas files and
 * the warnings, which never change the exit code unless `strict` (`--strict`) is set: then any warning fails the check.
 */
const check = async (path: string | undefined, canvasId: string | undefined, strict = false) => {
  const main = loadConfig(path)
  const configs = chosenConfigs(path, canvasId)
  const tag = (config: Config) => (line: string) => (configs.length > 1 ? `[${config.canvas.id}] ${line}` : line)
  const hooks = await loadHooks(main)
  const problems = [...configs.flatMap(c => checkProblems(c).map(tag(c))), ...boardNameProblems(main), ...((await hooks.checks?.({ config: main, canvas: project(main) })) ?? [])]
  if (problems.length > 0) {
    console.error(problems.map(problem => `- ${problem}`).join('\n'))
    process.exitCode = 1
  } else console.log('The design canvas snapshot is in step.')
  for (const config of configs) {
    const files = canvasFiles(config)
    if (!files.warning) console.log(tag(config)(files.line))
  }
  const warnings = configs.flatMap(config => checkWarnings(config).map(tag(config)))
  for (const warning of warnings) console.warn(`warning: ${warning}`)
  if (strict && warnings.length > 0) {
    console.error(`--strict: ${warnings.length} ${warnings.length === 1 ? 'warning is' : 'warnings are'} treated as ${warnings.length === 1 ? 'an error' : 'errors'}.`)
    process.exitCode = 1
  }
}

/** A folder read from the canvas against the snapshot: what a refresh would change. Writes nothing. */
const status = (config: Config, argv: readonly string[]) => {
  const from = flag(argv, 'from')
  if (from === undefined || from.startsWith('--')) throw new SnapshotError('Usage: drawing-board status --from <folder read from the canvas> [--canvas <id>]')
  const p = project(config)
  const found = canvasStatus({ from, read: reader(from), paths: readFiles(from), tokens: config.tokens, metas: p.metas(), prototype: config.prototypePages, limits: config.limits, record: p.record(), ...(config.designSystems === undefined ? {} : { expected: config.designSystems }) })
  console.log([`The canvas "${config.canvas.id}" read in ${from}, against its snapshot:`, ...found.lines.map(line => `- ${line}`)].join('\n'))
  if (found.files.warning) console.warn(`warning: ${found.files.line}`)
  else console.log(found.files.line)
  if (found.assumption !== undefined) console.log(found.assumption)
}

/** The value of a flag a command cannot do without. */
const needed = (argv: readonly string[], name: string, usage: string): string => {
  const value = flag(argv, name)
  if (value === undefined || value.startsWith('--')) throw new SnapshotError(`Usage: drawing-board ${usage}`)
  return value
}

/** A flag that may be left out, but not left without its value. */
const optional = (argv: readonly string[], name: string, usage: string) => (argv.includes(`--${name}`) ? needed(argv, name, usage) : undefined)

/** A folder read from a canvas; only its regular files, so a link in it is never followed. */
const readFolder = (from: string): ReadFolder => ({ paths: readFiles(from), read: path => readFileSync(join(from, 'project', path), 'utf8') })

const INDEX_USAGE = {
  prototype: 'prototype --from <folder> --ticket <KEY> --boards A.dc.html,B.dc.html [--source <folder>] [--page <id>] [--name <title>] [--size <width>x<height>]',
  'fold-in': 'fold-in --from <folder> --ticket <KEY> --page <id> --boards A.dc.html,B.dc.html [--source <folder>] [--name <title>] [--canvas <id>]',
  'clean-up': 'clean-up --from <folder> --ticket <KEY> [--page <id>]',
}

/** Refuses a flag the command does not take, `--page=x` and a misspelt one included: left unread, it would change what is edited. */
const knownFlags = (argv: readonly string[], usage: string) => {
  const flags: readonly string[] = usage.match(/--[a-z-]+/g) ?? []
  const unknown = argv.find(a => a.startsWith('--') && a !== '--config' && !flags.includes(a))
  if (unknown !== undefined) throw new SnapshotError(`${unknown} is not a flag here. Usage: drawing-board ${usage}`)
}

const sizeOf = (size: string) => {
  const found = /^([1-9]\d*)x([1-9]\d*)$/.exec(size)
  if (found === null) throw new SnapshotError(`--size is <width>x<height>, such as 1280x800, not "${size}".`)
  return { w: Number(found[1]), h: Number(found[2]) }
}

/** The plan of one of the index commands, from its flags. */
const planFor = (command: keyof typeof INDEX_USAGE, load: () => Config, argv: readonly string[]): { from: string; plan: IndexPlan } => {
  const usage = INDEX_USAGE[command]
  knownFlags(argv, usage)
  const config = load()
  const from = needed(argv, 'from', usage)
  const common = { from, folder: readFolder(from), ticket: needed(argv, 'ticket', usage), tokens: config.tokens, limit: config.limits.files, prototype: config.prototypePages }
  const page = optional(argv, 'page', usage)
  if (command === 'clean-up') return { from, plan: cleanUpPlan({ ...common, ...(page === undefined ? {} : { page }) }) }
  const sourceFrom = optional(argv, 'source', usage)
  const name = optional(argv, 'name', usage)
  const given = {
    ...common,
    boards: boardList(needed(argv, 'boards', usage)),
    ...(sourceFrom === undefined ? {} : { source: { from: sourceFrom, folder: readFolder(sourceFrom) } }),
    ...(name === undefined ? {} : { name }),
  }
  if (given.boards.length === 0) throw new SnapshotError('--boards names no board.')
  if (command === 'fold-in') {
    if (page === undefined) throw new SnapshotError(`Usage: drawing-board ${usage}`)
    const elsewhere = Object.fromEntries(snapshotConfigs(config).filter(c => c.canvas.id !== config.canvas.id).map(c => [c.canvas.id, project(c).metas().map(m => m.file)]))
    return { from, plan: foldInPlan({ ...given, page, elsewhere }) }
  }
  const size = optional(argv, 'size', usage)
  return { from, plan: prototypePlan({ ...given, ...(page === undefined ? {} : { page }), ...(size === undefined ? {} : { size: sizeOf(size) }) }) }
}

const LINT_USAGE = 'lint --from <folder> [--boards A.dc.html,B.dc.html] [--strict]'

/** The boards of a folder read from the canvas against the lint rules; exits 1 naming each board and rule. Writes nothing. */
const lint = (config: () => Config, argv: readonly string[]) => {
  knownFlags(argv, LINT_USAGE)
  // A name with no comma before it would otherwise be left out, and its board pass unchecked.
  const stray = argv.find((arg, at) => !arg.startsWith('--') && !['--from', '--boards', '--config'].includes(argv[at - 1] ?? ''))
  if (stray !== undefined) throw new SnapshotError(`"${stray}" is not read: separate board names with commas. Usage: drawing-board ${LINT_USAGE}`)
  const from = needed(argv, 'from', LINT_USAGE)
  const named = optional(argv, 'boards', LINT_USAGE)
  const boards = named === undefined ? undefined : boardList(named)
  if (boards?.length === 0) throw new SnapshotError('--boards names no board.')
  const found = lintFolder(config(), from, boards)
  if (found.findings.length > 0) {
    console.error(found.findings.map(f => `- ${f.board}: ${f.rule}: ${f.message}`).join('\n'))
    process.exitCode = 1
  } else console.log(`Linted ${found.boards} ${found.boards === 1 ? 'board' : 'boards'}: no problems.`)
  for (const warning of found.warnings) console.warn(`warning: ${warning}`)
  if (argv.includes('--strict') && found.warnings.length > 0) {
    console.error(`--strict: ${found.warnings.length} ${found.warnings.length === 1 ? 'warning is' : 'warnings are'} treated as ${found.warnings.length === 1 ? 'an error' : 'errors'}.`)
    process.exitCode = 1
  }
}

/** Plans, then writes the folder (a refusal comes first, so it writes nothing) and prints what to publish and delete. */
const editCanvasIndex = (command: keyof typeof INDEX_USAGE, config: () => Config, argv: readonly string[]) => {
  const { from, plan } = planFor(command, config, argv)
  // Removed first, so a write never follows a link out of the folder.
  for (const path of [...Object.keys(plan.write), ...plan.delete]) rmSync(join(from, 'project', path), { force: true })
  for (const [path, text] of Object.entries(plan.write)) writeFileSync(join(from, 'project', path), text)
  console.log(planLines(plan).join('\n'))
}

/** The flags of `find` that take a value. */
const VALUE_FLAGS = new Set(['--canvas', '--config'])

/** The words of `find`: its arguments, leaving out each flag and the value of one that takes a value. */
const words = (argv: readonly string[]) => argv.filter((arg, at) => !arg.startsWith('--') && !VALUE_FLAGS.has(argv[at - 1] ?? ''))

/** The boards of every snapshot (or the canvas named) that match the words, best first. */
const find = (argv: readonly string[]) => {
  const query = words(argv)
  if (query.length === 0) throw new SnapshotError('Usage: drawing-board find <words…> [--canvas <id>]')
  const canvases = chosenConfigs(flag(argv, 'config'), canvasOption(argv)).map(config => {
    const p = project(config)
    const pages = p.pages()
    return { id: config.canvas.id, metas: p.metas(), map: p.map(), ...(pages === undefined ? {} : { pages }) }
  })
  const found = findBoards(canvases, query)
  if (found.length === 0) return void console.log(`No board matches "${query.join(' ')}".`)
  console.log(found.map(b => [b.canvas, b.page ?? 'no page', b.file, b.story ?? 'no story'].join('  ')).join('\n'))
}

/** Rewrites story-index.json from the map files alone (no canvas needed), after a map file is edited or a merge touched them. */
const storyIndex = (config: Config) => {
  const p = project(config)
  writeFileSync(p.file(STORY_INDEX), JSON.stringify(storyIndexOf(p.map()), null, 2) + '\n')
  console.log(`Wrote ${STORY_INDEX} from the boards/*.map.json files.`)
}

const report = (config: Config) => {
  const map = project(config).map()
  const shown = new Set(Object.values(map).map(e => e.story))
  const without = Object.entries(map).filter(([, e]) => e.story === undefined)
  const unshown = storyTitles(config).filter(t => !shown.has(t))
  console.log(['# Boards with no story', '', ...(without.length ? without.map(([f, e]) => `- ${f}: ${String(e.none)}`) : ['_none_']), '', '# Stories no board points at', '', ...(unshown.length ? unshown.map(t => `- ${t}`) : ['_none_']), ''].join('\n'))
}

/** The changed paths: `git diff --name-only <base>...HEAD` with `--base`, else stdin, one per line. */
const changedPaths = (config: Config, argv: readonly string[]): string[] => {
  const base = flag(argv, 'base')
  if (argv.includes('--base') && (base === undefined || base.startsWith('-'))) throw new SnapshotError('--base names no ref: put it after the flag, as --base origin/main.')
  if (base === undefined) return parseChanged(readFileSync(0, 'utf8'))
  const diff = spawnSync('git', ['diff', '--name-only', '--relative', `${base}...HEAD`], { cwd: config.root, encoding: 'utf8' })
  if (diff.status !== 0) throw new SnapshotError(`git diff --name-only ${base}...HEAD failed: ${(diff.stderr || String(diff.error ?? 'no output')).trim()}`)
  return parseChanged(diff.stdout)
}

/** The entry files of each page, from the `pageSources()` hook; none with no hook. */
const pageEntries = async (config: Config): Promise<Record<string, readonly string[]>> => {
  const hooks = await loadHooks(config)
  try {
    return (await hooks.pageSources?.({ config, canvas: project(config) })) ?? {}
  } catch (error) {
    throw new SnapshotError(`The pageSources() hook threw: ${(error as Error).message}`)
  }
}

/** Prints the stories and pages the changed paths touch and the pictures they need, as JSON; prints nothing when anything fails. */
const requiredPicturesCommand = async (config: Config, argv: readonly string[]) => {
  const changed = changedPaths(config, argv)
  const pages = await pageEntries(config)
  console.log(JSON.stringify(markUnchanged(config, requiredPictures(config, changed, pages), pages), null, 2))
}

/** Keeps what compare-pictures found the same, for required-pictures. The pictures are made by now, so a failure here is a warning. */
const keepComparisons = async (config: Config, compared: readonly Compared[]) => {
  try {
    const stale = recordComparisons(config, compared, await pageEntries(config))
    for (const name of stale) console.warn(`warning: ${name} is not kept as unchanged: a file it is drawn from is newer than its after picture. Take the picture again and compare.`)
  } catch (error) {
    console.warn(`warning: no comparison was kept, so required-pictures marks nothing unchanged from this run: ${(error as Error).message}`)
  }
}

const USAGE = `Usage: drawing-board <snapshot|check|index|report> [--config <file>] [--canvas <id>]
       drawing-board check [--strict]   (--strict: a warning fails the check too)
       drawing-board required-pictures [--base <ref>]   (changed paths from stdin, one per line, or git diff --name-only <ref>...HEAD)
       drawing-board status --from <folder> [--canvas <id>]
       drawing-board ${LINT_USAGE}
       drawing-board find <words…> [--canvas <id>]
       drawing-board ${INDEX_USAGE.prototype}
       drawing-board ${INDEX_USAGE['fold-in']}
       drawing-board ${INDEX_USAGE['clean-up']}
       drawing-board annotate [--board <Board>.dc.html] [--storybook <dir>] [--story-id <id>] [--width N] [--theme light|dark] [--out <dir>]
       (board-shot is the same command under its earlier name)
       drawing-board layout [--board <Board>.dc.html] [--storybook <dir>] [--story-id <id>] [--width N] [--tolerance N] [--attr <attribute>] [--origin <selector>] [--out <dir>]
       drawing-board compare [--storybook <dir>]
       drawing-board page-shots [--out <dir>] [--theme <theme>] [--only page,page] [--mark <selector>]
       drawing-board render-check --boards A.dc.html,B.dc.html [--storybook <dir>] [--width N] [--theme light|dark] [--boards-dir <dir>] [--canvas <id>]
       drawing-board story-shot <storybook-static-dir> <story-id> <out.png> [--width N] [--theme light|dark] | --list
       drawing-board compare-pictures <before-dir> <after-dir> <out-dir> [--from-x N] [--left BEFORE] [--right AFTER]
       drawing-board browser   (which Chromium the picture commands start, and why)
Settings come from the nearest ${CONFIG_FILE} (or ${LEGACY_CONFIG_FILE}), every one defaulted (see the README).`

/** The browser commands load the browser code only when they run, so the snapshot commands never need playwright-core. */
const browserCommand = async (command: string, argv: readonly string[], config: () => Config) => {
  if (command === 'story-shot' || command === 'compare-pictures' || command === 'browser') {
    const run = await import('./pictures-run.ts')
    const loaded = config()
    const options = run.launchOptions(loaded)
    if (command === 'story-shot') return run.storyShot(storyShotOptions(argv), options)
    if (command === 'compare-pictures') {
      const asked = compareOptions(argv)
      // Before anything can fail: no earlier answer outlives a run that has, or may not reach, a picture of that name.
      for (const folder of [asked.before, asked.after]) for (const file of existsSync(folder) ? readdirSync(folder) : []) if (file.endsWith('.png')) forgetComparison(loaded.root, file.slice(0, -4))
      const compared: Compared[] = []
      await run.comparePictures(asked, options, pair => compared.push(pair))
      return await keepComparisons(loaded, compared)
    }
    const chosen = await run.whichChromium(options)
    return void console.log(`${chosen.path ?? "playwright-core's own browser"} (${chosen.source})`)
  }
  if (command === 'render-check') {
    const run = await import('./render-check-run.ts')
    const { report, passed } = await run.renderCheck(config(), renderCheckOptions(argv))
    console.log(report)
    if (!passed) process.exitCode = 1
    return
  }
  if (command === 'layout') {
    const run = await import('./layout-run.ts')
    return void console.log((await run.layout(config(), run.layoutOptions(argv))).report)
  }
  const run = await import('./board-shot-run.ts')
  if (command === 'compare') return void console.log(await run.compareStories(config(), flag(argv, 'storybook')))
  if (command === 'page-shots') return void (await run.pageShots(config(), run.pageShotsOptions(argv)))
  const { made, failed } = await run.boardShots(config(), run.boardShotOptions(argv))
  console.log(made.join('\n'))
  if (failed.length > 0) throw new Error(`Not made:\n${failed.map(f => `- ${f}`).join('\n')}`)
}

const BROWSER_COMMANDS = new Set(['browser', 'story-shot', 'compare-pictures', 'annotate', 'board-shot', 'layout', 'compare', 'page-shots', 'render-check'])

const main = async (argv: readonly string[]) => {
  const [command = '', ...rest] = argv
  const config = () => loadConfig(flag(argv, 'config'), canvasOption(argv))
  if (BROWSER_COMMANDS.has(command)) {
    try {
      return await browserCommand(command, rest, config)
    } catch (error) {
      console.error((error as Error).message)
      process.exitCode = 1
      return
    }
  }
  if (command === 'snapshot') return snapshot(config(), argv)
  if (command === 'check') return await check(flag(argv, 'config'), canvasOption(argv), argv.includes('--strict'))
  if (command === 'status') return status(config(), argv)
  if (command === 'lint') return lint(() => loadConfig(flag(argv, 'config')), rest)
  if (command === 'required-pictures') return await requiredPicturesCommand(config(), argv)
  if (command === 'find') return find(rest)
  // Only fold-in works on a canvas of the config: the others are run on the prototypes canvas, which has no snapshot.
  if (command === 'prototype' || command === 'fold-in' || command === 'clean-up') return editCanvasIndex(command, () => (command === 'fold-in' ? config() : loadConfig(flag(argv, 'config'))), rest)
  if (command === 'index') return storyIndex(config())
  if (command === 'report') return report(config())
  console.error(USAGE)
  process.exitCode = 2
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  if (!(error instanceof SnapshotError)) throw error
  console.error(error.message)
  process.exitCode = 1
}
