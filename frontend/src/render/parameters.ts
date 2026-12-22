import type { Session } from '../shell/session.js'
import type { ParameterSchema } from '../types.js'
import { html, live, value, keyed, nothing } from '../shared/lit.js'
import { controls } from '../model/controls.js'
import { panels, quantPanels, toggleFor, reports } from '../model/panels.js'
import {
  formatTmtAnnotation,
  numberTmtConditions,
  quant,
  validationPreset,
  validateTmtExperiment,
} from '../model/settings.js'
import { control, setting, labels, isDia } from './field.js'
import { msfragger } from './msfragger.js'
import { saveFile } from '../shell/files.js'

function quantBar(s: Session) {
  return html`<div class="segments">
      ${['DDA MS1', 'DDA Isobaric', 'DIA'].map(
        (label, i) =>
          html`<button
            aria-label=${label}
            aria-pressed=${s.quantPage === i}
            @click=${() => {
              s.quantPage = i
              s.draw()
            }}
          >
            ${label}<small>${['IonQuant', 'TMT-Integrator', 'FragDIA'][i]}</small
            ><i class=${s.params[quant[i]] === 'true' ? 'on' : ''}></i>
          </button>`,
      )}
    </div>
    ${s.quantPage === 2 && !isDia(s) ? html`<p class="notice">Add a DIA or DIA-Quant input in Workflow to enable DIA quantification.</p>` : nothing}`
}
function tmtEditorDialog(s: Session) {
  const d = s.tmtDialog
  if (!d) return nothing
  const refMode = s.params['tmtintegrator.add_Ref'] === '-1'
  const refTag = (s.params['tmtintegrator.ref_tag'] || 'Bridge').trim()
  const others = s.annotationFiles.filter((f) => f.experiment !== d.experiment)
  const issues = validateTmtExperiment(d.experiment, d.rows, s.params, s.annotationFiles, s.rows)
  const paths = s.experimentPaths(d.experiment)
  const text = formatTmtAnnotation(d.rows)
  const close = () => {
    s.tmtDialog = undefined
    s.draw()
  }
  return html`<div class="tmt-backdrop" @click=${(e: Event) => e.target === e.currentTarget && close()}>
    <dialog
      open
      class="tmt-dialog"
      aria-label="Create/Edit TMT annotation"
      @keydown=${(e: KeyboardEvent) => e.key === 'Escape' && !d.saving && close()}
    >
      <header>
        <div>
          <h2>Create/Edit annotation · ${d.experiment} (${s.selectedKit})</h2>
          <small
            >${d.existingPath
              ? `Existing file: ${d.existingPath}`
              : d.folder
                ? `Target plex folder: ${d.folder} (${d.experiment}_annotation.txt)`
                : `Add ${d.experiment} LC-MS files on the Workflow tab to save directly into the plex folder, or download below.`}</small
          >
        </div>
        <button class="push" aria-label="Close annotation editor" ?disabled=${Boolean(d.saving)} @click=${close}>
          ×
        </button>
      </header>
      <div class="toolbar">
        <small
          >${refMode
            ? `Reference mode: Reference sample (1 channel must contain '${refTag}')`
            : 'Reference mode: Virtual reference (no Bridge channel required)'}
          · Unused channels must be NA.</small
        >
        <button
          type="button"
          class="push"
          @click=${() => {
            d.rows = numberTmtConditions(d.rows, refMode ? refTag : '', others)
            s.draw()
          }}
        >
          Auto-number Condition_1, _2…
        </button>
        <button
          type="button"
          @click=${() => {
            d.rows = d.rows.map((r) => ({ ...r, sample: r.sample.trim() || 'NA' }))
            s.draw()
          }}
        >
          Fill blanks with NA
        </button>
      </div>
      ${d.error || issues.length
        ? html`<div role="status" class="issues">
            ${[...(d.error ? [d.error] : []), ...issues].map((msg) => html`<p class="error">${msg}</p>`)}
          </div>`
        : html`<p role="status" class="notice">
            Valid FragPipe 25 *annotation.txt (${d.rows.length} channels, space-separated, no header).
          </p>`}
      <div class="tmt-editor-body">
        <div class="tmt-table-wrap">
          <table aria-label="TMT channel assignments">
            <thead>
              <tr>
                <th>Channel</th>
                <th>Sample (Condition_Replicate or NA)</th>
                <th>Quick set</th>
              </tr>
            </thead>
            <tbody>
              ${d.rows.map(
                (row, idx) =>
                  html`<tr>
                    <td><b>${row.channel}</b></td>
                    <td>
                      <input
                        aria-label="Edit channel ${row.channel}"
                        .value=${live(row.sample)}
                        @input=${(e: Event) => {
                          d.rows = d.rows.map((r, j) => (j === idx ? { ...r, sample: value(e) } : r))
                          s.draw()
                        }}
                      />
                    </td>
                    <td class="toolbar">
                      <button
                        type="button"
                        @click=${() => {
                          const bridge = `${refTag}_${d.experiment}`
                          d.rows = d.rows.map((r, j) => (j === idx ? { ...r, sample: bridge } : r))
                          s.draw()
                        }}
                      >
                        Bridge
                      </button>
                      <button
                        type="button"
                        @click=${() => {
                          d.rows = d.rows.map((r, j) => (j === idx ? { ...r, sample: 'NA' } : r))
                          s.draw()
                        }}
                      >
                        NA
                      </button>
                    </td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>
        <div class="tmt-preview-wrap">
          <small>Generated ${d.experiment}_annotation.txt</small>
          <pre aria-label="Generated annotation.txt" class="tmt-preview">${text}</pre>
        </div>
      </div>
      <footer>
        <button type="button" ?disabled=${Boolean(d.saving)} @click=${close}>Cancel</button>
        <button
          type="button"
          class="push"
          ?disabled=${Boolean(issues.length || d.saving)}
          @click=${() => saveFile(d.experiment + '_annotation.txt', text)}
        >
          Download annotation.txt
        </button>
        <button
          type="button"
          ?disabled=${Boolean(issues.length || d.saving)}
          @click=${() => s.applyTmtDraft()}
        >
          Apply
        </button>
        <button
          type="button"
          class="primary"
          ?disabled=${Boolean(!paths.length || issues.length || d.saving)}
          @click=${() => void s.saveTmtToPlex()}
        >
          ${d.saving ? 'Saving…' : 'Save to plex folder'}
        </button>
      </footer>
    </dialog>
  </div>`
}
function annotations(s: Session) {
  return html`${s.annotationFiles.map(
    (file) =>
      html`<section>
        <header>
          <h3>${file.experiment} · Channel assignments</h3>
          ${s.savedAnnotations[file.experiment]
            ? html`<small>Saved: ${s.savedAnnotations[file.experiment]}</small>`
            : nothing}
          <button
            class="push"
            aria-label=${s.annotationFiles.length > 1 ? `Create/Edit ${file.experiment} annotation` : 'Create/Edit'}
            @click=${() => void s.openTmtEditor(file.experiment)}
          >
            Create/Edit
          </button>
          <button @click=${() => s.attempt(() => s.saveAnnotation(file.experiment))}>
            Download ${file.experiment} annotation
          </button>
        </header>
        <small
          >Use Create/Edit to format and validate *annotation.txt (set unused channels to NA; keep sample
          names unique across experiments).</small
        >
        <div class="grid">
          ${file.rows.map(
            (row) =>
              html`<label
                >${row.channel}
                <input
                  aria-label="${file.experiment} channel ${row.channel}"
                  .value=${live(row.sample)}
                  @input=${(e: Event) => {
                    s.samples[[s.selectedKit, file.experiment, row.channel].join('/')] = value(e)
                    s.invalidate()
                  }}
              /></label>`,
          )}
        </div>
      </section>`,
  )}${tmtEditorDialog(s)}`
}
function validation(s: Session) {
  return html`<div class="toolbar">
    Update settings with a Preset
    ${(['default', 'purified', 'none'] as const).map(
      (what, i) =>
        html`<button
          @click=${() => {
            s.params = validationPreset(s.params, what)
            s.notice =
              what === 'none'
                ? 'All FDR thresholds are set to 1. Downstream steps may still filter results.'
                : ''
            s.invalidate()
          }}
        >
          ${['Default (whole proteome)', 'Purified protein', 'No filtering'][i]}
        </button>`,
    )}
  </div>`
}
function diaLabels(s: Session, ns: string) {
  if (
    !['fragdia', 'diann'].includes(ns) ||
    s.params[ns + (ns === 'fragdia' ? '.run-plex' : '.run-dia-plex')] !== 'true'
  )
    return nothing
  const presets = [
    ['SILAC', 'K0;R0', 'K4.025107;R6.020129', 'K8.014199;R10.008269'],
    ['mTRAQ', 'n140.094963;K140.094963', 'n144.102063;K144.102063', 'n148.109162;K148.109162'],
    ['Dimethyl', 'n28.0313;K28.0313', 'n32.0564;K32.0564', 'n36.0757;K36.0757'],
  ]
  return html`<div class="toolbar">
    Label presets
    ${presets.map(
      ([name, light, medium, heavy]) =>
        html`<button
          @click=${() => {
            s.params = {
              ...s.params,
              [ns + '.light']: light,
              [ns + '.medium']: medium,
              [ns + '.heavy']: heavy,
            }
            s.invalidate()
          }}
        >
          ${name}
        </button>`,
    )}
  </div>`
}

const titles: Record<string, string> = {
  diaumpire: 'DIA spectrum deconvolution for non-timsTOF data (DIA-Umpire SE)',
  diatracer: 'diaPASEF spectrum deconvolution',
  fragmeta: 'Metaproteomics database preparation (FragMeta, beta)',
  msbooster: 'Rescoring (MSBooster)',
  percolator: 'Run Percolator',
  'peptide-prophet': 'Run PeptideProphet',
  'protein-prophet': 'Protein inference (ProteinProphet)',
  'ptmprophet-rs': 'PTM site localization',
  fragnovo: 'De novo sequencing (FragNovo)',
  glyco: 'Glycan database options',
  glycoshepherd: 'Glycan composition assignment and FDR (GlycoShepherd)',
  opair: 'O-glycan localization (O-Pair)',
  mbg: 'MS1 glycoform inference (MBG)',
  quantitation: 'Run IonQuant',
  tmtintegrator: 'Run TMT-Integrator',
  dia: 'Run DIA quantification',
  glycoreporter: 'Glyco report generation (GlycoReporter)',
  fpopreporter: 'FPOP report generation (FPOP-Reporter)',
}

// Keep the desktop subsection order while still displaying additional schema fields.
const groups: Record<string, Record<string, string>> = {
  fragmeta: {
    '': 'db-type custom-taxonomy-file min-uniq-pept-cnt min-dominance-ratio iterations host-name cmd-line-opts',
  },
  msbooster: { '': 'model fragmentation-type' },
  'phi-report': {
    '': 'filter-method picked-fdr psm-fdr ion-fdr pep-fdr prot-fdr group-fdr group-fdr-common-mods filter dont-use-prot-proph-file remove-contaminants print-decoys pep-level-summary prot-level-summary',
  },
  saintexpress: { '': 'max-replicates virtual-controls cmd-opts' },
  diaumpire: {
    'Main options': 'SE.MS1PPM SE.MS2PPM SE.NoMissedScan SE.EstimateBG SE.MassDefectFilter',
    'Advanced options':
      'RPmax RFmax RTOverlap CorrThreshold DeltaApex BoostComplementaryIon SE.MassDefectOffset SE.IsoPattern AdjustFragIntensity SE.SN SE.MS2SN ExportPrecursorPeak Q1 Q2 Q3',
  },
  fragnovo: {
    'Run on': 'exec-remote exec-local credential',
    Sequencing:
      'precursor-mass-tol isotope-error-min isotope-error-max timeout score-threshold merge-psm use-rt cal-file-path',
    Prediction:
      'model source-built-in source-fine-tuning source-lora-weights lora-weights-path source-fine-tuning-only new-tokens',
  },
  ionquant: {
    'Basic options': 'use-lfq maxlfq minions use-labeling requantify light medium heavy',
    Common: 'mbr ionfdr normalization uniqueness',
    'Feature detection and peak tracing': 'minscans minisotopes intensitymode mztol rttol imtol formula',
    'Match between runs (MBR)':
      'mbrrttol mbrimtol peptidefdr mbrmincorr mbrtoprun proteinfdr mbrwithingroup',
    Intensity: 'tp minfreq',
    Other: 'excludemods locprob writeindex',
  },
  skyline: {
    'Basic settings':
      'skyline skyline-daily skyline-custom skyline-custom-path skyline-precursor-mass-analyzer skyline-precursor-tolerance skyline-product-mass-analyzer skyline-fragment-tolerance skyline-rt-tolerance skyline-library-product-ions skyline-mods-mode',
    'Build library, quantify, extract report':
      'generate-skyline-quant-report use-existing-skyline-document fdr',
    'Additional reports': 'run-fragreporter mod-tag min-site-prob',
  },
}
function group(s: Session, ns: string) {
  const all = s.schema.parameters
  const toggle = toggleFor(ns, all)
  const items = new Map(all.filter((p) => p.namespace === ns && p.key !== toggle).map((p) => [p.key, p]))
  const title = titles[ns] ?? panels[ns]
  const heading =
    toggle && ns !== 'ionquant' && s.page !== 'library-builder' ? setting(s, toggle, title) : title
  const blocks = Object.entries(groups[ns] ?? {}).map(
    ([name, keys]) =>
      html`${name ? html`<h4>${name}</h4>` : nothing}
        <div class="fields">
          ${keys.split(' ').map((k) => {
            const key = ns + '.' + k
            items.delete(key)
            return setting(s, key)
          })}
        </div>`,
  )
  const extra = html`<div class="fields">
    ${Array.from(items.values(), (p) => control(s, p, toggle))}
  </div>`
  const body = html`${blocks}
  ${ns === 'diann' ? html`<label>External DIA-NN executable<input name="diann.executable-path" .value=${live(s.params['diann.executable-path'] ?? '')} @input=${(e: Event) => s.edit('diann.executable-path', value(e))} /></label>` : nothing}
  ${diaLabels(s, ns)}
  ${
    ns === 'msbooster'
      ? html`<details ?open=${['Koina', 'Custom'].includes(s.params['msbooster.model'])}>
          <summary>Model settings</summary>
          ${extra}
        </details>`
      : extra
  }`
  if (ns === 'peptide-prophet' || ns === 'percolator')
    return html`<h4>${heading}</h4>
      ${body}`
  if (ns === 'quantitation' || ns === 'dia') return heading
  return html`<section class="group">
    <div class="heading">${heading}</div>
    ${body}
  </section>`
}
function validationPanel(s: Session) {
  return html`<div class="toolbar globals">
      ${setting(s, 'run-validation-tab', 'Run validation tools')}
      <div class="steps">
        ${['msbooster', 'percolator', 'ptmprophet-rs', 'protein-prophet', 'phi-report'].map((ns, i) => html`<span class=${s.params[toggleFor(ns, s.schema.parameters)!] === 'true' ? 'active' : ''}>${i + 1}  ${panels[ns]}</span>`)}
      </div>
    </div>
    ${validation(s)}
    <div class="columns">
      <div class="stack">
        ${group(s, 'msbooster')}
        <section>
          <div class="heading">${setting(s, 'run-psm-validation', 'PSM validation')}</div>
          ${group(s, 'peptide-prophet')}${group(s, 'percolator')}
        </section>
      </div>
      <div class="stack">
        ${group(s, 'ptmprophet-rs')}${group(s, 'protein-prophet')}${group(s, 'phi-report')}
      </div>
    </div>`
}

export function parameters(s: Session) {
  const all = s.schema.parameters
  const fields = all.filter((p) => p.tab_id === s.page)
  const sections = Object.keys(panels).filter((ns) => fields.some((p) => p.namespace === ns))
  if (s.raw || s.filter) return search(s, fields)
  switch (s.page) {
    case 'msfragger':
      return msfragger(s)
    case 'validation':
      return validationPanel(s)
    case 'database':
      return group(s, 'fragmeta')
    case 'downstream':
      return html`<section>
          <h2>Analysis and visualization</h2>
          <div class="toolbar">
            <img src="/fragpipe/fragpipe-analyst.jpg" width="24" height="24" alt="" />
            <a
              class="button"
              href="http://fragpipe-analyst.nesvilab.org/"
              target="_blank"
              rel="noreferrer"
              >Open FragPipe-Analyst</a
            >
            <span
              >Opens the external HTTP site in a separate tab. Files stay local unless you upload
              them.</span
            >
          </div>
          <div class="toolbar">
            <img src="/fragpipe/fragviz-24.png" alt="" />
            <button @click=${() => s.navigate('run')}>FragViz project settings</button>
            <span
              >Configure project export on the Run tab and open the saved project in desktop
              FragViz.</span
            >
          </div>
        </section>
        ${group(s, 'saintexpress')}`
    case 'quant':
      return html`${quantBar(s)} ${quantPanels[s.quantPage].map((ns) => keyed(ns, group(s, ns)))}
      ${s.quantPage === 1 ? annotations(s) : nothing}`
    case 'library-builder':
      return html`<div class="segments">
          ${sections.map((ns) => setting(s, toggleFor(ns, all)!, panels[ns]))}
        </div>
        ${sections.filter((ns) => s.params[toggleFor(ns, all)!] === 'true').map((ns) => keyed(ns, group(s, ns)))}`
    case 'special-reports':
      return html`<div class="segments">
          ${reports.map(
            (ns, i) =>
              html`<button
                aria-pressed=${s.reportPage === i}
                aria-label=${panels[ns]}
                @click=${() => {
                  s.reportPage = i
                  s.draw()
                }}
              >
                ${['Glyco', 'FPOP', 'Open Search'][i]}<small>${panels[ns]}</small>
                <i class=${s.params[toggleFor(ns, all)!] === 'true' ? 'on' : ''}></i>
              </button>`,
          )}
        </div>
        ${keyed(s.reportPage, group(s, reports[s.reportPage]))}`
    default:
      return sections.map((ns) => group(s, ns))
  }
}
function search(s: Session, fields: ParameterSchema[]) {
  const all = s.schema.parameters
  const query = s.filter.trim().toLowerCase()
  const visible = fields.filter((p) =>
    [p.key, p.label, controls[p.key]?.label, labels[p.key]].join(' ').toLowerCase().includes(query),
  )
  const sections = Object.keys(panels).filter((ns) => visible.some((p) => p.namespace === ns))
  const extra = Object.keys(s.params).filter(
    (k) => !all.some((p) => p.key === k) && k.toLowerCase().includes(query),
  )

  return html`<div class="toolbar">
      <h2>Parameters</h2>
      <small>${visible.length} settings</small>
    </div>
    ${sections.map(
      (ns) =>
        html`<section>
          <h3>${panels[ns]}</h3>
          <div class="fields">
            ${visible.filter((p) => p.namespace === ns).map((p) => keyed(p.key, control(s, p, toggleFor(ns, all))))}
          </div>
        </section>`,
    )}
    ${
      s.page === 'workflow' && s.raw && extra.length
        ? html`<section>
            <h3>Additional imported keys</h3>
            ${extra.map((key) => html`<label>${key}<input name=${key} .value=${live(s.params[key])} @input=${(e: Event) => s.edit(key, value(e), true)} /></label>`)}
          </section>`
        : nothing
    }
    ${!sections.length ? html`<p>No matching settings on this tab.</p>` : nothing}`
}
