import type { ManifestRow } from '../types.js'
export const acquisitionTypes = ['DDA', 'DDA+', 'DIA', 'GPF-DIA', 'DIA-Quant', 'DIA-Lib']
export interface Row extends ManifestRow {
  id: number
}
export function toManifest(rows: Row[]): ManifestRow[] {
  return rows.map(({ path, experiment, bioreplicate, dataType }) => ({
    path,
    experiment,
    bioreplicate,
    dataType,
  }))
}
export function experimentName(text: string) {
  return text.trim().replace(/[^a-zA-Z0-9_]/g, '_')
}
export function addFiles(rows: Row[], paths: string[], type: string, nextId: () => number) {
  const present = new Set(rows.map((r) => r.path))
  const added: Row[] = []
  for (const path of paths) {
    if (!path || present.has(path)) continue
    present.add(path)
    added.push({ id: nextId(), path, experiment: '', bioreplicate: null, dataType: type })
  }
  return [...rows, ...added]
}
export type Action =
  | 'type'
  | 'experiment'
  | 'parent'
  | 'filename'
  | 'consecutive'
  | 'replicate'
  | 'number'
  | 'sequence'
  | 'remove'
  | 'clear'
export function batch(rows: Row[], ids: Set<number>, action: Action, value = ''): Row[] {
  const counts = new Map<string, number>()
  let i = 0
  if (action === 'remove') return rows.filter((row) => !ids.has(row.id))
  return rows.map((row) => {
    if (!ids.has(row.id)) return row
    i++
    switch (action) {
      case 'type':
        return { ...row, dataType: value }
      case 'experiment':
        return { ...row, experiment: experimentName(value) }
      case 'parent':
        return { ...row, experiment: experimentName(row.path.split('/').at(-2) ?? '') }
      case 'filename':
        return {
          ...row,
          experiment: experimentName(
            row.path
              .split('/')
              .at(-1)!
              .replace(/\.[^.]*$/, ''),
          ),
        }
      case 'consecutive':
        return { ...row, experiment: experimentName(value) + i }
      case 'sequence':
        return { ...row, bioreplicate: i }
      case 'replicate':
        return { ...row, bioreplicate: value ? Number(value) : null }
      case 'number': {
        const next = (counts.get(row.experiment) ?? 0) + 1
        counts.set(row.experiment, next)
        return { ...row, bioreplicate: next }
      }
      case 'clear':
        return { ...row, experiment: '', bioreplicate: null }
    }
  })
}
