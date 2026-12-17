import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Only store changed Java property lines. The pinned upstream files are already bundled.
// Verify the whole reconstructed Swing export, including whitespace, against its digest.
export function compressCaptures(source, capture, output) {
  const read = (path) => readFileSync(path, 'utf8')
  const names = readdirSync(join(capture, 'workflows'))
    .filter((f) => f.endsWith('.workflow'))
    .sort()
  if (names.length !== 74) throw Error('Incomplete workflow capture')
  const records = {}
  for (const name of [...names, 'edited.workflow']) {
    const edited = name === 'edited.workflow'
    const original = read(join(source, edited ? 'LFQ-MBR.workflow' : name)).split('\n')
    const actual = read(join(capture, edited ? '' : 'workflows', name))
    const lines = actual.split('\n')
    if (lines.length !== original.length) throw Error('Line count changed for ' + name)
    const replacements = lines.flatMap((line, i) => (line === original[i] ? [] : [[i, line]]))
    records[name] = { sha256: createHash('sha256').update(actual).digest('hex'), replacements }
  }
  mkdirSync(output, { recursive: true })
  for (const name of [
    'ascending.fp-manifest',
    'descending.fp-manifest',
    'remove.fp-manifest',
    'annotation.txt',
  ])
    copyFileSync(join(capture, name), join(output, name))
  writeFileSync(join(output, 'exports.json'), JSON.stringify(records, null, 2) + '\n')
}
