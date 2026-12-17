import { test, expect, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const read = (name: string) => readFileSync(resolve(root, name), 'utf8')
const fixture = (name: string) => read('tests/fixtures/fragpipe/25.0/' + name)
const records: Record<string, { sha256: string; replacements: [number, string][] }> = JSON.parse(
  fixture('exports.json'),
)
function swing(name: string) {
  const record = records[name + '.workflow']
  const lines = read(
    'src/fragpipe_web/data/workflows/' + (name === 'edited' ? 'LFQ-MBR' : name) + '.workflow',
  ).split('\n')
  for (const [index, line] of record.replacements) lines[index] = line
  const content = lines.join('\n')
  expect(createHash('sha256').update(content).digest('hex')).toBe(record.sha256)
  return content
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const nav = (page: Page, name: string) =>
  page.getByRole('tablist').getByRole('tab', { name, exact: true })
const field = (page: Page, key: string) => page.locator('[name="' + key + '"]')
async function download(page: Page, label: string) {
  const pending = page.waitForEvent('download', { timeout: 8000 })
  await button(page, label).click()
  return readFileSync(await (await pending).path(), 'utf8')
}
async function saveManifest(page: Page) {
  await button(page, 'Save as manifest').click()
  const dialog = page.getByRole('dialog', { name: 'Save manifest' })
  const saved = page.waitForResponse((response) => response.url().endsWith('/api/manifest/save'))
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  const response = await saved
  expect(response.ok()).toBeTruthy()
  await expect(dialog).not.toBeVisible()
  const { path } = await response.json()
  return readFileSync(path, 'utf8')
}
async function compare(page: Page, name: string, content: string) {
  expect(content).not.toMatch(
    /^(?:workflow\.(?:ram|threads)|workdir|diann\.executable-path|database\.db-path|fragpipe-config\..*)=/m,
  )
  expect(content).toContain('workflow.saved-with-ver=25.0')
  const response = await page.request.post('/api/equivalence/compare', {
    data: { referenceWorkflow: swing(name), candidateWorkflow: content },
  })
  expect(response.ok()).toBeTruthy()
  return (await response.json()).workflow
}
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByLabel('Workflow preset', { exact: true })).toHaveValue('LFQ-MBR')
})
test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([])
})

for (const variation of ['ascending', 'descending', 'remove']) {
  test('Java sorted selection • ' + variation, async ({ page }) => {
    const input = ['c', 'a', 'e', 'b', 'd'].map((n) => '/data/' + n + '.raw\texp\t\tDDA').join('\n')
    await page.locator('#import-manifest').setInputFiles({
      name: 'selection.fp-manifest',
      mimeType: 'text/plain',
      buffer: Buffer.from(input),
    })
    const rows = page.locator('.tabulator-row')
    await expect(rows).toHaveCount(5)
    const sort = page.locator('.tabulator-col[tabulator-field=path]')
    await sort.click()
    if (variation === 'descending') await sort.click()
    await expect(rows.first()).toContainText(variation === 'descending' ? 'e.raw' : 'a.raw')
    await rows.first().getByRole('checkbox').check()
    if (variation !== 'descending') await rows.nth(1).getByRole('checkbox').check()
    if (variation === 'remove') await button(page, 'Remove selected files').click()
    else await page.getByRole('button', { name: 'Set DIA', exact: true }).click()
    const actual = await saveManifest(page)
    expect(actual).toEqual(fixture(variation + '.fp-manifest'))
    await page.reload()
    await page
      .locator('#import-manifest')
      .setInputFiles({ name: 'reopen.fp-manifest', mimeType: 'text/plain', buffer: Buffer.from(actual) })
    await expect(rows).toHaveCount(variation === 'remove' ? 3 : 5)
    expect(await saveManifest(page)).toEqual(actual)
  })
}

const names = Object.keys(records)
  .filter((f) => f !== 'edited.workflow')
  .map((f) => f.slice(0, -9))
