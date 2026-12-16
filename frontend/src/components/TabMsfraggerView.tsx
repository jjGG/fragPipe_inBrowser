import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  CommonModPreset,
  EnzymeDef,
  ModEntry,
  ParameterSchema,
} from '../types';
import {
  BoolCheck,
  FieldInput,
  FieldSelect,
  RawNamespaceParamsAccordion,
  SectionCard,
} from './ParamControls';

const MASS_UNITS = [
  { label: 'PPM (1)', value: '1' },
  { label: 'Da (0)', value: '0' },
];

const CALIBRATE_OPTS = [
  { label: 'None / Off (0)', value: '0' },
  { label: 'Mass calibration (1)', value: '1' },
  { label: 'Mass calibration, parameter optimization (2)', value: '2' },
];

const CLEAVAGE_OPTS = [
  { label: 'ENZYMATIC (2 termini)', value: '2' },
  { label: 'SEMI (1 terminus)', value: '1' },
  { label: 'SEMI_N_TERM (3)', value: '3' },
  { label: 'NONSPECIFIC (0 termini)', value: '0' },
];

const PRECURSOR_MODE_OPTS = [
  { label: 'selected', value: 'selected' },
  { label: 'isolated', value: 'isolated' },
  { label: 'corrected', value: 'corrected' },
];

const LABILE_OPTS = [
  { label: 'off (standard search)', value: 'off' },
  { label: 'nglycan', value: 'nglycan' },
  { label: 'labile', value: 'labile' },
];

const MASS_DIFF_TO_VAR_MOD_OPTS = [
  { label: 'No (0)', value: '0' },
  { label: 'Yes, remove delta mass (1)', value: '1' },
  { label: 'Yes, keep delta mass (2)', value: '2' },
];

const DEISOTOPE_OPTS = [
  { label: 'No (0)', value: '0' },
  { label: 'Yes (1)', value: '1' },
  { label: 'Yes, charge 1 & 2 (2)', value: '2' },
];

const INTENSITY_TRANSFORM_OPTS = [
  { label: 'None (0)', value: '0' },
  { label: 'Square root (1)', value: '1' },
];

const REMOVE_PRECURSOR_OPTS = [
  { label: 'Do not remove (0)', value: '0' },
  { label: 'Only peak with precursor charge (1)', value: '1' },
  { label: 'Peaks with all charge states (2)', value: '2' },
];

const OUTPUT_FORMAT_OPTS = [
  { label: 'pepXML_pin (Percolator + Philosopher)', value: 'pepXML_pin' },
  { label: 'pepXML (PeptideProphet)', value: 'pepXML' },
  { label: 'tsv_pepXML', value: 'tsv_pepXML' },
  { label: 'tsv_pepXML_pin', value: 'tsv_pepXML_pin' },
];

