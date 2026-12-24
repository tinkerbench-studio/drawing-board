// Which sections of which files make each page of the site. The words come from those files and nowhere else: the
// README, a skill or a file of docs/ is changed, and the site follows. A README heading listed nowhere fails the build.

/** A documentation page made from README sections, named by their headings (## or ###, as written). */
export type ReadmePage = { slug: string; name: string; sections: readonly string[] }

export const README_PAGES: readonly ReadmePage[] = [
  { slug: 'start', name: 'Use it in a project', sections: ['Using it in a project', 'Setting it up in a project', 'The commands a project provides'] },
  { slug: 'commands', name: 'Commands', sections: ['The commands: `@tinkerbench-studio/drawing-board`', 'Which Chromium', 'Marking views unchanged'] },
  { slug: 'lint', name: 'Linting boards', sections: ['Linting boards: `lint`'] },
  { slug: 'page-index', name: 'The page index', sections: ['Editing the page index: `prototype`, `fold-in` and `clean-up`'] },
  {
    slug: 'snapshot',
    name: 'The snapshot',
    sections: ['The record: `artifact.json`', 'Pages: `pages.json`', "The canvas's 512 files, and the warnings", 'Several canvases: the `canvases` setting'],
  },
  {
    slug: 'configuration',
    name: 'Configuration and hooks',
    sections: ['The conventions, and `drawing-board.config.json`', 'The `compare` setting: order and closest state', 'Optional checks: the `checks` setting', 'Hooks: what only the project can supply'],
  },
  { slug: 'samples', name: 'Samples in stories', sections: ['Reading the samples in stories: `/samples` and `/samples/esbuild`'] },
  { slug: 'releasing', name: 'Releasing and the site', sections: ['Releasing', 'The site'] },
]

/** README sections the site leaves out: the footer of every page says the licence. */
export const LEFT_OUT: readonly string[] = ['License']

/** Whole files of docs/ that are pages. */
export const FILE_PAGES: readonly { slug: string; name: string; file: string }[] = [
  { slug: 'canvas-from-a-cloud-session', name: 'Publishing from a cloud session', file: 'docs/publishing-the-canvas-from-a-cloud-session.md' },
]
