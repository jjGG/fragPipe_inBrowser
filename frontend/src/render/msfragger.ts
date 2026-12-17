import { html } from '../shared/lit.js'
import type { Session } from '../shell/session.js'
import { control, setting } from './field.js'

export function msfragger(s: Session) {
  const remaining = new Map(
    s.schema.parameters.filter((p) => p.namespace === 'msfragger').map((p) => [p.key, p]),
  )
  const field = (name: string, label?: string) => {
    const key = 'msfragger.' + name
    remaining.delete(key)
    return setting(s, key, label)
  }
  const enzyme = (i: number) =>
    html`<span>Enzyme ${i}</span>
      ${field('search_enzyme_name_' + i, '')}${field('misc.fragger.enzyme-dropdown-' + i, '')}
      ${field('search_enzyme_cut_' + i, '')}${field('search_enzyme_nocut_' + i, '')}
      ${field('allowed_missed_cleavage_' + i, '')}${field('search_enzyme_sense_' + i, '')}`
  const group = (title: string, keys: string[]) =>
    html`<h4>${title}</h4>
      <div class="fields">${keys.map((k) => field(k))}</div>`
  return html`<div class="toolbar globals">
      ${field('run-msfragger', 'Run MSFragger')}${field('digest-only', 'Digestion only')}
      <img class="push" src="/fragpipe/msfragger-128.png" alt="MSFragger" />
    </div>
    <section>
      <h2>Common options</h2>
      <div class="columns">
        <div class="matching">
          <h4>Peak matching</h4>
          <div class="toolbar">
            ${field('precursor_mass_units', 'Precursor mass tolerance')}${field('precursor_mass_lower', '')}
            – ${field('precursor_mass_upper', '')}
          </div>
          <div class="toolbar">
            ${field('fragment_mass_units', 'Fragment mass tolerance')}${field('fragment_mass_tolerance', '')}
          </div>
          <div class="toolbar">${field('calibrate_mass', 'Calibration and optimization')}</div>
          <div class="toolbar">${field('isotope_error', 'Isotope error')}</div>
        </div>
        <div>
          <h4>Protein digestion</h4>
          <div class="toolbar globals">
            ${field('num_enzyme_termini', 'Cleavage')}${field('clip_nTerm_M', 'Clip N-term M')}
          </div>
          <div class="enzymes">
            <span></span><span>Name</span><span>Load rules</span><span>Cuts</span><span>No cuts</span
            ><span>Missed</span><span>Sense</span>
            ${enzyme(1)}${enzyme(2)}
          </div>
          <div class="toolbar">
            ${field('digest_min_length', 'Length')} –
            ${field('digest_max_length', '')}${field('misc.slice-db', 'Split database')}
          </div>
        </div>
      </div>
    </section>
    <section>
      <h2>Modifications</h2>
      <div class="columns">
        <div>
          <h4>Variable modifications</h4>
          <div class="toolbar globals">
            ${field('max_variable_mods_per_peptide', 'Max variable mods')}
            ${field('max_variable_mods_combinations', 'Max combinations')}
            ${field('use_all_mods_in_first_search', 'Use all mods in first search')}
          </div>
          ${field('table.var-mods')}
        </div>
        <div>
          <h4>Fixed modifications</h4>
          ${field('table.fix-mods')}
        </div>
      </div>
    </section>
    <section>
      <h2>Advanced options</h2>
      <div class="columns">
        <div>
          ${group('Spectral processing', ['activation_types', 'analyzer_types', 'precursor_mass_mode', 'intensity_transform', 'minimum_peaks', 'use_topN_peaks', 'minimum_ratio', 'minimum_absolute_intensity', 'misc.fragger.clear-mz-lo', 'misc.fragger.clear-mz-hi', 'remove_precursor_peak', 'reuse_dia_fragment_peaks', 'misc.fragger.remove-precursor-range-lo', 'misc.fragger.remove-precursor-range-hi', 'deisotope', 'combine_ms3', 'check_spectral_files', 'write_calibrated_mzml'])}
          ${group('Precursor charge', ['override_charge', 'require_precursor', 'misc.fragger.precursor-charge-lo', 'misc.fragger.precursor-charge-hi', 'misc.fragger.precursor-mz-lo', 'misc.fragger.precursor-mz-hi'])}
        </div>
        <div>
          ${group('Mass offsets and labile modifications', ['mass_offsets_detailed', 'misc.fragger.adjust-offsets-for-fixed-mods', 'diagnostic_intensity_filter', 'labile_fragment_ion_series', 'deneutralloss', 'delta_mass_exclude_ranges', 'mass_diff_to_variable_mod', 'localize_delta_mass', 'precursor_true_tolerance', 'precursor_true_units'])}
          ${group('Output', ['output_format', 'report_alternative_proteins', 'output_max_expect', 'output_report_topN', 'output_report_topN_dda_plus', 'output_report_topN_dia1'])}
        </div>
      </div>
      <h4>Scoring and fragment ions</h4>
      <div class="fields">
        ${Array.from(remaining.values(), (p) => control(s, p, 'msfragger.run-msfragger'))}
      </div>
    </section>`
}
