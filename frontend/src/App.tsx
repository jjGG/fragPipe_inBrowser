import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Database,
  Download,
  FlaskConical,
  Play,
  UserCheck,
} from 'lucide-react';
import { api, downloadTextFile } from './api';
import {
  ConfigTabView,
  DatabaseTabView,
  DeNovoTabView,
  DiaPseudoMs2TabView,
  DownstreamTabView,
  GenericSchemaTabView,
  GlycoTabView,
  LibraryBuilderTabView,
  QuantTabView,
  SpecialReportsTabView,
  ValidationTabView,
} from './components/DomainTabsViews';
import { TabMsfraggerView } from './components/TabMsfraggerView';
import { TabRunView } from './components/TabRunView';
import { TabWorkflowView } from './components/TabWorkflowView';
import type {
  BfabricContainerOption,
  BfabricInputResource,
  BfabricSession,
  BfabricWorkunitRecord,
  ExecutionPlanPreview,
  FgczFastaDatabase,
  JobStatusRecord,
  ManifestRow,
  ModEntry,
  PreparedFastaInfo,
  QuantLabelDef,
  RuntimeConfig,
  TabConfiguredGroup,
  TmtExperimentAnnotation,
  UiSchemaResponse,
  UniprotOrganismPreset,
  WorkflowDetailResponse,
  WorkflowSummary,
} from './types';

function serializeModsClient(mods: ModEntry[]): string {
  return mods
    .map((m) => {
      const massStr =
        m.massDelta === 0
          ? '0.0'
          : Number(m.massDelta.toFixed(6)).toString().includes('.')
          ? Number(m.massDelta.toFixed(6)).toString()
          : `${m.massDelta}.0`;
      return `${massStr},${m.sites},${m.enabled ? 'true' : 'false'},${m.maxOccurrences}`;
    })
    .join('; ');
}

function buildDefaultTmtAnnotations(
  params: Record<string, string>,
  quantLabels: Record<string, QuantLabelDef>,
  manifest: ManifestRow[]
): TmtExperimentAnnotation[] {
  if (params['tmtintegrator.run-tmtintegrator'] !== 'true') {
    return [];
  }
  const plexKey = params['tmtintegrator.channel_num'] || 'TMT-16';
  const chList = (quantLabels[plexKey] || quantLabels['TMT-16'])?.channels ?? [];
  const refTag = params['tmtintegrator.ref_tag'] ?? 'Bridge';
  const exps = Array.from(new Set(manifest.map((m) => m.experiment || 'Plex1')));
  const targetExps = exps.length > 0 ? exps : ['Plex1'];
  return targetExps.map((exp) => ({
    experiment: exp,
    rows: chList.map((ch, idx) => ({
      channel: ch,
      sample:
        idx === chList.length - 1 && refTag
          ? `${refTag}_${exp}`
          : `${exp}_Sample_${String(idx + 1).padStart(2, '0')}`,
    })),
  }));
}

