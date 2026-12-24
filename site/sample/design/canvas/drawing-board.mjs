// The sample project's hooks: it has no built Storybook, so each story is a page of its own in stories/.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const storyHtml = ({ config }, story) => readFileSync(join(config.root, 'stories', `${story.split('/').at(-1)}.html`), 'utf8')

export const storyPage = context => ({ html: storyHtml(context, context.story) })
export const storyMarkup = context => storyHtml(context, context.story)
export const pages = context => ({ account: { html: storyHtml(context, 'Pages/Account'), width: 640 } })
