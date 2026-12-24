// Which page of the site holds each section of README.md. A section is a heading of level 1 to 3 and the text under it
// up to the next such heading. The build fails for a section no page lists, and for a listed one README.md lacks.

export type ReadmePage = { file: string; title: string; sections: readonly string[] }

export const README_PAGES: readonly ReadmePage[] = [
  { file: 'index.html', title: 'Home', sections: ['drawing-board'] },
  {
    file: 'getting-started.html',
    title: 'Getting started',
    sections: ['Using it in a project', 'Setting it up in a project', 'The commands a project provides'],
  },
  {
    file: 'commands.html',
    title: 'Commands',
    sections: [
      'The commands: `@tinkerbench-studio/drawing-board`',
      'Linting boards: `lint`',
      'Editing the page index: `prototype`, `fold-in` and `clean-up`',
      'Which Chromium',
      'Marking views unchanged',
    ],
  },
  {
    file: 'snapshot.html',
    title: 'The snapshot',
    sections: ['The record: `artifact.json`', 'Pages: `pages.json`', "The canvas's 512 files, and the warnings", 'Several canvases: the `canvases` setting'],
  },
  {
    file: 'configuration.html',
    title: 'Configuration and code',
    sections: [
      'The conventions, and `drawing-board.config.json`',
      'The `compare` setting: order and closest state',
      'Optional checks: the `checks` setting',
      'Hooks: what only the project can supply',
      'Reading the samples in stories: `/samples` and `/samples/esbuild`',
    ],
  },
  { file: 'project.html', title: 'Releases and licence', sections: ['Releasing', 'The documentation site', 'License'] },
]
