---
name: one-home-for-a-fact
description: drawing-board's additions to the shared one-home-for-a-fact skill, which gives a fact one home and makes every other statement of it a pointer, a held copy or a registered kept copy. Adds where a command, its arguments and output, a convention a project can override, a plugin skill, the released version and the pinned ways-of-working release have their home, what holds their copies, the copies still written by hand, and the register file. Use together with ways-of-working:one-home-for-a-fact when a change adds a sentence, list or table that restates one of those facts.
---

This is drawing-board's overlay on the shared skill `ways-of-working:one-home-for-a-fact` (`CLAUDE.md` says the repository uses the plugin). Follow that skill first: its order for choosing a home, its three kinds of other statement (a pointer, a held copy, a kept copy) and its rule that converting a copy already there is its own change. This file adds only what is particular to this repository.

## The homes

| Fact | Its home | What holds the copies |
| --- | --- | --- |
| A command, its arguments and what it prints | The dispatch and the `USAGE` text in `src/cli.ts`, and the module of each command in `src/` | Nothing holds the README's "The commands" section or the commands the skills in `plugin/skills/` name. `src/cli.test.ts` runs the commands and does not read the README or a skill |
| A convention a project can override (a default, a setting of `drawing-board.config.json`) | `DEFAULTS` and the config reader in `src/config.ts` | `src/config.test.ts` holds the reading of the file. The README's "The conventions, and `drawing-board.config.json`" and `plugin/templates/drawing-board.md` are held by nothing |
| A plugin skill and its description | The front matter and body of `plugin/skills/<name>/SKILL.md` | Nothing. The README's table of skills and the `description` in `plugin/.claude-plugin/plugin.json` are held by nothing |
| The version of the package and the plugin | `version` in `package.json`; `version` in `plugin/.claude-plugin/plugin.json` is its copy | The `version` job of `.github/workflows/release.yml` holds that a pull request changes neither; its `dispatch` job raises the first and writes it into the second. `src/release-workflow.test.ts` holds that workflow, and the main words of the README's "Releasing" |
| What ships in a release | `releases.paths` in `.tick-it/config.json` | `.github/workflows/release.yml` reads it from that file; `src/release-workflow.test.ts` holds what it matches and that the README's "Releasing" names it |
| The ways-of-working release this repository takes | The `ref` in `.claude/settings.json` | `src/one-home-for-a-fact.test.ts` holds that it is a release tag and that `CLAUDE.md` states no release number |
| What the documentation site says | This README, `plugin/skills/` and `docs/`; `site/` renders them and holds no copy of their facts, and its examples are what the built commands print | The `npm run site:build` step of `.github/workflows/ci.yml`, and `site/build.test.ts` |

A fact that is not in this table gets its row in the change that first needs one.

## Copies still written by hand

These were here before the rule and are converted one at a time, each in its own change:

- The README's account of each command: what it takes and prints.
- The commands the skills in `plugin/skills/` describe again.
- The README's account of the conventions and settings, and `plugin/templates/drawing-board.md`.
- The README's table of skills.

A change that touches one of them brings it up to date and does not convert it.

## The register of kept copies

The register is `.claude/skills/one-home-for-a-fact/kept-copies.md`. It does not exist yet: the first change that writes a kept copy makes it, with the columns the shared skill names.
