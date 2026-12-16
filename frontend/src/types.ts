export interface FragPipeTabDef {
  id: string;
  title: string;
  description: string;
}

export interface EnzymeDef {
  name: string;
  cut: string;
  nocuts: string;
  sense: string;
}

export interface EnumOption {
  label: string;
  value: string;
}

export interface ParameterSchema {
  key: string;
  tab_id: string;
  namespace: string;
  label: string;
  value_type: 'boolean' | 'int' | 'float' | 'enum' | 'mods_table' | 'string';
  default_value: string;
  options: EnumOption[];
}

export interface QuantLabelDef {
  type: string;
  mass: number;
  channels: string[];
}

export interface CommonModPreset {
  name: string;
  massDelta: number;
  sites: string;
  maxOccurrences: number;
}

export interface UiSchemaResponse {
  tabs: FragPipeTabDef[];
  enzymes: EnzymeDef[];
  quantLabels: Record<string, QuantLabelDef>;
  commonVarMods: CommonModPreset[];
  parameters: ParameterSchema[];
}

export interface WorkflowSummary {
  name: string;
  category: string;
  pinned: boolean;
  description: string;
  saved_with_ver: string;
  active_tools: string[];
  recommended_data_type: string;
  recommended_im_ms: boolean;
}

export interface ModEntry {
  massDelta: number;
  sites: string;
  enabled: boolean;
  maxOccurrences: number;
}

export interface ConfiguredParamHighlight {
  key: string;
  label: string;
  value: string;
  display_value: string;
}

export interface TabConfiguredGroup {
  tab_id: string;
  tab_title: string;
  items: ConfiguredParamHighlight[];
}

export interface WorkflowDetailResponse {
  name: string;
  cleanDescription: string;
  recommendedDataType: string;
  recommendedImMs: boolean;
  params: Record<string, string>;
  varMods: ModEntry[];
  fixMods: ModEntry[];
  activeTools: string[];
  configuredGroups: TabConfiguredGroup[];
  importedKeyCount?: number;
}

export interface ManifestRow {
  path: string;
  experiment: string;
  bioreplicate: number | null;
  dataType: 'DDA' | 'DDA+' | 'DIA' | 'GPF-DIA' | 'DIA-Quant' | 'DIA-Lib' | string;
  bfabricResourceId?: number | null;
}

export interface TmtChannelRow {
  channel: string;
  sample: string;
}

export interface TmtExperimentAnnotation {
  experiment: string;
  rows: TmtChannelRow[];
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  target: string;
  message: string;
}

export interface PipelineCommandStep {
  step_number: number;
  tool: string;
  binary_type: string;
  summary: string;
  commandPreview: string;
}

export interface ExecutionPlanPreview {
  workflow_text: string;
  manifest_text: string;
  tmt_annotations: Record<string, string>;
  headless_cli: string;
  docker_cli: string;
  active_tools: string[];
  pipeline_steps: PipelineCommandStep[];
  validation_issues: ValidationIssue[];
}

export interface BfabricSession {
  mode: string;
  authenticated: boolean;
  user_login: string;
  user_name: string;
  container_id: number;
  container_name: string;
  application_id: number;
  application_name: string;
  bfabric_url: string;
}

export interface BfabricContainerOption {
  container_id: number;
  name: string;
  workflow_hint: string;
}

export interface BfabricInputResource {
  resource_id: number;
  container_id: number;
  name: string;
  staged_path: string;
  size_mb: number;
  instrument: string;
  suggested_experiment: string;
  suggested_bioreplicate: number;
  suggested_data_type: string;
}

export interface FgczFastaDatabase {
  id: string;
  label: string;
  organism: string;
  uniprot_proteome: string;
  path: string;
  entries_count: number;
  includes_decoys: boolean;
  decoy_prefix: string;
  includes_contaminants: boolean;
}

export interface UniprotOrganismPreset {
  id: string;
  label: string;
}

export interface PreparedFastaInfo {
  filename: string;
  path: string;
  source_type: string;
  source_label: string;
  total_sequences: number;
  target_sequences: number;
  contaminant_sequences: number;
  decoy_sequences: number;
  decoy_pct: number;
  decoy_prefix: string;
  includes_contaminants: boolean;
  includes_irt: boolean;
  size_bytes: number;
  created_at: string;
}

export interface FastaInspectStats {
  total_sequences: number;
  target_sequences: number;
  contaminant_sequences: number;
  decoy_sequences: number;
  decoy_pct: number;
  detected_decoy_prefix: string;
}

export interface BfabricRegisteredResource {
  resource_id: number;
  workunit_id: number;
  name: string;
  relative_path: string;
  size_bytes: number;
  md5: string;
  storage_id: number;
}

export interface BfabricWorkunitRecord {
  workunit_id: number;
  container_id: number;
  name: string;
  status: string;
  workflow_preset: string;
  created_at: string;
  bfabric_link: string;
  resources: BfabricRegisteredResource[];
}

export interface JobOutputFile {
  name: string;
  relative_path: string;
  size_bytes: number;
}

export interface JobStatusRecord {
  job_id: string;
  job_name: string;
  workflow_preset: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  execution_mode: string;
  dry_run: boolean;
  resume?: boolean;
  container_id: number;
  threads: number;
  ram_gb: number;
  created_at: string;
  finished_at: string | null;
  job_dir: string;
  docker_cli: string;
  headless_cli: string;
  active_tools: string[];
  log_lines: string[];
  output_files: JobOutputFile[];
  bfabric_workunit: BfabricWorkunitRecord | null;
}

export interface EngineTile {
  name: string;
  key: string;
  version: string;
  kind: string;
  description: string;
  url: string;
}

export interface RuntimeConfig {
  fragpipe_target_version: string;
  docker_exec_enabled?: boolean;
  docker_cli_found: boolean;
  docker_bin_path: string;
  docker_image: string;
  container_fragpipe_bin: string;
  external_tools_mount: string;
  data_mount: string;
  databases_mount: string;
  local_fragpipe_bin: string | null;
  bfabric_mode: string;
  bfabric_url: string;
  engine_tiles?: EngineTile[];
  bundled_tools: Array<{
    name: string;
    version: string;
    kind: string;
    license: string;
  }>;
}
