import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  FilePlus,
  FolderDown,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BfabricInputResource,
  ManifestRow,
  ParameterSchema,
  TabConfiguredGroup,
  WorkflowSummary,
} from '../types';
import { BoolCheck, FieldInput, RawNamespaceParamsAccordion, SectionCard } from './ParamControls';

const DATA_TYPES = ['DDA', 'DDA+', 'DIA', 'GPF-DIA', 'DIA-Quant', 'DIA-Lib'] as const;

const QUICK_WORKFLOW_PILLS = [
  'LFQ-MBR',
  'Basic-Search',
  'LFQ-phospho',
  'DIA_SpecLib_Quant',
  'DIA_SpecLib_Quant_diaPASEF',
  'TMT16',
  'TMT16-phospho',
  'Open',
  'Mass-Offset-CommonPTMs',
  'SILAC3',
  'Nonspecific-HLA',
  'glyco-N-HCD',
];

function checkFilenameWarning(path: string): string | null {
  const parts = path.replace(/\\/g, '/').split('/');
  const fn = parts[parts.length - 1] || '';
  const issues: string[] = [];
  if (fn.includes(' ')) issues.push('contains spaces');
  if ((fn.match(/\./g) || []).length > 1) issues.push('multiple dots');
  if (/[^\x00-\x7F]/.test(path)) issues.push('non-ASCII chars');
  return issues.length > 0 ? `FragPipe warning: ${issues.join(', ')}` : null;
}

