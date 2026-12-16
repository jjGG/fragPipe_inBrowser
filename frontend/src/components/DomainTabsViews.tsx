import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CloudDownload,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileUp,
  HardDrive,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { api } from '../api';
import type {
  FastaInspectStats,
  FgczFastaDatabase,
  ManifestRow,
  ParameterSchema,
  PreparedFastaInfo,
  QuantLabelDef,
  RuntimeConfig,
  TmtExperimentAnnotation,
  UniprotOrganismPreset,
} from '../types';
import {
  BoolCheck,
  FieldInput,
  FieldSelect,
  RawNamespaceParamsAccordion,
  SectionCard,
} from './ParamControls';

/* ---------------- TAB 1: CONFIG (FragPipe v25.0 6 Engine Tiles + Docker & B-Fabric) ---------------- */
export const ConfigTabView: React.FC<{ runtime: RuntimeConfig | null }> = ({ runtime }) => {
  if (!runtime) {
    return <div className="p-6 text-xs text-slate-500">Loading runtime configuration...</div>;
  }
  return (
    <div className="space-y-4">
      {runtime.engine_tiles && runtime.engine_tiles.length > 0 && (
        <SectionCard
          title={`FragPipe v${runtime.fragpipe_target_version} Core Engines (Bundled)`}
          subtitle="Matches FragPipe v25.0's redesigned Config tab: 6 bundled engines (3 per row) requiring zero Python or Mono on Linux."
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {runtime.engine_tiles.map((tile) => (
              <div
                key={tile.key}
                className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{tile.name}</span>
                      <span className="rounded bg-teal-50 px-2 py-0.5 font-mono text-xs font-bold text-teal-800 ring-1 ring-teal-200">
                        v{tile.version}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" />
                      Ready
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">{tile.kind}</div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{tile.description}</p>
                </div>
                <div className="mt-2.5 pt-2 border-t border-slate-100">
                  <a
                    href={tile.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                  >
                    Documentation
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <SectionCard
        title={`Container Runtime & FGCZ B-Fabric Bindings (FragPipe v${runtime.fragpipe_target_version})`}
        subtitle="Linux worker container requires only OpenJDK 17+ and glibc >= 2.28 (Ubuntu 24.04) — Python and Mono are no longer needed in v25.0."
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <Cpu className="h-4 w-4 text-teal-600" />
              Headless Worker Container
            </div>
            <div className="mt-1.5 font-mono text-xs text-slate-900">{runtime.docker_image}</div>
            <div className="mt-1 text-[11px] text-slate-500">
              Host Docker CLI:{' '}
              {runtime.docker_cli_found
                ? `Available (${runtime.docker_bin_path})`
                : 'Simulation mode active'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <HardDrive className="h-4 w-4 text-indigo-600" />
              Container Mount Points
            </div>
            <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-slate-700">
              <div>LC-MS Data: {runtime.data_mount}</div>
              <div>FASTA Store: {runtime.databases_mount}</div>
              <div>Optional DIA-NN: {runtime.external_tools_mount || '/opt/diann'}</div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              B-Fabric LIMS Bridge
            </div>
            <div className="mt-1.5 text-xs font-medium text-slate-900">
              Mode: <span className="uppercase text-indigo-700">{runtime.bfabric_mode}</span>
            </div>
            <div className="mt-1 truncate font-mono text-[11px] text-slate-500">
              {runtime.bfabric_url}
            </div>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Tool Module</th>
                <th className="px-3 py-2">v25.0 Version</th>
                <th className="px-3 py-2">Runtime Type</th>
                <th className="px-3 py-2">Provisioning in FGCZ Docker Worker</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runtime.bundled_tools.map((t) => (
                <tr key={t.name} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-semibold text-slate-800">{t.name}</td>
                  <td className="px-3 py-2 font-mono text-slate-700">{t.version}</td>
                  <td className="px-3 py-2 text-slate-600">{t.kind}</td>
                  <td className="px-3 py-2 text-slate-500">{t.license}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" />
                      Configured
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
};

/* ---------------- TAB 3: DIA PSEUDO MS2 (DIA-Umpire 2.4.0 & Automatic Rust diaTracer 3.1.5) ---------------- */
export const DiaPseudoMs2TabView: React.FC<{
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  schemaParams: ParameterSchema[];
}> = ({ params, basePresetParams, onParamChange, schemaParams }) => {
  const runUmpire = params['diaumpire.run-diaumpire'] === 'true';

  return (
    <div className="space-y-4">
      <SectionCard
        title="DIA-Umpire SE 2.4.0 — Signal Extraction (Regular MS DIA -> Pseudo-MS2)"
        rightSlot={
          <BoolCheck
            strong
            label="Run DIA-Umpire SE"
            propKey="diaumpire.run-diaumpire"
            checked={runUmpire}
            onChange={(c) => onParamChange('diaumpire.run-diaumpire', c ? 'true' : 'false')}
          />
        }
        disabled={!runUmpire}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          <FieldInput
            label="MS1 PPM Tolerance"
            propKey="diaumpire.SE.MS1PPM"
            type="number"
            value={params['diaumpire.SE.MS1PPM'] ?? '10'}
            onChange={(v) => onParamChange('diaumpire.SE.MS1PPM', v)}
          />
          <FieldInput
            label="MS2 PPM Tolerance"
            propKey="diaumpire.SE.MS2PPM"
            type="number"
            value={params['diaumpire.SE.MS2PPM'] ?? '20'}
            onChange={(v) => onParamChange('diaumpire.SE.MS2PPM', v)}
          />
          <FieldInput
            label="MS1 S/N Threshold"
            propKey="diaumpire.SE.SN"
            type="number"
            step="0.1"
            value={params['diaumpire.SE.SN'] ?? '1.1'}
            onChange={(v) => onParamChange('diaumpire.SE.SN', v)}
          />
          <FieldInput
            label="MS2 S/N Threshold"
            propKey="diaumpire.SE.MS2SN"
            type="number"
            step="0.1"
            value={params['diaumpire.SE.MS2SN'] ?? '1.1'}
            onChange={(v) => onParamChange('diaumpire.SE.MS2SN', v)}
          />
          <div className="flex items-center pt-5">
            <BoolCheck
              label="Mass Defect Filter (turn OFF for Phospho)"
              propKey="diaumpire.SE.MassDefectFilter"
              checked={params['diaumpire.SE.MassDefectFilter'] === 'true'}
              onChange={(c) => onParamChange('diaumpire.SE.MassDefectFilter', c ? 'true' : 'false')}
            />
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="diaTracer 3.1.5 (Native Rust — 5x Faster Bruker .d diaPASEF Pseudo-MS2 Extraction)"
        subtitle="In FragPipe v25.0, diaTracer runs automatically whenever Bruker .d input files are typed DIA, GPF-DIA, or DIA-Lib (and reuses previously extracted mzMLs)."
        badge={
          <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-teal-900">
            Auto-triggered on .d DIA runs
          </span>
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
          <FieldInput
            label="Delta Apex IM"
            propKey="diatracer.delta-apex-im"
            type="number"
            step="0.01"
            value={params['diatracer.delta-apex-im'] ?? '0.01'}
            onChange={(v) => onParamChange('diatracer.delta-apex-im', v)}
          />
          <FieldInput
            label="Delta Apex RT"
            propKey="diatracer.delta-apex-rt"
            type="number"
            value={params['diatracer.delta-apex-rt'] ?? '3'}
            onChange={(v) => onParamChange('diatracer.delta-apex-rt', v)}
          />
          <FieldInput
            label="RF Max"
            propKey="diatracer.rf-max"
            type="number"
            value={params['diatracer.rf-max'] ?? '500'}
            onChange={(v) => onParamChange('diatracer.rf-max', v)}
          />
          <FieldInput
            label="Correlation Threshold"
            propKey="diatracer.corr-threshold"
            type="number"
            step="0.05"
            value={params['diatracer.corr-threshold'] ?? '0.3'}
            onChange={(v) => onParamChange('diatracer.corr-threshold', v)}
          />
          <FieldInput
            label="Mass Defect Offset"
            propKey="diatracer.mass-defect-offset"
            type="number"
            step="0.05"
            value={params['diatracer.mass-defect-offset'] ?? '0.1'}
            onChange={(v) => onParamChange('diatracer.mass-defect-offset', v)}
          />
          <div className="flex items-center pt-5">
            <BoolCheck
              label="Mass Defect Filter"
              propKey="diatracer.mass-defect-filter"
              checked={params['diatracer.mass-defect-filter'] !== 'false'}
              onChange={(c) => onParamChange('diatracer.mass-defect-filter', c ? 'true' : 'false')}
            />
          </div>
        </div>
      </SectionCard>

      <RawNamespaceParamsAccordion
        tabId="dia-pseudo-ms2"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};

/* ---------------- TAB 4: DATABASE ---------------- */
export const DatabaseTabView: React.FC<{
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  fastaCatalog: FgczFastaDatabase[];
  uniprotPresets: UniprotOrganismPreset[];
  preparedFastas: PreparedFastaInfo[];
  onPreparedFastaCreated: (info: PreparedFastaInfo) => void;
  schemaParams: ParameterSchema[];
}> = ({
  params,
  basePresetParams,
  onParamChange,
  fastaCatalog,
  uniprotPresets,
  preparedFastas,
  onPreparedFastaCreated,
  schemaParams,
}) => {
  const currentDb = params['database.db-path'] ?? '';
  const currentDecoyTag = params['database.decoy-tag'] ?? 'rev_';
  const hasBadChars = currentDb !== '' && /[^A-Za-z0-9_:\\/.+-]/.test(currentDb);

  // Local FASTA upload / server path builder state
  const [localMode, setLocalMode] = useState<'upload' | 'server'>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [serverSourcePath, setServerSourcePath] = useState<string>('');
  const [localAddDecoys, setLocalAddDecoys] = useState<boolean>(true);
  const [localAddContam, setLocalAddContam] = useState<boolean>(true);
  const [localContamSet, setLocalContamSet] = useState<string>('crap118');
  const [localAddIrt, setLocalAddIrt] = useState<boolean>(false);
  const [localDecoyPrefix, setLocalDecoyPrefix] = useState<string>('rev_');
  const [localBusy, setLocalBusy] = useState<boolean>(false);

  // UniProt download & prepare state (mirrors FragPipe DbUniprotIdPanel)
  const [uniprotId, setUniprotId] = useState<string>('UP000005640');
  const [reviewedOnly, setReviewedOnly] = useState<boolean>(true);
  const [includeIsoforms, setIncludeIsoforms] = useState<boolean>(false);
  const [uniprotAddDecoys, setUniprotAddDecoys] = useState<boolean>(true);
  const [uniprotAddContam, setUniprotAddContam] = useState<boolean>(true);
  const [uniprotContamSet, setUniprotContamSet] = useState<string>('crap118');
  const [uniprotAddIrt, setUniprotAddIrt] = useState<boolean>(false);
  const [uniprotDecoyPrefix, setUniprotDecoyPrefix] = useState<string>('rev_');
  const [uniprotBusy, setUniprotBusy] = useState<boolean>(false);

  // Status feedback & live inspection
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [inspectedStats, setInspectedStats] = useState<FastaInspectStats | null>(null);
  const [inspectBusy, setInspectBusy] = useState<boolean>(false);

  const activePrepared = preparedFastas.find((f) => f.path === currentDb) ?? null;

  const formatApiError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    const jsonStart = raw.indexOf('{');
    if (jsonStart !== -1) {
      try {
        const parsed = JSON.parse(raw.slice(jsonStart)) as { detail?: string };
        if (parsed.detail) return parsed.detail;
      } catch {
        // fallback to raw
      }
    }
    return raw;
  };

  const applyPreparedFasta = (info: PreparedFastaInfo) => {
    onPreparedFastaCreated(info);
    onParamChange('database.db-path', info.path);
    onParamChange('database.decoy-tag', info.decoy_prefix);
    setInspectedStats(null);
    setStatusMessage({
      kind: 'success',
      text: `Prepared "${info.filename}" — ${info.target_sequences.toLocaleString()} targets + ${info.contaminant_sequences.toLocaleString()} contaminants + ${info.decoy_sequences.toLocaleString()} ${info.decoy_prefix} decoys (${info.total_sequences.toLocaleString()} total sequences, ${info.decoy_pct}% decoys).`,
    });
  };

  const handlePrepareLocal = async () => {
    setStatusMessage(null);
    setLocalBusy(true);
    try {
      let info: PreparedFastaInfo;
      if (localMode === 'upload') {
        if (!selectedFile) {
          throw new Error('Please choose a local .fasta / .fas / .fa / .gz file first.');
        }
        info = await api.uploadLocalFasta({
          file: selectedFile,
          addDecoys: localAddDecoys,
          addContaminants: localAddContam,
          contaminantSet: localContamSet,
          addIrt: localAddIrt,
          decoyPrefix: localDecoyPrefix,
        });
      } else {
        if (!serverSourcePath.trim()) {
          throw new Error('Please enter an existing server FASTA path to process.');
        }
        info = await api.prepareServerFasta({
          sourcePath: serverSourcePath.trim(),
          addDecoys: localAddDecoys,
          addContaminants: localAddContam,
          contaminantSet: localContamSet,
          addIrt: localAddIrt,
          decoyPrefix: localDecoyPrefix,
        });
      }
      applyPreparedFasta(info);
    } catch (err) {
      setStatusMessage({ kind: 'error', text: formatApiError(err) });
    } finally {
      setLocalBusy(false);
    }
  };

  const handleDownloadUniprot = async () => {
    if (!uniprotId.trim()) {
      setStatusMessage({
        kind: 'error',
        text: 'Please specify a UniProt Proteome ID (e.g. UP000005640), Taxonomy ID (e.g. 9606), or Accession(s) (e.g. P02768).',
      });
      return;
    }
    setStatusMessage(null);
    setUniprotBusy(true);
    try {
      const info = await api.downloadUniprotFasta({
        uniprotId: uniprotId.trim(),
        reviewedOnly,
        includeIsoforms,
        addDecoys: uniprotAddDecoys,
        addContaminants: uniprotAddContam,
        contaminantSet: uniprotContamSet,
        addIrt: uniprotAddIrt,
        decoyPrefix: uniprotDecoyPrefix,
      });
      applyPreparedFasta(info);
    } catch (err) {
      setStatusMessage({ kind: 'error', text: formatApiError(err) });
    } finally {
      setUniprotBusy(false);
    }
  };

  const handleInspectActivePath = async () => {
    if (!currentDb.trim()) return;
    setInspectBusy(true);
    setStatusMessage(null);
    try {
      const stats = await api.inspectFasta(currentDb.trim(), currentDecoyTag);
      setInspectedStats(stats);
      if (stats.detected_decoy_prefix && stats.detected_decoy_prefix !== currentDecoyTag) {
        onParamChange('database.decoy-tag', stats.detected_decoy_prefix);
      }
    } catch (err) {
      setStatusMessage({ kind: 'error', text: formatApiError(err) });
    } finally {
      setInspectBusy(false);
    }
  };

  const displayStats = activePrepared
    ? {
        total: activePrepared.total_sequences,
        targets: activePrepared.target_sequences,
        contams: activePrepared.contaminant_sequences,
        decoys: activePrepared.decoy_sequences,
        decoyPct: activePrepared.decoy_pct,
        prefix: activePrepared.decoy_prefix,
        downloadUrl: `/api/fasta/files/${encodeURIComponent(activePrepared.filename)}`,
      }
    : inspectedStats
    ? {
        total: inspectedStats.total_sequences,
        targets: inspectedStats.target_sequences,
        contams: inspectedStats.contaminant_sequences,
        decoys: inspectedStats.decoy_sequences,
        decoyPct: inspectedStats.decoy_pct,
        prefix: inspectedStats.detected_decoy_prefix,
        downloadUrl: null,
      }
    : null;

  return (
    <div className="space-y-4">
      {statusMessage && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs shadow-xs ${
            statusMessage.kind === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2">
            {statusMessage.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span className="font-medium">{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="shrink-0 font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active Database Path & Live Target/Contaminant/Decoy Inspector */}
      <SectionCard
        title="Active Workflow FASTA Database"
        subtitle="Path passed directly to MSFragger, Philosopher, ProteinProphet, IonQuant, and DIA-NN inside the headless Docker container."
        rightSlot={
          <button
            type="button"
            onClick={handleInspectActivePath}
            disabled={!currentDb.trim() || inspectBusy}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {inspectBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5 text-teal-600" />
            )}
            Inspect FASTA Counts
          </button>
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-3">
            <FieldInput
              label="FASTA File Path (database.db-path)"
              propKey="database.db-path"
              value={currentDb}
              onChange={(v) => {
                onParamChange('database.db-path', v);
                setInspectedStats(null);
              }}
              placeholder="/databases/fgcz_9606_HUMAN_swissprot_2026_withDecoys.fasta"
            />
            {hasBadChars && (
              <p className="mt-1 text-xs text-amber-700">
                Warning: FASTA path contains spaces or special characters disallowed by FragPipe&apos;s TabDatabase check.
              </p>
            )}
          </div>
          <FieldInput
            label="Decoy Protein Prefix"
            propKey="database.decoy-tag"
            value={currentDecoyTag}
            onChange={(v) => onParamChange('database.decoy-tag', v)}
            placeholder="rev_"
          />
        </div>

        {displayStats && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/60 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-teal-950">Sequence Breakdown:</span>
              <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-800 ring-1 ring-slate-200">
                Targets: <strong>{displayStats.targets.toLocaleString()}</strong>
              </span>
              <span className="rounded bg-white px-2 py-0.5 font-medium text-amber-900 ring-1 ring-amber-200">
                Contaminants (<code>contam_</code>):{' '}
                <strong>{displayStats.contams.toLocaleString()}</strong>
              </span>
              <span className="rounded bg-white px-2 py-0.5 font-medium text-indigo-900 ring-1 ring-indigo-200">
                Decoys (<code>{displayStats.prefix}</code>):{' '}
                <strong>
                  {displayStats.decoys.toLocaleString()} ({displayStats.decoyPct}%)
                </strong>
              </span>
              <span className="text-slate-600">
                Total: <strong>{displayStats.total.toLocaleString()}</strong> entries
              </span>
            </div>
            {displayStats.downloadUrl && (
              <a
                href={displayStats.downloadUrl}
                download
                className="inline-flex items-center gap-1 rounded-md bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <Download className="h-3.5 w-3.5" />
                Download .fas
              </a>
            )}
          </div>
        )}
      </SectionCard>

      {/* Two-Column Database Builder: Local FASTA Upload vs UniProt Identifier Download */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Option 1: Select Local FASTA + Add Decoys & Contaminants */}
        <SectionCard
          title="1. Local FASTA File (+ Add Decoys & Contaminants)"
          subtitle="Select a local FASTA (.fasta, .fas, .fa, .gz) or existing server file and append Philosopher contaminants (contam_) + reversed decoys (rev_)."
        >
          <div className="space-y-3">
            <div className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLocalMode('upload')}
                className={`rounded px-2.5 py-1 font-semibold transition ${
                  localMode === 'upload'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Browse Local Computer
              </button>
              <button
                type="button"
                onClick={() => setLocalMode('server')}
                className={`rounded px-2.5 py-1 font-semibold transition ${
                  localMode === 'server'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Server / Storage Path
              </button>
            </div>

            {localMode === 'upload' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Select Local Protein FASTA (<code>.fasta</code>, <code>.fas</code>, <code>.fa</code>,{' '}
                  <code>.gz</code>)
                </label>
                <input
                  type="file"
                  accept=".fasta,.fas,.fa,.gz"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="block w-full rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 file:mr-3 file:rounded file:border-0 file:bg-teal-600 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-white hover:file:bg-teal-700"
                />
                {selectedFile && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Selected: <strong>{selectedFile.name}</strong> (
                    {(selectedFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>
            ) : (
              <FieldInput
                label="Existing Unmodified FASTA Path on Server"
                value={serverSourcePath}
                onChange={setServerSourcePath}
                placeholder="/storage/custom_sequences/my_targets.fasta"
              />
            )}

            <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/80 p-3 sm:grid-cols-2">
              <BoolCheck
                strong
                label="Add decoys (reversed sequences)"
                checked={localAddDecoys}
                onChange={setLocalAddDecoys}
              />
              <BoolCheck
                strong
                label="Add common contaminants (contam_)"
                checked={localAddContam}
                onChange={setLocalAddContam}
              />
              <BoolCheck
                label="Add Biognosys iRT fusion peptide"
                checked={localAddIrt}
                onChange={setLocalAddIrt}
              />
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-700">Decoy tag:</span>
                <input
                  type="text"
                  value={localDecoyPrefix}
                  onChange={(e) => setLocalDecoyPrefix(e.target.value)}
                  className="w-20 rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs"
                />
              </div>
            </div>

            {localAddContam && (
              <FieldSelect
                label="Contaminant Panel (Philosopher / FragPipe Bundled)"
                value={localContamSet}
                onChange={setLocalContamSet}
                options={[
                  {
                    label: 'Philosopher Default cRAP (118 contaminant proteins)',
                    value: 'crap118',
                  },
                  {
                    label: 'Universal Contaminants (381 contaminant proteins)',
                    value: 'universal381',
                  },
                ]}
              />
            )}

            <button
              type="button"
              onClick={handlePrepareLocal}
              disabled={localBusy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700 disabled:opacity-50"
            >
              {localBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileUp className="h-4 w-4" />
              )}
              {localBusy
                ? 'Building Target + Contaminant + Decoy FASTA...'
                : 'Build Local FASTA with Decoys & Contaminants'}
            </button>
          </div>
        </SectionCard>

        {/* Option 2: Specify UniProt Identifier -> Download + Add Decoys & Contaminants */}
        <SectionCard
          title="2. Download from UniProt (+ Add Decoys & Contaminants)"
          subtitle="Replicates FragPipe's Download Database dialog: enter a UniProt Proteome ID (UP...), Taxonomy ID (9606), or Accession(s) (P02768,P04406)."
        >
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldSelect
                label="Quick Organism Proteome Preset"
                value={uniprotPresets.some((p) => p.id === uniprotId.trim().toUpperCase()) ? uniprotId.trim().toUpperCase() : ''}
                onChange={(val) => {
                  if (val) setUniprotId(val);
                }}
                options={[
                  { label: '— Custom UniProt ID / TaxID / Accession —', value: '' },
                  ...uniprotPresets.map((p) => ({ label: p.label, value: p.id })),
                ]}
              />
              <FieldInput
                label="UniProt Identifier (Proteome, Taxon ID, or Accession)"
                value={uniprotId}
                onChange={setUniprotId}
                placeholder="UP000005640 or 9606 or P02768,P04406"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/80 p-3 sm:grid-cols-2">
              <BoolCheck
                strong
                label="Reviewed (Swiss-Prot) sequences only"
                checked={reviewedOnly}
                onChange={setReviewedOnly}
              />
              <BoolCheck
                label="Include protein isoforms"
                checked={includeIsoforms}
                onChange={setIncludeIsoforms}
              />
              <BoolCheck
                strong
                label="Add decoys (reversed sequences)"
                checked={uniprotAddDecoys}
                onChange={setUniprotAddDecoys}
              />
              <BoolCheck
                strong
                label="Add common contaminants (contam_)"
                checked={uniprotAddContam}
                onChange={setUniprotAddContam}
              />
              <BoolCheck
                label="Add Biognosys iRT fusion peptide"
                checked={uniprotAddIrt}
                onChange={setUniprotAddIrt}
              />
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-700">Decoy tag:</span>
                <input
                  type="text"
                  value={uniprotDecoyPrefix}
                  onChange={(e) => setUniprotDecoyPrefix(e.target.value)}
                  className="w-20 rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs"
                />
              </div>
            </div>

            {uniprotAddContam && (
              <FieldSelect
                label="Contaminant Panel (Philosopher / FragPipe Bundled)"
                value={uniprotContamSet}
                onChange={setUniprotContamSet}
                options={[
                  {
                    label: 'Philosopher Default cRAP (118 contaminant proteins)',
                    value: 'crap118',
                  },
                  {
                    label: 'Universal Contaminants (381 contaminant proteins)',
                    value: 'universal381',
                  },
                ]}
              />
            )}

            <button
              type="button"
              onClick={handleDownloadUniprot}
              disabled={uniprotBusy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-indigo-700 disabled:opacity-50"
            >
              {uniprotBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CloudDownload className="h-4 w-4" />
              )}
              {uniprotBusy
                ? 'Downloading from UniProt & Adding Decoys/Contaminants...'
                : 'Download from UniProt & Add Decoys/Contaminants'}
            </button>
          </div>
        </SectionCard>
      </div>

      {/* Prepared Workspace FASTA Files (Local Uploads & UniProt Downloads) */}
      {preparedFastas.length > 0 && (
        <SectionCard
          title={`Prepared Workspace FASTA Databases (${preparedFastas.length})`}
          subtitle="Databases built from local uploads or UniProt downloads in databases_workspace/ — automatically mounted into headless Docker jobs."
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {preparedFastas.map((item) => {
              const active = currentDb === item.path;
              return (
                <div
                  key={item.path}
                  className={`flex flex-col justify-between rounded-lg border p-3 text-xs transition ${
                    active
                      ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600'
                      : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-xs font-bold text-slate-900">
                        {item.filename}
                      </span>
                      <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                        {(item.size_bytes / 1024).toFixed(1)} KB
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
                      <span>
                        Targets: <strong>{item.target_sequences.toLocaleString()}</strong>
                      </span>
                      <span>•</span>
                      <span>
                        Contam: <strong>{item.contaminant_sequences.toLocaleString()}</strong>
                      </span>
                      <span>•</span>
                      <span>
                        Decoys (<code>{item.decoy_prefix}</code>):{' '}
                        <strong>
                          {item.decoy_sequences.toLocaleString()} ({item.decoy_pct}%)
                        </strong>
                      </span>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-200/80 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onParamChange('database.db-path', item.path);
                        onParamChange('database.decoy-tag', item.decoy_prefix);
                        setInspectedStats(null);
                      }}
                      className={`rounded px-2.5 py-1 text-xs font-semibold ${
                        active
                          ? 'bg-teal-600 text-white'
                          : 'bg-white text-slate-800 ring-1 ring-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {active ? 'Selected in Workflow' : 'Use This Database'}
                    </button>
                    <a
                      href={`/api/fasta/files/${encodeURIComponent(item.filename)}`}
                      download
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      <Download className="h-3 w-3" />
                      Download .fas
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      )}

      {/* Centrally Curated FGCZ Reference Proteomes */}
      <SectionCard
        title="FGCZ Pre-Staged Reference Proteomes (B-Fabric Storage)"
        subtitle="Pre-built facility reference databases mounted under /databases inside the FGCZ worker container."
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {fastaCatalog.map((db) => {
            const active = currentDb === db.path;
            return (
              <button
                key={db.id}
                type="button"
                onClick={() => {
                  onParamChange('database.db-path', db.path);
                  onParamChange('database.decoy-tag', db.decoy_prefix);
                  setInspectedStats(null);
                }}
                className={`flex flex-col items-start rounded-lg border p-3 text-left transition ${
                  active
                    ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600'
                    : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">{db.organism}</span>
                  <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">
                    {db.uniprot_proteome}
                  </span>
                </div>
                <span className="mt-1 text-[11px] text-slate-600">
                  {db.entries_count.toLocaleString()} sequences • Decoy: <code>{db.decoy_prefix}</code>
                </span>
                <code className="mt-1.5 w-full truncate text-[10px] text-slate-500">{db.path}</code>
              </button>
            );
          })}
        </div>
      </SectionCard>

      {/* FragMeta 1.1.4 — Native Rust Two-Pass Metaproteomics Database Reduction */}
      <SectionCard
        title="FragMeta 1.1.4 — Two-Pass Taxonomic Database Filtering for Metaproteomics (Rust)"
        subtitle="Replaces legacy Python Metaproteomics module in FragPipe v25.0 with zero Python dependency."
        disabled={params['fragmeta.run-fragmeta'] !== 'true'}
        rightSlot={
          <BoolCheck
            strong
            label="Run FragMeta"
            propKey="fragmeta.run-fragmeta"
            checked={params['fragmeta.run-fragmeta'] === 'true'}
            onChange={(c) => onParamChange('fragmeta.run-fragmeta', c ? 'true' : 'false')}
          />
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          <FieldSelect
            label="Database Type"
            propKey="fragmeta.db-type"
            value={params['fragmeta.db-type'] ?? 'UniProt'}
            options={[
              { label: 'UniProt', value: 'UniProt' },
              { label: 'NCBI', value: 'NCBI' },
              { label: 'UHGP', value: 'UHGP' },
              { label: 'Custom', value: 'Custom' },
            ]}
            onChange={(v) => onParamChange('fragmeta.db-type', v)}
          />
          <FieldInput
            label="Host Organism Name"
            propKey="fragmeta.host-name"
            value={params['fragmeta.host-name'] ?? 'Homo sapiens'}
            onChange={(v) => onParamChange('fragmeta.host-name', v)}
            placeholder="Homo sapiens"
          />
          <FieldInput
            label="Iterations"
            propKey="fragmeta.iterations"
            type="number"
            value={params['fragmeta.iterations'] ?? '3'}
            onChange={(v) => onParamChange('fragmeta.iterations', v)}
          />
          <FieldInput
            label="Min Dominance Ratio"
            propKey="fragmeta.min-dominance-ratio"
            type="number"
            step="0.01"
            value={params['fragmeta.min-dominance-ratio'] ?? '0.10'}
            onChange={(v) => onParamChange('fragmeta.min-dominance-ratio', v)}
          />
          <FieldInput
            label="Min Unique Peptide Count"
            propKey="fragmeta.min-uniq-pept-cnt"
            type="number"
            value={params['fragmeta.min-uniq-pept-cnt'] ?? '3'}
            onChange={(v) => onParamChange('fragmeta.min-uniq-pept-cnt', v)}
          />
        </div>
      </SectionCard>

      <RawNamespaceParamsAccordion
        tabId="database"
        title="Database & FragMeta .workflow Parameters"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};

/* ---------------- TAB 6: VALIDATION (FragPipe v25.0: MSBooster + FragCast, Percolator/PeptideProphet, PTMProphet-rs, Philosopher 5.2) ---------------- */
export const ValidationTabView: React.FC<{
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  onBatchParamsChange: (u: Record<string, string>) => void;
  schemaParams: ParameterSchema[];
}> = ({ params, basePresetParams, onParamChange, onBatchParamsChange, schemaParams }) => {
  const runValTab = params['run-validation-tab'] !== 'false';
  const usePercolator = params['percolator.run-percolator'] === 'true';
  const runMsBooster = params['msbooster.run-msbooster'] === 'true';
  const runPtmProphetRs = params['ptmprophet-rs.run-ptmprophet-rs'] === 'true';
  const runProtProphet = params['protein-prophet.run-protein-prophet'] !== 'false';
  const runPhiReport = params['phi-report.run-report'] !== 'false';
  const boosterModel = params['msbooster.model'] ?? 'FragCast';

  const rtModelOpts =
    schemaParams.find((p) => p.key === 'msbooster.rt-model')?.options ?? [
      { label: 'FragCast', value: 'FragCast' },
      { label: 'Prosit 2019 iRT', value: 'Prosit_2019_irt' },
      { label: 'Chronologer RT', value: 'Chronologer_RT' },
      { label: 'AlphaPept RT Generic', value: 'AlphaPept_rt_generic' },
    ];
  const spModelOpts =
    schemaParams.find((p) => p.key === 'msbooster.spectra-model')?.options ?? [
      { label: 'FragCast', value: 'FragCast' },
      { label: 'Prosit 2020 Intensity HCD', value: 'Prosit_2020_intensity_HCD' },
      { label: 'Altimeter 2024', value: 'Altimeter_2024' },
      { label: 'AlphaPept MS2 Generic', value: 'AlphaPept_ms2_generic' },
    ];
  const imModelOpts =
    schemaParams.find((p) => p.key === 'msbooster.im-model')?.options ?? [
      { label: 'FragCast', value: 'FragCast' },
      { label: 'IM2Deep', value: 'IM2Deep' },
      { label: 'AlphaPept CCS Generic', value: 'AlphaPept_ccs_generic' },
    ];

  const stepBadges = [
    { label: '1. MSBooster 1.18', active: runValTab && runMsBooster },
    {
      label: usePercolator ? '2. Percolator 3.7' : '2. PeptideProphet',
      active: runValTab && params['run-psm-validation'] !== 'false',
    },
    { label: '3. PTMProphet-rs 0.2.3', active: runValTab && runPtmProphetRs },
    { label: '4. ProteinProphet', active: runValTab && runProtProphet },
    { label: '5. Philosopher 5.2 FDR', active: runValTab && runPhiReport },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <BoolCheck
          strong
          label="Run Validation Tools (MSBooster, Percolator / PeptideProphet, PTMProphet-rs, ProteinProphet, Philosopher FDR)"
          propKey="run-validation-tab"
          checked={runValTab}
          onChange={(c) => onParamChange('run-validation-tab', c ? 'true' : 'false')}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {stepBadges.map((st, idx) => (
            <React.Fragment key={st.label}>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  st.active
                    ? 'bg-teal-100 text-teal-900 ring-1 ring-teal-300'
                    : 'bg-slate-100 text-slate-400'
                }`}
              >
                {st.label}
              </span>
              {idx < stepBadges.length - 1 && <ArrowRight className="h-3 w-3 text-slate-400" />}
            </React.Fragment>
          ))}
        </div>
      </div>

      <SectionCard
        title="MSBooster 1.18.0 — Deep Learning RT, MS2 Spectra & Ion Mobility Rescoring (FragCast / Custom / Koina)"
        subtitle="Bundled native Rust FragCast 0.11.1 replaces DIA-NN inside MSBooster in FragPipe v25.0."
        disabled={!runValTab || !runMsBooster}
        rightSlot={
          <BoolCheck
            strong
            label="Enable MSBooster"
            propKey="msbooster.run-msbooster"
            checked={runMsBooster}
            onChange={(c) => onParamChange('msbooster.run-msbooster', c ? 'true' : 'false')}
          />
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-1">
            <FieldSelect
              label="Prediction Backend"
              propKey="msbooster.model"
              value={boosterModel}
              options={[
                { label: 'FragCast (Bundled Local Rust Engine)', value: 'FragCast' },
                { label: 'Custom Fine-Tuned FragCast Model', value: 'Custom' },
                { label: 'Koina Remote Server (Prosit / Chronologer / IM2Deep)', value: 'Koina' },
              ]}
              onChange={(v) => {
                if (v === 'Koina' && !(params['msbooster.koina-url'] || '').trim()) {
                  onBatchParamsChange({
                    'msbooster.model': v,
                    'msbooster.koina-url': 'https://koina.wilhelmlab.org:443/v2/models/',
                  });
                } else {
                  onParamChange('msbooster.model', v);
                }
              }}
            />
            <p className="text-[10px] text-slate-500">
              Apple Silicon Mac (Rosetta): <code>FragCast</code> uses AVX instructions — switch to{' '}
              <code>Koina</code> or uncheck <em>Enable MSBooster</em> on M-series Macs.
            </p>
          </div>
          {boosterModel === 'Custom' && (
            <div className="md:col-span-2">
              <FieldInput
                label="Custom FragCast Model Path"
                propKey="msbooster.custom-model-path"
                value={params['msbooster.custom-model-path'] ?? ''}
                onChange={(v) => onParamChange('msbooster.custom-model-path', v)}
                placeholder="/path/to/transfer_learned_fragcast_model"
              />
            </div>
          )}
          {boosterModel === 'Koina' && (
            <div className="md:col-span-2">
              <FieldInput
                label="Koina Server URL"
                propKey="msbooster.koina-url"
                value={params['msbooster.koina-url'] ?? ''}
                onChange={(v) => onParamChange('msbooster.koina-url', v)}
                placeholder="https://koina.wilhelmlab.org:443/v2/models/"
              />
            </div>
          )}
        </div>

        {boosterModel === 'Koina' && (
          <div className="mt-3 grid grid-cols-1 gap-4 border-t border-slate-100 pt-3 md:grid-cols-3">
            <div className="space-y-2">
              <FieldSelect
                label="Koina RT Model"
                propKey="msbooster.rt-model"
                value={params['msbooster.rt-model'] ?? 'Prosit_2019_irt'}
                options={rtModelOpts}
                onChange={(v) => onParamChange('msbooster.rt-model', v)}
              />
              <BoolCheck
                label="Auto-Find Best RT Model"
                propKey="msbooster.find-best-rt-model"
                checked={params['msbooster.find-best-rt-model'] === 'true'}
                onChange={(c) =>
                  onParamChange('msbooster.find-best-rt-model', c ? 'true' : 'false')
                }
              />
            </div>
            <div className="space-y-2">
              <FieldSelect
                label="Koina MS2 Spectra Model"
                propKey="msbooster.spectra-model"
                value={params['msbooster.spectra-model'] ?? 'Prosit_2020_intensity_HCD'}
                options={spModelOpts}
                onChange={(v) => onParamChange('msbooster.spectra-model', v)}
              />
              <BoolCheck
                label="Auto-Find Best Spectra Model"
                propKey="msbooster.find-best-spectra-model"
                checked={params['msbooster.find-best-spectra-model'] === 'true'}
                onChange={(c) =>
                  onParamChange('msbooster.find-best-spectra-model', c ? 'true' : 'false')
                }
              />
            </div>
            <div className="space-y-2">
              <FieldSelect
                label="Koina Ion Mobility Model"
                propKey="msbooster.im-model"
                value={params['msbooster.im-model'] ?? 'IM2Deep'}
                options={imModelOpts}
                onChange={(v) => onParamChange('msbooster.im-model', v)}
              />
              <BoolCheck
                label="Auto-Find Best IM Model"
                propKey="msbooster.find-best-im-model"
                checked={params['msbooster.find-best-im-model'] === 'true'}
                onChange={(c) =>
                  onParamChange('msbooster.find-best-im-model', c ? 'true' : 'false')
                }
              />
            </div>
          </div>
        )}
      </SectionCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="PSM Validation (Percolator 3.7.1 vs PeptideProphet)" disabled={!runValTab}>
          <div className="mb-3 flex items-center gap-6">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="radio"
                checked={usePercolator}
                onChange={() => {
                  const curFmt = (params['msfragger.output_format'] || 'pepXML_pin').toLowerCase();
                  const nextFmt =
                    curFmt.includes('pin') && curFmt.includes('pepxml')
                      ? params['msfragger.output_format'] || 'pepXML_pin'
                      : curFmt.includes('tsv')
                      ? 'tsv_pepXML_pin'
                      : 'pepXML_pin';
                  onBatchParamsChange({
                    'run-psm-validation': 'true',
                    'percolator.run-percolator': 'true',
                    'peptide-prophet.run-peptide-prophet': 'false',
                    'msfragger.output_format': nextFmt,
                  });
                }}
                className="text-teal-600"
              />
              <span>Percolator (SVM Rescoring)</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="radio"
                checked={!usePercolator}
                onChange={() =>
                  onBatchParamsChange({
                    'run-psm-validation': 'true',
                    'percolator.run-percolator': 'false',
                    'peptide-prophet.run-peptide-prophet': 'true',
                  })
                }
                className="text-teal-600"
              />
              <span>PeptideProphet (Open / Glyco / Offset)</span>
            </label>
          </div>
          {usePercolator ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="md:col-span-2">
                <FieldInput
                  label="Percolator Command Line Options"
                  propKey="percolator.cmd-opts"
                  value={
                    params['percolator.cmd-opts'] ??
                    '--no-terminate --post-processing-tdc --subset-max-train 500000'
                  }
                  onChange={(v) => onParamChange('percolator.cmd-opts', v)}
                />
              </div>
              <FieldInput
                label="Minimum Probability"
                propKey="percolator.min-prob"
                type="number"
                step="0.05"
                value={params['percolator.min-prob'] ?? '0.5'}
                onChange={(v) => onParamChange('percolator.min-prob', v)}
              />
            </div>
          ) : (
            <div className="space-y-3">
              <FieldInput
                label="PeptideProphet Command Line Options"
                propKey="peptide-prophet.cmd-opts"
                value={
                  params['peptide-prophet.cmd-opts'] ??
                  '--decoyprobs --ppm --accmass --nonparam --expectscore'
                }
                onChange={(v) => onParamChange('peptide-prophet.cmd-opts', v)}
              />
              <BoolCheck
                label="Single Combined pepXML File"
                propKey="peptide-prophet.combine-pepxml"
                checked={params['peptide-prophet.combine-pepxml'] === 'true'}
                onChange={(c) =>
                  onParamChange('peptide-prophet.combine-pepxml', c ? 'true' : 'false')
                }
              />
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="PTMProphet-rs 0.2.3 — High-Speed Rust Site Localization"
          subtitle="Native Rust replacement for legacy C++ PTMProphet in FragPipe v25.0 (Phospho, Acetyl, Ubiq)."
          disabled={!runValTab || !runPtmProphetRs}
          rightSlot={
            <BoolCheck
              strong
              label="Run PTMProphet-rs"
              propKey="ptmprophet-rs.run-ptmprophet-rs"
              checked={runPtmProphetRs}
              onChange={(c) =>
                onParamChange('ptmprophet-rs.run-ptmprophet-rs', c ? 'true' : 'false')
              }
            />
          }
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <FieldSelect
              label="Cleavage Block Rule"
              propKey="ptmprophet-rs.cleavage-block"
              value={params['ptmprophet-rs.cleavage-block'] ?? 'soft'}
              options={[
                { label: 'Soft (soft)', value: 'soft' },
                { label: 'Hard (hard)', value: 'hard' },
                { label: 'None (none)', value: 'none' },
              ]}
              onChange={(v) => onParamChange('ptmprophet-rs.cleavage-block', v)}
            />
            <div className="md:col-span-2">
              <FieldInput
                label="PTMProphet-rs Command Line Options"
                propKey="ptmprophet-rs.cmdline"
                value={
                  params['ptmprophet-rs.cmdline'] ??
                  '--no-stack --static --frag-ppm-tol 10 --em 1 --n-ions b --mods STY:79.966331,M:15.9949 --min-prob 0.5'
                }
                onChange={(v) => onParamChange('ptmprophet-rs.cmdline', v)}
              />
            </div>
          </div>
        </SectionCard>
      </div>

      <SectionCard title="ProteinProphet & Philosopher 5.2 Multi-Level FDR Filter" disabled={!runValTab}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
          <FieldInput
            label="PSM FDR"
            propKey="phi-report.psm-fdr"
            type="number"
            step="0.005"
            value={params['phi-report.psm-fdr'] ?? '0.01'}
            onChange={(v) => onParamChange('phi-report.psm-fdr', v)}
          />
          <FieldInput
            label="Ion FDR"
            propKey="phi-report.ion-fdr"
            type="number"
            step="0.005"
            value={params['phi-report.ion-fdr'] ?? '0.01'}
            onChange={(v) => onParamChange('phi-report.ion-fdr', v)}
          />
          <FieldInput
            label="Peptide FDR"
            propKey="phi-report.pep-fdr"
            type="number"
            step="0.005"
            value={params['phi-report.pep-fdr'] ?? '0.01'}
            onChange={(v) => onParamChange('phi-report.pep-fdr', v)}
          />
          <FieldInput
            label="Protein FDR"
            propKey="phi-report.prot-fdr"
            type="number"
            step="0.005"
            value={params['phi-report.prot-fdr'] ?? '0.01'}
            onChange={(v) => onParamChange('phi-report.prot-fdr', v)}
          />
          <FieldSelect
            label="Filter Method"
            propKey="phi-report.filter-method"
            value={params['phi-report.filter-method'] ?? '2D'}
            options={[
              { label: '2D FDR (2D)', value: '2D' },
              { label: 'Sequential (sequential)', value: 'sequential' },
            ]}
            onChange={(v) => onParamChange('phi-report.filter-method', v)}
          />
          <FieldSelect
            label="Group FDR (v25.0)"
            propKey="phi-report.group-fdr"
            value={params['phi-report.group-fdr'] ?? 'none'}
            options={[
              { label: 'Disabled (none)', value: 'none' },
              { label: 'Rare Modifications (rare_mods)', value: 'rare_mods' },
              { label: 'Peptidoforms (peptidoforms)', value: 'peptidoforms' },
            ]}
            onChange={(v) => onParamChange('phi-report.group-fdr', v)}
          />
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <BoolCheck
              strong
              label="Run ProteinProphet"
              propKey="protein-prophet.run-protein-prophet"
              checked={runProtProphet}
              onChange={(c) =>
                onParamChange('protein-prophet.run-protein-prophet', c ? 'true' : 'false')
              }
            />
            <FieldInput
              label="ProteinProphet Command Line Options"
              propKey="protein-prophet.cmd-opts"
              value={params['protein-prophet.cmd-opts'] ?? '--maxppmdiff 2000000 --minprob 0.5'}
              onChange={(v) => onParamChange('protein-prophet.cmd-opts', v)}
            />
          </div>

          <div className="space-y-2">
            <BoolCheck
              strong
              label="Generate Philosopher FDR Reports"
              propKey="phi-report.run-report"
              checked={runPhiReport}
              onChange={(c) => onParamChange('phi-report.run-report', c ? 'true' : 'false')}
            />
            <FieldInput
              label="Extra Philosopher Filter Flags"
              propKey="phi-report.filter"
              value={params['phi-report.filter'] ?? '--minPepLen 8'}
              onChange={(v) => onParamChange('phi-report.filter', v)}
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-6 border-t border-slate-100 pt-3">
          <BoolCheck
            label="Picked Protein FDR"
            propKey="phi-report.picked-fdr"
            checked={params['phi-report.picked-fdr'] !== 'false'}
            onChange={(c) => onParamChange('phi-report.picked-fdr', c ? 'true' : 'false')}
          />
          <BoolCheck
            label="Generate Protein-Level Summary"
            propKey="phi-report.prot-level-summary"
            checked={params['phi-report.prot-level-summary'] === 'true'}
            onChange={(c) =>
              onParamChange('phi-report.prot-level-summary', c ? 'true' : 'false')
            }
          />
          <BoolCheck
            label="Generate Peptide-Level Summary"
            propKey="phi-report.pep-level-summary"
            checked={params['phi-report.pep-level-summary'] === 'true'}
            onChange={(c) =>
              onParamChange('phi-report.pep-level-summary', c ? 'true' : 'false')
            }
          />
          <BoolCheck
            label="Remove Contaminants"
            propKey="phi-report.remove-contaminants"
            checked={params['phi-report.remove-contaminants'] === 'true'}
            onChange={(c) =>
              onParamChange('phi-report.remove-contaminants', c ? 'true' : 'false')
            }
          />
          <BoolCheck
            label="Print Decoys"
            propKey="phi-report.print-decoys"
            checked={params['phi-report.print-decoys'] === 'true'}
            onChange={(c) => onParamChange('phi-report.print-decoys', c ? 'true' : 'false')}
          />
        </div>
      </SectionCard>

      <RawNamespaceParamsAccordion
        tabId="validation"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};

/* ---------------- TAB 7: DE NOVO (FragNovo 0.10.0 — New in FragPipe v25.0) ---------------- */
export const DeNovoTabView: React.FC<{
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  onBatchParamsChange: (u: Record<string, string>) => void;
  schemaParams: ParameterSchema[];
}> = ({ params, basePresetParams, onParamChange, onBatchParamsChange, schemaParams }) => {
  const runFragNovo = params['fragnovo.run-fragnovo'] === 'true';
  const srcBuiltIn = params['fragnovo.source-built-in'] !== 'false';
  const srcFineTune = params['fragnovo.source-fine-tuning'] === 'true';
  const srcLora = params['fragnovo.source-lora-weights'] === 'true';
  const srcFineTuneOnly = params['fragnovo.source-fine-tuning-only'] === 'true';

  const selectSource = (mode: 'built-in' | 'fine-tuning' | 'lora' | 'fine-tuning-only') => {
    onBatchParamsChange({
      'fragnovo.source-built-in': mode === 'built-in' ? 'true' : 'false',
      'fragnovo.source-fine-tuning': mode === 'fine-tuning' ? 'true' : 'false',
      'fragnovo.source-lora-weights': mode === 'lora' ? 'true' : 'false',
      'fragnovo.source-fine-tuning-only': mode === 'fine-tuning-only' ? 'true' : 'false',
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <BoolCheck
          strong
          label="Run FragNovo 0.10.0 — Transformer CPU De Novo Peptide Sequencing"
          propKey="fragnovo.run-fragnovo"
          checked={runFragNovo}
          onChange={(c) => onParamChange('fragnovo.run-fragnovo', c ? 'true' : 'false')}
          hint="Sequences unassigned MS2 spectra on CPU (zero GPU required), supports LoRA fine-tuning, and merges confident de novo PSMs into psm.tsv."
        />
        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800 ring-1 ring-indigo-200">
          New in FragPipe v25.0
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title="De Novo Sequencing & PSM Merging"
          subtitle="Precursor mass tolerances, isotope envelope window, RT rescoring, and psm.tsv integration."
          disabled={!runFragNovo}
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FieldInput
              label="Precursor Mass Tolerance (PPM)"
              propKey="fragnovo.precursor-mass-tol"
              type="number"
              value={params['fragnovo.precursor-mass-tol'] ?? '20'}
              onChange={(v) => onParamChange('fragnovo.precursor-mass-tol', v)}
            />
            <FieldInput
              label="Confidence Score Threshold"
              propKey="fragnovo.score-threshold"
              type="number"
              step="0.05"
              value={params['fragnovo.score-threshold'] ?? '0.80'}
              onChange={(v) => onParamChange('fragnovo.score-threshold', v)}
            />
            <FieldInput
              label="Isotope Error Min"
              propKey="fragnovo.isotope-error-min"
              type="number"
              value={params['fragnovo.isotope-error-min'] ?? '0'}
              onChange={(v) => onParamChange('fragnovo.isotope-error-min', v)}
            />
            <FieldInput
              label="Isotope Error Max"
              propKey="fragnovo.isotope-error-max"
              type="number"
              value={params['fragnovo.isotope-error-max'] ?? '1'}
              onChange={(v) => onParamChange('fragnovo.isotope-error-max', v)}
            />
          </div>

          <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap gap-6">
              <BoolCheck
                strong
                label="Merge De Novo Identifications into psm.tsv"
                propKey="fragnovo.merge-psm"
                checked={params['fragnovo.merge-psm'] !== 'false'}
                onChange={(c) => onParamChange('fragnovo.merge-psm', c ? 'true' : 'false')}
              />
              <BoolCheck
                label="Use Retention Time Rescoring"
                propKey="fragnovo.use-rt"
                checked={params['fragnovo.use-rt'] !== 'false'}
                onChange={(c) => onParamChange('fragnovo.use-rt', c ? 'true' : 'false')}
              />
            </div>
            <FieldInput
              label="Optional Calibration File Path"
              propKey="fragnovo.cal-file-path"
              value={params['fragnovo.cal-file-path'] ?? ''}
              onChange={(v) => onParamChange('fragnovo.cal-file-path', v)}
              placeholder="(automatic from search)"
            />
          </div>
        </SectionCard>

        <SectionCard
          title="Pretrained Transformer Model & LoRA Fine-Tuning"
          subtitle="Select one of 6 built-in instrument/digestion models or fine-tune LoRA adapters on database PSMs."
          disabled={!runFragNovo}
        >
          <div className="space-y-3">
            <FieldSelect
              label="Base Pretrained FragNovo Model"
              propKey="fragnovo.model"
              value={params['fragnovo.model'] ?? 'DDA'}
              options={[
                { label: 'DDA (Tryptic DDA)', value: 'DDA' },
                { label: 'DIA (Tryptic DIA / Pseudo-MS2)', value: 'DIA' },
                { label: 'diaPASEF (Bruker timsTOF DIA)', value: 'diaPASEF' },
                { label: 'Nonspecific_DDA (HLA / Immunopeptidomics DDA)', value: 'Nonspecific_DDA' },
                { label: 'Nonspecific_ddaPASEF (HLA timsTOF DDA)', value: 'Nonspecific_ddaPASEF' },
                { label: 'Nonspecific_diaPASEF (HLA timsTOF DIA)', value: 'Nonspecific_diaPASEF' },
              ]}
              onChange={(v) => onParamChange('fragnovo.model', v)}
            />

            <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="font-semibold text-slate-700">Weights Source / Fine-Tuning Mode</div>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  checked={srcBuiltIn && !srcFineTune && !srcLora && !srcFineTuneOnly}
                  onChange={() => selectSource('built-in')}
                  className="text-teal-600"
                />
                <span>Use Built-In Pretrained Weights Directly</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  checked={srcFineTune}
                  onChange={() => selectSource('fine-tuning')}
                  className="text-teal-600"
                />
                <span>On-the-Fly LoRA Fine-Tuning on Database PSMs + Predict</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  checked={srcLora}
                  onChange={() => selectSource('lora')}
                  className="text-teal-600"
                />
                <span>Load Saved LoRA Adapter Weights</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  checked={srcFineTuneOnly}
                  onChange={() => selectSource('fine-tuning-only')}
                  className="text-teal-600"
                />
                <span>Train LoRA Adapter Weights Only (skip prediction)</span>
              </label>
            </div>

            {srcLora && (
              <FieldInput
                label="LoRA Adapter Weights File Path"
                propKey="fragnovo.lora-weights-path"
                value={params['fragnovo.lora-weights-path'] ?? ''}
                onChange={(v) => onParamChange('fragnovo.lora-weights-path', v)}
                placeholder="/path/to/fragnovo_lora_weights.safetensors"
              />
            )}

            <FieldInput
              label="Custom Modification Tokens (fragnovo.new-tokens)"
              propKey="fragnovo.new-tokens"
              value={params['fragnovo.new-tokens'] ?? ''}
              onChange={(v) => onParamChange('fragnovo.new-tokens', v)}
              placeholder="Optional custom PTM tokens for LoRA fine-tuning"
            />
          </div>
        </SectionCard>
      </div>

      <RawNamespaceParamsAccordion
        tabId="denovo"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};

/* ---------------- TAB 8: GLYCO (GlycoShepherd 0.3.3, O-Pair 1.2.1 & MBG 0.4.0) ---------------- */
export const GlycoTabView: React.FC<{
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  schemaParams: ParameterSchema[];
}> = ({ params, basePresetParams, onParamChange, schemaParams }) => (
  <div className="space-y-4">
    <SectionCard
      title="Glycoproteomics Identification Modules (GlycoShepherd 0.3.3, O-Pair 1.2.1 & MBG 0.4.0)"
      subtitle="GlycoShepherd replaces PTM-Shepherd's legacy glyco mode in FragPipe v25.0; quantitative glyco rollup runs in Special Reports -> GlycoReporter."
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-2.5 rounded-lg border border-slate-200 p-3">
          <BoolCheck
            strong
            label="Run GlycoShepherd 0.3.3"
            propKey="glycoshepherd.run-glycoshepherd"
            checked={params['glycoshepherd.run-glycoshepherd'] === 'true'}
            onChange={(c) =>
              onParamChange('glycoshepherd.run-glycoshepherd', c ? 'true' : 'false')
            }
          />
          <BoolCheck
            label="N-Glycan Mode (unchecked = O-Glycan)"
            propKey="glycoshepherd.n_glyco"
            checked={params['glycoshepherd.n_glyco'] !== 'false'}
            onChange={(c) => onParamChange('glycoshepherd.n_glyco', c ? 'true' : 'false')}
          />
          <div className="grid grid-cols-2 gap-2">
            <FieldInput
              label="Glycan FDR"
              propKey="glycoshepherd.glyco_fdr"
              value={params['glycoshepherd.glyco_fdr'] ?? '0.01'}
              onChange={(v) => onParamChange('glycoshepherd.glyco_fdr', v)}
            />
            <FieldInput
              label="Min Y-Ion Consensus"
              propKey="glycoshepherd.min_y_consensus"
              type="number"
              value={params['glycoshepherd.min_y_consensus'] ?? '3'}
              onChange={(v) => onParamChange('glycoshepherd.min_y_consensus', v)}
            />
          </div>
          <FieldInput
            label="Glycan Compositions Database"
            propKey="glycoshepherd.glycodatabase"
            value={params['glycoshepherd.glycodatabase'] ?? ''}
            onChange={(v) => onParamChange('glycoshepherd.glycodatabase', v)}
            placeholder="Default: bundled 144 human N-glycan DB"
          />
          <BoolCheck
            label="2-Pass Reduced Glycan Database"
            propKey="glycoshepherd.glyco_reduce_database_second_pass"
            checked={params['glycoshepherd.glyco_reduce_database_second_pass'] !== 'false'}
            onChange={(c) =>
              onParamChange(
                'glycoshepherd.glyco_reduce_database_second_pass',
                c ? 'true' : 'false'
              )
            }
          />
        </div>

        <div className="space-y-2.5 rounded-lg border border-slate-200 p-3">
          <BoolCheck
            strong
            label="Run O-Pair 1.2.1 (O-Glyco Site Localization)"
            propKey="opair.run-opair"
            checked={params['opair.run-opair'] === 'true'}
            onChange={(c) => onParamChange('opair.run-opair', c ? 'true' : 'false')}
          />
          <div className="grid grid-cols-2 gap-2">
            <FieldInput
              label="Activation 1"
              propKey="opair.activation1"
              value={params['opair.activation1'] ?? 'HCD'}
              onChange={(v) => onParamChange('opair.activation1', v)}
            />
            <FieldInput
              label="Activation 2"
              propKey="opair.activation2"
              value={params['opair.activation2'] ?? 'ETD'}
              onChange={(v) => onParamChange('opair.activation2', v)}
            />
          </div>
          <FieldInput
            label="Max Glycans per Peptide"
            propKey="opair.max_glycans"
            type="number"
            value={params['opair.max_glycans'] ?? '4'}
            onChange={(v) => onParamChange('opair.max_glycans', v)}
          />
          <FieldInput
            label="O-Pair Glycan Database"
            propKey="opair.glyco_db"
            value={params['opair.glyco_db'] ?? ''}
            onChange={(v) => onParamChange('opair.glyco_db', v)}
          />
          <BoolCheck
            label="Single Scan Type (HCD-only O-Pair)"
            propKey="opair.single_scan_type"
            checked={params['opair.single_scan_type'] === 'true'}
            onChange={(c) => onParamChange('opair.single_scan_type', c ? 'true' : 'false')}
          />
        </div>

        <div className="space-y-2.5 rounded-lg border border-slate-200 p-3">
          <BoolCheck
            strong
            label="Run MBG 0.4.0 (Mass-Based Glycan Expansion)"
            propKey="mbg.run-mbg"
            checked={params['mbg.run-mbg'] === 'true'}
            onChange={(c) => onParamChange('mbg.run-mbg', c ? 'true' : 'false')}
          />
          <FieldInput
            label="Residues to Add"
            propKey="mbg.residues_to_add"
            value={
              params['mbg.residues_to_add'] ??
              'HexNAc(1),Hex(1),Fuc(1),NeuAc(1),NH4(1),Na(1),Fe(1)'
            }
            onChange={(v) => onParamChange('mbg.residues_to_add', v)}
          />
          <FieldInput
            label="MBG FDR"
            propKey="mbg.fdr"
            value={params['mbg.fdr'] ?? '0.010'}
            onChange={(v) => onParamChange('mbg.fdr', v)}
          />
        </div>
      </div>
    </SectionCard>

    <RawNamespaceParamsAccordion
      tabId="glyco"
      schemaParams={schemaParams}
      params={params}
      basePresetParams={basePresetParams}
      onParamChange={onParamChange}
    />
  </div>
);

/* ---------------- TAB 9: LIBRARY BUILDER (FragSpecLib Empirical, FragCast Transfer Learning & FragCast Predicted Library) ---------------- */
export const LibraryBuilderTabView: React.FC<{
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  schemaParams: ParameterSchema[];
}> = ({ params, basePresetParams, onParamChange, schemaParams }) => {
  const runEmpLib = params['speclibgen.run-speclibgen'] === 'true';
  const runTransfer = params['transfer-learning.run-transfer-learning'] === 'true';
  const runPredLib = params['pred-spec-lib.run-pred-spec-lib'] === 'true';

  return (
    <div className="space-y-4">
      {/* 3-Step Pipeline Header matching TabLibraryBuilder.java */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-6">
          <BoolCheck
            strong
            label="1. Empirical Library (FragSpecLib 0.8.1)"
            propKey="speclibgen.run-speclibgen"
            checked={runEmpLib}
            onChange={(c) => onParamChange('speclibgen.run-speclibgen', c ? 'true' : 'false')}
          />
          <ArrowRight className="hidden h-3.5 w-3.5 text-slate-400 md:block" />
          <BoolCheck
            strong
            label="2. Transfer Learning (FragCast 0.11.1)"
            propKey="transfer-learning.run-transfer-learning"
            checked={runTransfer}
            onChange={(c) =>
              onParamChange('transfer-learning.run-transfer-learning', c ? 'true' : 'false')
            }
          />
          <ArrowRight className="hidden h-3.5 w-3.5 text-slate-400 md:block" />
          <BoolCheck
            strong
            label="3. Predicted Library (FragCast .parquet)"
            propKey="pred-spec-lib.run-pred-spec-lib"
            checked={runPredLib}
            onChange={(c) => onParamChange('pred-spec-lib.run-pred-spec-lib', c ? 'true' : 'false')}
          />
        </div>
      </div>

      <SectionCard
        title="1. Empirical Spectral Library Generation — FragSpecLib 0.8.1 (Native Rust)"
        subtitle="Replaces Python EasyPQP in FragPipe v25.0 — builds empirical spectral libraries directly from validated PSMs with zero Python dependency."
        disabled={!runEmpLib}
        rightSlot={
          <BoolCheck
            strong
            label="Build Empirical Library"
            propKey="speclibgen.run-speclibgen"
            checked={runEmpLib}
            onChange={(c) => onParamChange('speclibgen.run-speclibgen', c ? 'true' : 'false')}
          />
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <FieldSelect
            label="RT Calibration Reference"
            propKey="speclibgen.rt-cal"
            value={
              params['speclibgen.rt-cal'] ?? 'Automatic selection of a run as reference RT'
            }
            options={[
              {
                label: 'Automatic selection of a run as reference RT',
                value: 'Automatic selection of a run as reference RT',
              },
              { label: 'ciRT', value: 'ciRT' },
              { label: 'Biognosys iRT', value: 'Biognosys iRT' },
              { label: 'Pierce iRT', value: 'Pierce iRT' },
            ]}
            onChange={(v) => onParamChange('speclibgen.rt-cal', v)}
          />
          <FieldSelect
            label="IM Calibration Reference"
            propKey="speclibgen.im-cal"
            value={
              params['speclibgen.im-cal'] ?? 'Automatic selection of a run as reference IM'
            }
            options={[
              {
                label: 'Automatic selection of a run as reference IM',
                value: 'Automatic selection of a run as reference IM',
              },
              { label: 'Select reference IM file', value: 'Select reference IM file' },
            ]}
            onChange={(v) => onParamChange('speclibgen.im-cal', v)}
          />
          <FieldInput
            label="Max Fragment Delta PPM"
            propKey="speclibgen.max_delta_ppm"
            type="number"
            value={params['speclibgen.max_delta_ppm'] ?? '15'}
            onChange={(v) => onParamChange('speclibgen.max_delta_ppm', v)}
          />
        </div>
      </SectionCard>

      <SectionCard
        title="2. Project-Specific Transfer Learning — FragCast 0.11.1"
        subtitle="Fine-tunes FragCast RT, MS2 intensity, and Ion Mobility models on high-confidence empirical PSMs (e.g. Phospho, HLA, or chemical probes)."
        disabled={!runTransfer}
        rightSlot={
          <BoolCheck
            strong
            label="Run FragCast Transfer Learning"
            propKey="transfer-learning.run-transfer-learning"
            checked={runTransfer}
            onChange={(c) =>
              onParamChange('transfer-learning.run-transfer-learning', c ? 'true' : 'false')
            }
          />
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <FieldInput
            label="Min PTM Site Localization Prob"
            propKey="transfer-learning.min-site-prob"
            type="number"
            step="0.05"
            value={params['transfer-learning.min-site-prob'] ?? '0.9'}
            onChange={(v) => onParamChange('transfer-learning.min-site-prob', v)}
          />
          <FieldInput
            label="Custom Modifications"
            propKey="transfer-learning.custom-mods"
            value={params['transfer-learning.custom-mods'] ?? ''}
            onChange={(v) => onParamChange('transfer-learning.custom-mods', v)}
            placeholder="Optional custom mod definition"
          />
          <FieldInput
            label="Fine-Tuned Model Output Path"
            propKey="transfer-learning.output-path"
            value={params['transfer-learning.output-path'] ?? ''}
            onChange={(v) => onParamChange('transfer-learning.output-path', v)}
            placeholder="(default workdir/fragcast_model)"
          />
          <FieldInput
            label="Extra Command Line Options"
            propKey="transfer-learning.cmd-opts"
            value={params['transfer-learning.cmd-opts'] ?? ''}
            onChange={(v) => onParamChange('transfer-learning.cmd-opts', v)}
          />
        </div>
      </SectionCard>

      <SectionCard
        title="3. In-Silico Predicted Spectral Library — FragCast 0.11.1 (.parquet / .tsv)"
        subtitle="Digests the FASTA using MSFragger tab cleavage/mod rules and predicts RT, MS2, and IM across the proteome (used in DIA-PredLib & DIA-TL-PredLib)."
        disabled={!runPredLib}
        rightSlot={
          <BoolCheck
            strong
            label="Generate Predicted Library"
            propKey="pred-spec-lib.run-pred-spec-lib"
            checked={runPredLib}
            onChange={(c) => onParamChange('pred-spec-lib.run-pred-spec-lib', c ? 'true' : 'false')}
          />
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
          <div className="md:col-span-2">
            <FieldSelect
              label="Peptides to Predict"
              propKey="pred-spec-lib.peptides-to-predict"
              value={params['pred-spec-lib.peptides-to-predict'] ?? 'Whole FASTA file'}
              options={[
                { label: 'Whole FASTA file', value: 'Whole FASTA file' },
                { label: 'MSFragger-screened peptides', value: 'MSFragger-screened peptides' },
              ]}
              onChange={(v) => onParamChange('pred-spec-lib.peptides-to-predict', v)}
            />
          </div>
          <FieldSelect
            label="Output Format"
            propKey="pred-spec-lib.output-format"
            value={params['pred-spec-lib.output-format'] ?? 'parquet'}
            options={[
              { label: 'Apache Parquet (.parquet, compact & fast)', value: 'parquet' },
              { label: 'TSV (.tsv)', value: 'tsv' },
            ]}
            onChange={(v) => onParamChange('pred-spec-lib.output-format', v)}
          />
          <FieldInput
            label="Min Precursor Charge"
            propKey="pred-spec-lib.min-charge"
            type="number"
            value={params['pred-spec-lib.min-charge'] ?? '1'}
            onChange={(v) => onParamChange('pred-spec-lib.min-charge', v)}
          />
          <FieldInput
            label="Max Precursor Charge"
            propKey="pred-spec-lib.max-charge"
            type="number"
            value={params['pred-spec-lib.max-charge'] ?? '4'}
            onChange={(v) => onParamChange('pred-spec-lib.max-charge', v)}
          />
          <div className="flex items-center pt-5">
            <BoolCheck
              label="Keep Decoys in Library"
              propKey="pred-spec-lib.keep-decoys"
              checked={params['pred-spec-lib.keep-decoys'] === 'true'}
              onChange={(c) => onParamChange('pred-spec-lib.keep-decoys', c ? 'true' : 'false')}
            />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-4">
          <FieldInput
            label="Min Precursor m/z (Th)"
            propKey="pred-spec-lib.min-precursor-mz"
            type="number"
            value={params['pred-spec-lib.min-precursor-mz'] ?? '300'}
            onChange={(v) => onParamChange('pred-spec-lib.min-precursor-mz', v)}
          />
          <FieldInput
            label="Max Precursor m/z (Th)"
            propKey="pred-spec-lib.max-precursor-mz"
            type="number"
            value={params['pred-spec-lib.max-precursor-mz'] ?? '1800'}
            onChange={(v) => onParamChange('pred-spec-lib.max-precursor-mz', v)}
          />
          <FieldInput
            label="Custom Model Path (empty = default / TL)"
            propKey="pred-spec-lib.model-path"
            value={params['pred-spec-lib.model-path'] ?? ''}
            onChange={(v) => onParamChange('pred-spec-lib.model-path', v)}
            placeholder="(uses Transfer Learning or default FragCast)"
          />
          <FieldInput
            label="Library Output File Path"
            propKey="pred-spec-lib.output-path"
            value={params['pred-spec-lib.output-path'] ?? ''}
            onChange={(v) => onParamChange('pred-spec-lib.output-path', v)}
            placeholder="(default workdir/library.parquet)"
          />
        </div>
      </SectionCard>

      <RawNamespaceParamsAccordion
        tabId="library-builder"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};

/* ---------------- TAB 10: QUANT (Unified Single-Step Quantification — TabQuant.java in v25.0) ---------------- */
export const QuantTabView: React.FC<{
  currentPreset: string;
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  onBatchParamsChange: (u: Record<string, string>) => void;
  quantLabels: Record<string, QuantLabelDef>;
  manifest: ManifestRow[];
  tmtAnnotations: TmtExperimentAnnotation[];
  onTmtAnnotationsChange: (a: TmtExperimentAnnotation[]) => void;
  schemaParams: ParameterSchema[];
}> = ({
  currentPreset,
  params,
  basePresetParams,
  onParamChange,
  onBatchParamsChange,
  quantLabels,
  manifest,
  tmtAnnotations,
  onTmtAnnotationsChange,
  schemaParams,
}) => {
  const runMs1 = params['quantitation.run-label-free-quant'] === 'true';
  const runTmt = params['tmtintegrator.run-tmtintegrator'] === 'true';
  const runDia = params['dia.run-dia-quant'] === 'true';
  const useDiann = params['diann.run-diann'] === 'true';
  const useFragDia = !useDiann;

  const [subTab, setSubTab] = useState<'ms1' | 'isobaric' | 'dia'>(() => {
    if (runDia) return 'dia';
    if (runTmt) return 'isobaric';
    return 'ms1';
  });

  // Automatically focus the active quantification sub-tab whenever a workflow preset loads
  useEffect(() => {
    if (params['dia.run-dia-quant'] === 'true') {
      setSubTab('dia');
    } else if (params['tmtintegrator.run-tmtintegrator'] === 'true') {
      setSubTab('isobaric');
    } else if (params['quantitation.run-label-free-quant'] === 'true') {
      setSubTab('ms1');
    }
  }, [
    currentPreset,
    params['dia.run-dia-quant'],
    params['tmtintegrator.run-tmtintegrator'],
    params['quantitation.run-label-free-quant'],
  ]);

  // TMT annotation helpers
  const channelSet = params['tmtintegrator.channel_num'] ?? 'TMT-16';
  const activeLabelDef = quantLabels[channelSet] || quantLabels['TMT-16'];
  const channels = activeLabelDef?.channels ?? [];
  const refTag = params['tmtintegrator.ref_tag'] ?? 'Bridge';
  const experiments = Array.from(new Set(manifest.map((m) => m.experiment || 'Plex1')));
  const targetExp = experiments[0] || 'Plex1';
  const currentExpAnnot =
    tmtAnnotations.find((a) => a.experiment === targetExp) || tmtAnnotations[0];

  const populateDefaultChannels = (plexKey = channelSet) => {
    const chList = (quantLabels[plexKey] || quantLabels['TMT-16'])?.channels ?? [];
    const exps = experiments.length > 0 ? experiments : ['Plex1'];
    const generated: TmtExperimentAnnotation[] = exps.map((exp) => ({
      experiment: exp,
      rows: chList.map((ch, idx) => ({
        channel: ch,
        sample:
          idx === chList.length - 1 && refTag
            ? `${refTag}_${exp}`
            : `${exp}_Sample_${String(idx + 1).padStart(2, '0')}`,
      })),
    }));
    onTmtAnnotationsChange(generated);
  };

  //TabQuant.java single-step mutual exclusivity
  const enableMs1 = (checked: boolean) => {
    if (checked) {
      onBatchParamsChange({
        'quantitation.run-label-free-quant': 'true',
        'tmtintegrator.run-tmtintegrator': 'false',
        'dia.run-dia-quant': 'false',
      });
    } else {
      onParamChange('quantitation.run-label-free-quant', 'false');
    }
  };

  const enableTmt = (checked: boolean) => {
    if (checked) {
      onBatchParamsChange({
        'quantitation.run-label-free-quant': 'false',
        'tmtintegrator.run-tmtintegrator': 'true',
        'dia.run-dia-quant': 'false',
      });
      if (tmtAnnotations.length === 0) populateDefaultChannels();
    } else {
      onParamChange('tmtintegrator.run-tmtintegrator', 'false');
    }
  };

  const enableDia = (checked: boolean) => {
    if (checked) {
      onBatchParamsChange({
        'quantitation.run-label-free-quant': 'false',
        'tmtintegrator.run-tmtintegrator': 'false',
        'dia.run-dia-quant': 'true',
        'fragdia.run-fragdia': useDiann ? 'false' : 'true',
        'diann.run-diann': useDiann ? 'true' : 'false',
      });
    } else {
      onParamChange('dia.run-dia-quant', 'false');
    }
  };

  const hasDiaManifestFiles = manifest.some((r) =>
    ['DIA', 'DIA-QUANT', 'GPF-DIA', 'DIA-LIB'].includes((r.dataType || '').toUpperCase())
  );

  const useLabeling = params['ionquant.use-labeling'] === 'true';
  const runDiaPlex = params['fragdia.run-plex'] === 'true';

  return (
    <div className="space-y-4">
      {/* Unified Sub-Tab Bar matching FragPipe v25.0 TabQuant.java */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('ms1')}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-bold transition ${
              subTab === 'ms1'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <span>DDA MS1 / IonQuant 1.17.3</span>
            {runMs1 && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('isobaric')}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-bold transition ${
              subTab === 'isobaric'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <span>DDA Isobaric / TMT-Integrator 6.4.2</span>
            {runTmt && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('dia')}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-bold transition ${
              subTab === 'dia'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <span>DIA / FragDIA 0.13.0 or DIA-NN</span>
            {runDia && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
          </button>
        </div>

        <span className="text-[11px] text-slate-500">
          FragPipe v25.0 enforces at most one active quantification engine per run (<code>TabQuant</code>).
        </span>
      </div>

      {/* SUB-TAB 1: DDA MS1 (IonQuant 1.17.3) */}
      {subTab === 'ms1' && (
        <SectionCard
          title="IonQuant 1.17.3 — DDA MS1 Label-Free Quantification (LFQ), Match-Between-Runs & SILAC / ABPP"
          subtitle="FreeQuant was retired in FragPipe v25.0; IonQuant 1.17.3 handles closed, open, offset, LFQ, and MS1-labeled searches."
          rightSlot={
            <BoolCheck
              strong
              label="Run DDA MS1 Quantification (IonQuant)"
              propKey="quantitation.run-label-free-quant"
              checked={runMs1}
              onChange={enableMs1}
            />
          }
          disabled={!runMs1}
        >
          <div className="mb-4 flex flex-wrap items-center gap-6 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="text-xs font-semibold text-slate-700">IonQuant Mode:</span>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="radio"
                checked={!useLabeling}
                onChange={() =>
                  onBatchParamsChange({
                    'ionquant.use-lfq': 'true',
                    'ionquant.use-labeling': 'false',
                  })
                }
                className="text-teal-600"
              />
              <span>Label-Free Quantification (LFQ)</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="radio"
                checked={useLabeling}
                onChange={() =>
                  onBatchParamsChange({
                    'ionquant.use-lfq': 'false',
                    'ionquant.use-labeling': 'true',
                  })
                }
                className="text-teal-600"
              />
              <span>MS1 Labeling (SILAC / Dimethyl / isoTOP-ABPP)</span>
            </label>
          </div>

          {useLabeling && (
            <div className="mb-4 grid grid-cols-1 gap-4 rounded-md border border-teal-200 bg-teal-50/40 p-3 md:grid-cols-3">
              <FieldInput
                label="Light Label Masses"
                propKey="ionquant.light"
                value={params['ionquant.light'] ?? ''}
                onChange={(v) => onParamChange('ionquant.light', v)}
                placeholder="K0;R0"
              />
              <FieldInput
                label="Medium Label Masses"
                propKey="ionquant.medium"
                value={params['ionquant.medium'] ?? ''}
                onChange={(v) => onParamChange('ionquant.medium', v)}
                placeholder="K4.025107;R6.020129"
              />
              <FieldInput
                label="Heavy Label Masses"
                propKey="ionquant.heavy"
                value={params['ionquant.heavy'] ?? ''}
                onChange={(v) => onParamChange('ionquant.heavy', v)}
                placeholder="K8.014199;R10.008269"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <FieldSelect
              label="Match Between Runs (MBR)"
              propKey="ionquant.mbr"
              value={params['ionquant.mbr'] ?? '1'}
              options={[
                { label: 'Enabled (1)', value: '1' },
                { label: 'Disabled (0)', value: '0' },
              ]}
              onChange={(v) => onParamChange('ionquant.mbr', v)}
            />
            <FieldSelect
              label="MBR Within Experiment Group (v25.0)"
              propKey="ionquant.mbrwithingroup"
              value={params['ionquant.mbrwithingroup'] ?? '0'}
              options={[
                { label: 'Across all runs (0)', value: '0' },
                { label: 'Within experiment group only (1)', value: '1' },
              ]}
              onChange={(v) => onParamChange('ionquant.mbrwithingroup', v)}
            />
            <FieldSelect
              label="MaxLFQ Protein Quantification"
              propKey="ionquant.maxlfq"
              value={params['ionquant.maxlfq'] ?? '1'}
              options={[
                { label: 'Enabled (1)', value: '1' },
                { label: 'Disabled (0)', value: '0' },
              ]}
              onChange={(v) => onParamChange('ionquant.maxlfq', v)}
            />
            <FieldSelect
              label="Normalize Intensity Across Runs"
              propKey="ionquant.normalization"
              value={params['ionquant.normalization'] ?? '1'}
              options={[
                { label: 'Enabled (1)', value: '1' },
                { label: 'Disabled (0)', value: '0' },
              ]}
              onChange={(v) => onParamChange('ionquant.normalization', v)}
            />

            <FieldInput
              label="m/z Tolerance (PPM)"
              propKey="ionquant.mztol"
              type="number"
              value={params['ionquant.mztol'] ?? '10'}
              onChange={(v) => onParamChange('ionquant.mztol', v)}
            />
            <FieldInput
              label="RT Tolerance (minutes)"
              propKey="ionquant.rttol"
              type="number"
              step="0.05"
              value={params['ionquant.rttol'] ?? '0.4'}
              onChange={(v) => onParamChange('ionquant.rttol', v)}
            />
            <FieldInput
              label="IM Tolerance (1/K0)"
              propKey="ionquant.imtol"
              type="number"
              step="0.01"
              value={params['ionquant.imtol'] ?? '0.05'}
              onChange={(v) => onParamChange('ionquant.imtol', v)}
            />
            <FieldInput
              label="MBR Ion FDR"
              propKey="ionquant.ionfdr"
              type="number"
              step="0.005"
              value={params['ionquant.ionfdr'] ?? '0.01'}
              onChange={(v) => onParamChange('ionquant.ionfdr', v)}
            />

            <FieldInput
              label="MBR RT Tolerance (min)"
              propKey="ionquant.mbrrttol"
              type="number"
              step="0.05"
              value={params['ionquant.mbrrttol'] ?? '1'}
              onChange={(v) => onParamChange('ionquant.mbrrttol', v)}
            />
            <FieldInput
              label="Min Isotopes"
              propKey="ionquant.minisotopes"
              type="number"
              value={params['ionquant.minisotopes'] ?? '1'}
              onChange={(v) => onParamChange('ionquant.minisotopes', v)}
            />
            <FieldInput
              label="Min Scans"
              propKey="ionquant.minscans"
              type="number"
              value={params['ionquant.minscans'] ?? '3'}
              onChange={(v) => onParamChange('ionquant.minscans', v)}
            />
            <FieldInput
              label="Min Site Localization Prob"
              propKey="ionquant.locprob"
              type="number"
              step="0.05"
              value={params['ionquant.locprob'] ?? '0.75'}
              onChange={(v) => onParamChange('ionquant.locprob', v)}
            />
          </div>
        </SectionCard>
      )}

      {/* SUB-TAB 2: DDA ISOBARIC (TMT-Integrator 6.4.2 + Hyperplexing) */}
      {subTab === 'isobaric' && (
        <SectionCard
          title="TMT-Integrator 6.4.2 — Multiplexed Isobaric Labeling (TMT-6..35, Astral ZOOM-HR, iTRAQ & Hyperplexing)"
          rightSlot={
            <BoolCheck
              strong
              label="Run DDA Isobaric Quantification (TMT-Integrator)"
              propKey="tmtintegrator.run-tmtintegrator"
              checked={runTmt}
              onChange={enableTmt}
            />
          }
          disabled={!runTmt}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <FieldSelect
              label="Isobaric Multiplex Kit"
              propKey="tmtintegrator.channel_num"
              value={channelSet}
              options={Object.keys(quantLabels).map((k) => ({
                label: `${k} (${quantLabels[k].channels.length} ch, +${quantLabels[k].mass} Da)`,
                value: k,
              }))}
              onChange={(v) => {
                onParamChange('tmtintegrator.channel_num', v);
                populateDefaultChannels(v);
              }}
            />
            <FieldSelect
              label="Quantification MS Level"
              propKey="tmtintegrator.quant_level"
              value={params['tmtintegrator.quant_level'] ?? '2'}
              options={[
                { label: 'MS2 (2)', value: '2' },
                { label: 'MS3 / SPS-MS3 (3)', value: '3' },
                { label: 'Orbitrap Astral ZOOM-HR (4)', value: '4' },
              ]}
              onChange={(v) => onParamChange('tmtintegrator.quant_level', v)}
            />
            <FieldSelect
              label="Reference Sample Mode"
              propKey="tmtintegrator.add_Ref"
              value={params['tmtintegrator.add_Ref'] ?? '-1'}
              options={[
                { label: 'Reference / Bridge sample (-1)', value: '-1' },
                { label: 'Virtual reference (1)', value: '1' },
              ]}
              onChange={(v) => onParamChange('tmtintegrator.add_Ref', v)}
            />
            <FieldInput
              label="Bridge / Reference Sample Tag"
              propKey="tmtintegrator.ref_tag"
              value={refTag}
              onChange={(v) => onParamChange('tmtintegrator.ref_tag', v)}
              placeholder="Bridge or Pool"
            />

            <FieldSelect
              label="Normalization"
              propKey="tmtintegrator.prot_norm"
              value={params['tmtintegrator.prot_norm'] ?? '1'}
              options={[
                { label: 'None (0)', value: '0' },
                { label: 'MD (median centering) (1)', value: '1' },
                { label: 'GN (median + variance scaling) (2)', value: '2' },
                { label: 'All normalizations (-1)', value: '-1' },
              ]}
              onChange={(v) => onParamChange('tmtintegrator.prot_norm', v)}
            />
            <FieldSelect
              label="Group By Summarization Level"
              propKey="tmtintegrator.groupby"
              value={params['tmtintegrator.groupby'] ?? '-1'}
              options={[
                { label: 'All levels (-1)', value: '-1' },
                { label: 'Gene level (0)', value: '0' },
                { label: 'Protein (1)', value: '1' },
                { label: 'Peptide sequence (2)', value: '2' },
                { label: 'Multiple PTM sites (3)', value: '3' },
                { label: 'Single PTM site (4)', value: '4' },
              ]}
              onChange={(v) => onParamChange('tmtintegrator.groupby', v)}
            />
            <FieldInput
              label="PTM Modification Tag (none = Global)"
              propKey="tmtintegrator.mod_tag"
              value={params['tmtintegrator.mod_tag'] ?? 'none'}
              onChange={(v) => onParamChange('tmtintegrator.mod_tag', v)}
              placeholder="none or S(79.9663),T(79.9663),Y(79.9663)"
            />
            <FieldInput
              label="Min Site Localization Prob (-1 = Global)"
              propKey="tmtintegrator.min_site_prob"
              type="number"
              step="0.05"
              value={params['tmtintegrator.min_site_prob'] ?? '-1'}
              onChange={(v) => onParamChange('tmtintegrator.min_site_prob', v)}
            />
          </div>

          {/* MS1 + Isobaric Hyperplexing (New in FragPipe v25.0) */}
          <div className="mt-4 rounded-md border border-indigo-200 bg-indigo-50/30 p-3">
            <div className="mb-2 text-xs font-bold text-indigo-950">
              Hyperplexing (MS1 Precursor Mass Shift + Isobaric Reporter Channels — v25.0)
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <FieldInput
                label="Hyperplex Light Definition"
                propKey="tmtintegrator.hyper_light"
                value={params['tmtintegrator.hyper_light'] ?? ''}
                onChange={(v) => onParamChange('tmtintegrator.hyper_light', v)}
                placeholder="Optional e.g. K0;R0 or probe mass"
              />
              <FieldInput
                label="Hyperplex Medium Definition"
                propKey="tmtintegrator.hyper_medium"
                value={params['tmtintegrator.hyper_medium'] ?? ''}
                onChange={(v) => onParamChange('tmtintegrator.hyper_medium', v)}
                placeholder="Optional e.g. K4.025107;R6.020129"
              />
              <FieldInput
                label="Hyperplex Heavy Definition"
                propKey="tmtintegrator.hyper_heavy"
                value={params['tmtintegrator.hyper_heavy'] ?? ''}
                onChange={(v) => onParamChange('tmtintegrator.hyper_heavy', v)}
                placeholder="Optional e.g. K8.014199;R10.008269"
              />
            </div>
          </div>

          {/* TMT Channel Sample Annotation Editor */}
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-slate-800">
                  Channel Sample Annotation Editor (<code>{targetExp}/annotation.txt</code>)
                </h4>
                <p className="text-[11px] text-slate-500">
                  FragPipe headless writes an <code>annotation.txt</code> file per multiplex experiment mapping channels ({channels.slice(0, 4).join(', ')}...) to sample names.
                </p>
              </div>
              <button
                type="button"
                onClick={() => populateDefaultChannels()}
                className="inline-flex items-center gap-1.5 rounded-md bg-teal-600 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Auto-Fill {channelSet} Channels + Bridge
              </button>
            </div>

            {currentExpAnnot && currentExpAnnot.rows.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {currentExpAnnot.rows.map((row, idx) => (
                  <div key={row.channel} className="rounded border border-slate-200 bg-white p-2">
                    <div className="font-mono text-[11px] font-bold text-teal-700">{row.channel}</div>
                    <input
                      type="text"
                      value={row.sample}
                      onChange={(e) => {
                        const nextAnnots = tmtAnnotations.map((a) =>
                          a.experiment === currentExpAnnot.experiment
                            ? {
                                ...a,
                                rows: a.rows.map((r, i) =>
                                  i === idx ? { ...r, sample: e.target.value } : r
                                ),
                              }
                            : a
                        );
                        onTmtAnnotationsChange(nextAnnots);
                      }}
                      className="mt-1 w-full rounded border border-slate-300 px-1.5 py-0.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-3 text-xs text-slate-500">
                Click &ldquo;Auto-Fill {channelSet} Channels + Bridge&rdquo; to initialize sample labels.
              </p>
            )}
          </div>
        </SectionCard>
      )}

      {/* SUB-TAB 3: DIA (FragDIA 0.13.0 [Default] or DIA-NN + FragReporter 1.2.1) */}
      {subTab === 'dia' && (
        <div className="space-y-4">
          {runDia && !hasDiaManifestFiles && (
            <div className="flex items-center gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <strong>Manifest Data Type Notice:</strong> DIA Quantification is enabled, so ensure at least one LC-MS file in the Workflow tab manifest has Data Type <code>DIA</code> or <code>DIA-Quant</code>.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs">
            <BoolCheck
              strong
              label="Run DIA Quantification"
              propKey="dia.run-dia-quant"
              checked={runDia}
              onChange={enableDia}
            />
            <div className="flex flex-wrap items-center gap-5 text-xs font-semibold">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  disabled={!runDia}
                  checked={useFragDia}
                  onChange={() =>
                    onBatchParamsChange({
                      'fragdia.run-fragdia': 'true',
                      'diann.run-diann': 'false',
                    })
                  }
                  className="text-teal-600"
                />
                <span>FragDIA 0.13.0 (Bundled Native Rust Engine — Recommended)</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  disabled={!runDia}
                  checked={useDiann}
                  onChange={() =>
                    onBatchParamsChange({
                      'fragdia.run-fragdia': 'false',
                      'diann.run-diann': 'true',
                    })
                  }
                  className="text-teal-600"
                />
                <span>External DIA-NN (1.8.2–2.7) + FragReporter 1.2.1</span>
              </label>
            </div>
          </div>

          {useFragDia ? (
            <SectionCard
              title="FragDIA 0.13.0 — Bundled 2-Pass Library Refinement & Hybrid MS1+MS2 DIA Quantification"
              subtitle="Reads Thermo .raw, Bruker .d, and .mzML directly on Linux without Python or Mono."
              disabled={!runDia}
            >
              <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
                <FieldSelect
                  label="Intensity Quantification Mode"
                  propKey="fragdia.intensity-mode"
                  value={params['fragdia.intensity-mode'] ?? 'blend'}
                  options={[
                    { label: 'Hybrid MS1+MS2 (blend)', value: 'blend' },
                    { label: 'MS2 Fragments Only (ms2)', value: 'ms2' },
                    { label: 'MS1 Precursor Only (ms1)', value: 'ms1' },
                  ]}
                  onChange={(v) => onParamChange('fragdia.intensity-mode', v)}
                />
                <FieldInput
                  label="Precursor Tol (PPM)"
                  propKey="fragdia.precursor-tol"
                  type="number"
                  value={params['fragdia.precursor-tol'] ?? '10'}
                  onChange={(v) => onParamChange('fragdia.precursor-tol', v)}
                />
                <FieldInput
                  label="Fragment Tol (PPM)"
                  propKey="fragdia.fragment-tol"
                  type="number"
                  value={params['fragdia.fragment-tol'] ?? '20'}
                  onChange={(v) => onParamChange('fragdia.fragment-tol', v)}
                />
                <FieldInput
                  label="Global Precursor Q-Value"
                  propKey="fragdia.global-precursor-q"
                  type="number"
                  step="0.005"
                  value={params['fragdia.global-precursor-q'] ?? '0.01'}
                  onChange={(v) => onParamChange('fragdia.global-precursor-q', v)}
                />
                <FieldInput
                  label="Global Peptide Q-Value"
                  propKey="fragdia.global-peptide-q"
                  type="number"
                  step="0.005"
                  value={params['fragdia.global-peptide-q'] ?? '0.01'}
                  onChange={(v) => onParamChange('fragdia.global-peptide-q', v)}
                />
                <FieldInput
                  label="Global Protein Q-Value"
                  propKey="fragdia.global-protein-q"
                  type="number"
                  step="0.005"
                  value={params['fragdia.global-protein-q'] ?? '0.01'}
                  onChange={(v) => onParamChange('fragdia.global-protein-q', v)}
                />
              </div>

              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-6">
                <FieldInput
                  label="Run Precursor Q-Value"
                  propKey="fragdia.run-precursor-q"
                  type="number"
                  step="0.005"
                  value={params['fragdia.run-precursor-q'] ?? '0.01'}
                  onChange={(v) => onParamChange('fragdia.run-precursor-q', v)}
                />
                <FieldInput
                  label="Run Peptide Q-Value"
                  propKey="fragdia.run-peptide-q"
                  type="number"
                  step="0.005"
                  value={params['fragdia.run-peptide-q'] ?? '0.01'}
                  onChange={(v) => onParamChange('fragdia.run-peptide-q', v)}
                />
                <FieldInput
                  label="Run Protein Q-Value"
                  propKey="fragdia.run-protein-q"
                  type="number"
                  step="0.005"
                  value={params['fragdia.run-protein-q'] ?? '0.05'}
                  onChange={(v) => onParamChange('fragdia.run-protein-q', v)}
                />
                <FieldInput
                  label="PTM Mod Tag (Phospho / Ubiq)"
                  propKey="fragdia.mod-tag"
                  value={params['fragdia.mod-tag'] ?? ''}
                  onChange={(v) => onParamChange('fragdia.mod-tag', v)}
                  placeholder="e.g. STY:79.96633"
                />
                <FieldInput
                  label="Min Site Localization Prob"
                  propKey="fragdia.min-site-prob"
                  type="number"
                  step="0.05"
                  value={params['fragdia.min-site-prob'] ?? '0.75'}
                  onChange={(v) => onParamChange('fragdia.min-site-prob', v)}
                />
                <FieldInput
                  label="External Spectral Library"
                  propKey="fragdia.library"
                  value={params['fragdia.library'] ?? ''}
                  onChange={(v) => onParamChange('fragdia.library', v)}
                  placeholder="(use Library Builder output)"
                />
              </div>

              <div className="mt-3 flex flex-wrap gap-6 border-t border-slate-100 pt-3">
                <BoolCheck
                  strong
                  label="2-Pass Library Refinement"
                  propKey="fragdia.two-pass"
                  checked={params['fragdia.two-pass'] !== 'false'}
                  onChange={(c) => onParamChange('fragdia.two-pass', c ? 'true' : 'false')}
                />
                <BoolCheck
                  label="Automatic Mass Tolerance Optimization"
                  propKey="fragdia.auto-tol"
                  checked={params['fragdia.auto-tol'] !== 'false'}
                  onChange={(c) => onParamChange('fragdia.auto-tol', c ? 'true' : 'false')}
                />
                <BoolCheck
                  label="MaxLFQ Rollup"
                  propKey="fragdia.maxlfq"
                  checked={params['fragdia.maxlfq'] !== 'false'}
                  onChange={(c) => onParamChange('fragdia.maxlfq', c ? 'true' : 'false')}
                />
                <BoolCheck
                  label="Cross-Run Normalization"
                  propKey="fragdia.normalization"
                  checked={params['fragdia.normalization'] !== 'false'}
                  onChange={(c) => onParamChange('fragdia.normalization', c ? 'true' : 'false')}
                />
                <BoolCheck
                  label="Export MSstats Input"
                  propKey="fragdia.generate-msstats"
                  checked={params['fragdia.generate-msstats'] === 'true'}
                  onChange={(c) => onParamChange('fragdia.generate-msstats', c ? 'true' : 'false')}
                />
              </div>

              {/* Multiplexed DIA (plexDIA: SILAC / mTRAQ / Dimethyl) */}
              <div className="mt-4 rounded-md border border-teal-200 bg-teal-50/30 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <BoolCheck
                    strong
                    label="Multiplexed DIA (plexDIA — SILAC / mTRAQ / Dimethyl)"
                    propKey="fragdia.run-plex"
                    checked={runDiaPlex}
                    onChange={(c) => onParamChange('fragdia.run-plex', c ? 'true' : 'false')}
                  />
                  {runDiaPlex && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-slate-600">Quick Label Presets:</span>
                      <button
                        type="button"
                        onClick={() =>
                          onBatchParamsChange({
                            'fragdia.light': 'K0;R0',
                            'fragdia.medium': 'K4.025107;R6.020129',
                            'fragdia.heavy': 'K8.014199;R10.008269',
                          })
                        }
                        className="rounded bg-white px-2 py-0.5 font-semibold text-teal-800 ring-1 ring-teal-300 hover:bg-teal-100"
                      >
                        SILAC (K0/R0, K4/R6, K8/R10)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onBatchParamsChange({
                            'fragdia.light': 'n140.094963;K140.094963',
                            'fragdia.medium': 'n144.102063;K144.102063',
                            'fragdia.heavy': 'n148.109162;K148.109162',
                          })
                        }
                        className="rounded bg-white px-2 py-0.5 font-semibold text-teal-800 ring-1 ring-teal-300 hover:bg-teal-100"
                      >
                        mTRAQ (Δ0 / Δ4 / Δ8)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onBatchParamsChange({
                            'fragdia.light': 'n28.0313;K28.0313',
                            'fragdia.medium': 'n32.0564;K32.0564',
                            'fragdia.heavy': 'n36.0757;K36.0757',
                          })
                        }
                        className="rounded bg-white px-2 py-0.5 font-semibold text-teal-800 ring-1 ring-teal-300 hover:bg-teal-100"
                      >
                        Dimethyl (28 / 32 / 36)
                      </button>
                    </div>
                  )}
                </div>

                {runDiaPlex && (
                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-5">
                    <FieldInput
                      label="Light Channel Tags"
                      propKey="fragdia.light"
                      value={params['fragdia.light'] ?? ''}
                      onChange={(v) => onParamChange('fragdia.light', v)}
                      placeholder="K0;R0"
                    />
                    <FieldInput
                      label="Medium Channel Tags"
                      propKey="fragdia.medium"
                      value={params['fragdia.medium'] ?? ''}
                      onChange={(v) => onParamChange('fragdia.medium', v)}
                      placeholder="K4.025107;R6.020129"
                    />
                    <FieldInput
                      label="Heavy Channel Tags"
                      propKey="fragdia.heavy"
                      value={params['fragdia.heavy'] ?? ''}
                      onChange={(v) => onParamChange('fragdia.heavy', v)}
                      placeholder="K8.014199;R10.008269"
                    />
                    <FieldSelect
                      label="Channel Normalization"
                      propKey="fragdia.channel-normalization"
                      value={params['fragdia.channel-normalization'] ?? 'channel'}
                      options={[
                        { label: 'Per Channel (channel)', value: 'channel' },
                        { label: 'Per File (file)', value: 'file' },
                      ]}
                      onChange={(v) => onParamChange('fragdia.channel-normalization', v)}
                    />
                    <FieldInput
                      label="Channel Q-Value"
                      propKey="fragdia.channel-q"
                      type="number"
                      step="0.005"
                      value={params['fragdia.channel-q'] ?? '0.01'}
                      onChange={(v) => onParamChange('fragdia.channel-q', v)}
                    />
                  </div>
                )}
              </div>
            </SectionCard>
          ) : (
            <SectionCard
              title="External DIA-NN (1.8.2–2.7) + FragReporter 1.2.1"
              subtitle="Optional external DIA-NN binary path (configured per container/machine; excluded from portable .workflow exports)."
              disabled={!runDia}
            >
              <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                <FieldInput
                  label="DIA-NN Executable Path (Container)"
                  propKey="diann.executable-path"
                  value={params['diann.executable-path'] ?? '/opt/diann/2.0/diann-linux'}
                  onChange={(v) => onParamChange('diann.executable-path', v)}
                />
                <FieldSelect
                  label="LC Quantification Strategy"
                  propKey="diann.quantification-strategy"
                  value={params['diann.quantification-strategy'] ?? '3'}
                  options={[
                    { label: 'Any LC (high accuracy) (0)', value: '0' },
                    { label: 'Any LC (high precision) (1)', value: '1' },
                    { label: 'Robust LC (high accuracy) (2)', value: '2' },
                    { label: 'Robust LC (high precision) (3)', value: '3' },
                  ]}
                  onChange={(v) => onParamChange('diann.quantification-strategy', v)}
                />
                <FieldSelect
                  label="QuantUMS Algorithm"
                  propKey="diann.quantification-strategy-2"
                  value={params['diann.quantification-strategy-2'] ?? '2'}
                  options={[
                    { label: 'Legacy (direct) (0)', value: '0' },
                    { label: 'QuantUMS (high accuracy) (1)', value: '1' },
                    { label: 'QuantUMS (high precision) (2)', value: '2' },
                  ]}
                  onChange={(v) => onParamChange('diann.quantification-strategy-2', v)}
                />
                <FieldInput
                  label="External Spectral Library"
                  propKey="diann.library"
                  value={params['diann.library'] ?? ''}
                  onChange={(v) => onParamChange('diann.library', v)}
                  placeholder="(use Library Builder output)"
                />
              </div>

              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-4">
                <FieldInput
                  label="Global Precursor Q-Value"
                  propKey="diann.global-precursor-qvalue"
                  type="number"
                  step="0.005"
                  value={params['diann.global-precursor-qvalue'] ?? '0.01'}
                  onChange={(v) => onParamChange('diann.global-precursor-qvalue', v)}
                />
                <FieldInput
                  label="Global Protein Q-Value"
                  propKey="diann.global-protein-qvalue"
                  type="number"
                  step="0.005"
                  value={params['diann.global-protein-qvalue'] ?? '0.01'}
                  onChange={(v) => onParamChange('diann.global-protein-qvalue', v)}
                />
                <FieldInput
                  label="PTM Mod Tag"
                  propKey="diann.mod-tag"
                  value={params['diann.mod-tag'] ?? ''}
                  onChange={(v) => onParamChange('diann.mod-tag', v)}
                  placeholder="e.g. S:79.96633,T:79.96633,Y:79.96633"
                />
                <FieldInput
                  label="Extra DIA-NN CLI Flags"
                  propKey="diann.cmd-opts"
                  value={params['diann.cmd-opts'] ?? ''}
                  onChange={(v) => onParamChange('diann.cmd-opts', v)}
                />
              </div>
            </SectionCard>
          )}
        </div>
      )}

      <RawNamespaceParamsAccordion
        tabId="quant"
        title="All Quant (IonQuant, TMT-Integrator, FragDIA & DIA-NN) .workflow Parameters"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};

/* ---------------- TAB 12: SPECIAL REPORTS (TabReports.java — GlycoReporter, FPOP-Reporter & PTM-Shepherd) ---------------- */
export const SpecialReportsTabView: React.FC<{
  currentPreset: string;
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  onBatchParamsChange: (u: Record<string, string>) => void;
  schemaParams: ParameterSchema[];
}> = ({
  currentPreset,
  params,
  basePresetParams,
  onParamChange,
  onBatchParamsChange,
  schemaParams,
}) => {
  const runGlycoRep = params['glycoreporter.run-glycoreporter'] === 'true';
  const runFpopRep = params['fpopreporter.run-fpopreporter'] === 'true';
  const runShepherd = params['ptmshepherd.run-shepherd'] === 'true';

  const [subTab, setSubTab] = useState<'glyco' | 'fpop' | 'ptmshepherd'>(() => {
    if (runGlycoRep) return 'glyco';
    if (runFpopRep) return 'fpop';
    return 'ptmshepherd';
  });

  useEffect(() => {
    if (params['glycoreporter.run-glycoreporter'] === 'true') {
      setSubTab('glyco');
    } else if (params['fpopreporter.run-fpopreporter'] === 'true') {
      setSubTab('fpop');
    } else if (params['ptmshepherd.run-shepherd'] === 'true') {
      setSubTab('ptmshepherd');
    }
  }, [
    currentPreset,
    params['glycoreporter.run-glycoreporter'],
    params['fpopreporter.run-fpopreporter'],
    params['ptmshepherd.run-shepherd'],
  ]);

  const unitOpts = [
    { label: 'Da (0)', value: '0' },
    { label: 'PPM (1)', value: '1' },
  ];

  const selectGlycoMode = (mode: 'auto' | 'lfq' | 'tmt' | 'dia') => {
    onBatchParamsChange({
      'glycoreporter.mode_auto': mode === 'auto' ? 'true' : 'false',
      'glycoreporter.mode_lfq': mode === 'lfq' ? 'true' : 'false',
      'glycoreporter.mode_tmt': mode === 'tmt' ? 'true' : 'false',
      'glycoreporter.mode_dia': mode === 'dia' ? 'true' : 'false',
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 shadow-xs">
        <button
          type="button"
          onClick={() => setSubTab('glyco')}
          className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-bold transition ${
            subTab === 'glyco'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <span>Glyco / GlycoReporter 0.3.2</span>
          {runGlycoRep && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('fpop')}
          className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-bold transition ${
            subTab === 'fpop'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <span>FPOP / FPOP-Reporter 0.3.1</span>
          {runFpopRep && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('ptmshepherd')}
          className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-bold transition ${
            subTab === 'ptmshepherd'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <span>Open Search / PTM-Shepherd 3.2.1</span>
          {runShepherd && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
        </button>
      </div>

      {subTab === 'glyco' && (
        <SectionCard
          title="GlycoReporter 0.3.2 — Unified Glycopeptide & Glycosite Quantitative Rollup (LFQ / TMT / DIA)"
          rightSlot={
            <BoolCheck
              strong
              label="Run GlycoReporter"
              propKey="glycoreporter.run-glycoreporter"
              checked={runGlycoRep}
              onChange={(c) =>
                onParamChange('glycoreporter.run-glycoreporter', c ? 'true' : 'false')
              }
            />
          }
          disabled={!runGlycoRep}
        >
          <div className="mb-3 flex flex-wrap items-center gap-5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold">
            <span className="text-slate-700">Quantification Input Mode:</span>
            {(
              [
                ['auto', 'Auto-detect from Quant tab'],
                ['lfq', 'DDA MS1 / LFQ'],
                ['tmt', 'DDA Isobaric / TMT'],
                ['dia', 'DIA (FragDIA / DIA-NN)'],
              ] as const
            ).map(([m, lbl]) => (
              <label key={m} className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  checked={params[`glycoreporter.mode_${m}`] === 'true'}
                  onChange={() => selectGlycoMode(m)}
                  className="text-teal-600"
                />
                <span>{lbl}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <FieldInput
              label="Additional Glycan Q-Value"
              propKey="glycoreporter.additional_glycan_qval"
              type="number"
              step="0.005"
              value={params['glycoreporter.additional_glycan_qval'] ?? '0.01'}
              onChange={(v) => onParamChange('glycoreporter.additional_glycan_qval', v)}
            />
            <FieldInput
              label="O-Pair Confidence Filter"
              propKey="glycoreporter.confidence_filter"
              value={params['glycoreporter.confidence_filter'] ?? 'None'}
              onChange={(v) => onParamChange('glycoreporter.confidence_filter', v)}
            />
            <FieldInput
              label="MBG Filter"
              propKey="glycoreporter.mbg_filter"
              value={params['glycoreporter.mbg_filter'] ?? 'None'}
              onChange={(v) => onParamChange('glycoreporter.mbg_filter', v)}
            />
            <div className="flex flex-col justify-center gap-1.5 pt-2">
              <BoolCheck
                label="DIA Quant MS2"
                propKey="glycoreporter.dia_quant_ms2"
                checked={params['glycoreporter.dia_quant_ms2'] !== 'false'}
                onChange={(c) =>
                  onParamChange('glycoreporter.dia_quant_ms2', c ? 'true' : 'false')
                }
              />
              <BoolCheck
                label="Allow Non-Sequon N-Glycans"
                propKey="glycoreporter.no_nglyc_sequon"
                checked={params['glycoreporter.no_nglyc_sequon'] === 'true'}
                onChange={(c) =>
                  onParamChange('glycoreporter.no_nglyc_sequon', c ? 'true' : 'false')
                }
              />
            </div>
          </div>
        </SectionCard>
      )}

      {subTab === 'fpop' && (
        <SectionCard
          title="FPOP-Reporter 0.3.1 — Fast Photochemical Oxidation of Proteins Quantification"
          subtitle="Native Java replacement for legacy R/CoadaptR FPOP scripts in FragPipe v25.0."
          rightSlot={
            <BoolCheck
              strong
              label="Run FPOP-Reporter"
              propKey="fpopreporter.run-fpopreporter"
              checked={runFpopRep}
              onChange={(c) =>
                onParamChange('fpopreporter.run-fpopreporter', c ? 'true' : 'false')
              }
            />
          }
          disabled={!runFpopRep}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <FieldInput
              label="FPOP Modification Set"
              propKey="fpopreporter.fpop_mods"
              value={params['fpopreporter.fpop_mods'] ?? 'Hydroxyl radical (OH)'}
              onChange={(v) => onParamChange('fpopreporter.fpop_mods', v)}
            />
            <FieldInput
              label="Report Metric"
              propKey="fpopreporter.report_metric"
              value={params['fpopreporter.report_metric'] ?? 'Extent of modification (EOM)'}
              onChange={(v) => onParamChange('fpopreporter.report_metric', v)}
            />
            <FieldInput
              label="Charge State Aggregation"
              propKey="fpopreporter.charge_states"
              value={params['fpopreporter.charge_states'] ?? 'Sum all charge states'}
              onChange={(v) => onParamChange('fpopreporter.charge_states', v)}
            />
            <FieldInput
              label="Irradiated Sample Label"
              propKey="fpopreporter.sample_label"
              value={params['fpopreporter.sample_label'] ?? ''}
              onChange={(v) => onParamChange('fpopreporter.sample_label', v)}
              placeholder="Optional sample group filter"
            />
            <FieldInput
              label="No-Laser Background Label"
              propKey="fpopreporter.background_label"
              value={params['fpopreporter.background_label'] ?? ''}
              onChange={(v) => onParamChange('fpopreporter.background_label', v)}
              placeholder="Optional control group filter"
            />
            <FieldInput
              label="Min Site Localization Probability"
              propKey="fpopreporter.min_site_prob"
              type="number"
              step="0.05"
              value={params['fpopreporter.min_site_prob'] ?? '0.0'}
              onChange={(v) => onParamChange('fpopreporter.min_site_prob', v)}
            />
          </div>
        </SectionCard>
      )}

      {subTab === 'ptmshepherd' && (
        <SectionCard
          title="PTM-Shepherd 3.2.1 — Open/Offset-Search Modification Characterization & Diagnostic Ion Mining"
          rightSlot={
            <BoolCheck
              strong
              label="Run PTM-Shepherd"
              propKey="ptmshepherd.run-shepherd"
              checked={runShepherd}
              onChange={(c) => onParamChange('ptmshepherd.run-shepherd', c ? 'true' : 'false')}
            />
          }
          disabled={!runShepherd}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
            <FieldInput
              label="Peak Picking Width"
              propKey="ptmshepherd.peakpicking_width"
              type="number"
              step="any"
              value={params['ptmshepherd.peakpicking_width'] ?? '0.002'}
              onChange={(v) => onParamChange('ptmshepherd.peakpicking_width', v)}
            />
            <FieldSelect
              label="Peak Picking Units"
              propKey="ptmshepherd.peakpicking_mass_units"
              value={params['ptmshepherd.peakpicking_mass_units'] ?? '0'}
              options={unitOpts}
              onChange={(v) => onParamChange('ptmshepherd.peakpicking_mass_units', v)}
            />
            <FieldInput
              label="Minimum PSMs per Peak"
              propKey="ptmshepherd.peakpicking_minPsm"
              type="number"
              value={params['ptmshepherd.peakpicking_minPsm'] ?? '10'}
              onChange={(v) => onParamChange('ptmshepherd.peakpicking_minPsm', v)}
            />
            <FieldInput
              label="Precursor Tolerance"
              propKey="ptmshepherd.precursor_tol"
              type="number"
              step="any"
              value={params['ptmshepherd.precursor_tol'] ?? '0.01'}
              onChange={(v) => onParamChange('ptmshepherd.precursor_tol', v)}
            />
            <FieldSelect
              label="Precursor Units"
              propKey="ptmshepherd.precursor_mass_units"
              value={params['ptmshepherd.precursor_mass_units'] ?? '0'}
              options={unitOpts}
              onChange={(v) => onParamChange('ptmshepherd.precursor_mass_units', v)}
            />
            <FieldInput
              label="Annotation Tolerance (Da)"
              propKey="ptmshepherd.annotation_tol"
              type="number"
              step="0.001"
              value={params['ptmshepherd.annotation_tol'] ?? '0.01'}
              onChange={(v) => onParamChange('ptmshepherd.annotation_tol', v)}
            />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-4">
            <FieldInput
              label="Localization Allowed Residues"
              propKey="ptmshepherd.localization_allowed_res"
              value={params['ptmshepherd.localization_allowed_res'] ?? ''}
              onChange={(v) => onParamChange('ptmshepherd.localization_allowed_res', v)}
              placeholder="all (or STY, N, K)"
            />
            <FieldInput
              label="Diagnostic Ions"
              propKey="ptmshepherd.diag_ions"
              value={params['ptmshepherd.diag_ions'] ?? ''}
              onChange={(v) => onParamChange('ptmshepherd.diag_ions', v)}
            />
            <FieldInput
              label="Remainder Masses"
              propKey="ptmshepherd.remainder_masses"
              value={params['ptmshepherd.remainder_masses'] ?? ''}
              onChange={(v) => onParamChange('ptmshepherd.remainder_masses', v)}
            />
            <FieldInput
              label="Custom VarMod Masses"
              propKey="ptmshepherd.varmod_masses"
              value={params['ptmshepherd.varmod_masses'] ?? ''}
              onChange={(v) => onParamChange('ptmshepherd.varmod_masses', v)}
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-6 border-t border-slate-100 pt-3">
            <BoolCheck
              label="Annotate UniMod"
              propKey="ptmshepherd.annotation-unimod"
              checked={params['ptmshepherd.annotation-unimod'] === 'true'}
              onChange={(c) =>
                onParamChange('ptmshepherd.annotation-unimod', c ? 'true' : 'false')
              }
            />
            <BoolCheck
              label="Annotate Common Mass Shifts"
              propKey="ptmshepherd.annotation-common"
              checked={params['ptmshepherd.annotation-common'] === 'true'}
              onChange={(c) =>
                onParamChange('ptmshepherd.annotation-common', c ? 'true' : 'false')
              }
            />
            <BoolCheck
              label="Annotate Glyco"
              propKey="ptmshepherd.annotation-glyco"
              checked={params['ptmshepherd.annotation-glyco'] === 'true'}
              onChange={(c) => onParamChange('ptmshepherd.annotation-glyco', c ? 'true' : 'false')}
            />
            <BoolCheck
              label="Use MSFragger Localization"
              propKey="ptmshepherd.use_msfragger_localization"
              checked={params['ptmshepherd.use_msfragger_localization'] === 'true'}
              onChange={(c) =>
                onParamChange('ptmshepherd.use_msfragger_localization', c ? 'true' : 'false')
              }
            />
            <BoolCheck
              label="Diagnostic Ion Mining"
              propKey="ptmshepherd.run_diagmine_mode"
              checked={params['ptmshepherd.run_diagmine_mode'] === 'true'}
              onChange={(c) => onParamChange('ptmshepherd.run_diagmine_mode', c ? 'true' : 'false')}
            />
            <BoolCheck
              label="Diagnostic Ion Extraction"
              propKey="ptmshepherd.run_diagextract_mode"
              checked={params['ptmshepherd.run_diagextract_mode'] === 'true'}
              onChange={(c) =>
                onParamChange('ptmshepherd.run_diagextract_mode', c ? 'true' : 'false')
              }
            />
          </div>
        </SectionCard>
      )}

      <RawNamespaceParamsAccordion
        tabId="special-reports"
        title="All Special Reports (GlycoReporter, FPOP-Reporter & PTM-Shepherd) .workflow Parameters"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};

/* ---------------- TAB 14: DOWNSTREAM (SAINTexpress 3.6.1, FragViz 0.6.10 & FragPipe-Analyst) ---------------- */
export const DownstreamTabView: React.FC<{
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  schemaParams: ParameterSchema[];
}> = ({ params, basePresetParams, onParamChange, schemaParams }) => {
  const runSaint = params['saintexpress.run-saint-express'] === 'true';

  return (
    <div className="space-y-4">
      <SectionCard
        title="SAINTexpress 3.6.1 — Affinity Purification / Proximity Labeling Interactome Scoring"
        rightSlot={
          <BoolCheck
            strong
            label="Run SAINTexpress"
            propKey="saintexpress.run-saint-express"
            checked={runSaint}
            onChange={(c) =>
              onParamChange('saintexpress.run-saint-express', c ? 'true' : 'false')
            }
          />
        }
        disabled={!runSaint}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <FieldInput
            label="Max Replicates"
            propKey="saintexpress.max-replicates"
            type="number"
            value={params['saintexpress.max-replicates'] ?? '10'}
            onChange={(v) => onParamChange('saintexpress.max-replicates', v)}
          />
          <FieldInput
            label="Virtual Controls"
            propKey="saintexpress.virtual-controls"
            type="number"
            value={params['saintexpress.virtual-controls'] ?? '100'}
            onChange={(v) => onParamChange('saintexpress.virtual-controls', v)}
          />
          <FieldInput
            label="Additional SAINTexpress CLI Options"
            propKey="saintexpress.cmd-opts"
            value={params['saintexpress.cmd-opts'] ?? ''}
            onChange={(v) => onParamChange('saintexpress.cmd-opts', v)}
          />
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <SectionCard
          title="FragViz 0.6.10 — Automated QC Summary PDF & Portable .fragviz Spectrum Projects"
          subtitle="Replaces PDV in FragPipe v25.0 and automatically produces fragpipe-report.pdf at the end of every run."
        >
          <p className="text-xs leading-relaxed text-slate-600">
            FragViz generates <code>fragpipe-report.pdf</code> and optional self-contained{' '}
            <code>.fragviz</code> spectrum viewer bundles (configurable on the <strong>Run</strong>{' '}
            tab via <code>tab-run.save_fragviz_project</code> and{' '}
            <code>tab-run.export_matched_fragments</code>), which are automatically staged back to
            FGCZ B-Fabric as Workunit resources.
          </p>
        </SectionCard>

        <SectionCard
          title="FragPipe-Analyst & MSstats Statistical Handoff"
          subtitle="Differential abundance, volcano plots, PCA, and imputation directly from staged B-Fabric tables."
        >
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <a
              href="https://fragpipe-analyst.nesvilab.org/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-50 px-3 py-1.5 font-semibold text-teal-800 ring-1 ring-teal-200 hover:bg-teal-100"
            >
              Open FragPipe-Analyst
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href="https://fragpipe.nesvilab.org/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-200"
            >
              FragPipe v25.0 Documentation
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </SectionCard>
      </div>

      <RawNamespaceParamsAccordion
        tabId="downstream"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};

/* ---------------- GENERIC SCHEMA TAB (TAB 11: SKYLINE) ---------------- */
export const GenericSchemaTabView: React.FC<{
  tabId: string;
  title: string;
  subtitle: string;
  masterToggleKey?: string;
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  schemaParams: ParameterSchema[];
}> = ({
  tabId,
  title,
  subtitle,
  masterToggleKey,
  params,
  basePresetParams,
  onParamChange,
  schemaParams,
}) => (
  <div className="space-y-4">
    <SectionCard
      title={title}
      subtitle={subtitle}
      rightSlot={
        masterToggleKey ? (
          <BoolCheck
            strong
            label="Enable Module"
            propKey={masterToggleKey}
            checked={params[masterToggleKey] === 'true'}
            onChange={(c) => onParamChange(masterToggleKey, c ? 'true' : 'false')}
          />
        ) : undefined
      }
    >
      <p className="text-xs text-slate-600">
        All FragPipe v25.0 parameters for this module are editable below and serialize directly into the generated <code>.workflow</code> file.
      </p>
    </SectionCard>

    <RawNamespaceParamsAccordion
      tabId={tabId}
      defaultOpen
      title={`All ${title} .workflow Parameters`}
      schemaParams={schemaParams}
      params={params}
      basePresetParams={basePresetParams}
      onParamChange={onParamChange}
    />
  </div>
);
