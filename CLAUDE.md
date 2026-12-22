# Working in drawing-board

- **A pull request never changes the version.** Do not edit `version` in `package.json` or `plugin/.claude-plugin/plugin.json`: the `version` job in
  `.github/workflows/release.yml` fails a pull request that does. A merge to `main` publishes a prerelease and leaves the versions on `main` alone; a
  full release is cut on demand with a part (README, "Releasing"). Label the pull request `release:minor` or `release:major` when it needs more than a
  patch: Tick-it suggests the part from the labels.

# The shared way of working

This repository uses the `ways-of-working` plugin: tinkerbench-studio's shared practices, kept in tinkerbench-studio/ways-of-working so a rule is changed once. A shared skill is changed in that repository, not here; what is particular to this repository stays here and adds to the shared skill. The release this repository takes is the `ref` of the `tinkerbench-ways-of-working` marketplace in `.claude/settings.json`, and this file does not restate it.

Where a fact has its home, and which copies of it are held, is in `.claude/skills/one-home-for-a-fact/SKILL.md` (this repository's overlay on `ways-of-working:one-home-for-a-fact`).
