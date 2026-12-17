import type {
  EnzymeDef,
  ManifestRow,
  ModEntry,
  QuantLabelDef,
  TmtExperimentAnnotation,
} from '../types.js'
export type Params = Record<string, string>
export const quant = [
  'quantitation.run-label-free-quant',
  'tmtintegrator.run-tmtintegrator',
  'dia.run-dia-quant',
]
export const engines = ['fragdia.run-fragdia', 'diann.run-diann']
const validators = ['percolator.run-percolator', 'peptide-prophet.run-peptide-prophet']
const groups = [
  engines,
  validators,
  ['ionquant.use-labeling', 'ionquant.use-lfq'],
  ['fragnovo.exec-local', 'fragnovo.exec-remote'],
  [
    'fragnovo.source-built-in',
    'fragnovo.source-fine-tuning',
    'fragnovo.source-fine-tuning-only',
    'fragnovo.source-lora-weights',
  ],
  ['skyline.skyline', 'skyline.skyline-custom', 'skyline.skyline-daily'],
  [
    'glycoreporter.mode_auto',
    'glycoreporter.mode_dia',
    'glycoreporter.mode_lfq',
    'glycoreporter.mode_tmt',
  ],
]
export const radioGroup = (key: string) => groups.find((group) => group.includes(key))
export const modsKeys = ['msfragger.table.var-mods', 'msfragger.table.fix-mods']

// Only changes made with a control trigger listeners. Loading a preset preserves its saved values.
export function change(current: Params, key: string, value: string, enzymes: EnzymeDef[]): Params {
  const next = { ...current, [key]: value }
  const group = quant.includes(key) ? quant : radioGroup(key)
  if (group && value === 'true') for (const other of group) next[other] = String(other === key)
  if (key === validators[0] && value === 'true') next['msfragger.output_format'] = 'pepXML_pin'
  if (key === validators[1] && value === 'true') next['msbooster.run-msbooster'] = 'false'
  if (key === 'tab-run.write_sub_mzml') next['phi-report.print-decoys'] = value
  if (key === 'msbooster.model' && value === 'Koina' && !current['msbooster.koina-url']?.trim())
    next['msbooster.koina-url'] = 'https://koina.wilhelmlab.org:443/v2/models/'
  const slot = /^msfragger\.(?:misc\.fragger\.enzyme-dropdown-|search_enzyme_name_)([12])$/.exec(
    key,
  )?.[1]
  if (slot) {
    const enzyme = enzymes.find((e) => e.name === value)
    if (enzyme) {
      next['msfragger.misc.fragger.enzyme-dropdown-' + slot] = value
      for (const [field, text] of Object.entries({
        name: value,
        cut: enzyme.cut,
        nocut: enzyme.nocuts,
        sense: enzyme.sense,
      }))
        next[`msfragger.search_enzyme_${field}_${slot}`] = text
      if (slot === '1' && value === 'nonspecific') next['msfragger.num_enzyme_termini'] = '0'
    }
  }
  return next
}

export function validationPreset(params: Params, preset: 'default' | 'none' | 'purified') {
  const p = { ...params }
  const off = preset === 'none'
  for (const level of ['psm', 'ion', 'pep', 'prot'])
    p['phi-report.' + level + '-fdr'] = off || (preset === 'purified' && level === 'prot') ? '1' : '0.01'
  p['phi-report.dont-use-prot-proph-file'] = String(preset === 'purified')
  if (off) p['phi-report.filter-method'] = 'Sequential'
  if (off || Number(params['percolator.min-prob']) === 0) p['percolator.min-prob'] = off ? '0' : '0.5'
  for (const key of ['peptide-prophet.cmd-opts', 'protein-prophet.cmd-opts']) {
    let text = p[key].replace(/(?:^|\s+)--minprob(?:=|\s+)(?!--)(\S+)/g, (match: string, v: string) =>
      off || Number(v) === 0 ? '' : match,
    )
    if (key.startsWith('protein') && !off) text = text.replace(/(?:^|\s+)--accuracy(?=\s|$)/g, '')
    if (off && !/(?:^|\s)--accuracy(?:\s|$)/.test(text)) text += ' --minprob 0'
    p[key] = text.trim()
  }
  return p
}
export function annotations(
  params: Params,
  labels: Record<string, QuantLabelDef>,
  rows: ManifestRow[],
  custom: Params,
): TmtExperimentAnnotation[] {
  if (params[quant[1]] !== 'true') return []
  const kit = params['tmtintegrator.channel_num']
  const channels = labels[kit]?.channels ?? []
  const ref = params['tmtintegrator.ref_tag']
  const experiments = new Set(rows.map((row) => row.experiment || 'Plex1'))
  if (!experiments.size) experiments.add('Plex1')
  return [...experiments].map((experiment) => ({
    experiment,
    rows: channels.map((channel, i) => ({
      channel,
      sample:
        custom[[kit, experiment, channel].join('/')] ??
        (i === channels.length - 1 && ref
          ? ref + '_' + experiment
          : experiment + '_Sample_' + String(i + 1).padStart(2, '0')),
    })),
  }))
}

export function serializeMods(mods: ModEntry[]) {
  return mods
    .map(({ massDelta, sites, enabled, maxOccurrences }) => {
      const mass = Number(massDelta.toFixed(6))
      return [Number.isInteger(mass) ? mass.toFixed(1) : mass, sites, enabled, maxOccurrences].join(',')
    })
    .join('; ')
}

export function decodeMods(text: string): ModEntry[] {
  if (!text.trim()) return []
  return text.split(';').map((row) => {
    const [mass, sites, enabled, max, ...extra] = row.trim().split(',')
    if (
      extra.length ||
      !mass ||
      !sites ||
      !Number.isFinite(+mass) ||
      !['true', 'false'].includes(enabled) ||
      !max ||
      !Number.isInteger(+max)
    )
      throw Error('Each modification needs mass, sites, true or false, and a maximum count.')
    return { massDelta: +mass, sites, enabled: enabled === 'true', maxOccurrences: +max }
  })
}
