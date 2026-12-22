import test from 'node:test'
import assert from 'node:assert/strict'
import {
  annotations,
  change,
  decodeMods,
  formatTmtAnnotation,
  numberTmtConditions,
  sanitizeTmtSample,
  serializeMods,
  validateTmtExperiment,
  validationPreset,
  quant,
} from '../../frontend/src/model/settings.ts'
import { addFiles, batch, toManifest } from '../../frontend/src/model/manifest.ts'

test('only the last selected quantification step runs, and all may be off', () => {
  let params = {}
  for (const key of [...quant, ...quant.toReversed()]) {
    params = change(params, key, 'true', [])
    assert.deepEqual(
      quant.filter((k) => params[k] === 'true'),
      [key],
    )
  }
  assert.ok(quant.every((key) => change(params, quant[0], 'false', [])[key] === 'false'))
})
test('manual enzyme and Koina selections propagate to related settings', () => {
  const enzyme = { name: 'trypsin', cut: 'KR', nocuts: 'P', sense: 'C' }
  const next = change({}, 'msfragger.misc.fragger.enzyme-dropdown-1', 'trypsin', [enzyme])
  assert.equal(next['msfragger.search_enzyme_cut_1'], 'KR')
  assert.equal(next['msfragger.search_enzyme_nocut_1'], 'P')
  assert.equal(next['msfragger.search_enzyme_sense_1'], 'C')
  const koina = change({}, 'msbooster.model', 'Koina', [])
  assert.match(koina['msbooster.koina-url'], /^https:/)
  const local = { 'msbooster.koina-url': 'local' }
  assert.equal(change(local, 'msbooster.model', 'Koina', [])['msbooster.koina-url'], 'local')
})
test('ValidationPreset changes filters while preserving unrelated options', () => {
  const params = {
    'protein-prophet.cmd-opts': '--maxppmdiff 2 --minprob 0.5',
    'peptide-prophet.cmd-opts': '--test',
    'percolator.min-prob': '0.7',
  }
  assert.equal(validationPreset(params, 'default')['percolator.min-prob'], '0.7')
  const off = validationPreset(params, 'none')
  assert.equal(off['phi-report.prot-fdr'], '1')
  assert.equal(off['protein-prophet.cmd-opts'], '--maxppmdiff 2 --minprob 0')
  const purified = validationPreset(off, 'purified')
  assert.equal(purified['phi-report.prot-fdr'], '1')
  assert.equal(purified['phi-report.psm-fdr'], '0.01')
  assert.equal(purified['protein-prophet.cmd-opts'], '--maxppmdiff 2')
  assert.equal(purified['percolator.min-prob'], '0.5')
})
test('separate channels and reference samples for repeated experiments', () => {
  const params = {
    [quant[1]]: 'true',
    'tmtintegrator.channel_num': 'TMT-2',
    'tmtintegrator.ref_tag': 'Ref',
  }
  const files = annotations(
    params,
    { 'TMT-2': { channels: ['126', '127C'] } },
    ['A', 'B', 'A'].map((experiment) => ({ experiment })),
    { 'TMT-2/B/126': 'Other' },
  )
  assert.deepEqual(
    files.map((file) => file.rows.map((row) => row.sample)),
    [
      ['A_Sample_01', 'Ref_A'],
      ['Other', 'Ref_B'],
    ],
  )
})
test('fixed and variable modifications survive a round trip and invalid rows fail', () => {
  const valid = '42.0106,[^,true,1; 0.0,N-Term Peptide,false,-1'
  assert.equal(serializeMods(decodeMods(valid)), valid)
  for (const raw of ['1,X,true', '2,X,maybe,1', 'invalid,M,false,1'])
    assert.throws(() => decodeMods(raw))
})
test('duplicates by full path, group numbering and stable row identity', () => {
  let id = 0
  const rows = addFiles([], ['/a/k.raw', '/b/k.raw', '/a/z.raw', '/a/k.raw'], 'DDA', () => ++id)
  const all = new Set([1, 2, 3])
  const grouped = batch(batch(rows, all, 'parent'), all, 'number')
  assert.deepEqual(
    grouped.map((r) => r.bioreplicate),
    [1, 1, 2],
  )
  const left = batch(grouped, new Set([2]), 'remove')
  assert.deepEqual(
    toManifest(left).map((r) => r.path),
    ['/a/k.raw', '/a/z.raw'],
  )
  assert.ok(!('id' in toManifest(left)[0]))
})
test('TMT annotation sanitization, condition auto-numbering and validation rules', () => {
  assert.equal(sanitizeTmtSample('  WT sample #1 ', '126'), 'WT_sample_1')
  assert.equal(sanitizeTmtSample('   ', '126'), 'Sample_126')
  const numbered = numberTmtConditions(
    [
      { channel: '126', sample: 'WT' },
      { channel: '127N', sample: 'WT' },
      { channel: '127C', sample: 'NA' },
      { channel: '128N', sample: 'Bridge_Plex2' },
    ],
    'Bridge',
    [{ experiment: 'Plex1', rows: [{ channel: '126', sample: 'WT_2' }] }],
  )
  assert.equal(
    formatTmtAnnotation(numbered),
    '126 WT_3\n127N WT_4\n127C NA\n128N Bridge_Plex2\n',
  )
  const issues = validateTmtExperiment(
    'Plex1',
    [
      { channel: '126', sample: 'WT_1' },
      { channel: '127N', sample: 'WT_1' },
    ],
    { 'tmtintegrator.add_Ref': '-1', 'tmtintegrator.ref_tag': 'Bridge', 'tmtintegrator.channel_num': 'TMT-6' },
    [],
    [
      { path: '/data/shared/1.raw', experiment: 'Plex1', bioreplicate: 1, dataType: 'DDA' },
      { path: '/data/shared/2.raw', experiment: 'Plex2', bioreplicate: 1, dataType: 'DDA' },
    ],
  )
  assert.ok(issues.some((m) => m.includes('Duplicate')))
  assert.ok(issues.some((m) => m.includes('Bridge')))
  assert.ok(issues.some((m) => m.includes('share folder')))
})
