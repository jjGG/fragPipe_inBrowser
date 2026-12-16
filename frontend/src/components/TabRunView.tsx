import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  GitBranch,
  Layers,
  ListOrdered,
  Play,
  Square,
  Terminal,
} from 'lucide-react';
import { downloadTextFile } from '../api';
import type {
  BfabricWorkunitRecord,
  ExecutionPlanPreview,
  JobStatusRecord,
  ParameterSchema,
} from '../types';
import { BoolCheck, FieldInput, RawNamespaceParamsAccordion, SectionCard } from './ParamControls';

export const TabRunView: React.FC<{
  jobName: string;
  onJobNameChange: (v: string) => void;
  currentPreset: string;
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (k: string, v: string) => void;
  preview: ExecutionPlanPreview | null;
  previewLoading: boolean;
  onRefreshPreview: () => void;
  dryRun: boolean;
  onDryRunChange: (v: boolean) => void;
  resume: boolean;
  onResumeChange: (v: boolean) => void;
  executionMode: string;
  onExecutionModeChange: (v: string) => void;
  autoStageBfabric: boolean;
  onAutoStageBfabricChange: (v: boolean) => void;
  onRunJob: () => void;
  onCancelJob: (jobId: string) => void;
  activeJob: JobStatusRecord | null;
  jobs: JobStatusRecord[];
  workunits: BfabricWorkunitRecord[];
  onSelectJob: (job: JobStatusRecord) => void;
  liveLogs: string[];
  containerId: number;
  onManualStageBfabric: (jobId: string) => void;
  schemaParams: ParameterSchema[];
}> = ({
  jobName,
  onJobNameChange,
  currentPreset,
  params,
  basePresetParams,
  onParamChange,
  preview,
  previewLoading,
  onRefreshPreview,
  dryRun,
  onDryRunChange,
  resume,
  onResumeChange,
  executionMode,
  onExecutionModeChange,
  autoStageBfabric,
  onAutoStageBfabricChange,
  onRunJob,
  onCancelJob,
  activeJob,
  jobs,
  workunits,
  onSelectJob,
  liveLogs,
  containerId,
  onManualStageBfabric,
  schemaParams,
}) => {
  const [subTab, setSubTab] = useState<'console' | 'dag' | 'docker' | 'files' | 'outputs' | 'queue'>('console');
  const [copied, setCopied] = useState(false);
  const consoleEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [liveLogs]);

  const errors = preview?.validation_issues.filter((i) => i.severity === 'error') ?? [];
  const warnings = preview?.validation_issues.filter((i) => i.severity === 'warning') ?? [];
  const isRunning = activeJob?.status === 'RUNNING' || activeJob?.status === 'QUEUED';

  const copyCommand = (txt: string) => {
    navigator.clipboard.writeText(txt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-4">
      {/* Validation Banner */}
      {(errors.length > 0 || warnings.length > 0) && (
        <div
          className={`rounded-lg border p-3.5 text-xs ${
            errors.length > 0
              ? 'border-rose-300 bg-rose-50 text-rose-900'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-center gap-2 font-bold">
            {errors.length > 0 ? (
              <AlertCircle className="h-4 w-4 text-rose-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            )}
            <span>
              Pre-Flight Validation: {errors.length} error(s), {warnings.length} warning(s)
            </span>
          </div>
          <ul className="mt-1.5 list-inside list-disc space-y-0.5">
            {preview?.validation_issues.map((iss, idx) => (
              <li key={idx}>
                <strong className="uppercase">[{iss.severity}]</strong>{' '}
                <code>{iss.target}</code>: {iss.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Top Run Control Bar */}
      <SectionCard
        title="Execute FragPipe v25.0 Headless Workflow, Run Queue & B-Fabric Staging"
        subtitle="Generates fragpipe.workflow + fragpipe-files.fp-manifest, runs headless FragPipe v25.0 in Docker (with optional --resume & FragViz summary report), and stages outputs to B-Fabric."
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <FieldInput
              label="Job / B-Fabric Workunit Name"
              value={jobName}
              onChange={onJobNameChange}
              placeholder="FGCZ_FragPipe_Analysis"
            />
          </div>
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Execution Engine Backend
            </label>
            <select
              value={executionMode}
              onChange={(e) => onExecutionModeChange(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="simulate">Simulated Container Run (Verify v25.0 DAG & Staging)</option>
              <option value="docker">Docker Worker (fgcz/fragpipe-headless:25.0)</option>
            </select>
          </div>
          <div className="md:col-span-5 flex flex-wrap items-center gap-4 pt-4">
            <BoolCheck
              label="Dry Run (--dry-run)"
              checked={dryRun}
              onChange={onDryRunChange}
            />
            <BoolCheck
              label="Resume Unfinished (--resume)"
              checked={resume}
              onChange={onResumeChange}
            />
            <BoolCheck
              label={`Auto-stage to B-Fabric (p${containerId})`}
              checked={autoStageBfabric}
              onChange={onAutoStageBfabricChange}
            />
          </div>
        </div>

        {/* FragViz & Output Retention Options (FragPipe v25.0 TabRun) */}
        <div className="mt-3 flex flex-wrap items-center gap-6 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
          <span className="text-xs font-semibold text-slate-700">FragViz & Output Options:</span>
          <BoolCheck
            label="Export matched MS2 fragments to psm.tsv (fragviz --annotate)"
            propKey="tab-run.export_matched_fragments"
            checked={params['tab-run.export_matched_fragments'] === 'true'}
            onChange={(c) => onParamChange('tab-run.export_matched_fragments', c ? 'true' : 'false')}
          />
          <BoolCheck
            label="Package portable .fragviz viewer project"
            propKey="tab-run.save_fragviz_project"
            checked={params['tab-run.save_fragviz_project'] === 'true'}
            onChange={(c) => onParamChange('tab-run.save_fragviz_project', c ? 'true' : 'false')}
          />
          <BoolCheck
            label="Delete intermediate pepXML/PIN temp files"
            propKey="tab-run.delete_temp_files"
            checked={params['tab-run.delete_temp_files'] === 'true'}
            onChange={(c) => onParamChange('tab-run.delete_temp_files', c ? 'true' : 'false')}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRunning || errors.length > 0}
              onClick={() => {
                setSubTab('console');
                onRunJob();
              }}
              className={`inline-flex items-center gap-2 rounded-md px-5 py-2 text-xs font-bold text-white shadow-xs transition ${
                isRunning || errors.length > 0
                  ? 'cursor-not-allowed bg-slate-300'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              <Play className="h-4 w-4 fill-current" />
              {dryRun ? 'Run Dry-Run Check' : resume ? 'RESUME FRAGPIPE v25.0' : 'RUN FRAGPIPE v25.0'}
            </button>

            {isRunning && activeJob && (
              <button
                type="button"
                onClick={() => onCancelJob(activeJob.job_id)}
                className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop
              </button>
            )}

            <button
              type="button"
              onClick={onRefreshPreview}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {previewLoading ? 'Refreshing...' : 'Refresh Generated Files & DAG'}
            </button>
          </div>

          {activeJob && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Active Job:</span>
              <code className="rounded bg-slate-100 px-2 py-0.5 text-[11px]">{activeJob.job_id}</code>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  activeJob.status === 'COMPLETED'
                    ? 'bg-emerald-100 text-emerald-800'
                    : activeJob.status === 'RUNNING'
                    ? 'bg-sky-100 text-sky-800 animate-pulse'
                    : activeJob.status === 'FAILED'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {activeJob.status}
              </span>
            </div>
          )}
        </div>
      </SectionCard>

      {/* Sub-navigation Inspector (including FragPipe v25.0 integrated Run Queue) */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap border-b border-slate-200 bg-slate-50">
          {[
            { id: 'console', label: 'Live Console Output', icon: Terminal },
            {
              id: 'dag',
              label: `Java / Rust Tool DAG (${preview?.pipeline_steps.length ?? 0} steps)`,
              icon: GitBranch,
            },
            { id: 'docker', label: 'Docker & Headless Command', icon: Terminal },
            { id: 'files', label: 'fragpipe.workflow & .fp-manifest', icon: FileCode2 },
            {
              id: 'outputs',
              label: `Outputs & B-Fabric Staging (${activeJob?.output_files.length ?? 0})`,
              icon: Database,
            },
            {
              id: 'queue',
              label: `Run Queue & Workunits (${jobs.length})`,
              icon: ListOrdered,
            },
          ].map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as typeof subTab)}
                className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                  active
                    ? 'border-teal-600 bg-white text-teal-800'
                    : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="p-4">
          {subTab === 'console' && (
            <div className="h-96 overflow-y-auto rounded-lg bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
              {liveLogs.length === 0 ? (
                <div className="text-slate-500">
                  Ready to execute FragPipe v25.0 workflow &ldquo;{currentPreset}&rdquo;. Click &ldquo;RUN FRAGPIPE v25.0&rdquo; above to stream real-time container logs...
                </div>
              ) : (
                liveLogs.map((line, i) => {
                  let cls = 'text-slate-200';
                  if (line.includes('ALL JOBS DONE') || line.includes('finished, exit code: 0')) {
                    cls = 'text-emerald-400 font-semibold';
                  } else if (line.startsWith('[B-FABRIC]')) {
                    cls = 'text-indigo-300 font-semibold';
                  } else if (line.includes('[ERROR]') || line.includes('failed')) {
                    cls = 'text-rose-400 font-semibold';
                  } else if (line.trim().startsWith('Cmd:') || line.trim().startsWith('[')) {
                    cls = 'text-teal-300';
                  }
                  return (
                    <div key={i} className={`whitespace-pre-wrap ${cls}`}>
                      {line}
                    </div>
                  );
                })
              )}
              <div ref={consoleEndRef} />
            </div>
          )}

          {subTab === 'dag' && (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-600">
                Exact topological sequence of FragPipe v25.0 Java JARs and Rust/Go/.NET binaries invoked by <code>fragpipe --headless</code> (no Python or Mono required):
              </p>
              {preview?.pipeline_steps.map((step) => (
                <div
                  key={step.step_number}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-600 text-[11px] font-bold text-white">
                        {step.step_number}
                      </span>
                      <span className="text-xs font-bold text-slate-900">{step.tool}</span>
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-700">
                        {step.binary_type}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">{step.summary}</span>
                  </div>
                  <pre className="mt-2 overflow-x-auto rounded bg-slate-900 px-3 py-2 text-[11px] text-teal-300">
                    {step.commandPreview}
                  </pre>
                </div>
              ))}
            </div>
          )}

          {subTab === 'docker' && preview && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Containerized Docker Invocation (Linux Compute Node / Cluster)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyCommand(preview.docker_cli)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-50"
                  >
                    <Copy className="h-3 w-3" />
                    {copied ? 'Copied!' : 'Copy Command'}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3.5 text-xs text-emerald-300">
                  {preview.docker_cli}
                </pre>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-bold text-slate-800">
                  Inner FragPipe v25.0 Headless CLI
                </span>
                <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-200">
                  {preview.headless_cli}
                </pre>
              </div>
            </div>
          )}

          {subTab === 'files' && preview && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Generated <code>fragpipe.workflow</code>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(`${currentPreset}.workflow`, preview.workflow_text)
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-50"
                  >
                    <Download className="h-3 w-3" />
                    Download
                  </button>
                </div>
                <pre className="h-80 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 text-[11px] text-slate-200">
                  {preview.workflow_text}
                </pre>
              </div>

              <div className="space-y-4">
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Generated <code>fragpipe-files.fp-manifest</code>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile('fragpipe-files.fp-manifest', preview.manifest_text)
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-50"
                    >
                      <Download className="h-3 w-3" />
                      Download
                    </button>
                  </div>
                  <pre className="h-40 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 text-[11px] text-amber-200">
                    {preview.manifest_text || '# (No LC-MS files in manifest yet)'}
                  </pre>
                </div>

                {Object.keys(preview.tmt_annotations).length > 0 && (
                  <div>
                    <span className="mb-1 block text-xs font-bold text-slate-800">
                      Generated TMT <code>annotation.txt</code>
                    </span>
                    {Object.entries(preview.tmt_annotations).map(([fname, txt]) => (
                      <pre
                        key={fname}
                        className="h-32 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 text-[11px] text-teal-200"
                      >
                        {`# ${fname}\n${txt}`}
                      </pre>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {subTab === 'outputs' && (
            <div className="space-y-4">
              {!activeJob ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Run a job first to inspect generated FragPipe TSV/Parquet/FragViz reports and B-Fabric Workunit registration.
                </p>
              ) : (
                <>
                  {activeJob.bfabric_workunit ? (
                    <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          <span>
                            Staged to B-Fabric Workunit #{activeJob.bfabric_workunit.workunit_id} ({activeJob.bfabric_workunit.name})
                          </span>
                        </div>
                        <span className="rounded bg-indigo-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          {activeJob.bfabric_workunit.status}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-xs text-indigo-800">
                        LIMS Endpoint: {activeJob.bfabric_workunit.bfabric_link}
                      </div>

                      <div className="mt-3 overflow-x-auto rounded border border-indigo-200 bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-indigo-100 bg-indigo-50/50 text-indigo-900">
                            <tr>
                              <th className="px-3 py-1.5">B-Fabric Resource ID</th>
                              <th className="px-3 py-1.5">Artifact Path</th>
                              <th className="px-3 py-1.5">Size</th>
                              <th className="px-3 py-1.5">MD5 Checksum</th>
                              <th className="px-3 py-1.5"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {activeJob.bfabric_workunit.resources.map((r) => (
                              <tr key={r.resource_id}>
                                <td className="px-3 py-1.5 font-mono text-indigo-700">
                                  #{r.resource_id}
                                </td>
                                <td className="px-3 py-1.5 font-mono text-slate-800">
                                  {r.relative_path}
                                </td>
                                <td className="px-3 py-1.5 text-slate-500">
                                  {r.size_bytes.toLocaleString()} B
                                </td>
                                <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                                  {r.md5}
                                </td>
                                <td className="px-3 py-1.5 text-right">
                                  <a
                                    href={`/api/jobs/${encodeURIComponent(activeJob.job_id)}/files/${r.relative_path}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                                  >
                                    <Download className="h-3 w-3" />
                                    Download
                                  </a>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    activeJob.status === 'COMPLETED' && (
                      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                        <span>Job completed. Ready to stage output files back to B-Fabric container p{containerId}.</span>
                        <button
                          type="button"
                          onClick={() => onManualStageBfabric(activeJob.job_id)}
                          className="rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                        >
                          Stage Results to B-Fabric Now
                        </button>
                      </div>
                    )
                  )}
                </>
              )}
            </div>
          )}

          {subTab === 'queue' && (
            <div className="space-y-4">
              <div>
                <h4 className="mb-2 text-xs font-bold text-slate-800">
                  Run Queue & Execution History ({jobs.length})
                </h4>
                {jobs.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500">
                    No jobs submitted yet. Click &ldquo;RUN FRAGPIPE v25.0&rdquo; above to launch or queue a workflow.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Job ID</th>
                          <th className="px-3 py-2">Job Name</th>
                          <th className="px-3 py-2">Workflow</th>
                          <th className="px-3 py-2">Container</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">B-Fabric Workunit</th>
                          <th className="px-3 py-2"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {jobs.map((j) => (
                          <tr key={j.job_id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono text-[11px]">{j.job_id}</td>
                            <td className="px-3 py-2 font-semibold text-slate-800">{j.job_name}</td>
                            <td className="px-3 py-2">{j.workflow_preset}</td>
                            <td className="px-3 py-2 font-mono">p{j.container_id}</td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  j.status === 'COMPLETED'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : j.status === 'RUNNING'
                                    ? 'bg-sky-100 text-sky-800'
                                    : j.status === 'FAILED'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {j.status}
                              </span>
                            </td>
                            <td className="px-3 py-2">
                              {j.bfabric_workunit ? (
                                <span className="font-mono text-indigo-700">
                                  WU #{j.bfabric_workunit.workunit_id} ({j.bfabric_workunit.resources.length} files)
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectJob(j);
                                  setSubTab('console');
                                }}
                                className="rounded bg-teal-50 px-2.5 py-1 font-medium text-teal-700 hover:bg-teal-100"
                              >
                                Open Logs
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {workunits.length > 0 && (
                <div>
                  <h4 className="mb-2 text-xs font-bold text-slate-800">
                    Registered B-Fabric Workunits ({workunits.length})
                  </h4>
                  <div className="space-y-2">
                    {workunits.map((wu) => (
                      <div
                        key={wu.workunit_id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50/40 px-4 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <Database className="h-4 w-4 text-indigo-600" />
                          <div>
                            <span className="font-bold text-indigo-950">
                              Workunit #{wu.workunit_id}: {wu.name}
                            </span>
                            <span className="ml-2 text-slate-600">
                              (Container p{wu.container_id} • {wu.resources.length} MD5 resources • {wu.status})
                            </span>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-indigo-700">
                          <Layers className="h-3.5 w-3.5" />
                          {wu.bfabric_link}
                          <ExternalLink className="h-3 w-3" />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <RawNamespaceParamsAccordion
        tabId="run"
        title="Run Tab & FragViz Annotation Options (tab-run.*)"
        schemaParams={schemaParams}
        params={params}
        basePresetParams={basePresetParams}
        onParamChange={onParamChange}
      />
    </div>
  );
};
