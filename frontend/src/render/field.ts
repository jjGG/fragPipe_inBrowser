import type { Session } from '../shell/session.js'
import type { ParameterSchema } from '../types.js'
import { html, live, value, target, nothing } from '../shared/lit.js'
import { controls } from '../model/controls.js'
import { disabled, toggleFor } from '../model/panels.js'
import { modsKeys, radioGroup } from '../model/settings.js'
import { modifications } from './modifications.js'

export const labels: Record<string, string> = {
  'ionquant.use-lfq': 'LFQ',
  'ionquant.use-labeling': 'Labeling',
  'ionquant.maxlfq': 'Add MaxLFQ',
  'ionquant.minions': 'MaxLFQ min ions',
  'ionquant.mbrimtol': 'MBR IM tolerance (1/K0)',
  'ionquant.mbrmincorr': 'MBR min correlation',
  'ionquant.mbrtoprun': 'MBR top runs',
  'ionquant.mbrwithingroup': 'MBR only within the same Experiment',
  'ionquant.proteinfdr': 'MBR protein FDR',
  'ionquant.peptidefdr': 'MBR peptide FDR',
  'ionquant.tp': 'Top N ions',
  'ionquant.minfreq': 'Min frequency',
  'ionquant.writeindex': 'Keep index on disk',
  'ionquant.excludemods': 'Excluded mods',
  'ionquant.intensitymode': 'Intensity mode',
  'ionquant.uniqueness': 'Peptide-protein uniqueness',
  'msfragger.mass_offsets_detailed': 'Mass offsets',
  'msbooster.model': 'Rescoring',
  'msbooster.fragmentation-type': 'Fragmentation type',
  'percolator.cmd-opts': 'Cmd line opts',
  'peptide-prophet.cmd-opts': 'Cmd line opts',
  'protein-prophet.cmd-opts': 'Cmd line opts',
  'phi-report.filter': 'Cmd line opts',
  'phi-report.dont-use-prot-proph-file': 'Do not use ProteinProphet file',
  'phi-report.group-fdr-common-mods': 'Group FDR common mods',
  'fragmeta.cmd-line-opts': 'Cmd line opts',
  'fragnovo.exec-local': 'Local (CPU)',
  'fragnovo.exec-remote': 'Remote server',
  'fragnovo.credential': 'Credential file',

  'msfragger.misc.fragger.enzyme-dropdown-1': 'Enzyme 1',
  'msfragger.misc.fragger.enzyme-dropdown-2': 'Enzyme 2',
  'workflow.ram': 'RAM (GB, 0 for auto)',
  'workflow.threads': 'CPU threads',
  'workflow.saved-with-ver': 'Saved with FragPipe',
  'diann.run-diann': 'Use DIA-NN',
  'fragdia.run-fragdia': 'Use FragDIA',
  'tab-run.sub_mzml_prob_threshold': 'Sub-mzML probability threshold',
  'database.db-path': 'FASTA path',
  'database.decoy-tag': 'Decoy prefix',
}
const binaryFlags = new Set([
  'ionquant.mbr',
  'ionquant.maxlfq',
  'ionquant.normalization',
  'ionquant.mbrwithingroup',
  'ionquant.requantify',
  'ionquant.writeindex',
])
const kitKey = 'tmtintegrator.channel_num'
export const isDia = (s: Session) => s.rows.some((row) => ['DIA', 'DIA-Quant'].includes(row.dataType))
function editor(s: Session, field: ParameterSchema, off: boolean) {
  const { key, value_type: type } = field
  const spec = controls[key]
  const text = s.params[key] ?? ''
  const options =
    key === kitKey
      ? Object.keys(s.schema.quantLabels).map((value) => ({ label: value, value }))
      : (spec?.options ?? field.options)
  if (!s.raw && binaryFlags.has(key) && (text === '0' || text === '1')) {
    return html`<input
      type="checkbox"
      name=${key}
      .checked=${live(text === '1')}
      ?disabled=${off}
      @change=${(e: Event) => s.edit(key, target(e).checked ? '1' : '0')}
    />`
  }
  if (!s.raw && type === 'boolean') {
    return html`<input
      type=${radioGroup(key) ? 'radio' : 'checkbox'}
      name=${key}
      .checked=${live(text === 'true')}
      ?disabled=${off}
      @change=${(e: Event) => s.edit(key, String(target(e).checked))}
    />`
  }
  if (!s.raw && options.length) {
    const choices = options.some((item) => item.value === text)
      ? options
      : [{ value: text, label: text || 'None' }, ...options]
    return html`<select name=${key} ?disabled=${off} @change=${(e: Event) => s.edit(key, value(e))}>
      ${choices.map((item) => html`<option value=${item.value} .selected=${item.value === text}>${item.label}</option>`)}
    </select>`
  }
  if (
    key === 'workflow.description' ||
    type === 'mods_table' ||
    text.length > 105 ||
    text.includes('\n')
  ) {
    return html`<textarea
      name=${key}
      rows="3"
      .value=${live(text)}
      ?disabled=${off}
      @input=${(e: Event) => {
        if (type !== 'mods_table') s.edit(key, value(e), s.raw)
      }}
      @change=${(e: Event) => {
        if (type === 'mods_table') s.edit(key, value(e), s.raw)
      }}
    ></textarea>`
  }
  return html`<input
    name=${key}
    type=${key === 'fragnovo.credential' ? 'password' : !s.raw && ['int', 'float'].includes(type) ? 'number' : 'text'}
    step="any"
    placeholder=${spec?.placeholder ?? ''}
    .value=${live(text)}
    ?disabled=${off}
    @input=${(e: Event) => s.edit(key, value(e), s.raw)}
  />`
}
export function control(s: Session, field: ParameterSchema, toggle?: string, label?: string) {
  const { key } = field
  const off = !s.raw && disabled(s.params, field, toggle, isDia(s))
  if (!s.raw && field.value_type === 'mods_table') return modifications(s, modsKeys.indexOf(key), off)
  const spec = controls[key]
  const changed = s.params[key] !== s.workflow.params[key]
  const name = label ?? labels[key] ?? spec?.label ?? field.label
  return html`<div
    class="field ${changed ? 'changed' : ''} ${toggle === key ? 'toggle' : ''}"
    data-key=${key}
  >
    <label title=${spec?.hint ?? key}
      ><span class=${name === '' ? 'visually-hidden' : ''}>${s.raw ? key : name || field.label}</span
      >${editor(s, field, off)}</label
    >
    ${changed ? html`<button class="reset" aria-label="Reset ${key}" title="Reset to preset" @click=${() => s.edit(key, s.workflow.params[key] ?? '', s.raw)}>↶</button>` : nothing}
  </div>`
}

export function setting(s: Session, key: string, label?: string) {
  const field = s.schema.parameters.find((p) => p.key === key)!
  return control(s, field, toggleFor(field.namespace, s.schema.parameters), label)
}
