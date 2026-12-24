// The home page. Its introduction and table of skills are the README's own.
import { markdownHtml, sections } from './render.ts'

export const home = (readme: string, paths: Map<string, string>): string => {
  // Without its title, and without its link to this site.
  const intro = sections(readme).get('')!.replace(/^# .*\n/, '').replace(/^\[Documentation and examples\]\(.*\n/m, '')
  return `<h1>Keep the design and the build in step</h1>
<img class="hero" src="examples/Loans-side-by-side.png" alt="A design canvas board beside the built screen, with three differences boxed and numbered.">
<p class="actions"><a class="primary" href="docs/start/">Use it in a project</a><a class="secondary" href="examples/">See the examples</a></p>
${markdownHtml(intro, 'README.md', '', paths)}`
}
