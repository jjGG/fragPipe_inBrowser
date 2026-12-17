import type { Session } from '../shell/session.js'
import { chooseFile } from '../shell/files.js'
import { activate } from './workflow.js'
import { acquisitionTypes, batch, experimentName, type Action, type Row } from '../model/manifest.js'
import { LightElement, html, nothing, value } from '../shared/lit.js'
import type { Grid, CellComponent, RowComponent } from '../shared/grid.js'

const headers = {
  path: 'Path',
  experiment: 'Experiment (can be empty, alphanumeric, and _)',
  bioreplicate: 'Bioreplicate (can be empty and integer)',
  dataType: 'Data type (DDA, DDA+, DIA, DIA-Quant, DIA-Lib, GPF-DIA)',
}

export class Manifest extends LightElement {
  static properties = { rows: { attribute: false } }
  rows: Row[] = []
  private table?: Grid
  private selection = new Set<number>()
  private rendered?: Row[]
  private filter = ''
  session!: Session
  private built = false
  private generation = 0
  private loading = false
  override connectedCallback() {
    super.connectedCallback()
    this.requestUpdate()
  }
  private createGrid() {
    const generation = ++this.generation
    this.loading = true
    void import('../shared/grid.js').then((lib) => {
      if (generation !== this.generation) return
      this.loading = false
      this.rendered = this.rows
      const table = (this.table = new lib.Grid(this.querySelector<HTMLElement>('.sheet')!, {
        data: this.rows.map((row) => ({ ...row })),
        index: 'id',
        layout: 'fitColumns',
        height: '100%',
        selectableRows: true,
        selectableRowsPersistence: true,

        columnDefaults: {
          formatter: 'plaintext',
          headerHozAlign: 'center',
          headerSortTristate: true,
          vertAlign: 'middle',
        },
        columns: [
          {
            title: '',
            formatter: 'rowSelection',
            titleFormatter: 'rowSelection',
            titleFormatterParams: { rowRange: 'active' },
            width: 32,
            headerSort: false,
            hozAlign: 'center',
          },
          {
            title: headers.path,
            field: 'path',
            minWidth: 240,
            widthGrow: 0.94,
            sorter: 'string',
            tooltip: true,
          },
          {
            title: headers.experiment,
            field: 'experiment',
            editor: 'input',
            minWidth: 140,
            widthGrow: 1,
          },
          {
            title: headers.bioreplicate,
            field: 'bioreplicate',
            editor: 'number',
            validator: 'integer',
            minWidth: 122,
            sorter: 'number',
          },
          {
            title: headers.dataType,
            widthGrow: 1.06,
            field: 'dataType',
            editor: 'list',
            editorParams: { values: acquisitionTypes },
            minWidth: 132,
          },
        ],
      }))
      table.on('tableBuilt', () => {
        if (this.table !== table) return
        this.built = true
        if (this.filter) table.setFilter('path', 'like', this.filter)
        this.requestUpdate()
      })
      table.on('rowSelectionChanged', (_data: unknown, rows: RowComponent[]) => {
        this.selection = new Set(rows.map((row) => Number(row.getIndex())))
        this.requestUpdate()
      })
      table.on('cellEdited', (cell: CellComponent) => {
        const data = cell.getRow().getData() as Row
        const edit = {
          ...data,
          experiment: experimentName(data.experiment),
          bioreplicate: String(data.bioreplicate ?? '') === '' ? null : Number(data.bioreplicate),
        }
        this.commit(this.rows.map((row) => (row.id === data.id ? edit : row)))
      })
    })
  }
  override disconnectedCallback() {
    this.generation++
    this.loading = false
    this.table?.destroy()
    this.table = undefined
    this.built = false
    this.selection.clear()
    super.disconnectedCallback()
  }
  override updated() {
    if (!this.isConnected) return
    if (this.rows.length && !this.table && !this.loading) this.createGrid()
    if (!this.table || !this.built || this.rendered === this.rows) return
    const table = this.table
    this.rendered = this.rows
    const selected = this.rows.filter((row) => this.selection.has(row.id)).map((row) => row.id)
    void table.replaceData(this.rows.map((row) => ({ ...row }))).then(() => {
      if (this.table === table && selected.length) table.selectRow(selected)
    })
  }
  private commit(rows: Row[]) {
    this.dispatchEvent(new CustomEvent('rows-changed', { detail: rows }))
  }
  private apply(action: Action, text = '') {
    if (!this.table || !this.built) return
    const ids = this.selection.size
      ? this.selection
      : new Set<number>(this.table.getRows('active').map((row) => Number(row.getIndex())))
    this.commit(batch(this.rows, ids, action, text))
  }

