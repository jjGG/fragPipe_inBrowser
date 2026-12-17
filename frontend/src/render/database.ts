import { html, live, nothing, target, value } from '../shared/lit.js'
import type { Session } from '../shell/session.js'
import { chooseFile } from '../shell/files.js'
import { activate } from './workflow.js'

export function database(s: Session) {
  const opts = s.prepare
  const u = s.uniprot
  return html`<section>
    <h2>FASTA sequence database</h2>
    <div class="toolbar">
      <label class="stretch"
        >FASTA file path<input
          name="database.db-path"
          .value=${live(s.db)}
          @input=${(e: Event) => s.edit('database.db-path', value(e))}
      /></label>
      <button class="push" ?disabled=${!s.db} @click=${() => s.attempt(() => s.inspect())}>
        Inspect FASTA
      </button>
      <button
        class="primary"
        @click=${() => {
          s.picker = 'fasta'
          s.draw()
        }}
      >
        Choose FASTA
      </button>
    </div>
    <div class="toolbar">
      <label
        >Decoy protein prefix<input
          name="database.decoy-tag"
          .value=${live(s.params['database.decoy-tag'])}
          @input=${(e: Event) => s.edit('database.decoy-tag', value(e))}
      /></label>
    </div>
    ${s.stats ? html`<div class="summary"><b>${s.stats.total_sequences} sequences</b>${s.stats.target_sequences} target · ${s.stats.contaminant_sequences} contaminants · ${s.stats.decoy_sequences} decoys (${s.stats.decoy_pct}%)</div>` : nothing}
    <div class="toolbar">
      <label
        ><input
          type="checkbox"
          .checked=${opts.addDecoys}
          @change=${(e: Event) => (opts.addDecoys = target(e).checked)}
        />Add decoys</label
      >
      <label
        ><input
          type="checkbox"
          .checked=${opts.addContaminants}
          @change=${(e: Event) => (opts.addContaminants = target(e).checked)}
        />Add contaminants</label
      >
      <select aria-label="Contaminants" @change=${(e: Event) => (opts.contaminantSet = value(e))}>
        <option value="crap118" .selected=${opts.contaminantSet === 'crap118'}>cRAP 118</option>
        <option value="universal381" .selected=${opts.contaminantSet === 'universal381'}>
          Universal 381
        </option>
      </select>
      <label
        ><input
          type="checkbox"
          .checked=${opts.addIrt}
          @change=${(e: Event) => (opts.addIrt = target(e).checked)}
        />Add iRT</label
      >
      <button ?disabled=${!s.db} @click=${() => s.attempt(() => s.prepareFasta('server'))}>
        Prepare FASTA
      </button>
    </div>
    <details>
      <summary>Upload a file or download from UniProt</summary>
      <div class="toolbar">
        <input
          hidden
          id="upload-fasta"
          type="file"
          accept=".fasta,.fa,.fas,.gz"
          @change=${(e: Event) => chooseFile(e, (file) => s.attempt(() => s.prepareFasta(file)))}
        />
        <label for="upload-fasta" tabindex="0" class="button" @keydown=${activate}
          >Upload and prepare</label
        >
        <label
          >Proteome
          <input
            list="proteomes"
            .value=${live(u.uniprotId)}
            @input=${(e: Event) => (u.uniprotId = value(e))}
        /></label>
        <datalist id="proteomes">
          ${s.organisms.map((org) => html`<option value=${org.id}>${org.label}</option>`)}
        </datalist>
        <label
          ><input
            type="checkbox"
            .checked=${u.reviewedOnly}
            @change=${(e: Event) => (u.reviewedOnly = target(e).checked)}
          />Reviewed only</label
        >
        <label
          ><input
            type="checkbox"
            .checked=${u.includeIsoforms}
            @change=${(e: Event) => (u.includeIsoforms = target(e).checked)}
          />Include isoforms</label
        >
        <button @click=${() => s.attempt(() => s.prepareFasta('uniprot'))}>Download from UniProt</button>
      </div>
    </details>
    ${
      s.prepared.length
        ? html`<h3>Prepared databases</h3>
            ${s.prepared.map(
              (info) =>
                html`<div class="toolbar">
                  <button
                    @click=${() => {
                      s.edit('database.db-path', info.path)
                      s.edit('database.decoy-tag', info.decoy_prefix)
                    }}
                  >
                    ${info.filename}
                  </button>
                  <span>${info.total_sequences} sequences · ${info.decoy_pct}% decoys</span
                  ><a href=${'/api/fasta/files/' + encodeURIComponent(info.filename)} download
                    >Download</a
                  >
                </div>`,
            )}`
        : nothing
    }
  </section>`
}
