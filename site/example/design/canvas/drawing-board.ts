// The hooks of the sample project. It has no Storybook: these functions are what its app draws.
const style = `<style>
  body { margin: 0; background: #f7f5ef; color: #22251f; font-family: Arial, sans-serif; }
  header { display: flex; align-items: center; gap: 24px; padding: 16px 32px; background: #ffffff; border-bottom: 1px solid #d8d5ca; }
  header b { font-size: 20px; color: #245c43; margin-right: auto; }
  main { padding: 24px 32px; }
  h1 { font-size: 26px; margin: 0 0 16px; }
  table { width: 100%; border-collapse: collapse; background: #ffffff; }
  th, td { text-align: left; padding: 12px; border-bottom: 1px solid #d8d5ca; }
  .btn { display: inline-block; margin-top: 20px; padding: 10px 18px; border: 0; border-radius: 6px; background: #245c43; color: #ffffff; font-size: 15px; }
  label { display: block; margin: 12px 0 4px; }
  input { padding: 9px; width: 280px; border: 1px solid #d8d5ca; border-radius: 6px; }
</style>
`

const page = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">${style}</head><body><header><b>Reading Room</b><a href="#">Loans</a><a href="#">Catalogue</a></header>${body}</body></html>`

// The built screen has drifted from its board: a column, a heading and a button differ.
const loans = () => page(`<main><h1>Your loans</h1><table><thead><tr><th>Book</th><th>Due</th><th>Renewals left</th></tr></thead><tbody><tr><td>The Salt Path</td><td>3 May</td><td>2</td></tr><tr><td>Braiding Sweetgrass</td><td>17 May</td><td>1</td></tr></tbody></table><button class="btn">Renew selected</button></main>`)

const loan = () => page(`<main><h1>The Salt Path</h1><p>Due back on 3 May. You can renew it twice more.</p><button class="btn">Renew</button></main>`)

const drawn: Record<string, () => string> = { 'Loans.dc.html': loans, 'Loan.dc.html': loan }

export const storyPage = ({ board }: { board: string }) => ({ html: drawn[board]!() })

export const storyMarkup = ({ board }: { board: string }) => drawn[board]!()

// For page-shots. EXAMPLE_AFTER stands for the branch with a change on it.
export const pages = () => ({ loan: { html: process.env.EXAMPLE_AFTER ? loan().replace('twice more', 'once more').replace('>Renew<', '>Renew for 3 weeks<') : loan(), width: 800 } })