for (const name of names) {
  test('Swing preset • ' + name, async ({ page }) => {
    const select = page.getByLabel('Workflow preset', { exact: true })
    await expect(select.locator('option')).toHaveCount(74)
    await select.selectOption(name)
    await expect(page.locator('[data-preset]')).toHaveAttribute('data-preset', name)
    await nav(page, 'MSFragger').click()
    const expected = swing(name)
    for (const key of ['msfragger.precursor_mass_lower', 'msfragger.output_format']) {
      const line = expected.split('\n').find((property) => property.startsWith(key + '='))!
      await expect(field(page, key)).toHaveValue(line.slice(key.length + 1))
    }
    const content = await download(page, 'Export workflow')
    expect(content).toEqual(expected)
    expect(await compare(page, name, content), name).toMatchObject({
      equivalent: true,
      compared_key_count: expect.any(Number),
    })
    await page.reload()
    await page
      .locator('#import-workflow')
      .setInputFiles({ name: name + '.workflow', mimeType: 'text/plain', buffer: Buffer.from(content) })
    await expect(page.locator('[data-preset]')).toHaveAttribute('data-preset', 'imported')
    const reopened = await download(page, 'Export workflow')
    expect(reopened).toEqual(swing(name))
    expect(await compare(page, name, reopened), name).toMatchObject({
      equivalent: true,
    })
  })
}
test('reject a modified Swing reference', async ({ page }) => {
  expect(names).toHaveLength(74)
  const wrong = swing('LFQ-MBR').replace(
    'msfragger.precursor_mass_lower=-20',
    'msfragger.precursor_mass_lower=-99',
  )
  expect((await compare(page, 'LFQ-MBR', wrong)).equivalent).toBe(false)
})

test('edited Swing settings across tabs, including implicit changes and annotation writer', async ({
  page,
}) => {
  await nav(page, 'Config').click()
  await expect(page.getByText('Docker execution disabled')).toBeVisible()
  const edits = Object.fromEntries(
    read('tests/java/edits.properties')
      .trim()
      .split('\n')
      .map((line) => line.split('=')),
  )
  for (const [tab, key] of [
    ['DIA Pseudo MS2', 'diaumpire.run-diaumpire'],
    ['Database', 'fragmeta.run-fragmeta'],
    ['MSFragger', 'msfragger.precursor_mass_lower'],
    ['Validation', 'peptide-prophet.run-peptide-prophet'],
    ['De Novo', 'fragnovo.run-fragnovo'],
    ['Glyco', 'glycoshepherd.run-glycoshepherd'],
    ['Library Builder', 'speclibgen.run-speclibgen'],
    ['Skyline', 'skyline.run-skyline'],
    ['Special Reports', 'fpopreporter.run-fpopreporter'],
    ['Run', 'tab-run.write_sub_mzml'],
    ['Downstream', 'saintexpress.run-saint-express'],
  ]) {
    await nav(page, tab).click()
    if (tab === 'Special Reports') await button(page, 'FPOP Reporter').click()
    if (tab === 'Run') await expect(field(page, 'tab-run.sub_mzml_prob_threshold')).toBeDisabled()
    if (edits[key] === 'true') await field(page, key).check()
    else await field(page, key).fill(edits[key])
    if (tab === 'Run')
      await field(page, 'tab-run.sub_mzml_prob_threshold').fill(edits['tab-run.sub_mzml_prob_threshold'])
    if (tab === 'Validation') {
      await expect(field(page, 'msbooster.run-msbooster')).not.toBeChecked()
      await expect(field(page, 'percolator.run-percolator')).not.toBeChecked()
    }
  }
  await nav(page, 'Quant').click()
  await button(page, 'DDA Isobaric').click()
  await expect(field(page, 'tmtintegrator.run-tmtintegrator')).not.toBeChecked()
  await field(page, 'tmtintegrator.run-tmtintegrator').check()
  await field(page, 'tmtintegrator.channel_num').selectOption(edits['tmtintegrator.channel_num'])
  await page.getByLabel('Plex1 channel 126').fill('Sample_A')
  expect(await download(page, 'Download Plex1 annotation')).toEqual(fixture('annotation.txt'))
  const edited = await download(page, 'Export workflow')
  // The desktop capture is saved as edited.workflow, the browser keeps the starting file name.
  expect(edited).toEqual(swing('edited').replace('# Workflow: edited', '# Workflow: LFQ-MBR'))
  expect(await compare(page, 'edited', edited)).toMatchObject({
    equivalent: true,
  })
})
