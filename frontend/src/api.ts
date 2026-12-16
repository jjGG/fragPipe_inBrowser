import type {
  BfabricContainerOption,
  BfabricInputResource,
  BfabricSession,
  BfabricWorkunitRecord,
  ExecutionPlanPreview,
  FastaInspectStats,
  FgczFastaDatabase,
  JobStatusRecord,
  ManifestRow,
  ModEntry,
  PreparedFastaInfo,
  RuntimeConfig,
  TmtExperimentAnnotation,
  UiSchemaResponse,
  UniprotOrganismPreset,
  WorkflowDetailResponse,
  WorkflowSummary,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API ${res.status}: ${errText}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getRuntimeConfig: () => requestJson<RuntimeConfig>('/api/config/runtime'),
  getSchema: () => requestJson<UiSchemaResponse>('/api/schema'),
  listWorkflows: () => requestJson<WorkflowSummary[]>('/api/workflows'),
  getWorkflow: (name: string) =>
    requestJson<WorkflowDetailResponse>(`/api/workflows/${encodeURIComponent(name)}`),

  parseWorkflowFile: (content: string, name: string) =>
    requestJson<WorkflowDetailResponse>('/api/workflows/parse', {
      method: 'POST',
      body: JSON.stringify({ content, name }),
    }),

  exportWorkflowText: async (
    workflowName: string,
    params: Record<string, string>,
    varMods: ModEntry[],
    fixMods: ModEntry[]
  ): Promise<string> => {
    const res = await fetch('/api/workflows/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workflowName, params, varMods, fixMods }),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.text();
  },

  parseManifestFile: (content: string) =>
    requestJson<{ rows: ManifestRow[] }>('/api/manifest/parse', {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  exportManifestText: async (rows: ManifestRow[]): Promise<string> => {
    const res = await fetch('/api/manifest/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows }),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.text();
  },

  previewExecution: (payload: {
    jobName: string;
    workflowPreset: string;
    params: Record<string, string>;
    manifest: ManifestRow[];
    tmtAnnotations: TmtExperimentAnnotation[];
    threads: number;
    ramGb: number;
    dryRun: boolean;
    resume: boolean;
    executionMode: string;
    containerId: number;
  }) =>
    requestJson<ExecutionPlanPreview>('/api/execution/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitJob: (payload: {
    jobName: string;
    workflowPreset: string;
    params: Record<string, string>;
    manifest: ManifestRow[];
    tmtAnnotations: TmtExperimentAnnotation[];
    threads: number;
    ramGb: number;
    dryRun: boolean;
    resume: boolean;
    executionMode: string;
    autoStageBfabric: boolean;
    containerId: number;
    bfabricToken?: string | null;
  }) =>
    requestJson<JobStatusRecord>('/api/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listJobs: () => requestJson<JobStatusRecord[]>('/api/jobs'),
  getJob: (jobId: string) => requestJson<JobStatusRecord>(`/api/jobs/${encodeURIComponent(jobId)}`),
  cancelJob: (jobId: string) =>
    requestJson<JobStatusRecord>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    }),

  stageJobToBfabric: (jobId: string, containerId: number, workunitName?: string) =>
    requestJson<BfabricWorkunitRecord>(`/api/jobs/${encodeURIComponent(jobId)}/stage-bfabric`, {
      method: 'POST',
      body: JSON.stringify({ containerId, workunitName }),
    }),

  getBfabricSession: (containerId?: number, token?: string | null) => {
    const qs = new URLSearchParams();
    if (containerId) qs.set('containerId', String(containerId));
    if (token) qs.set('token', token);
    return requestJson<BfabricSession>(`/api/bfabric/session?${qs.toString()}`);
  },

  listBfabricContainers: () => requestJson<BfabricContainerOption[]>('/api/bfabric/containers'),
  listBfabricResources: (containerId?: number) =>
    requestJson<BfabricInputResource[]>(
      containerId ? `/api/bfabric/resources?containerId=${containerId}` : '/api/bfabric/resources'
    ),
  listFastaDatabases: () => requestJson<FgczFastaDatabase[]>('/api/bfabric/fasta'),
  listBfabricWorkunits: () => requestJson<BfabricWorkunitRecord[]>('/api/bfabric/workunits'),

  listUniprotPresets: () => requestJson<UniprotOrganismPreset[]>('/api/fasta/uniprot-presets'),
  listPreparedFastas: () => requestJson<PreparedFastaInfo[]>('/api/fasta/prepared'),

  uploadLocalFasta: async (payload: {
    file: File;
    addDecoys: boolean;
    addContaminants: boolean;
    contaminantSet: string;
    addIrt: boolean;
    decoyPrefix: string;
  }): Promise<PreparedFastaInfo> => {
    const form = new FormData();
    form.append('file', payload.file);
    form.append('add_decoys', String(payload.addDecoys));
    form.append('add_contaminants', String(payload.addContaminants));
    form.append('contaminant_set', payload.contaminantSet);
    form.append('add_irt', String(payload.addIrt));
    form.append('decoy_prefix', payload.decoyPrefix);
    const res = await fetch('/api/fasta/upload-local', {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`API ${res.status}: ${errText}`);
    }
    return res.json() as Promise<PreparedFastaInfo>;
  },

  prepareServerFasta: (payload: {
    sourcePath: string;
    addDecoys: boolean;
    addContaminants: boolean;
    contaminantSet: string;
    addIrt: boolean;
    decoyPrefix: string;
  }) =>
    requestJson<PreparedFastaInfo>('/api/fasta/prepare-server-path', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  downloadUniprotFasta: (payload: {
    uniprotId: string;
    reviewedOnly: boolean;
    includeIsoforms: boolean;
    addDecoys: boolean;
    addContaminants: boolean;
    contaminantSet: string;
    addIrt: boolean;
    decoyPrefix: string;
  }) =>
    requestJson<PreparedFastaInfo>('/api/fasta/download-uniprot', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  inspectFasta: (path: string, decoyPrefix: string) =>
    requestJson<FastaInspectStats>(
      `/api/fasta/inspect?path=${encodeURIComponent(path)}&decoyPrefix=${encodeURIComponent(decoyPrefix)}`
    ),
};

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
