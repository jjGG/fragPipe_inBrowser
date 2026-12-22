import { api } from '../api.js'
import type {
  ExecutionPlanPreview,
  FastaInspectStats,
  ModEntry,
  PreparedFastaInfo,
  RuntimeConfig,
  TmtChannelRow,
  UiSchemaResponse,
  UniprotOrganismPreset,
  WorkflowDetailResponse,
  WorkflowSummary,
} from '../types.js'
import {
  annotations,
  change,
  decodeMods,
  modsKeys,
  quant,
  sanitizeTmtSample,
  serializeMods,
  type Params,
} from '../model/settings.js'
import { addFiles, toManifest, type Row } from '../model/manifest.js'
import { Jobs, readText, saveFile } from './files.js'
import { reports, toggleFor } from '../model/panels.js'

export class Session {
  config!: RuntimeConfig
  schema!: UiSchemaResponse
  presets: WorkflowSummary[] = []
  workflow!: WorkflowDetailResponse
  params: Params = {}
  samples: Params = {}
  rows: Row[] = []
  vars: ModEntry[] = []
  fixed: ModEntry[] = []
  page = 'workflow'
  filter = ''
  raw = false
  quantPage = 0
  reportPage = 0
  presetFilter = ''
  pinned = false
  favorites: string[] = JSON.parse(localStorage.getItem('fragpipe-favorites') ?? '[]')
  error = ''
  notice = ''
  loading = false
  picker?: 'runs' | 'fasta' | 'save-manifest' | 'run-folder'
  manifestFolder = '/work'
  runFolder?: string
  recursive = false
  jobs = new Jobs(
    () => this.draw(),
    (reason) => this.fail(reason),
  )
  jobName = 'FragPipe_Analysis'
  dryRun = true
  mode = 'docker'
  resumeId = ''
  submitting = false
  preview?: ExecutionPlanPreview
  previewError = ''
  previewTab = 'Steps'
  prepared: PreparedFastaInfo[] = []
  organisms: UniprotOrganismPreset[] = []
  prepare = { addDecoys: true, addContaminants: true, contaminantSet: 'crap118', addIrt: false }
  uniprot = { uniprotId: 'UP000005640', reviewedOnly: true, includeIsoforms: false }
  stats?: FastaInspectStats
  savedAnnotations: Params = {}
  tmtDialog?: {
    experiment: string
    rows: TmtChannelRow[]
    folder?: string
    existingPath?: string | null
    saving?: boolean
    error?: string
  }
  private version = 0
  private previewVersion = 0
  private timer?: number
  private nextId = 0
  constructor(readonly draw: () => void) {}
  fail(reason: unknown) {
    this.error = reason instanceof Error ? reason.message : String(reason)
    this.draw()
  }
  async attempt(task: () => Promise<void>) {
    this.error = ''
    this.notice = ''
    try {
      await task()
    } catch (reason) {
      this.fail(reason)
    }
    this.draw()
  }
  async init() {
    const [config, schema, presets] = await Promise.all([
      api.getRuntimeConfig(),
      api.getSchema(),
      api.listWorkflows(),
    ])
    this.config = config
    if (!config.docker_exec_enabled && config.local_exec_enabled) this.mode = 'local'
    this.manifestFolder = localStorage.getItem(this.manifestFolderKey) ?? '/work'
    this.schema = schema
    this.presets = presets
    await this.load('LFQ-MBR')
  }
  dispose() {
    this.jobs.close()
    clearTimeout(this.timer)
    this.previewVersion++
  }
  navigate(page: string) {
    this.page = page
    this.filter = ''
    this.raw = false
    this.error = ''
    this.notice = ''
    if (page === 'run') {
      void import('../shared/code.js')
      void this.attempt(() => this.jobs.refresh())
      this.invalidate()
    } else if (page === 'database')
      void this.attempt(async () => {
        ;[this.prepared, this.organisms] = await Promise.all([
          api.listPreparedFastas(),
          api.listUniprotPresets(),
        ])
      })
    this.draw()
  }
  get imported() {
    return this.workflow.importedKeyCount !== undefined
  }
  get changed() {
    return Object.keys(this.params).filter((key) => this.params[key] !== this.workflow.params[key])
  }
  get annotationFiles() {
    return annotations(this.params, this.schema.quantLabels, this.rows, this.samples)
  }
  get selectedKit() {
    return this.params['tmtintegrator.channel_num']
  }
  get db() {
    return this.params['database.db-path']
  }
  get prefix() {
    return this.params['database.decoy-tag'] || 'rev_'
  }
  toggleFavorite(name: string) {
    this.favorites = this.favorites.includes(name)
      ? this.favorites.filter((f) => f !== name)
      : [...this.favorites, name]
    localStorage.setItem('fragpipe-favorites', JSON.stringify(this.favorites))
    this.draw()
  }
  async load(name: string, file?: File) {
    const version = ++this.version
    this.loading = true
    this.draw()
    try {
      const detail = file
        ? await api.parseWorkflowFile(await readText(file), name)
        : await api.getWorkflow(name)
      if (version !== this.version) return
      const local: Params = {}
      for (const key of [
        'database.db-path',
        'diann.executable-path',
        'workflow.threads',
        'workflow.ram',
      ]) {
        if (this.params[key] && (!file || !detail.params[key] || key.startsWith('workflow.')))
          local[key] = this.params[key]
      }
      this.workflow = { ...detail, params: { ...detail.params, ...local } }
      this.reset()
    } catch (reason) {
      if (version === this.version) this.fail(reason)
    } finally {
      if (version === this.version) {
        this.loading = false
        this.draw()
      }
    }
  }
  reset() {
    this.params = { ...this.workflow.params }
    this.vars = this.workflow.varMods
    this.fixed = this.workflow.fixMods
    const quantIndex = quant.findIndex((key) => this.params[key] === 'true')
    if (quantIndex >= 0) this.quantPage = quantIndex
    const reportIndex = reports.findIndex(
      (ns) => this.params[toggleFor(ns, this.schema.parameters)!] === 'true',
    )
    if (reportIndex >= 0) this.reportPage = reportIndex
    this.filter = ''
    this.raw = false
    this.samples = {}
    this.savedAnnotations = {}
    this.tmtDialog = undefined
    this.stats = undefined
    this.notice = ''
    this.error = ''
    this.invalidate()
  }
  edit(key: string, value: string, raw = false) {
    const index = modsKeys.indexOf(key)
    if (index !== -1) {
      try {
        this.setMods(index, decodeMods(value))
      } catch (reason) {
        this.fail(reason)
      }
      return
    }
    if (key === 'database.db-path' || key === 'database.decoy-tag') this.stats = undefined
    this.params = raw
      ? { ...this.params, [key]: value }
      : change(this.params, key, value, this.schema.enzymes)
    this.invalidate()
  }
  setMods(index: number, mods: ModEntry[]) {
    if (index === 0) this.vars = mods
    else this.fixed = mods
    this.params = { ...this.params, [modsKeys[index]]: serializeMods(mods) }
    this.invalidate()
  }
  replaceRows(rows: Row[]) {
    this.rows = rows
    this.invalidate()
  }
  add(paths: string[]) {
    this.replaceRows(addFiles(this.rows, paths, this.workflow.recommendedDataType, () => ++this.nextId))
  }
  async importManifest(file: File) {
    const text = await readText(file)
    const { rows } = await api.parseManifestFile(text)
    const ignored =
      text.split(/\r?\n/).filter((line) => line.trim() && !/^\s*(#|\/\/)/.test(line)).length -
      rows.length
    if (ignored)
      this.notice = `Skipped ${ignored} invalid manifest row(s). Check file paths and replicate numbers.`
    this.replaceRows(rows.map((row) => ({ ...row, id: ++this.nextId })))
  }
  async saveManifest(folder: string, filename: string) {
    const { path } = await api.saveManifest(this.workflow.name, toManifest(this.rows), folder, filename)
    this.manifestFolder = folder
    localStorage.setItem(this.manifestFolderKey, folder)
    this.error = ''
    this.notice = `Saved manifest to ${path}`
  }
  private get manifestFolderKey() {
    return `fragpipe-manifest-folder:${this.config.jobs_mount}`
  }
  get outputFolder() {
    return this.runFolder ?? this.manifestFolder
  }
  get outputPath() {
    const resumeJob = this.jobs.list.find((job) => job.job_id === this.resumeId)
    const suffix = this.outputFolder.slice('/work'.length)
    const sep = this.config.jobs_mount.includes('\\') ? suffix.replaceAll('/', '\\') : suffix
    return resumeJob?.job_dir ?? this.config.jobs_mount + sep
  }
  async saveWorkflow() {
    const { name } = this.workflow
    saveFile(name + '.workflow', await api.exportWorkflowText(name, this.params, this.vars, this.fixed))
  }
  async saveAnnotation(experiment: string) {
    const plan = await api.previewExecution(this.payload())
    saveFile(experiment + '_annotation.txt', plan.tmt_annotations[experiment + '/annotation.txt'])
  }
  experimentPaths(experiment: string) {
    return this.rows.filter((r) => (r.experiment || 'Plex1') === experiment).map((r) => r.path)
  }
  async openTmtEditor(experiment: string) {
    const current = this.annotationFiles.find((f) => f.experiment === experiment)?.rows ?? []
    const hasCustom = current.some(
      (r) => this.samples[[this.selectedKit, experiment, r.channel].join('/')] !== undefined,
    )
    const dialog: NonNullable<Session['tmtDialog']> = {
      experiment,
      rows: current.map((r) => ({ ...r })),
    }
    this.tmtDialog = dialog
    this.draw()
    const paths = this.experimentPaths(experiment)
    if (!paths.length) return
    try {
      const info = await api.inspectTmtAnnotation(experiment, paths)
      if (this.tmtDialog !== dialog) return
      dialog.folder = info.folder
      dialog.existingPath = info.path
      if (info.path) this.savedAnnotations[experiment] = info.path
      if (!hasCustom && info.rows.length === dialog.rows.length) {
        const byChannel = new Map(info.rows.map((r) => [r.channel, r.sample]))
        if (dialog.rows.every((r) => byChannel.has(r.channel)))
          dialog.rows = dialog.rows.map((r) => ({ channel: r.channel, sample: byChannel.get(r.channel)! }))
      }
    } catch (reason) {
      if (this.tmtDialog === dialog)
        dialog.error = reason instanceof Error ? reason.message : String(reason)
    }
    this.draw()
  }
  applyTmtDraft(rows?: TmtChannelRow[]) {
    const dialog = this.tmtDialog
    if (!dialog) return
    for (const row of rows ?? dialog.rows)
      this.samples[[this.selectedKit, dialog.experiment, row.channel].join('/')] = sanitizeTmtSample(
        row.sample,
        row.channel,
      )
    this.tmtDialog = undefined
    this.invalidate()
  }
  async saveTmtToPlex() {
    const dialog = this.tmtDialog
    if (!dialog || dialog.saving) return
    const paths = this.experimentPaths(dialog.experiment)
    const sanitized = dialog.rows.map((r) => ({
      channel: r.channel,
      sample: sanitizeTmtSample(r.sample, r.channel),
    }))
    dialog.saving = true
    dialog.error = ''
    this.draw()
    try {
      const { path } = await api.saveTmtAnnotation(dialog.experiment, paths, sanitized)
      this.savedAnnotations[dialog.experiment] = path
      this.applyTmtDraft(sanitized)
      this.notice = `Saved annotation to ${path}`
    } catch (reason) {
      dialog.error = reason instanceof Error ? reason.message : String(reason)
    } finally {
      dialog.saving = false
      this.draw()
    }
  }
  async inspect() {
    const path = this.db,
      prefix = this.prefix
    const stats = await api.inspectFasta(path, prefix)
    if (this.db === path && this.prefix === prefix) this.stats = stats
  }
  async prepareFasta(source: 'server' | 'uniprot' | File) {
    const options = { ...this.prepare, decoyPrefix: this.prefix }
    const result =
      source === 'server'
        ? await api.prepareServerFasta({ ...options, sourcePath: this.db })
        : source === 'uniprot'
          ? await api.downloadUniprotFasta({ ...options, ...this.uniprot })
          : await api.uploadLocalFasta({ ...options, file: source })
    this.prepared = await api.listPreparedFastas()
    this.edit('database.db-path', result.path)
    await this.inspect()
  }
  payload() {
    return {
      jobName: this.jobName,
      workflowPreset: this.workflow.name,
      params: this.params,
      manifest: toManifest(this.rows),
      tmtAnnotations: this.annotationFiles,
      threads: Number(this.params['workflow.threads']),
      ramGb: Number(this.params['workflow.ram']),
      executionMode: this.mode,
      dryRun: this.dryRun,
      resume: Boolean(this.resumeId),
      resumeJobId: this.resumeId || undefined,
      outputFolder: this.outputFolder,
    }
  }
  invalidate() {
    const revision = ++this.previewVersion
    this.preview = undefined
    this.previewError = ''
    clearTimeout(this.timer)
    if (this.page === 'run')
      this.timer = window.setTimeout(async () => {
        try {
          const result = await api.previewExecution(this.payload())
          if (revision === this.previewVersion) this.preview = result
        } catch (reason) {
          if (revision === this.previewVersion) this.previewError = String(reason)
        }
        this.draw()
      }, 180)
    this.draw()
  }
  async submit() {
    if (!this.canSubmit) return
    this.submitting = true
    this.draw()
    try {
      const job = await api.submitJob(this.payload())
      this.resumeId = ''
      await this.jobs.refresh(job.job_id)
      this.invalidate()
    } finally {
      this.submitting = false
    }
  }
  get canSubmit() {
    const ready =
      this.mode === 'simulate' ||
      (this.mode === 'docker' && this.config.docker_exec_enabled) ||
      (this.mode === 'local' && this.config.local_exec_enabled)
    return (
      this.preview &&
      !this.submitting &&
      ready &&
      !this.preview.validation_issues.some((i) => i.severity === 'error')
    )
  }
}