export const TabWorkflowView: React.FC<{
  workflows: WorkflowSummary[];
  currentPreset: string;
  presetLoading: boolean;
  cleanDescription: string;
  recommendedDataType: string;
  configuredGroups: TabConfiguredGroup[];
  customizedCount: number;
  onLoadPreset: (name: string) => void;
  onJumpToTab: (tabId: string) => void;
  onImportWorkflowText: (text: string, name: string) => void;
  onExportWorkflow: () => void;
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (key: string, val: string) => void;
  threads: number;
  onThreadsChange: (n: number) => void;
  ramGb: number;
  onRamGbChange: (n: number) => void;
  manifest: ManifestRow[];
  onManifestChange: (rows: ManifestRow[]) => void;
  onImportManifestText: (text: string) => void;
  onExportManifest: () => void;
  bfabricResources: BfabricInputResource[];
  containerId: number;
  schemaParams: ParameterSchema[];
}> = ({
  workflows,
  currentPreset,
  presetLoading,
  cleanDescription,
  recommendedDataType,
  configuredGroups,
  customizedCount,
  onLoadPreset,
  onJumpToTab,
  onImportWorkflowText,
  onExportWorkflow,
  params,
  basePresetParams,
  onParamChange,
  threads,
  onThreadsChange,
  ramGb,
  onRamGbChange,
  manifest,
  onManifestChange,
  onImportManifestText,
  onExportManifest,
  bfabricResources,
  containerId,
  schemaParams,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showConfiguredMatrix, setShowConfiguredMatrix] = useState<boolean>(true);
  const [showBfabricModal, setShowBfabricModal] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [bulkExpInput, setBulkExpInput] = useState('');
  const wfUploadRef = useRef<HTMLInputElement>(null);
  const manifestUploadRef = useRef<HTMLInputElement>(null);

  const categories = useMemo(() => {
    const set = new Set(workflows.map((w) => w.category));
    return ['ALL', ...Array.from(set)];
  }, [workflows]);

  const filteredWorkflows = useMemo(() => {
    const base =
      categoryFilter === 'ALL'
        ? workflows
        : workflows.filter((w) => w.category === categoryFilter);
    // Always keep currentPreset present in <select> options so it never visually desyncs!
    if (!base.some((w) => w.name === currentPreset)) {
      const curObj = workflows.find((w) => w.name === currentPreset);
      if (curObj) return [curObj, ...base];
    }
    return base;
  }, [workflows, categoryFilter, currentPreset]);

  const activeSummary = useMemo(
    () => workflows.find((w) => w.name === currentPreset),
    [workflows, currentPreset]
  );

  const totalConfiguredParams = useMemo(
    () => configuredGroups.reduce((acc, g) => acc + g.items.length, 0),
    [configuredGroups]
  );

  // Check if manifest data types mismatch the workflow's expected acquisition mode
  const mismatchedDataTypeCount = useMemo(() => {
    if (manifest.length === 0) return 0;
    if (recommendedDataType === 'DIA') {
      return manifest.filter((r) => !r.dataType.startsWith('DIA') && r.dataType !== 'GPF-DIA').length;
    }
    return manifest.filter((r) => r.dataType !== recommendedDataType).length;
  }, [manifest, recommendedDataType]);

  // FragPipe TabWorkflow batch helpers
  const assignConsecutiveExperiments = () => {
    onManifestChange(manifest.map((r, idx) => ({ ...r, experiment: `exp${idx + 1}` })));
  };

  const assignExperimentsByFilename = () => {
    onManifestChange(
      manifest.map((r) => {
        const base = r.path.replace(/\\/g, '/').split('/').pop() || 'exp';
        const stem = base.replace(/\.[^.]+$/, '');
        const tokens = stem.split('_');
        const guess = tokens.length >= 3 ? tokens[tokens.length - 2] : stem;
        return { ...r, experiment: guess.replace(/[^A-Za-z0-9_]/g, '_') };
      })
    );
  };

  const assignExperimentsByParentDir = () => {
    onManifestChange(
      manifest.map((r) => {
        const segs = r.path.replace(/\\/g, '/').split('/').filter(Boolean);
        const parent = segs.length >= 2 ? segs[segs.length - 2] : 'exp1';
        return { ...r, experiment: parent.replace(/[^A-Za-z0-9_]/g, '_') };
      })
    );
  };

  const assignConsecutiveReplicatesByExp = () => {
    const counters: Record<string, number> = {};
    onManifestChange(
      manifest.map((r) => {
        const key = r.experiment || '__default__';
        counters[key] = (counters[key] || 0) + 1;
        return { ...r, bioreplicate: counters[key] };
      })
    );
  };

  const setAllDataType = (dt: string) => {
    onManifestChange(manifest.map((r) => ({ ...r, dataType: dt })));
  };

  const importAllContainerResources = () => {
    const existingPaths = new Set(manifest.map((m) => m.path));
    const additions: ManifestRow[] = bfabricResources
      .filter((res) => !existingPaths.has(res.staged_path))
      .map((res) => ({
        path: res.staged_path,
        experiment: res.suggested_experiment,
        bioreplicate: res.suggested_bioreplicate,
        dataType: res.suggested_data_type,
        bfabricResourceId: res.resource_id,
      }));
    onManifestChange([...manifest, ...additions]);
    setShowBfabricModal(false);
  };

  const isImMs = params['workflow.input.data-type.im-ms'] === 'true';

  return (
    <div className="space-y-4">
      {/* Panel 1: Workflows Preset Loader (Auto-applies immediately on selection just like TabWorkflow.java) */}
      <SectionCard
        title="Workflows — Select a FragPipe v24.0 Preset (Auto-Configures All Tabs)"
        subtitle="Selecting any workflow immediately applies all search, modification, validation, PTM/glyco, and quantification parameters across every tab."
        badge={
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-bold text-teal-900">
            <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" />
            {presetLoading ? `Loading ${currentPreset}...` : `Loaded: ${currentPreset}`}
          </span>
        }
        rightSlot={
          <div className="flex flex-wrap items-center gap-2">
            {customizedCount > 0 && (
              <button
                type="button"
                onClick={() => onLoadPreset(currentPreset)}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                title="Discard manual parameter tweaks and restore clean preset defaults"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset {customizedCount} Custom Edit(s)
              </button>
            )}
            <input
              ref={wfUploadRef}
              type="file"
              accept=".workflow,.txt,.properties"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const text = await file.text();
                onImportWorkflowText(text, file.name.replace(/\.workflow$/i, ''));
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => wfUploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload .workflow
            </button>
            <button
              type="button"
              onClick={onExportWorkflow}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Save .workflow
            </button>
          </div>
        }
      >
        {/* 1-Click Common Workflows Strip */}
        <div className="mb-3">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Quick-Load Popular Workflows:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_WORKFLOW_PILLS.filter((name) => workflows.some((w) => w.name === name)).map(
              (name) => {
                const isSelected = currentPreset === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => onLoadPreset(name)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      isSelected
                        ? 'bg-teal-600 text-white shadow-xs ring-2 ring-teal-600/30'
                        : 'border border-slate-300 bg-slate-50 text-slate-700 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-900'
                    }`}
                  >
                    {name}
                  </button>
                );
              }
            )}
          </div>
        </div>

        {/* Full 78-Workflow Dropdown + Category Filter */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Filter Dropdown by Category
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => {
                const nextCat = e.target.value;
                setCategoryFilter(nextCat);
                if (nextCat !== 'ALL') {
                  const firstInCat = workflows.find((w) => w.category === nextCat);
                  if (firstInCat && firstInCat.name !== currentPreset) {
                    onLoadPreset(firstInCat.name);
                  }
                }
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'ALL' ? `All 78 Official Workflows` : cat}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-5">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Select a Workflow (loads all parameters immediately)
            </label>
            <select
              value={currentPreset}
              onChange={(e) => onLoadPreset(e.target.value)}
              className="w-full rounded-md border-2 border-teal-600/70 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
            >
              {filteredWorkflows.map((wf) => (
                <option key={wf.name} value={wf.name}>
                  {wf.pinned ? `★ ${wf.name}` : wf.name} — [{wf.category}]
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 flex items-end">
            <div className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
              Expected Data: <strong className="text-teal-800">{recommendedDataType}</strong> • FragPipe{' '}
              <strong className="text-slate-800">{activeSummary?.saved_with_ver || '24.0'}</strong>
            </div>
          </div>
        </div>

        {/* Active Workflow Description + Pipeline Modules + Configured Parameters Matrix */}
        <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50/40 p-3.5 text-xs text-slate-700">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="max-w-4xl">
              <div className="font-bold text-teal-950">
                Active Workflow: <span className="font-mono">{currentPreset}</span>
              </div>
              <p className="mt-0.5 leading-relaxed text-slate-700">
                {cleanDescription ||
                  activeSummary?.description ||
                  'All parameters across tabs have been configured for this workflow.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowConfiguredMatrix((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-teal-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-900 shadow-2xs hover:bg-teal-50"
            >
              <Sliders className="h-3.5 w-3.5 text-teal-700" />
              {showConfiguredMatrix ? 'Hide' : 'Show'} Configured Settings ({totalConfiguredParams} across{' '}
              {configuredGroups.length} tabs)
              {showConfiguredMatrix ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Mismatch warning if e.g. DIA workflow selected while DDA files are in manifest */}
          {mismatchedDataTypeCount > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Workflow <strong>{currentPreset}</strong> expects <strong>{recommendedDataType}</strong> runs,
                  but {mismatchedDataTypeCount} file(s) in your LC-MS table below are not set to{' '}
                  <strong>{recommendedDataType}</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAllDataType(recommendedDataType)}
                className="rounded bg-amber-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-amber-700"
              >
                Set All {manifest.length} Files to {recommendedDataType}
              </button>
            </div>
          )}

          {/* Per-Tab Breakdown of All Settings Configured by This Workflow */}
          {showConfiguredMatrix && configuredGroups.length > 0 && (
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
              {configuredGroups.map((group) => (
                <div
                  key={group.tab_id}
                  className="flex flex-col justify-between rounded-md border border-teal-200/80 bg-white p-2.5 shadow-2xs"
                >
                  <div>
                    <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1">
                      <span className="text-xs font-bold text-slate-900">{group.tab_title} Tab</span>
                      <button
                        type="button"
                        onClick={() => onJumpToTab(group.tab_id)}
                        className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-700 hover:text-teal-900 hover:underline"
                      >
                        Edit Tab
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </div>
                    <dl className="max-h-44 space-y-1 overflow-y-auto pr-1 text-[11px]">
                      {group.items.map((item) => {
                        const liveVal = params[item.key];
                        const isOverridden =
                          liveVal !== undefined &&
                          basePresetParams[item.key] !== undefined &&
                          liveVal !== basePresetParams[item.key];
                        return (
                          <div
                            key={item.key}
                            className={`flex items-baseline justify-between gap-2 rounded px-1 py-0.5 ${
                              isOverridden ? 'bg-amber-50 font-semibold text-amber-900' : ''
                            }`}
                          >
                            <dt className="truncate text-slate-600" title={item.key}>
                              {item.label}:
                            </dt>
                            <dd
                              className="max-w-[58%] truncate font-mono text-[10.5px] font-medium text-slate-900"
                              title={isOverridden ? `${liveVal} (edited)` : item.display_value}
                            >
                              {isOverridden ? `${liveVal} *` : item.display_value}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </SectionCard>

      {/* Panel 2: Global Settings */}
      <SectionCard title="Global Settings & MS Data Type">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <FieldInput
            label="RAM (GB, 0 = auto)"
            propKey="workflow.ram"
            type="number"
            value={String(ramGb)}
            onChange={(v) => onRamGbChange(Math.max(0, Number(v) || 0))}
            suffix="GB"
          />
          <FieldInput
            label="Parallelism (Threads)"
            propKey="workflow.threads"
            type="number"
            value={String(threads)}
            onChange={(v) => onThreadsChange(Math.max(1, Math.min(128, Number(v) || 1)))}
            suffix="cores"
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-700">MS Sensor / Data Type (for mzML)</span>
            <div className="flex items-center gap-4 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs">
                <input
                  type="radio"
                  checked={!isImMs}
                  onChange={() => {
                    onParamChange('workflow.input.data-type.regular-ms', 'true');
                    onParamChange('workflow.input.data-type.im-ms', 'false');
                  }}
                  className="text-teal-600"
                />
                <span>Regular MS (Orbitrap / Q-TOF)</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs">
                <input
                  type="radio"
                  checked={isImMs}
                  onChange={() => {
                    onParamChange('workflow.input.data-type.regular-ms', 'false');
                    onParamChange('workflow.input.data-type.im-ms', 'true');
                  }}
                  className="text-teal-600"
                />
                <span>IM-MS (Bruker timsTOF .d / mzML)</span>
              </label>
            </div>
          </div>
          <div className="flex items-center pt-4">
            <BoolCheck
              label="Save SDRF metadata table"
              propKey="workflow.misc.save-sdrf"
              checked={params['workflow.misc.save-sdrf'] === 'true'}
              onChange={(c) => onParamChange('workflow.misc.save-sdrf', c ? 'true' : 'false')}
            />
          </div>
        </div>
      </SectionCard>

      {/* Panel 3: LC-MS Files (.fp-manifest) */}
      <SectionCard
        title={`Input LC-MS Files (.fp-manifest) — ${manifest.length} run(s)`}
        subtitle="Assign raw or mzML/timsTOF files into Experiments, Bioreplicates, and Acquisition Data Types exactly as in FragPipe GUI."
        rightSlot={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowBfabricModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              <Database className="h-3.5 w-3.5" />
              Import B-Fabric Resources (p{containerId})
            </button>
            <input
              ref={manifestUploadRef}
              type="file"
              accept=".fp-manifest,.manifest,.tsv,.txt"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                onImportManifestText(await file.text());
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => manifestUploadRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FolderDown className="h-3.5 w-3.5" />
              Load Manifest
            </button>
            <button
              type="button"
              onClick={onExportManifest}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Save .fp-manifest
            </button>
            <button
              type="button"
              onClick={() => onManifestChange([])}
              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        }
      >
        {/* Batch Experiment / Replicate / DataType Action Bar matching TabWorkflow.java */}
        <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 p-2 text-xs">
          <span className="mr-1 font-semibold text-slate-600">Experiments:</span>
          <button
            type="button"
            onClick={assignConsecutiveExperiments}
            className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100"
          >
            Consecutive
          </button>
          <button
            type="button"
            onClick={assignExperimentsByParentDir}
            className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100"
          >
            By Parent Dir
          </button>
          <button
            type="button"
            onClick={assignExperimentsByFilename}
            className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100"
          >
            By File Name
          </button>
          <div className="inline-flex items-center gap-1">
            <input
              type="text"
              value={bulkExpInput}
              onChange={(e) => setBulkExpInput(e.target.value)}
              placeholder="exp_name"
              className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
            />
            <button
              type="button"
              onClick={() =>
                onManifestChange(
                  manifest.map((r) => ({
                    ...r,
                    experiment: bulkExpInput.replace(/[^A-Za-z0-9_]/g, '_'),
                  }))
                )
              }
              className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100"
            >
              Set All Exp
            </button>
          </div>
          <button
            type="button"
            onClick={() => onManifestChange(manifest.map((r) => ({ ...r, experiment: '' })))}
            className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-500 hover:bg-slate-100"
          >
            Clear Exp
          </button>

          <span className="mx-1 text-slate-300">|</span>
          <span className="mr-1 font-semibold text-slate-600">Bioreplicates:</span>
          <button
            type="button"
            onClick={assignConsecutiveReplicatesByExp}
            className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100"
          >
            Consecutive by Exp
          </button>
          <button
            type="button"
            onClick={() => onManifestChange(manifest.map((r) => ({ ...r, bioreplicate: null })))}
            className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-500 hover:bg-slate-100"
          >
            Clear Rep
          </button>

          <span className="mx-1 text-slate-300">|</span>
          <span className="mr-1 font-semibold text-slate-600">Data Type:</span>
          {DATA_TYPES.map((dt) => (
            <button
              key={dt}
              type="button"
              onClick={() => setAllDataType(dt)}
              className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-teal-800 hover:bg-teal-50"
            >
              Set {dt}
            </button>
          ))}
        </div>

        {/* Add manual server file path row */}
        <div className="mb-3 flex gap-2">
          <input
            type="text"
            value={newFilePath}
            onChange={(e) => setNewFilePath(e.target.value)}
            placeholder="Add mounted LC-MS file path (e.g. /data/bfabric/p32410/sample_01.mzML or .raw or .d)..."
            className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newFilePath.trim()) {
                onManifestChange([
                  ...manifest,
                  {
                    path: newFilePath.trim(),
                    experiment: 'exp1',
                    bioreplicate: manifest.length + 1,
                    dataType: recommendedDataType,
                  },
                ]);
                setNewFilePath('');
              }
            }}
          />
          <button
            type="button"
            onClick={() => {
              if (!newFilePath.trim()) return;
              onManifestChange([
                ...manifest,
                {
                  path: newFilePath.trim(),
                  experiment: 'exp1',
                  bioreplicate: manifest.length + 1,
                  dataType: recommendedDataType,
                },
              ]);
              setNewFilePath('');
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200"
          >
            <FilePlus className="h-3.5 w-3.5" />
            Add File Path
          </button>
        </div>

        {/* LC-MS Table */}
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">#</th>
                <th className="px-3 py-2 font-semibold">Path (Staged Container / Mounted Volume)</th>
                <th className="px-3 py-2 font-semibold w-44">Experiment (alphanumeric & _)</th>
                <th className="px-3 py-2 font-semibold w-32">Bioreplicate (int)</th>
                <th className="px-3 py-2 font-semibold w-36">Data Type</th>
                <th className="px-3 py-2 font-semibold w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {manifest.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No LC-MS runs loaded yet. Click{' '}
                    <button
                      type="button"
                      onClick={() => setShowBfabricModal(true)}
                      className="font-semibold text-indigo-600 underline"
                    >
                      Import B-Fabric Resources
                    </button>{' '}
                    to populate staged runs from project p{containerId}.
                  </td>
                </tr>
              ) : (
                manifest.map((row, idx) => {
                  const warn = checkFilenameWarning(row.path);
                  return (
                    <tr key={`${row.path}-${idx}`} className="hover:bg-slate-50/80">
                      <td className="px-3 py-1.5 text-slate-400">{idx + 1}</td>
                      <td className="px-3 py-1.5 font-mono text-[11px] text-slate-800">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={row.path}
                            onChange={(e) => {
                              const copy = [...manifest];
                              copy[idx] = { ...row, path: e.target.value };
                              onManifestChange(copy);
                            }}
                            className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 hover:border-slate-300 focus:border-teal-600 focus:bg-white focus:outline-none"
                          />
                          {row.bfabricResourceId && (
                            <span className="shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 font-sans text-[10px] font-medium text-indigo-700">
                              Res #{row.bfabricResourceId}
                            </span>
                          )}
                        </div>
                        {warn && (
                          <div className="mt-0.5 flex items-center gap-1 font-sans text-[11px] text-amber-700">
                            <AlertTriangle className="h-3 w-3" />
                            <span>{warn}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          value={row.experiment}
                          placeholder="(empty)"
                          onChange={(e) => {
                            const copy = [...manifest];
                            copy[idx] = {
                              ...row,
                              experiment: e.target.value.replace(/[^A-Za-z0-9_]/g, '_'),
                            };
                            onManifestChange(copy);
                          }}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="number"
                          value={row.bioreplicate ?? ''}
                          placeholder="(empty)"
                          onChange={(e) => {
                            const copy = [...manifest];
                            const raw = e.target.value.trim();
                            copy[idx] = {
                              ...row,
                              bioreplicate: raw === '' ? null : parseInt(raw, 10) || 1,
                            };
                            onManifestChange(copy);
                          }}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <select
                          value={row.dataType}
                          onChange={(e) => {
                            const copy = [...manifest];
                            copy[idx] = { ...row, dataType: e.target.value };
                            onManifestChange(copy);
                          }}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
                        >
                          {DATA_TYPES.map((dt) => (
                            <option key={dt} value={dt}>
                              {dt}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => onManifestChange(manifest.filter((_, i) => i !== idx))}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Remove file"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <RawNamespaceParamsAccordion
        tabId="workflow"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />

      {/* B-Fabric Staged Resource Modal */}
      {showBfabricModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  B-Fabric Staged LC-MS Resources — Container p{containerId}
                </h4>
                <p className="text-xs text-slate-500">
                  Select raw / mzML / timsTOF resources staged on FGCZ storage to add to `.fp-manifest`.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBfabricModal(false)}
                className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto p-4">
              {bfabricResources.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No staged LC-MS resources found for container p{containerId}.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Resource ID</th>
                      <th className="px-3 py-2">File Name</th>
                      <th className="px-3 py-2">Instrument</th>
                      <th className="px-3 py-2">Size</th>
                      <th className="px-3 py-2">Suggested Group</th>
                      <th className="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bfabricResources.map((res) => {
                      const alreadyAdded = manifest.some((m) => m.path === res.staged_path);
                      return (
                        <tr key={res.resource_id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-mono text-[11px] text-indigo-700">
                            #{res.resource_id}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-800">{res.name}</td>
                          <td className="px-3 py-2 text-slate-600">{res.instrument}</td>
                          <td className="px-3 py-2 text-slate-500">{res.size_mb.toFixed(0)} MB</td>
                          <td className="px-3 py-2 text-slate-600">
                            {res.suggested_experiment} / rep {res.suggested_bioreplicate} ({res.suggested_data_type})
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              disabled={alreadyAdded}
                              onClick={() =>
                                onManifestChange([
                                  ...manifest,
                                  {
                                    path: res.staged_path,
                                    experiment: res.suggested_experiment,
                                    bioreplicate: res.suggested_bioreplicate,
                                    dataType: res.suggested_data_type,
                                    bfabricResourceId: res.resource_id,
                                  },
                                ])
                              }
                              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                                alreadyAdded
                                  ? 'bg-slate-100 text-slate-400'
                                  : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                              }`}
                            >
                              <Plus className="h-3 w-3" />
                              {alreadyAdded ? 'Added' : 'Add'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setShowBfabricModal(false)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={importAllContainerResources}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add All {bfabricResources.length} Container Runs
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
