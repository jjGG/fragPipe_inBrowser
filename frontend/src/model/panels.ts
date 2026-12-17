import type { ParameterSchema } from '../types.js'
import { engines, quant, type Params } from './settings.js'

export const panels: Record<string, string> = {
  general: 'Validation',
  workflow: 'Workflow settings',
  diaumpire: 'DIA-Umpire',
  diatracer: 'diaTracer',
  database: 'Reference database',
  fragmeta: 'FragMeta',
  msfragger: 'MSFragger',
  msbooster: 'MSBooster',
  percolator: 'Percolator',
  'peptide-prophet': 'PeptideProphet',
  'protein-prophet': 'ProteinProphet',
  'phi-report': 'FDR filter and report',
  'ptmprophet-rs': 'PTMProphet-rs',
  fragnovo: 'FragNovo',
  glyco: 'Glycan types',
  glycoshepherd: 'GlycoShepherd',
  opair: 'O-Pair',
  mbg: 'MBG',
  speclibgen: 'Empirical library',
  'transfer-learning': 'Transfer learning',
  'pred-spec-lib': 'Predicted library',
  quantitation: 'DDA MS1',
  ionquant: 'IonQuant',
  tmtintegrator: 'TMT-Integrator',
  dia: 'DIA quantification',
  fragdia: 'FragDIA',
  diann: 'DIA-NN',
  skyline: 'Skyline',
  glycoreporter: 'GlycoReporter',
  fpopreporter: 'FPOP Reporter',
  ptmshepherd: 'PTM-Shepherd',
  'tab-run': 'Output settings',
  saintexpress: 'SAINTexpress',
}
export const quantPanels = [['quantitation', 'ionquant'], ['tmtintegrator'], ['dia', 'fragdia', 'diann']]
export const reports = ['glycoreporter', 'fpopreporter', 'ptmshepherd']
export function toggleFor(ns: string, fields: ParameterSchema[]) {
  if (ns === 'general') return 'run-validation-tab'
  if (ns === 'skyline') return 'skyline.run-skyline'
  if (ns === 'ionquant') return quant[0]
  if (ns === 'diann' || ns === 'fragdia') return engines[Number(ns === 'diann')]
  return fields.find((p) => p.namespace === ns && p.value_type === 'boolean' && p.key.includes('.run-'))
    ?.key
}
export function disabled(
  p: Params,
  field: ParameterSchema,
  toggle: string | undefined,
  hasDia: boolean,
) {
  const { key, namespace, tab_id } = field
  if (tab_id === 'validation' && key !== 'run-validation-tab') {
    if (p['run-validation-tab'] !== 'true') return true
    if (['percolator', 'peptide-prophet'].includes(namespace) && p['run-psm-validation'] !== 'true')
      return true
    if (key === 'msbooster.run-msbooster' && p['peptide-prophet.run-peptide-prophet'] === 'true')
      return true
  }
  if (quantPanels[2].includes(namespace)) {
    if (!hasDia) return key !== quant[2] || p[key] !== 'true'
    if (namespace !== 'dia' && p[quant[2]] !== 'true') return true
    if (
      key === 'diann.normalize-intensity' &&
      p['diann.skip-quant'] !== 'true' &&
      p['diann.diann-normalize-intensity'] !== 'true'
    )
      return true
    if (
      namespace === 'fragdia' &&
      p['fragdia.skip-quant'] === 'true' &&
      ![
        'run-fragdia',
        'skip-quant',
        'generate-msstats',
        'min-site-prob',
        'mod-tag',
        'maxlfq',
        'report-decoys',
      ].includes(key.slice(8))
    )
      return true
  }
  if (toggle && key !== toggle && p[toggle] !== 'true') return true
  if (key === 'fragmeta.custom-taxonomy-file')
    return !['MGnify', 'Custom'].includes(p['fragmeta.db-type'])
  if (key === 'tab-run.sub_mzml_prob_threshold') return p['tab-run.write_sub_mzml'] !== 'true'
  if (key === 'tab-run.fragviz_project_include_raw') return p['tab-run.save_fragviz_project'] !== 'true'
  if (key === 'skyline.skyline-custom-path') return p['skyline.skyline-custom'] !== 'true'
  if (key === 'msbooster.koina-url') return p['msbooster.model'] !== 'Koina'
  if (key === 'msbooster.custom-model-path') return p['msbooster.model'] !== 'Custom'
  if (key === 'fragnovo.lora-weights-path') return p['fragnovo.source-lora-weights'] !== 'true'
  if (key === 'fragnovo.credential') return p['fragnovo.exec-remote'] !== 'true'
  return false
}