export const TabMsfraggerView: React.FC<{
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (key: string, val: string) => void;
  onBatchParamsChange: (updates: Record<string, string>) => void;
  enzymes: EnzymeDef[];
  varMods: ModEntry[];
  onVarModsChange: (mods: ModEntry[]) => void;
  fixMods: ModEntry[];
  onFixModsChange: (mods: ModEntry[]) => void;
  commonVarMods: CommonModPreset[];
  schemaParams: ParameterSchema[];
}> = ({
  params,
  basePresetParams,
  onParamChange,
  onBatchParamsChange,
  enzymes,
  varMods,
  onVarModsChange,
  fixMods,
  onFixModsChange,
  commonVarMods,
  schemaParams,
}) => {
  const [selectedPtmPreset, setSelectedPtmPreset] = useState<string>('0');
  const [showAllFixedSites, setShowAllFixedSites] = useState(false);

  const isEnabled = params['msfragger.run-msfragger'] !== 'false';
  const enzymeOptions = enzymes.map((e) => ({
    label: `${e.name} (cut: ${e.cut || '-'}, nocut: ${e.nocuts || '-'}, ${e.sense})`,
    value: e.name,
  }));

  const handleEnzymeSelect = (slot: 1 | 2, enzymeName: string) => {
    const found = enzymes.find((e) => e.name.toLowerCase() === enzymeName.toLowerCase());
    const updates: Record<string, string> = {
      [`msfragger.search_enzyme_name_${slot}`]: enzymeName,
      [`msfragger.misc.fragger.enzyme-dropdown-${slot}`]: enzymeName,
    };
    if (found) {
      updates[`msfragger.search_enzyme_cut_${slot}`] = found.cut;
      updates[`msfragger.search_enzyme_nocut_${slot}`] = found.nocuts;
      updates[`msfragger.search_enzyme_sense_${slot}`] = found.sense;
    }
    if (slot === 1 && enzymeName.toLowerCase() === 'nonspecific') {
      updates['msfragger.num_enzyme_termini'] = '0';
    }
    onBatchParamsChange(updates);
  };

  const addCommonVarMod = () => {
    const preset = commonVarMods[Number(selectedPtmPreset)];
    if (!preset) return;
    onVarModsChange([
      {
        massDelta: preset.massDelta,
        sites: preset.sites,
        enabled: true,
        maxOccurrences: preset.maxOccurrences,
      },
      ...varMods,
    ]);
  };

  const visibleFixMods = fixMods
    .map((m, idx) => ({ mod: m, idx }))
    .filter(({ mod }) => showAllFixedSites || mod.massDelta !== 0 || !mod.enabled);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <BoolCheck
          strong
          label="Run MSFragger Ultrafast Peptide Database Search"
          propKey="msfragger.run-msfragger"
          checked={isEnabled}
          onChange={(c) => onParamChange('msfragger.run-msfragger', c ? 'true' : 'false')}
          hint="Executes MSFragger Java search engine to generate pepXML / Percolator PIN files."
        />
        <div className="flex flex-wrap items-center gap-4">
          <BoolCheck
            label="Check Spectral Files"
            propKey="msfragger.check_spectral_files"
            checked={params['msfragger.check_spectral_files'] !== 'false'}
            onChange={(c) => onParamChange('msfragger.check_spectral_files', c ? 'true' : 'false')}
          />
          <BoolCheck
            label="Write Calibrated mzML"
            propKey="msfragger.write_calibrated_mzml"
            checked={params['msfragger.write_calibrated_mzml'] === 'true'}
            onChange={(c) => onParamChange('msfragger.write_calibrated_mzml', c ? 'true' : 'false')}
          />
          <span className="rounded bg-slate-100 px-2.5 py-1 font-mono text-xs text-slate-600">
            Output: {params['msfragger.output_format'] || 'pepXML_pin'}
          </span>
        </div>
      </div>

      {/* Section 1: Peak Matching */}
      <SectionCard title="Peak Matching & Mass Calibration" disabled={!isEnabled}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <FieldInput
            label="Precursor Mass Lower"
            propKey="msfragger.precursor_mass_lower"
            type="number"
            step="any"
            value={params['msfragger.precursor_mass_lower'] ?? '-20'}
            onChange={(v) => onParamChange('msfragger.precursor_mass_lower', v)}
          />
          <FieldInput
            label="Precursor Mass Upper"
            propKey="msfragger.precursor_mass_upper"
            type="number"
            step="any"
            value={params['msfragger.precursor_mass_upper'] ?? '20'}
            onChange={(v) => onParamChange('msfragger.precursor_mass_upper', v)}
          />
          <FieldSelect
            label="Precursor Tolerance Units"
            propKey="msfragger.precursor_mass_units"
            value={params['msfragger.precursor_mass_units'] ?? '1'}
            options={MASS_UNITS}
            onChange={(v) => onParamChange('msfragger.precursor_mass_units', v)}
          />
          <FieldSelect
            label="Precursor Mass Mode"
            propKey="msfragger.precursor_mass_mode"
            value={params['msfragger.precursor_mass_mode'] ?? 'selected'}
            options={PRECURSOR_MODE_OPTS}
            onChange={(v) => onParamChange('msfragger.precursor_mass_mode', v)}
          />

          <FieldInput
            label="Fragment Mass Tolerance"
            propKey="msfragger.fragment_mass_tolerance"
            type="number"
            step="any"
            value={params['msfragger.fragment_mass_tolerance'] ?? '20'}
            onChange={(v) => onParamChange('msfragger.fragment_mass_tolerance', v)}
          />
          <FieldSelect
            label="Fragment Tolerance Units"
            propKey="msfragger.fragment_mass_units"
            value={params['msfragger.fragment_mass_units'] ?? '1'}
            options={MASS_UNITS}
            onChange={(v) => onParamChange('msfragger.fragment_mass_units', v)}
          />
          <FieldInput
            label="Precursor True Tolerance"
            propKey="msfragger.precursor_true_tolerance"
            type="number"
            step="any"
            value={params['msfragger.precursor_true_tolerance'] ?? '20'}
            onChange={(v) => onParamChange('msfragger.precursor_true_tolerance', v)}
          />
          <FieldSelect
            label="Precursor True Units"
            propKey="msfragger.precursor_true_units"
            value={params['msfragger.precursor_true_units'] ?? '1'}
            options={MASS_UNITS}
            onChange={(v) => onParamChange('msfragger.precursor_true_units', v)}
          />

          <FieldSelect
            label="Mass Calibration & Optimization"
            propKey="msfragger.calibrate_mass"
            value={params['msfragger.calibrate_mass'] ?? '2'}
            options={CALIBRATE_OPTS}
            onChange={(v) => onParamChange('msfragger.calibrate_mass', v)}
          />
          <FieldInput
            label="Isotope Error"
            propKey="msfragger.isotope_error"
            value={params['msfragger.isotope_error'] ?? '0/1/2'}
            onChange={(v) => onParamChange('msfragger.isotope_error', v)}
            placeholder="0/1/2"
          />
          <FieldSelect
            label="Deisotope MS2"
            propKey="msfragger.deisotope"
            value={params['msfragger.deisotope'] ?? '1'}
            options={DEISOTOPE_OPTS}
            onChange={(v) => onParamChange('msfragger.deisotope', v)}
          />
          <FieldSelect
            label="De-Neutral Loss"
            propKey="msfragger.deneutralloss"
            value={params['msfragger.deneutralloss'] ?? '1'}
            options={[
              { label: 'Yes (1)', value: '1' },
              { label: 'No (0)', value: '0' },
            ]}
            onChange={(v) => onParamChange('msfragger.deneutralloss', v)}
          />
        </div>
      </SectionCard>

      {/* Section 2: Protein Digestion */}
      <SectionCard
        title="Protein Digestion (Enzymes, Specificity & Peptide Length/Mass Bounds)"
        subtitle="Selecting an enzyme automatically updates Cut, No-cut, and Sense (C/N) rules from FragPipe's enzyme-defs-supported.txt."
        disabled={!isEnabled}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
          <div className="md:col-span-2">
            <FieldSelect
              label="Enzyme 1 Name"
              propKey="msfragger.search_enzyme_name_1"
              value={params['msfragger.search_enzyme_name_1'] ?? 'stricttrypsin'}
              options={enzymeOptions}
              onChange={(v) => handleEnzymeSelect(1, v)}
            />
          </div>
          <FieldInput
            label="Cut 1"
            propKey="msfragger.search_enzyme_cut_1"
            value={params['msfragger.search_enzyme_cut_1'] ?? 'KR'}
            onChange={(v) => onParamChange('msfragger.search_enzyme_cut_1', v)}
          />
          <FieldInput
            label="No-Cut 1"
            propKey="msfragger.search_enzyme_nocut_1"
            value={params['msfragger.search_enzyme_nocut_1'] ?? ''}
            onChange={(v) => onParamChange('msfragger.search_enzyme_nocut_1', v)}
          />
          <FieldInput
            label="Sense 1 (C/N)"
            propKey="msfragger.search_enzyme_sense_1"
            value={params['msfragger.search_enzyme_sense_1'] ?? 'C'}
            onChange={(v) => onParamChange('msfragger.search_enzyme_sense_1', v)}
          />
          <FieldInput
            label="Missed Cleavages 1"
            propKey="msfragger.allowed_missed_cleavage_1"
            type="number"
            value={params['msfragger.allowed_missed_cleavage_1'] ?? '2'}
            onChange={(v) => onParamChange('msfragger.allowed_missed_cleavage_1', v)}
          />

          <div className="md:col-span-2">
            <FieldSelect
              label="Enzyme 2 Name (Optional)"
              propKey="msfragger.search_enzyme_name_2"
              value={params['msfragger.search_enzyme_name_2'] ?? 'null'}
              options={enzymeOptions}
              onChange={(v) => handleEnzymeSelect(2, v)}
            />
          </div>
          <FieldSelect
            label="Cleavage Specificity"
            propKey="msfragger.num_enzyme_termini"
            value={params['msfragger.num_enzyme_termini'] ?? '2'}
            options={CLEAVAGE_OPTS}
            onChange={(v) => onParamChange('msfragger.num_enzyme_termini', v)}
          />
          <FieldInput
            label="Min Peptide Length"
            propKey="msfragger.digest_min_length"
            type="number"
            value={params['msfragger.digest_min_length'] ?? '7'}
            onChange={(v) => onParamChange('msfragger.digest_min_length', v)}
          />
          <FieldInput
            label="Max Peptide Length"
            propKey="msfragger.digest_max_length"
            type="number"
            value={params['msfragger.digest_max_length'] ?? '50'}
            onChange={(v) => onParamChange('msfragger.digest_max_length', v)}
          />
          <div className="flex items-center pt-5">
            <BoolCheck
              label="Clip N-term M"
              propKey="msfragger.clip_nTerm_M"
              checked={params['msfragger.clip_nTerm_M'] !== 'false'}
              onChange={(c) => onParamChange('msfragger.clip_nTerm_M', c ? 'true' : 'false')}
            />
          </div>

          <FieldInput
            label="Digest Mass Min (Da)"
            propKey="misc.fragger.digest-mass-lo"
            type="number"
            step="any"
            value={params['msfragger.misc.fragger.digest-mass-lo'] ?? '500'}
            onChange={(v) => onParamChange('msfragger.misc.fragger.digest-mass-lo', v)}
          />
          <FieldInput
            label="Digest Mass Max (Da)"
            propKey="misc.fragger.digest-mass-hi"
            type="number"
            step="any"
            value={params['msfragger.misc.fragger.digest-mass-hi'] ?? '5000'}
            onChange={(v) => onParamChange('msfragger.misc.fragger.digest-mass-hi', v)}
          />
          <FieldInput
            label="Split Database Chunks"
            propKey="msfragger.misc.slice-db"
            type="number"
            value={params['msfragger.misc.slice-db'] ?? '1'}
            onChange={(v) => onParamChange('msfragger.misc.slice-db', v)}
          />
        </div>
      </SectionCard>

      {/* Section 3: Variable & Fixed Modifications */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SectionCard
          title={`Variable Modifications (${varMods.filter((m) => m.enabled && m.massDelta !== 0).length} active)`}
          subtitle="Automatically updated by workflow presets (e.g. Phospho STY +79.96633, TMT N-term +304.20715, SILAC K/R)."
          disabled={!isEnabled}
          rightSlot={
            <div className="flex items-center gap-1.5">
              <select
                value={selectedPtmPreset}
                onChange={(e) => setSelectedPtmPreset(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                {commonVarMods.map((p, idx) => (
                  <option key={p.name} value={String(idx)}>
                    {p.name} ({p.massDelta > 0 ? `+${p.massDelta}` : p.massDelta})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={addCommonVarMod}
                className="inline-flex items-center gap-1 rounded bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <Plus className="h-3 w-3" />
                Add PTM
              </button>
              <button
                type="button"
                onClick={() =>
                  onVarModsChange([
                    { massDelta: 0.0, sites: 'K', enabled: true, maxOccurrences: 1 },
                    ...varMods,
                  ])
                }
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-50"
              >
                + Custom
              </button>
            </div>
          }
        >
          <div className="mb-3 grid grid-cols-2 gap-3">
            <FieldInput
              label="Max Variable Mods per Peptide"
              propKey="msfragger.max_variable_mods_per_peptide"
              type="number"
              value={params['msfragger.max_variable_mods_per_peptide'] ?? '3'}
              onChange={(v) => onParamChange('msfragger.max_variable_mods_per_peptide', v)}
            />
            <FieldInput
              label="Max Variable Mod Combinations"
              propKey="msfragger.max_variable_mods_combinations"
              type="number"
              value={params['msfragger.max_variable_mods_combinations'] ?? '5000'}
              onChange={(v) => onParamChange('msfragger.max_variable_mods_combinations', v)}
            />
          </div>

          <div className="max-h-72 overflow-y-auto rounded border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-2.5 py-1.5 w-16">Enabled</th>
                  <th className="px-2.5 py-1.5">Site (editable)</th>
                  <th className="px-2.5 py-1.5">Mass Delta (Da)</th>
                  <th className="px-2.5 py-1.5 w-24">Max Occur.</th>
                  <th className="px-2 py-1.5 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {varMods.map((mod, idx) => (
                  <tr
                    key={`${mod.sites}-${idx}`}
                    className={mod.enabled && mod.massDelta !== 0 ? 'bg-teal-50/50 font-medium' : ''}
                  >
                    <td className="px-2.5 py-1">
                      <input
                        type="checkbox"
                        checked={mod.enabled}
                        onChange={(e) => {
                          const copy = [...varMods];
                          copy[idx] = { ...mod, enabled: e.target.checked };
                          onVarModsChange(copy);
                        }}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                      />
                    </td>
                    <td className="px-2.5 py-1">
                      <input
                        type="text"
                        value={mod.sites}
                        onChange={(e) => {
                          const copy = [...varMods];
                          copy[idx] = { ...mod, sites: e.target.value };
                          onVarModsChange(copy);
                        }}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs"
                      />
                    </td>
                    <td className="px-2.5 py-1">
                      <input
                        type="number"
                        step="any"
                        value={mod.massDelta}
                        onChange={(e) => {
                          const copy = [...varMods];
                          copy[idx] = { ...mod, massDelta: parseFloat(e.target.value) || 0 };
                          onVarModsChange(copy);
                        }}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs"
                      />
                    </td>
                    <td className="px-2.5 py-1">
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={mod.maxOccurrences}
                        onChange={(e) => {
                          const copy = [...varMods];
                          copy[idx] = { ...mod, maxOccurrences: parseInt(e.target.value, 10) || 1 };
                          onVarModsChange(copy);
                        }}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-0.5 text-xs"
                      />
                    </td>
                    <td className="px-2 py-1 text-right">
                      <button
                        type="button"
                        onClick={() => onVarModsChange(varMods.filter((_, i) => i !== idx))}
                        className="rounded p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard
          title={`Fixed Modifications (${fixMods.filter((m) => m.enabled && m.massDelta !== 0).length} non-zero)`}
          subtitle="Automatically updated by presets (e.g. C +57.02146, TMT-16 K +304.20715, TMT-10 K +229.16293, HLA C 0.0)."
          disabled={!isEnabled}
          rightSlot={
            <button
              type="button"
              onClick={() => setShowAllFixedSites((v) => !v)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {showAllFixedSites ? 'Show Active Only' : `Show All ${fixMods.length} Residues`}
            </button>
          }
        >
          <div className="max-h-84 overflow-y-auto rounded border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-2.5 py-1.5 w-16">Enabled</th>
                  <th className="px-2.5 py-1.5">Residue / Terminus Site</th>
                  <th className="px-2.5 py-1.5">Mass Delta (Da)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleFixMods.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-3 py-6 text-center text-slate-500">
                      No non-zero fixed modifications enabled (e.g. unalkylated HLA peptidome). Click &ldquo;Show All Residues&rdquo; to edit.
                    </td>
                  </tr>
                ) : (
                  visibleFixMods.map(({ mod, idx }) => (
                    <tr
                      key={`${mod.sites}-${idx}`}
                      className={mod.enabled && mod.massDelta !== 0 ? 'bg-indigo-50/50 font-medium' : ''}
                    >
                      <td className="px-2.5 py-1.5">
                        <input
                          type="checkbox"
                          checked={mod.enabled}
                          onChange={(e) => {
                            const copy = [...fixMods];
                            copy[idx] = { ...mod, enabled: e.target.checked };
                            onFixModsChange(copy);
                          }}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-800">{mod.sites}</td>
                      <td className="px-2.5 py-1.5">
                        <input
                          type="number"
                          step="any"
                          value={mod.massDelta}
                          onChange={(e) => {
                            const copy = [...fixMods];
                            copy[idx] = { ...mod, massDelta: parseFloat(e.target.value) || 0 };
                            onFixModsChange(copy);
                          }}
                          className="w-40 rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs"
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>

      {/* Section 4: Open Search, Mass Offsets & Glyco/Labile */}
      <SectionCard
        title="Open Search, Mass Offsets & Glyco / Labile Parameters"
        subtitle="Configured automatically by Open, Mass-Offset-CommonPTMs, Labile_phospho, and Glyco workflows."
        disabled={!isEnabled}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="flex items-center pt-4">
            <BoolCheck
              strong
              label="Localize Delta Mass (LOS)"
              propKey="msfragger.localize_delta_mass"
              checked={params['msfragger.localize_delta_mass'] === 'true'}
              onChange={(c) => onParamChange('msfragger.localize_delta_mass', c ? 'true' : 'false')}
            />
          </div>
          <FieldSelect
            label="Report Mass Shift as Variable Mod"
            propKey="msfragger.mass_diff_to_variable_mod"
            value={params['msfragger.mass_diff_to_variable_mod'] ?? '0'}
            options={MASS_DIFF_TO_VAR_MOD_OPTS}
            onChange={(v) => onParamChange('msfragger.mass_diff_to_variable_mod', v)}
          />
          <FieldInput
            label="Delta Mass Exclude Ranges"
            propKey="msfragger.delta_mass_exclude_ranges"
            value={params['msfragger.delta_mass_exclude_ranges'] ?? '(-1.5,3.5)'}
            onChange={(v) => onParamChange('msfragger.delta_mass_exclude_ranges', v)}
          />
          <FieldInput
            label="Restrict Delta Mass To"
            propKey="msfragger.restrict_deltamass_to"
            value={params['msfragger.restrict_deltamass_to'] ?? 'all'}
            onChange={(v) => onParamChange('msfragger.restrict_deltamass_to', v)}
          />

          <div className="md:col-span-2">
            <FieldInput
              label="Mass Offsets (space or / separated)"
              propKey="msfragger.mass_offsets"
              value={params['msfragger.mass_offsets'] ?? '0'}
              onChange={(v) => onParamChange('msfragger.mass_offsets', v)}
              placeholder="0"
            />
          </div>
          <div className="flex items-center pt-4">
            <BoolCheck
              label="Use Detailed Mass Offsets"
              propKey="msfragger.use_detailed_offsets"
              checked={params['msfragger.use_detailed_offsets'] === 'true'}
              onChange={(c) => onParamChange('msfragger.use_detailed_offsets', c ? 'true' : 'false')}
            />
          </div>
          <FieldSelect
            label="Labile / Glyco Search Mode"
            propKey="msfragger.labile_search_mode"
            value={params['msfragger.labile_search_mode'] ?? 'off'}
            options={LABILE_OPTS}
            onChange={(v) => onParamChange('msfragger.labile_search_mode', v)}
          />

          {params['msfragger.use_detailed_offsets'] === 'true' && (
            <div className="md:col-span-4">
              <FieldInput
                label="Detailed Mass Offsets Definition"
                propKey="msfragger.mass_offsets_detailed"
                value={params['msfragger.mass_offsets_detailed'] ?? ''}
                onChange={(v) => onParamChange('msfragger.mass_offsets_detailed', v)}
              />
            </div>
          )}

          <FieldInput
            label="Diagnostic Fragment Ions"
            propKey="msfragger.diagnostic_fragments"
            value={params['msfragger.diagnostic_fragments'] ?? ''}
            onChange={(v) => onParamChange('msfragger.diagnostic_fragments', v)}
          />
          <FieldInput
            label="Y-Type Ion Masses (Glyco)"
            propKey="msfragger.Y_type_masses"
            value={params['msfragger.Y_type_masses'] ?? ''}
            onChange={(v) => onParamChange('msfragger.Y_type_masses', v)}
          />
          <FieldInput
            label="Remainder Fragment Masses"
            propKey="msfragger.remainder_fragment_masses"
            value={params['msfragger.remainder_fragment_masses'] ?? ''}
            onChange={(v) => onParamChange('msfragger.remainder_fragment_masses', v)}
          />
          <FieldInput
            label="Diagnostic Intensity Filter"
            propKey="msfragger.diagnostic_intensity_filter"
            type="number"
            step="any"
            value={params['msfragger.diagnostic_intensity_filter'] ?? '0'}
            onChange={(v) => onParamChange('msfragger.diagnostic_intensity_filter', v)}
          />
        </div>
      </SectionCard>

      {/* Section 5: Spectral Processing & Advanced Output */}
      <SectionCard title="Spectral Processing, Reporter Clearing & Output Format" disabled={!isEnabled}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <FieldInput
            label="Minimum Peaks"
            propKey="msfragger.minimum_peaks"
            type="number"
            value={params['msfragger.minimum_peaks'] ?? '15'}
            onChange={(v) => onParamChange('msfragger.minimum_peaks', v)}
          />
          <FieldInput
            label="Use Top N Peaks"
            propKey="msfragger.use_topN_peaks"
            type="number"
            value={params['msfragger.use_topN_peaks'] ?? '150'}
            onChange={(v) => onParamChange('msfragger.use_topN_peaks', v)}
          />
          <FieldInput
            label="Minimum Peak Ratio"
            propKey="msfragger.minimum_ratio"
            type="number"
            step="0.005"
            value={params['msfragger.minimum_ratio'] ?? '0.01'}
            onChange={(v) => onParamChange('msfragger.minimum_ratio', v)}
          />
          <FieldSelect
            label="Intensity Transform"
            propKey="msfragger.intensity_transform"
            value={params['msfragger.intensity_transform'] ?? '0'}
            options={INTENSITY_TRANSFORM_OPTS}
            onChange={(v) => onParamChange('msfragger.intensity_transform', v)}
          />

          <FieldInput
            label="Clear m/z Low (TMT/iTRAQ)"
            propKey="misc.fragger.clear-mz-lo"
            type="number"
            step="any"
            value={params['msfragger.misc.fragger.clear-mz-lo'] ?? '0'}
            onChange={(v) => onParamChange('msfragger.misc.fragger.clear-mz-lo', v)}
          />
          <FieldInput
            label="Clear m/z High (TMT/iTRAQ)"
            propKey="misc.fragger.clear-mz-hi"
            type="number"
            step="any"
            value={params['msfragger.misc.fragger.clear-mz-hi'] ?? '0'}
            onChange={(v) => onParamChange('msfragger.misc.fragger.clear-mz-hi', v)}
          />
          <FieldInput
            label="Precursor Charge Min"
            propKey="misc.fragger.precursor-charge-lo"
            type="number"
            value={params['msfragger.misc.fragger.precursor-charge-lo'] ?? '1'}
            onChange={(v) => onParamChange('msfragger.misc.fragger.precursor-charge-lo', v)}
          />
          <FieldInput
            label="Precursor Charge Max"
            propKey="misc.fragger.precursor-charge-hi"
            type="number"
            value={params['msfragger.misc.fragger.precursor-charge-hi'] ?? '4'}
            onChange={(v) => onParamChange('msfragger.misc.fragger.precursor-charge-hi', v)}
          />

          <FieldInput
            label="Fragment Ion Series"
            propKey="msfragger.fragment_ion_series"
            value={params['msfragger.fragment_ion_series'] ?? 'b,y'}
            onChange={(v) => onParamChange('msfragger.fragment_ion_series', v)}
          />
          <FieldInput
            label="Min Matched Fragments"
            propKey="msfragger.min_matched_fragments"
            type="number"
            value={params['msfragger.min_matched_fragments'] ?? '4'}
            onChange={(v) => onParamChange('msfragger.min_matched_fragments', v)}
          />
          <FieldSelect
            label="Remove Precursor Peak"
            propKey="msfragger.remove_precursor_peak"
            value={params['msfragger.remove_precursor_peak'] ?? '1'}
            options={REMOVE_PRECURSOR_OPTS}
            onChange={(v) => onParamChange('msfragger.remove_precursor_peak', v)}
          />
          <FieldSelect
            label="Output Format"
            propKey="msfragger.output_format"
            value={params['msfragger.output_format'] ?? 'pepXML_pin'}
            options={OUTPUT_FORMAT_OPTS}
            onChange={(v) => onParamChange('msfragger.output_format', v)}
          />
        </div>
      </SectionCard>

      <RawNamespaceParamsAccordion
        tabId="msfragger"
        title="All 85 MSFragger .workflow Parameters"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};
