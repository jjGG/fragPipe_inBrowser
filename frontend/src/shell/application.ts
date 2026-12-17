import { LightElement, html, nothing, keyed, live, value, target } from '../shared/lit.js'
import { workflow, config, exportWorkflow } from '../render/workflow.js'
import { database } from '../render/database.js'
import { parameters } from '../render/parameters.js'
import { run } from '../render/run.js'
import { Session } from './session.js'

// Same icon resources as Fragpipe.createTabs in the 25.0 source.
const icons: Record<string, string> = {
  config: '150-cogs',
  workflow: 'icon-workflow-16',
  'dia-pseudo-ms2': 'dia-umpire-16x16',
  database: 'icon-dna-helix-16',
  msfragger: 'bolt-outlined-16',
  validation: 'icon-filtration-16',
  denovo: 'bolt-outlined-16',
  glyco: 'glyco-16',
  'library-builder': 'icon-library-16',
  quant: 'icon-scales-balance-color-2-16',
  skyline: 'icon-skyline-16',
  'special-reports': '185-clipboard',
  run: 'video-play-16',
  downstream: 'icon-saint-20',
}

class Application extends LightElement {
  private s = new Session(() => this.requestUpdate())
  private previousPage = ''
  override connectedCallback() {
    super.connectedCallback()
    if (!this.s.workflow) void this.s.attempt(() => this.s.init())
    else if (this.s.page === 'run') this.s.navigate('run')
  }
  override disconnectedCallback() {
    this.s.dispose()
    super.disconnectedCallback()
  }
  override updated() {
    const log = this.querySelector('.console')
    if (log) log.scrollTop = log.scrollHeight
    if (this.s.workflow && this.previousPage !== this.s.page) {
      this.previousPage = this.s.page
      this.querySelector('main')!.scrollTop = 0
      this.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
  private files(event: CustomEvent<string[]>) {
    const s = this.s
    if (s.picker === 'runs') s.add(event.detail)
    else if (s.picker === 'run-folder') {
      const [folder] = event.detail
      s.runFolder = folder === s.manifestFolder ? undefined : folder
      s.invalidate()
    } else {
      s.edit('database.db-path', event.detail[0])
      if (s.db.endsWith('.gz')) s.notice = 'Prepare the compressed FASTA before use.'
    }
    s.picker = undefined
    s.draw()
  }
  private move(event: KeyboardEvent) {
    const s = this.s
    const tabs = s.schema.tabs
    const current = tabs.findIndex((t) => t.id === s.page)
    const index: Record<string, number> = {
      ArrowLeft: (current + tabs.length - 1) % tabs.length,
      ArrowRight: (current + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }
    if (!Object.hasOwn(index, event.key)) return
    event.preventDefault()
    const id = tabs[index[event.key]].id
    s.navigate(id)
    this.querySelector<HTMLButtonElement>('#tab-' + id)?.focus()
  }
  private status() {
    const s = this.s
    return html`<footer class="status">
      <span class="preset-name" title=${s.config.data_mount}
        >${s.workflow.name} · ${s.rows.length}
        files${s.changed.length ? ' · ' + s.changed.length + ' modified' : ''}</span
      >
      ${
        s.page === 'config'
          ? nothing
          : html` <input
                type="search"
                class="push"
                aria-label="Find parameters"
                placeholder="Find a setting or key"
                .value=${live(s.filter)}
                @input=${(e: Event) => {
                  s.filter = value(e)
                  this.querySelector('main')!.scrollTop = 0
                  s.draw()
                }}
              />
              <label
                ><input
                  type="checkbox"
                  .checked=${live(s.raw)}
                  @change=${(e: Event) => {
                    s.raw = target(e).checked
                    this.querySelector('main')!.scrollTop = 0
                    s.draw()
                  }}
                />Raw parameters</label
              >`
      }
      ${s.page === 'workflow' && (s.raw || s.filter) ? html`<button @click=${() => s.reset()}>Reset preset</button>` : nothing}
      ${s.page === 'workflow' && !s.raw && !s.filter ? nothing : exportWorkflow(s)}
      ${s.page === 'run' ? nothing : html`<button @click=${() => s.navigate('run')}>Review run</button>`}
    </footer>`
  }
  private panel() {
    const s = this.s
    if (s.page === 'config') return config(s)
    if (s.raw || s.filter) return parameters(s)
    if (s.page === 'workflow') return workflow(s)
    if (s.page === 'database') return html`${database(s)}${parameters(s)}`
    if (s.page === 'run') return run(s)
    return parameters(s)
  }
  override render() {
    const s = this.s
    if (!s.workflow)
      return html`<main>
        ${
          s.error
            ? html`<p role="alert">${s.error}</p>
                <button @click=${() => s.attempt(() => s.init())}>Retry</button>`
            : 'Loading FragPipe…'
        }
      </main>`
    return html`<nav aria-label="FragPipe">
        <div role="tablist" aria-label="Workflow steps" @keydown=${this.move}>
          ${s.schema.tabs.map(
            ({ id, title }) =>
              html`<button
                role="tab"
                id="tab-${id}"
                aria-selected=${s.page === id}
                aria-controls="settings"
                tabindex=${s.page === id ? 0 : -1}
                @click=${() => s.navigate(id)}
              >
                <img src="/fragpipe/${icons[id]}.png" alt="" />${title}
              </button>`,
          )}
        </div>
      </nav>
      <main role="tabpanel" id="settings" tabindex="0" aria-labelledby="tab-${s.page}" class=${s.page}>
        ${
          s.error || s.notice
            ? html`<div role="alert" class="toolbar ${s.error ? 'error' : 'notice'}">
                ${s.error || s.notice}<button
                  class="push"
                  aria-label="Dismiss"
                  @click=${() => {
                    s.error = ''
                    s.notice = ''
                    s.draw()
                  }}
                >
                  ×
                </button>
              </div>`
            : nothing
        }
        ${keyed(s.page, this.panel())}
      </main>
      ${this.status()}
      ${
        s.picker
          ? html`<fp-picker
              .kind=${s.picker}
              .recursive=${s.picker === 'runs' && s.recursive}
              .root=${s.picker === 'runs' || s.picker === 'fasta' ? s.config.data_mount : s.config.jobs_mount}
              .existing=${new Set(s.rows.map((r) => r.path))}
              .filename=${s.workflow.name + '.fp-manifest'}
              .startFolder=${s.picker === 'run-folder' ? s.outputFolder : s.manifestFolder}
              .saveManifest=${(folder: string, filename: string) => s.saveManifest(folder, filename)}
              @dismiss=${() => {
                s.picker = undefined
                s.draw()
              }}
              @choose=${this.files}
            ></fp-picker>`
          : nothing
      }`
  }
}
customElements.define('fp-app', Application)