  private pick(recursive: boolean) {
    this.session.recursive = recursive
    this.session.picker = 'runs'
    this.session.draw()
  }
  private custom(action: 'experiment' | 'replicate') {
    const id = 'set-' + action
    return html`<button popovertarget=${id} aria-label="Custom ${action}">Custom</button>
      <form
        id=${id}
        popover
        @submit=${(e: SubmitEvent) => {
          e.preventDefault()
          const form = e.currentTarget as HTMLFormElement
          this.apply(action, String(new FormData(form).get(action)))
          form.hidePopover()
        }}
      >
        <div class="toolbar">
          <input
            name=${action}
            autofocus
            aria-label=${action === 'experiment' ? 'Experiment' : 'Replicate'}
            type=${action === 'replicate' ? 'number' : 'text'}
          />
          <button>Set ${action}</button>
        </div>
      </form>`
  }
  private types(types: string[]) {
    return types.map(
      (type) => html`<button @click=${() => this.apply('type', type)}>Set ${type}</button>`,
    )
  }
  override render() {
    const s = this.session
    return html`<div class="toolbar">
        <button @click=${() => this.pick(false)}>Add files</button>
        <button @click=${() => this.pick(true)}>Add folder recursively</button>
        <button ?disabled=${!this.selection.size} @click=${() => this.apply('remove')}>
          Remove selected files
        </button>
        <button ?disabled=${!this.rows.length} @click=${() => this.commit([])}>Clear files</button>
        <button
          class="spaced"
          ?disabled=${!this.rows.length}
          @click=${() => {
            s.picker = 'save-manifest'
            s.draw()
          }}
        >
          Save as manifest
        </button>
        <input
          type="file"
          hidden
          id="import-manifest"
          accept=".fp-manifest,.tsv,.txt"
          @change=${(e: Event) => chooseFile(e, (file) => s.attempt(() => s.importManifest(file)))}
        />
        <label class="button" tabindex="0" for="import-manifest" @keydown=${activate}
          >Load manifest</label
        >
        <button popovertarget="paths">Enter file paths…</button>
        <form
          id="paths"
          popover
          @submit=${(e: SubmitEvent) => {
            e.preventDefault()
            const form = e.currentTarget as HTMLFormElement
            s.add(
              String(new FormData(form).get('paths'))
                .split(/\r?\n/)
                .map((v) => v.trim()),
            )
            form.reset()
            form.hidePopover()
          }}
        >
          <label
            >One path per line under ${s.config.data_mount}<textarea
              autofocus
              name="paths"
              rows="5"
              aria-label="File paths"
            ></textarea>
          </label>
          <button>Add paths</button>
        </form>
        <input
          class="push"
          type="search"
          aria-label="Filter manifest"
          placeholder="Filter by path"
          @input=${(e: Event) => {
            this.filter = value(e)
            if (this.built) {
              this.table!.deselectRow()
              this.table!.setFilter('path', 'like', this.filter)
            }
            this.requestUpdate()
          }}
        />
      </div>
      <h4>Assign files to Experiments/Bioreplicates</h4>
      <fieldset ?disabled=${!this.built || !this.rows.length}>
        <div class="toolbar">
          <span>Set experiments</span>
          <button @click=${() => this.apply('consecutive')}>Consecutive</button>
          <button @click=${() => this.apply('parent')}>By parent directory</button>
          <button @click=${() => this.apply('filename')}>By file name</button>
          ${this.custom('experiment')}
          <button @click=${() => this.apply('experiment')}>Clear</button>
          <div class="push toolbar">${this.types(['DDA', 'DDA+', 'DIA'])}</div>
        </div>
        <div class="toolbar">
          <span>Set bioreplicates</span>
          <button @click=${() => this.apply('sequence')}>Consecutive</button>
          <button @click=${() => this.apply('number')}>Consecutive by experiment</button>
          ${this.custom('replicate')}
          <button @click=${() => this.apply('replicate')}>Clear</button>
          <div class="push toolbar">${this.types(['DIA-Quant', 'DIA-Lib', 'GPF-DIA'])}</div>
        </div>
      </fieldset>
      <div class="counts">
        Total raw files: ${this.rows.length}, Selected raw files: ${this.selection.size}
        ${this.rows.length && !this.selection.size ? (this.filter ? ' · Applies to matching rows' : ' · Applies to all rows') : ''}
      </div>
      <div class="grid-area">
        <div class="sheet"></div>
        ${
          this.built
            ? nothing
            : html`<div class="empty-grid">
                <table aria-label="Input LC-MS files">
                  <thead>
                    <tr>
                      ${Object.values(headers).map((label) => html`<th title=${label}>${label}</th>`)}
                    </tr>
                  </thead>
                </table>
              </div>`
        }
      </div>`
  }
}
customElements.define('fp-manifest', Manifest)