function isTabActiveInWorkflow(
  tabId: string,
  params: Record<string, string>,
  manifest: ManifestRow[]
): boolean {
  const hasBrukerDia = manifest.some(
    (r) =>
      r.path.toLowerCase().endsWith('.d') &&
      ['DIA', 'GPF-DIA', 'DIA-LIB'].includes((r.dataType || '').toUpperCase())
  );
  switch (tabId) {
    case 'dia-pseudo-ms2':
      return params['diaumpire.run-diaumpire'] === 'true' || hasBrukerDia;
    case 'database':
      return Boolean((params['database.db-path'] || '').trim()) || params['fragmeta.run-fragmeta'] === 'true';
    case 'msfragger':
      return params['msfragger.run-msfragger'] === 'true';
    case 'validation':
      return params['run-validation-tab'] === 'true';
    case 'denovo':
      return params['fragnovo.run-fragnovo'] === 'true';
    case 'glyco':
      return (
        params['glycoshepherd.run-glycoshepherd'] === 'true' ||
        params['opair.run-opair'] === 'true' ||
        params['mbg.run-mbg'] === 'true'
      );
    case 'library-builder':
      return (
        params['speclibgen.run-speclibgen'] === 'true' ||
        params['transfer-learning.run-transfer-learning'] === 'true' ||
        params['pred-spec-lib.run-pred-spec-lib'] === 'true'
      );
    case 'quant':
      return (
        params['quantitation.run-label-free-quant'] === 'true' ||
        params['tmtintegrator.run-tmtintegrator'] === 'true' ||
        params['dia.run-dia-quant'] === 'true'
      );
    case 'skyline':
      return params['skyline.run-skyline'] === 'true';
    case 'special-reports':
      return (
        params['glycoreporter.run-glycoreporter'] === 'true' ||
        params['fpopreporter.run-fpopreporter'] === 'true' ||
        params['ptmshepherd.run-shepherd'] === 'true'
      );
    case 'downstream':
      return params['saintexpress.run-saint-express'] === 'true';
    default:
      return false;
  }
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('workflow');
  const [schema, setSchema] = useState<UiSchemaResponse | null>(null);
  const [runtime, setRuntime] = useState<RuntimeConfig | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);

  // B-Fabric LIMS Context
  const urlParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialContainer = Number(urlParams.get('containerId')) || 32410;
  const bfabricToken = urlParams.get('token');

  const [containerId, setContainerId] = useState<number>(initialContainer);
  const [bfabricSession, setBfabricSession] = useState<BfabricSession | null>(null);
  const [containers, setContainers] = useState<BfabricContainerOption[]>([]);
  const [bfabricResources, setBfabricResources] = useState<BfabricInputResource[]>([]);
  const [fastaCatalog, setFastaCatalog] = useState<FgczFastaDatabase[]>([]);
  const [uniprotPresets, setUniprotPresets] = useState<UniprotOrganismPreset[]>([]);
  const [preparedFastas, setPreparedFastas] = useState<PreparedFastaInfo[]>([]);
  const [workunits, setWorkunits] = useState<BfabricWorkunitRecord[]>([]);

  // Active FragPipe v25.0 Workflow State
  const [currentPreset, setCurrentPreset] = useState<string>('LFQ-MBR');
  const [presetLoading, setPresetLoading] = useState<boolean>(false);
  const [cleanDescription, setCleanDescription] = useState<string>('');
  const [recommendedDataType, setRecommendedDataType] = useState<string>('DDA');
  const [configuredGroups, setConfiguredGroups] = useState<TabConfiguredGroup[]>([]);
  const [presetToast, setPresetToast] = useState<string | null>(null);

  const [params, setParams] = useState<Record<string, string>>({});
  const [basePresetParams, setBasePresetParams] = useState<Record<string, string>>({});
  const [varMods, setVarMods] = useState<ModEntry[]>([]);
  const [fixMods, setFixMods] = useState<ModEntry[]>([]);
  const [manifest, setManifest] = useState<ManifestRow[]>([]);
  const [tmtAnnotations, setTmtAnnotations] = useState<TmtExperimentAnnotation[]>([]);

  // Execution & Run Tab State
  const [threads, setThreads] = useState<number>(8);
  const [ramGb, setRamGb] = useState<number>(16);
  const [jobName, setJobName] = useState<string>('FGCZ_p32410_Analysis');
  const [dryRun, setDryRun] = useState<boolean>(false);
  const [resume, setResume] = useState<boolean>(false);
  const [executionMode, setExecutionMode] = useState<string>('simulate');
  const [autoStageBfabric, setAutoStageBfabric] = useState<boolean>(true);
  const [preview, setPreview] = useState<ExecutionPlanPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [jobs, setJobs] = useState<JobStatusRecord[]>([]);
  const [activeJob, setActiveJob] = useState<JobStatusRecord | null>(null);
  const [liveLogs, setLiveLogs] = useState<string[]>([]);
  const [initError, setInitError] = useState<string | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const mergedParams = useMemo<Record<string, string>>(
    () => ({
      ...params,
      'msfragger.table.var-mods': serializeModsClient(varMods),
      'msfragger.table.fix-mods': serializeModsClient(fixMods),
    }),
    [params, varMods, fixMods]
  );

  const customizedCount = useMemo(() => {
    let diff = 0;
    for (const k of Object.keys(basePresetParams)) {
      if (k === 'database.db-path' || k === 'workflow.ram' || k === 'workflow.threads') continue;
      if ((mergedParams[k] ?? '') !== (basePresetParams[k] ?? '')) {
        diff += 1;
      }
    }
    return diff;
  }, [mergedParams, basePresetParams]);

  const applyWorkflowDetail = useCallback(
    (
      detail: WorkflowDetailResponse,
      keepDbPath: string,
      quantLabels: Record<string, QuantLabelDef>,
      currentManifest: ManifestRow[],
      showBanner: boolean
    ) => {
      const nextParams: Record<string, string> = {
        ...detail.params,
        'database.db-path': detail.params['database.db-path'] || keepDbPath,
      };

      const baselineParams = {
        ...nextParams,
        'msfragger.table.var-mods': serializeModsClient(detail.varMods),
        'msfragger.table.fix-mods': serializeModsClient(detail.fixMods),
      };

      setCurrentPreset(detail.name);
      setCleanDescription(detail.cleanDescription);
      setRecommendedDataType(detail.recommendedDataType);
      setConfiguredGroups(detail.configuredGroups);
      setParams(nextParams);
      setBasePresetParams(baselineParams);
      setVarMods(detail.varMods);
      setFixMods(detail.fixMods);
      setTmtAnnotations(buildDefaultTmtAnnotations(nextParams, quantLabels, currentManifest));

      if (showBanner) {
        const totalConfigured = detail.configuredGroups.reduce((a, g) => a + g.items.length, 0);
        const tabNames = detail.configuredGroups.map((g) => g.tab_title).join(', ');
        setPresetToast(
          `Applied FragPipe v25.0 workflow "${detail.name}" — configured ${totalConfigured} parameters across ${detail.configuredGroups.length} tabs (${tabNames}).`
        );
        if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => setPresetToast(null), 5000);
      }
    },
    []
  );

  // Initial bootstrap
  useEffect(() => {
    (async () => {
      try {
        const [
          schemaRes,
          runtimeRes,
          wfList,
          defaultWf,
          sess,
          contList,
          resList,
          fastaList,
          uniprotList,
          preparedList,
          jobList,
          wuList,
        ] = await Promise.all([
          api.getSchema(),
          api.getRuntimeConfig(),
          api.listWorkflows(),
          api.getWorkflow('LFQ-MBR'),
          api.getBfabricSession(initialContainer, bfabricToken),
          api.listBfabricContainers(),
          api.listBfabricResources(initialContainer),
          api.listFastaDatabases(),
          api.listUniprotPresets(),
          api.listPreparedFastas(),
          api.listJobs(),
          api.listBfabricWorkunits(),
        ]);

        setSchema(schemaRes);
        setRuntime(runtimeRes);
        if (runtimeRes.docker_exec_enabled && runtimeRes.docker_cli_found) {
          setExecutionMode('docker');
        }
        setWorkflows(wfList);
        setBfabricSession(sess);
        setContainers(contList);
        setBfabricResources(resList);
        setFastaCatalog(fastaList);
        setUniprotPresets(uniprotList);
        setPreparedFastas(preparedList);
        setJobs(jobList);
        setWorkunits(wuList);

        const initManifest: ManifestRow[] = resList.map((r) => ({
          path: r.staged_path,
          experiment: r.suggested_experiment,
          bioreplicate: r.suggested_bioreplicate,
          dataType: r.suggested_data_type,
          bfabricResourceId: r.resource_id,
        }));
        setManifest(initManifest);

        applyWorkflowDetail(
          defaultWf,
          fastaList[0]?.path ?? '',
          schemaRes.quantLabels,
          initManifest,
          false
        );
      } catch (err) {
        setInitError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [initialContainer, bfabricToken, applyWorkflowDetail]);

  const handleLoadPreset = useCallback(
    async (presetName: string, manifestOverride?: ManifestRow[]) => {
      if (!schema) return;
      setPresetLoading(true);
      try {
        const detail = await api.getWorkflow(presetName);
        const keepDb = params['database.db-path'] || fastaCatalog[0]?.path || '';
        applyWorkflowDetail(
          detail,
          keepDb,
          schema.quantLabels,
          manifestOverride ?? manifest,
          true
        );
      } finally {
        setPresetLoading(false);
      }
    },
    [schema, params, fastaCatalog, manifest, applyWorkflowDetail]
  );

  const handleContainerSwitch = async (nextCid: number) => {
    setContainerId(nextCid);
    setJobName(`FGCZ_p${nextCid}_Analysis`);
    const [sess, resList] = await Promise.all([
      api.getBfabricSession(nextCid, bfabricToken),
      api.listBfabricResources(nextCid),
    ]);
    setBfabricSession(sess);
    setBfabricResources(resList);
    const nextManifest: ManifestRow[] = resList.map((r) => ({
      path: r.staged_path,
      experiment: r.suggested_experiment,
      bioreplicate: r.suggested_bioreplicate,
      dataType: r.suggested_data_type,
      bfabricResourceId: r.resource_id,
    }));
    setManifest(nextManifest);
    const hint = containers.find((c) => c.container_id === nextCid)?.workflow_hint;
    if (hint) {
      await handleLoadPreset(hint, nextManifest);
    }
  };

  const refreshExecutionPreview = useCallback(async () => {
    if (!schema) return;
    setPreviewLoading(true);
    try {
      const plan = await api.previewExecution({
        jobName,
        workflowPreset: currentPreset,
        params: mergedParams,
        manifest,
        tmtAnnotations,
        threads,
        ramGb,
        dryRun,
        resume,
        executionMode,
        containerId,
      });
      setPreview(plan);
    } finally {
      setPreviewLoading(false);
    }
  }, [
    schema,
    jobName,
    currentPreset,
    mergedParams,
    manifest,
    tmtAnnotations,
    threads,
    ramGb,
    dryRun,
    resume,
    executionMode,
    containerId,
  ]);

  useEffect(() => {
    if (!schema) return;
    const timer = window.setTimeout(() => {
      refreshExecutionPreview();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    activeTab,
    currentPreset,
    manifest.length,
    dryRun,
    resume,
    threads,
    ramGb,
    schema,
    refreshExecutionPreview,
  ]);

  const handleParamChange = useCallback((key: string, value: string) => {
    setParams((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleBatchParamsChange = useCallback((updates: Record<string, string>) => {
    setParams((prev) => ({ ...prev, ...updates }));
  }, []);

  const handleExportWorkflow = async () => {
    const txt = await api.exportWorkflowText(currentPreset, params, varMods, fixMods);
    downloadTextFile(`${currentPreset}.workflow`, txt);
  };

  const handleExportManifest = async () => {
    const txt = await api.exportManifestText(manifest);
    downloadTextFile('fragpipe-files.fp-manifest', txt);
  };

  const subscribeJobLogs = (jobId: string) => {
    sseRef.current?.close();
    const es = new EventSource(`/api/jobs/${encodeURIComponent(jobId)}/stream`);
    sseRef.current = es;
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as { line?: string };
        if (parsed.line !== undefined) {
          setLiveLogs((prev) => [...prev, parsed.line!]);
        }
      } catch {
        // ignore
      }
    };
    es.addEventListener('done', async () => {
      es.close();
      const [updatedJob, allJobs, allWus] = await Promise.all([
        api.getJob(jobId),
        api.listJobs(),
        api.listBfabricWorkunits(),
      ]);
      setActiveJob(updatedJob);
      setJobs(allJobs);
      setWorkunits(allWus);
    });
    es.onerror = () => {
      es.close();
    };
  };

  const handleRunJob = async () => {
    setLiveLogs([]);
    const submitted = await api.submitJob({
      jobName,
      workflowPreset: currentPreset,
      params: mergedParams,
      manifest,
      tmtAnnotations,
      threads,
      ramGb,
      dryRun,
      resume,
      executionMode,
      autoStageBfabric,
      containerId,
      bfabricToken,
    });
    setActiveJob(submitted);
    setJobs((prev) => [submitted, ...prev]);
    subscribeJobLogs(submitted.job_id);
  };

  const handleCancelJob = async (jobId: string) => {
    sseRef.current?.close();
    const cancelled = await api.cancelJob(jobId);
    setActiveJob(cancelled);
    setJobs(await api.listJobs());
  };

  const handleManualStageBfabric = async (jobId: string) => {
    await api.stageJobToBfabric(jobId, containerId, `${jobName}_${currentPreset}`);
    const [updatedJob, allJobs, allWus] = await Promise.all([
      api.getJob(jobId),
      api.listJobs(),
      api.listBfabricWorkunits(),
    ]);
    setActiveJob(updatedJob);
    setJobs(allJobs);
    setWorkunits(allWus);
  };

  if (initError) {
    return (
      <div className="mx-auto mt-12 max-w-xl rounded-xl border border-rose-300 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-rose-800">Backend Engine Unreachable</h2>
        <p className="mt-2 text-xs text-slate-600">{initError}</p>
        <p className="mt-2 text-xs text-slate-500">
          Ensure the Python FastAPI service is running on port 8000 (<code>uvicorn app.main:app --port 8000</code>).
        </p>
      </div>
    );
  }

  if (!schema) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100">
        <div className="flex items-center gap-3 rounded-xl bg-white px-6 py-4 shadow-sm">
          <FlaskConical className="h-5 w-5 animate-spin text-teal-600" />
          <span className="text-sm font-semibold text-slate-700">
            Loading FragPipe v25.0 Web Engine & 74 Official Workflow Presets...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Top Application & B-Fabric LIMS Bar */}
      <header className="border-b border-slate-800 bg-slate-900 text-white shadow-sm">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-500/20 ring-1 ring-teal-400/40">
              <FlaskConical className="h-5 w-5 text-teal-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight text-white">
                  FragPipe Web <span className="font-normal text-teal-300">v25.0</span>
                </h1>
                <span className="rounded bg-teal-500/25 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-200 ring-1 ring-teal-400/40">
                  {currentPreset}
                </span>
                <span className="rounded bg-indigo-500/30 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 ring-1 ring-indigo-400/30">
                  FGCZ B-Fabric LIMS App
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-300">
                <span className="text-slate-400">Active Pipeline:</span>
                {(preview?.active_tools ?? []).map((tool, i, arr) => (
                  <React.Fragment key={tool}>
                    <span className="font-medium text-teal-300">{tool}</span>
                    {i < arr.length - 1 && <ArrowRight className="h-2.5 w-2.5 text-slate-500" />}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>

          {/* Right B-Fabric Project Context & Quick Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-md bg-slate-800 px-2.5 py-1.5 ring-1 ring-slate-700">
              <Database className="h-3.5 w-3.5 text-indigo-400" />
              <select
                value={containerId}
                onChange={(e) => handleContainerSwitch(Number(e.target.value))}
                className="bg-transparent text-xs font-medium text-slate-100 focus:outline-none"
                title="Switch B-Fabric Project Container"
              >
                {containers.map((c) => (
                  <option key={c.container_id} value={c.container_id} className="text-slate-900">
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {bfabricSession && (
              <div className="hidden items-center gap-1.5 rounded-md bg-slate-800/80 px-2.5 py-1.5 text-xs text-slate-300 ring-1 ring-slate-700 xl:flex">
                <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>{bfabricSession.user_login}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleExportWorkflow}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              Export .workflow
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('run')}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow-xs hover:bg-teal-400"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Run / Docker ({manifest.length} files)
            </button>
          </div>
        </div>

        {/* 14 Consolidated FragPipe v25.0 Tabs Navigation Bar */}
        <nav className="border-t border-slate-800 bg-slate-800/70">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-0.5 px-3 pt-1.5">
            {schema.tabs.map((tab) => {
              const isSelected = activeTab === tab.id;
              const moduleOn = isTabActiveInWorkflow(tab.id, mergedParams, manifest);
              return (
                <button
                  key={tab.id}
                  type="button"
                  title={tab.description}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 rounded-t-md px-3 py-2 text-xs font-semibold transition ${
                    isSelected
                      ? 'bg-slate-100 text-slate-950 shadow-xs'
                      : moduleOn
                      ? 'bg-slate-800 text-teal-200 hover:bg-slate-700 hover:text-white'
                      : 'text-slate-400 hover:bg-slate-700/70 hover:text-slate-200'
                  }`}
                >
                  <span>{tab.title}</span>
                  {moduleOn && (
                    <span
                      title="Enabled in active workflow"
                      className={`h-2 w-2 rounded-full ${
                        isSelected ? 'bg-teal-600' : 'bg-emerald-400'
                      }`}
                    />
                  )}
                  {tab.id === 'run' && jobs.length > 0 && (
                    <span className="rounded-full bg-indigo-500 px-1.5 text-[10px] text-white">
                      {jobs.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Live Toast Feedback Whenever a Workflow Preset Loads */}
      {presetToast && (
        <div className="mx-auto max-w-[1600px] px-4 pt-3">
          <div className="flex items-center justify-between rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-950 shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{presetToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setPresetToast(null)}
              className="text-emerald-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Tab Body (14 FragPipe v25.0 Tabs) */}
      <main className="mx-auto max-w-[1600px] p-4">
        {activeTab === 'config' && <ConfigTabView runtime={runtime} />}

        {activeTab === 'workflow' && (
          <TabWorkflowView
            workflows={workflows}
            currentPreset={currentPreset}
            presetLoading={presetLoading}
            cleanDescription={cleanDescription}
            recommendedDataType={recommendedDataType}
            configuredGroups={configuredGroups}
            customizedCount={customizedCount}
            onLoadPreset={(name) => handleLoadPreset(name)}
            onJumpToTab={(tabId) => setActiveTab(tabId)}
            onImportWorkflowText={async (txt, name) => {
              const parsed = await api.parseWorkflowFile(txt, name);
              const keepDb = params['database.db-path'] || fastaCatalog[0]?.path || '';
              applyWorkflowDetail(parsed, keepDb, schema.quantLabels, manifest, true);
            }}
            onExportWorkflow={handleExportWorkflow}
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            threads={threads}
            onThreadsChange={setThreads}
            ramGb={ramGb}
            onRamGbChange={setRamGb}
            manifest={manifest}
            onManifestChange={setManifest}
            onImportManifestText={async (txt) => {
              const res = await api.parseManifestFile(txt);
              setManifest(res.rows);
            }}
            onExportManifest={handleExportManifest}
            bfabricResources={bfabricResources}
            containerId={containerId}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'dia-pseudo-ms2' && (
          <DiaPseudoMs2TabView
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'database' && (
          <DatabaseTabView
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            fastaCatalog={fastaCatalog}
            uniprotPresets={uniprotPresets}
            preparedFastas={preparedFastas}
            onPreparedFastaCreated={(info) =>
              setPreparedFastas((prev) => [
                info,
                ...prev.filter((existing) => existing.path !== info.path),
              ])
            }
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'msfragger' && (
          <TabMsfraggerView
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            onBatchParamsChange={handleBatchParamsChange}
            enzymes={schema.enzymes}
            varMods={varMods}
            onVarModsChange={setVarMods}
            fixMods={fixMods}
            onFixModsChange={setFixMods}
            commonVarMods={schema.commonVarMods}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'validation' && (
          <ValidationTabView
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            onBatchParamsChange={handleBatchParamsChange}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'denovo' && (
          <DeNovoTabView
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            onBatchParamsChange={handleBatchParamsChange}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'glyco' && (
          <GlycoTabView
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'library-builder' && (
          <LibraryBuilderTabView
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'quant' && (
          <QuantTabView
            currentPreset={currentPreset}
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            onBatchParamsChange={handleBatchParamsChange}
            quantLabels={schema.quantLabels}
            manifest={manifest}
            tmtAnnotations={tmtAnnotations}
            onTmtAnnotationsChange={setTmtAnnotations}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'skyline' && (
          <GenericSchemaTabView
            tabId="skyline"
            title="Skyline Document Generation & FragReporter"
            subtitle="Configure Skyline / Skyline-Daily spectral library, transition document export, and FragReporter reports."
            masterToggleKey="skyline.run-skyline"
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'special-reports' && (
          <SpecialReportsTabView
            currentPreset={currentPreset}
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            onBatchParamsChange={handleBatchParamsChange}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'run' && (
          <TabRunView
            jobName={jobName}
            onJobNameChange={setJobName}
            currentPreset={currentPreset}
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            preview={preview}
            previewLoading={previewLoading}
            onRefreshPreview={refreshExecutionPreview}
            dryRun={dryRun}
            onDryRunChange={setDryRun}
            resume={resume}
            onResumeChange={setResume}
            executionMode={executionMode}
            onExecutionModeChange={setExecutionMode}
            autoStageBfabric={autoStageBfabric}
            onAutoStageBfabricChange={setAutoStageBfabric}
            onRunJob={handleRunJob}
            onCancelJob={handleCancelJob}
            activeJob={activeJob}
            jobs={jobs}
            workunits={workunits}
            onSelectJob={(job) => {
              setActiveJob(job);
              setLiveLogs(job.log_lines);
            }}
            liveLogs={liveLogs}
            containerId={containerId}
            onManualStageBfabric={handleManualStageBfabric}
            schemaParams={schema.parameters}
          />
        )}

        {activeTab === 'downstream' && (
          <DownstreamTabView
            params={params}
            basePresetParams={basePresetParams}
            onParamChange={handleParamChange}
            schemaParams={schema.parameters}
          />
        )}
      </main>

      {/* Compact Footer Status Bar */}
      <footer className="mt-8 border-t border-slate-200 bg-white px-4 py-2.5 text-[11px] text-slate-500">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
              <Boxes className="h-3.5 w-3.5 text-teal-600" />
              Preset: {currentPreset}
            </span>
            <span>•</span>
            <span>{schema.parameters.length} indexed FragPipe v25.0 keys</span>
            <span>•</span>
            <span>FASTA: {params['database.db-path'] || '(unset)'}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-emerald-600" />
            <span>Engine: Python FastAPI + Headless FragPipe v25.0 Docker Worker</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;
