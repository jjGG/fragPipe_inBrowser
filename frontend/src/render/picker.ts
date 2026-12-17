import { api } from '../api.js'
import type { LocalEntry } from '../types.js'
import { LightElement, html, nothing, value, target } from '../shared/lit.js'

export class Picker extends LightElement {
  static properties = { kind: {}, existing: { attribute: false }, root: {}, filename: {} }
  kind: 'runs' | 'fasta' | 'save-manifest' | 'run-folder' = 'runs'
  root = ''
  filename = ''
  startFolder = '/work'
  saveManifest?: (folder: string, filename: string) => Promise<void>
  existing = new Set<string>()
  private folder = '/data'
  private query = ''
  recursive = false
  private selected = new Set<string>()
  private entries: LocalEntry[] = []
  private error = ''
  private busy = false
  private saving = false
  private creating = false
  private folderDraft?: string
  private revision = 0
  private get workMode() {
    return this.kind === 'save-manifest' || this.kind === 'run-folder'
  }
  override connectedCallback() {
    super.connectedCallback()
    void this.updateComplete.then(() => {
      if (this.isConnected) {
        if (this.workMode) void this.open(this.startFolder, '/work')
        else void this.open('/data')
        this.querySelector('dialog')!.showModal()
      }
    })
  }
  private async open(folder: string, fallback?: string): Promise<void> {
    const revision = ++this.revision
    this.folder = folder
    this.folderDraft = undefined
    this.entries = []
    this.busy = true
    this.error = ''
    this.requestUpdate()
    try {
      const data = this.kind === 'runs' || this.kind === 'fasta'
        ? await api.listData(folder, this.kind, this.recursive)
        : await api.listWorkFolder(folder)
      if (revision === this.revision) this.entries = data
    } catch (reason) {
      if (revision === this.revision) {
        if (fallback && folder !== fallback) return this.open(fallback)
        this.error = reason instanceof Error ? reason.message : String(reason)
      }
    } finally {
      if (revision === this.revision) {
        this.busy = false
        this.requestUpdate()
      }
    }
  }
  private enterFolder(folder: string) {
    this.query = ''
    this.querySelector<HTMLInputElement>('input[type=search]')!.value = ''
    return this.open(folder)
  }
  private newFolder() {
    this.error = ''
    this.folderDraft = ''
    this.requestUpdate()
    void this.updateComplete.then(() => this.querySelector<HTMLInputElement>('#work-folder-name')?.focus())
  }
  private async createFolder(event: SubmitEvent) {
    event.preventDefault()
    const name = this.folderDraft?.trim()
    if (!name || this.busy || this.creating || this.saving) return
    this.creating = true
    this.error = ''
    this.requestUpdate()
    try {
      const { path } = await api.createWorkFolder(this.folder, name)
      await this.enterFolder(path)
    } catch (reason) {
      this.error = reason instanceof Error ? reason.message : String(reason)
    } finally {
      this.creating = false
      this.requestUpdate()
    }
  }
  private toggle(path: string) {
    if (this.kind === 'fasta') this.selected.clear()
    if (this.selected.has(path)) this.selected.delete(path)
    else this.selected.add(path)
    this.requestUpdate()
  }
  private async save(event: SubmitEvent) {
    event.preventDefault()
    if (this.saving || this.creating || this.busy || !this.filename.trim() || !this.saveManifest) return
    this.saving = true
    this.error = ''
    this.requestUpdate()
    try {
      await this.saveManifest(this.folder, this.filename.trim())
      this.querySelector('dialog')!.close()
    } catch (reason) {
      this.error = reason instanceof Error ? reason.message : String(reason)
    } finally {
      this.saving = false
      this.requestUpdate()
    }
  }
  override render() {
    const saveMode = this.kind === 'save-manifest'
    const runMode = this.kind === 'run-folder'
    const writing = this.saving || this.creating
    const heading = saveMode ? 'Save manifest' : runMode ? 'Choose output folder'
      : this.kind === 'runs' ? 'Add LC-MS files' : 'Choose a FASTA database'
    const visible = this.entries.filter((entry) =>
      (!runMode || entry.folder) && entry.name.toLowerCase().includes(this.query.toLowerCase()),
    )
    const choices = visible.filter((e) => !e.folder && !this.existing.has(e.path))
    const all = choices.length > 0 && choices.every((e) => this.selected.has(e.path))
    const crumbs = this.folder.slice(1).split('/')
    return html`<dialog
      aria-label=${this.workMode ? heading : 'Local files'}
      @close=${() => this.dispatchEvent(new Event('dismiss'))}
      @cancel=${(event: Event) => {
        if (writing) event.preventDefault()
      }}
    >
      <header>
        <div>
          <h2>${heading}</h2>
          <small>${this.root}</small>
        </div>
        <button aria-label="Close" ?disabled=${writing} @click=${() => this.querySelector('dialog')!.close()}>×</button>
      </header>
      <div class="toolbar crumbs">
        ${crumbs.map((item, i) => html`<button ?disabled=${writing} @click=${() => this.enterFolder('/' + crumbs.slice(0, i + 1).join('/'))}>${this.workMode && i === 0 ? 'Work folder' : item}</button> / `)}
        ${this.workMode ? html`<button class="push" ?disabled=${this.busy || writing || this.folderDraft !== undefined} @click=${this.newFolder}>New folder</button>` : nothing}
        <button class=${this.workMode ? '' : 'push'} ?disabled=${writing} @click=${() => this.open(this.folder)}>Refresh</button>
      </div>
      ${this.folderDraft === undefined ? nothing : html`<form class="toolbar" @submit=${this.createFolder}>
        <label class="stretch">Folder name
          <input id="work-folder-name" .value=${this.folderDraft} required ?disabled=${writing}
            @input=${(event: Event) => {
              this.folderDraft = value(event)
              this.requestUpdate()
            }} />
        </label>
        <button type="submit" ?disabled=${writing || !this.folderDraft.trim()}>Create folder</button>
        <button type="button" ?disabled=${writing} @click=${() => {
          this.folderDraft = undefined
          this.error = ''
          this.requestUpdate()
        }}>Cancel new folder</button>
      </form>`}
      <div class="toolbar">
        <input
          type="search"
          aria-label="Filter files"
          placeholder="Filter files"
          @input=${(e: Event) => {
            this.query = value(e)
            this.requestUpdate()
          }}
        />
        ${this.workMode ? nothing : html`<label
          ><input
            type="checkbox"
            .checked=${this.recursive}
            @change=${(e: Event) => {
              this.recursive = target(e).checked
              void this.open(this.folder)
            }}
          />
          Include subfolders</label
        >`}
        ${
          this.kind === 'runs'
            ? html`<button
                ?disabled=${!choices.length}
                @click=${() => {
                  for (const e of choices) this.selected[all ? 'delete' : 'add'](e.path)
                  this.requestUpdate()
                }}
              >
                ${all ? 'Deselect visible' : 'Select visible'}
              </button>`
            : ''
        }
      </div>
      <div class="files">
        ${this.busy ? 'Reading folder…' : !this.error && !visible.length ? 'No matching files in this folder.' : ''}
        ${this.error ? html`<div role="alert">${this.error}</div>` : nothing}
        ${visible.map((entry) =>
          entry.folder
            ? html`<button
                class="file"
                ?disabled=${writing}
                @click=${() => this.enterFolder(entry.path)}
              >
                ▸ ${entry.name}<small>Folder</small>
              </button>`
            : saveMode ? html`<div class="file">${entry.name}</div>`
            : html`<label class="file"
                ><input
                  type=${this.kind === 'runs' ? 'checkbox' : 'radio'}
                  name="pick"
                  .checked=${this.selected.has(entry.path) || this.existing.has(entry.path)}
                  ?disabled=${this.existing.has(entry.path)}
                  @change=${() => this.toggle(entry.path)}
                />${entry.name}<small
                  >${this.existing.has(entry.path) ? 'Already added' : entry.size === null ? 'Bruker bundle' : (entry.size / 1048576).toFixed(1) + ' MB'}</small
                ></label
              >`,
        )}
      </div>
      ${saveMode ? html`<form class="toolbar" @submit=${this.save}>
        <label class="stretch">File name
          <input
            .value=${this.filename}
            @input=${(event: Event) => { this.filename = value(event) }}
            required
            autofocus
            ?disabled=${writing}
          />
        </label>
        <button type="button" ?disabled=${writing} @click=${() => this.querySelector('dialog')!.close()}>Cancel</button>
        <button type="submit" class="primary" ?disabled=${this.busy || writing || !this.filename.trim()}>${this.saving ? 'Saving…' : 'Save'}</button>
      </form>` : html`<footer>
        <span>${this.selected.size} selected</span
        ><button @click=${() => this.querySelector('dialog')!.close()}>Cancel</button>
        <button
          class="primary"
                ?disabled=${runMode ? this.busy || writing : !this.selected.size}
                @click=${() => this.dispatchEvent(new CustomEvent('choose', { detail: runMode ? [this.folder] : [...this.selected] }))}
        >
          ${runMode ? 'Use this folder' : this.kind === 'runs' ? 'Add selected' : 'Use FASTA'}
        </button>
      </footer>`}
    </dialog>`
  }
}
customElements.define('fp-picker', Picker)
