import { downloadTextFile, api } from '../api.js'
import type { JobStatusRecord } from '../types.js'

export async function readText(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : 'utf-8'
  return new TextDecoder(encoding, { fatal: true }).decode(bytes)
}
export function saveFile(name: string, content: string) {
  downloadTextFile(name.replace(/[\\/:*?"<>|]/g, '_'), content)
}
export function chooseFile(event: Event, handle: (file: File) => void) {
  const field = event.currentTarget as HTMLInputElement
  const file = field.files?.[0]
  if (file) handle(file)
  field.value = ''
}

export class Jobs {
  list: JobStatusRecord[] = []
  current?: JobStatusRecord
  private stream?: EventSource
  private revision = 0
  constructor(
    private redraw: () => void,
    private fail: (reason: unknown) => void,
  ) {}
  close() {
    this.revision++
    this.stream?.close()
    this.stream = undefined
  }
  async refresh(id = this.current?.job_id) {
    const revision = ++this.revision
    const jobs = await api.listJobs()
    if (this.revision !== revision) return
    this.list = jobs
    this.select(jobs.find((job) => job.job_id === id) ?? jobs[0])
  }
  select(job?: JobStatusRecord) {
    this.close()
    this.current = job
    if (job && ['QUEUED', 'RUNNING'].includes(job.status)) {
      const stream = (this.stream = new EventSource(
        '/api/jobs/' + encodeURIComponent(job.job_id) + '/stream',
      ))
      // The server replays the entire log on each subscription.
      stream.onopen = () => {
        job.log_lines = []
      }
      stream.onmessage = (event) => {
        if (stream !== this.stream) return
        job.log_lines.push(JSON.parse(event.data).line)
        this.redraw()
      }
      stream.addEventListener('done', () => {
        if (stream !== this.stream) return
        this.close()
        void this.refresh(job.job_id).catch(this.fail)
      })
      stream.onerror = () => {
        if (stream !== this.stream) return
        this.close()
        this.fail('Job log disconnected. Refresh the queue to reconnect.')
      }
    }
    this.redraw()
  }
}
