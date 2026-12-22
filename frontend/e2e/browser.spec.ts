import { test, expect, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { UiSchemaResponse } from '../src/types.js'

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, key: string) => page.locator('[name="' + key + '"]')
const nav = (page: Page, name: string) =>
  page.getByRole('tablist').getByRole('tab', { name, exact: true }).click()
const importData = (page: Page, buffer: Buffer) =>
  page
    .locator('#import-manifest')
    .setInputFiles({ name: 'input.fp-manifest', mimeType: 'text/plain', buffer })
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('[data-preset]')).toHaveAttribute('data-preset', 'LFQ-MBR')
})
test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([])
})

test('all 500 parameters are editable through the raw view in desktop tab order', async ({ page }) => {
  const schema: UiSchemaResponse = await (await page.request.get('/api/schema')).json()
  expect(schema.parameters).toHaveLength(500)
  const tabs = page.getByRole('tablist').getByRole('tab')
  await expect(tabs).toHaveCount(14)
  for (const [i, tab] of schema.tabs.entries()) {
    await expect(tabs.nth(i)).toHaveAccessibleName(tab.title)
    if (tab.id === 'config') continue
    await tabs.nth(i).click()
    await page.getByLabel('Raw parameters').check()
    const displayed = await page
      .locator('.field [name]:enabled')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('name')).sort())
    expect(displayed, tab.title).toEqual(
      schema.parameters
        .filter((p) => p.tab_id === tab.id)
        .map((p) => p.key)
        .sort(),
    )
  }
})

test('nested folders, filtered selection, bundles and stable identities across equal filenames', async ({
  page,
}) => {
  await btn(page, 'Add files').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /▸ a / }).click()
  await dialog.getByLabel('run.raw').check()
  await dialog.getByRole('button', { name: 'data', exact: true }).click()
  await dialog.getByLabel('Include subfolders').check()
  await expect(dialog.getByText('bundle.d', { exact: false })).toBeVisible()
  await expect(dialog.getByText(/ignore_calibrated|inner.raw/)).toHaveCount(0)
  await dialog.getByLabel('Filter files').fill('b/run')
  await btn(page, 'Select visible').click()
  await btn(page, 'Add selected').click()
  await expect(page.locator('.tabulator-row')).toHaveCount(2)
  await btn(page, 'By parent directory').click()
  await btn(page, 'Consecutive by experiment').click()
  await page.getByLabel('Filter manifest').fill('b/run')
  await page.getByRole('button', { name: 'Set DIA', exact: true }).click()
  await btn(page, 'Save as manifest').click()
  const saveDialog = page.getByRole('dialog', { name: 'Save manifest' })
  await expect(saveDialog.getByLabel('File name')).toHaveValue('LFQ-MBR.fp-manifest')
  const { jobs_mount } = await (await page.request.get('/api/config/runtime')).json()
  const path = join(jobs_mount, 'manifests', 'DIA results', 'selection.fp-manifest')
  await saveDialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(saveDialog).not.toBeVisible()
  expect(existsSync(join(jobs_mount, 'LFQ-MBR.fp-manifest'))).toBeFalsy()

  await btn(page, 'Save as manifest').click()
  await saveDialog.getByRole('button', { name: /▸ manifests/ }).click()
  await expect(saveDialog.getByRole('button', { name: 'manifests', exact: true })).toBeVisible()
  await saveDialog.getByRole('button', { name: 'New folder' }).click()
  await saveDialog.getByLabel('Folder name').fill('DIA results')
  await saveDialog.getByRole('button', { name: 'Create folder' }).click()
  await expect(saveDialog.getByRole('button', { name: 'DIA results', exact: true })).toBeVisible()
  await saveDialog.getByLabel('File name').fill('selection')
  expect(existsSync(path)).toBeFalsy()
  const saved = page.waitForResponse((response) => response.url().endsWith('/api/manifest/save'))
  await saveDialog.getByRole('button', { name: 'Save', exact: true }).click()
  expect(await (await saved).json()).toEqual({ path })
  await expect(saveDialog).not.toBeVisible()
  await expect(page.getByRole('alert')).toContainText(`Saved manifest to ${path}`)
  expect(readFileSync(path, 'utf8')).toBe(
    '/data/a/run.raw\ta\t1\tDDA\n/data/b/run.raw\tb\t1\tDIA',
  )
  await btn(page, 'Save as manifest').click()
  await expect(saveDialog.getByText('selection.fp-manifest', { exact: true })).toBeVisible()
  await saveDialog.getByRole('button', { name: 'Work folder' }).click()
  await expect(saveDialog.getByRole('button', { name: /▸ manifests/ })).toBeVisible()
  await saveDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await nav(page, 'Run')
  await expect(page.getByLabel('Output directory')).toHaveValue(join(jobs_mount, 'manifests', 'DIA results'))
  await btn(page, 'Browse').click()
  const outputDialog = page.getByRole('dialog', { name: 'Choose output folder' })
  await outputDialog.getByRole('button', { name: 'Work folder', exact: true }).click()
  await outputDialog.getByRole('button', { name: 'Use this folder' }).click()
  await expect(page.getByLabel('Output directory')).toHaveValue(jobs_mount)
  await btn(page, 'Use manifest folder').click()
  await expect(page.getByLabel('Output directory')).toHaveValue(join(jobs_mount, 'manifests', 'DIA results'))
  await nav(page, 'Quant')
  await btn(page, 'DIA').click()
  await field(page, 'dia.run-dia-quant').check()
  await field(page, 'diann.run-diann').check()
  await expect(field(page, 'fragdia.run-fragdia')).not.toBeChecked()
  await field(page, 'diann.diann-normalize-intensity').uncheck()
  await expect(field(page, 'diann.normalize-intensity')).toBeDisabled()
  await field(page, 'diann.skip-quant').check()
  await expect(field(page, 'diann.normalize-intensity')).toBeEnabled()
})

test('UTF-16 import, malformed replicates, conflicting quantification steps and preset reset', async ({
  page,
}) => {
  await importData(
    page,
    Buffer.from('\ufeff/data/a.raw\texp\t 3 \tDIA\n/data/b.raw\texp\toops\tDDA', 'utf16le'),
  )
  await expect(page.getByRole('alert')).toContainText('Skipped 1')
  await expect(page.locator('.tabulator-row')).toHaveCount(1)
  await page.locator('#import-workflow').setInputFiles({
    name: 'bad.workflow',
    mimeType: 'text/plain',
    buffer: Buffer.from('dia.run-dia-quant=true\ntmtintegrator.run-tmtintegrator=true'),
  })
  await expect(page.getByRole('alert')).toContainText('Only one quantification')
  await expect(page.locator('[data-preset]')).toHaveAttribute('data-preset', 'LFQ-MBR')
  await page.getByLabel('Raw parameters').check()
  await field(page, 'workflow.threads').fill('3')
  await btn(page, 'Reset preset').click()
  await expect(field(page, 'workflow.threads')).toHaveValue('16')
  await expect(page.locator('.tabulator-row')).toHaveCount(1)
})

test('FASTA, FragMeta, enzyme and modification edits, logs, cancel, resume and synthetic downloads', async ({
  page,
}) => {
  await importData(page, Buffer.from('\ufeff/data/a.raw\texp\t1\tDDA'))
  await nav(page, 'Database')
  await btn(page, 'Choose FASTA').click()
  await page.getByLabel(/reference\.fasta/).check()
  await btn(page, 'Use FASTA').click()
  await btn(page, 'Inspect FASTA').click()
  await expect(page.getByText('1 sequences')).toBeVisible()
  await page.getByLabel('Add contaminants').uncheck()
  await btn(page, 'Prepare FASTA').click()
  await expect(page.getByText('2 sequences', { exact: true })).toBeVisible()
  await field(page, 'fragmeta.run-fragmeta').check()
  await expect(field(page, 'fragmeta.custom-taxonomy-file')).toBeDisabled()
  await field(page, 'fragmeta.db-type').selectOption('MGnify')
  await expect(field(page, 'fragmeta.custom-taxonomy-file')).toBeEnabled()
  await field(page, 'fragmeta.run-fragmeta').uncheck()
  await nav(page, 'MSFragger')
  await field(page, 'msfragger.misc.fragger.enzyme-dropdown-1').selectOption('trypsin')
  await expect(field(page, 'msfragger.search_enzyme_nocut_1')).toHaveValue('P')
  await page.getByLabel('Common modifications').selectOption('2')
  await expect(page.getByLabel('Variable sites 1', { exact: true })).toHaveValue('STY')
  await nav(page, 'Run')
  await btn(page, 'Browse').click()
  const outputDialog = page.getByRole('dialog', { name: 'Choose output folder' })
  await outputDialog.getByRole('button', { name: 'New folder' }).click()
  await outputDialog.getByLabel('Folder name').fill('Simulation output')
  await outputDialog.getByRole('button', { name: 'Create folder' }).click()
  await expect(outputDialog.getByRole('button', { name: 'Simulation output', exact: true })).toBeVisible()
  await outputDialog.getByRole('button', { name: 'Use this folder' }).click()
  await page.getByRole('combobox', { name: 'Mode', exact: true }).selectOption('simulate')
  await page.getByLabel('Dry run', { exact: true }).uncheck()
  await btn(page, 'run.workflow').click()
  await expect(page.locator('fp-preview')).toContainText('database.db-path')
  await btn(page, 'Start simulation').click()
  await expect(page.getByRole('log')).toContainText('commands to execute')
  await expect(page.getByRole('cell').filter({ hasText: /Simulation output\// })).toBeVisible()
  await btn(page, 'Cancel job').click()
  await expect(page.getByText('Simulation · synthetic output · CANCELLED')).toBeVisible()
  await page.getByRole('combobox', { name: 'Resume', exact: true }).selectOption({ index: 1 })
  await expect(btn(page, 'Browse')).toBeDisabled()
  await btn(page, 'Start simulation').click()
  await expect(page.getByRole('log')).toContainText('Resume mode')
  await expect(page.getByText('Simulation · synthetic output · COMPLETED')).toBeVisible({
    timeout: 15000,
  })
  const pending = page.waitForEvent('download')
  await page.getByRole('link', { name: /combined_protein.tsv/ }).click()
  expect(readFileSync(await (await pending).path(), 'utf8')).toContain('Protein ID')
})

test('deferred previews do not overwrite new edits', async ({ page }) => {
  let release!: () => void
  const delayed = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/execution/preview', async (route) => {
    const stale = route.request().postDataJSON().threads === 7
    const response = await route.fetch()
    if (stale) await delayed
    await route.fulfill({ response })
  })
  await nav(page, 'Run')
  const threads = page.getByLabel('Threads', { exact: true })
  const old = page.waitForRequest((r) => r.url().endsWith('/preview') && r.postDataJSON().threads === 7)
  await threads.fill('7')
  await old
  await threads.fill('3')
  await btn(page, 'Commands').click()
  await expect(page.locator('fp-preview')).toContainText('--threads 3')
  const finished = page.waitForResponse(
    (r) => r.url().endsWith('/preview') && r.request().postDataJSON().threads === 7,
  )
  release()
  await finished
  await expect(page.locator('fp-preview')).toContainText('--threads 3')
})

test('keyboard access, narrow layout and reconnecting the table', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 390)
  await btn(page, 'Add files').press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await importData(page, Buffer.from('/data/c.raw\tA\t1\tDDA'))
  await expect(page.locator('.tabulator-row')).toHaveCount(1)
  await page.locator('fp-app').evaluate((app) => {
    app.remove()
    document.body.append(app)
  })
  await expect(page.locator('.tabulator-row')).toHaveCount(1)
  await expect(page.locator('.tabulator-header')).toHaveCount(1)
})

test('desktop tabs stay across the top with the Swing Workflow sections in order', async ({ page }) => {
  const tabs = page.getByRole('tab')
  await expect(tabs).toHaveCount(14)
  const nav = page.getByRole('tablist')
  const workflow = page.getByRole('tab', { name: 'Workflow' })
  await expect(workflow).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Workflow')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'Workflows',
    'Global settings',
    'Input LC-MS files',
  ])
  await expect(page.locator('.description em').first()).toContainText('MBR')
  await expect(page.getByRole('columnheader')).toHaveCount(4)
  await expect(page.getByRole('columnheader', { name: 'Path' })).toBeVisible()
  await expect(btn(page, 'Set DIA')).toBeDisabled()
  const bar = await nav.boundingBox()
  expect(bar!.y).toBe(0)
  expect(bar!.height).toBeLessThan(50)
  expect(await nav.evaluate((el) => el.clientWidth === el.scrollWidth)).toBe(true)
  expect(
    await tabs.evaluateAll((nodes) => new Set(nodes.map((el) => el.getBoundingClientRect().top)).size),
  ).toBe(1)
  await expect
    .poll(() =>
      nav
        .locator('img')
        .evaluateAll((icons) => icons.filter((el) => (el as HTMLImageElement).naturalWidth > 0).length),
    )
    .toBe(14)
  const panel = await page.getByRole('tabpanel').boundingBox()
  expect(panel!.y).toBeGreaterThanOrEqual(bar!.height)
  await field(page, 'workflow.ram').fill('24')
  await workflow.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'DIA Pseudo MS2' })).toBeFocused()
  await page.keyboard.press('End')
  await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Downstream')
  await page.keyboard.press('Home')
  await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Config')
  await page.keyboard.press('ArrowRight')
  await expect(workflow).toBeFocused()
  await expect(field(page, 'workflow.ram')).toHaveValue('24')
  await page.setViewportSize({ width: 390, height: 844 })
  await workflow.press('End')
  await expect(page.getByRole('tab', { name: 'Downstream' })).toBeInViewport({ ratio: 0.995 })
})

test('desktop file assignment actions and custom values update the same manifest', async ({ page }) => {
  await btn(page, 'Add folder recursively').click()
  await expect(page.getByLabel('Include subfolders')).toBeChecked()
  await page.keyboard.press('Escape')
  await btn(page, 'Enter file paths…').click()
  await page.getByLabel('File paths', { exact: true }).fill('/data/a.raw\n/data/b.raw')
  await btn(page, 'Add paths').click()
  const rows = page.locator('.tabulator-row')
  await expect(rows).toHaveCount(2)
  await btn(page, 'Consecutive').first().click()
  await btn(page, 'Consecutive').last().click()
  await expect(rows.locator('[tabulator-field="experiment"]')).toHaveText(['1', '2'])
  await expect(rows.locator('[tabulator-field="bioreplicate"]')).toHaveText(['1', '2'])
  await rows.first().getByRole('checkbox').check()
  await btn(page, 'Custom experiment').click()
  await page.getByLabel('Experiment', { exact: true }).fill('first')
  await btn(page, 'Set experiment').click()
  await btn(page, 'Custom replicate').click()
  await page.getByLabel('Replicate', { exact: true }).fill('7')
  await btn(page, 'Set replicate').click()
  await btn(page, 'Set DIA-Lib').click()
  await expect(rows.locator('[tabulator-field="experiment"]')).toHaveText(['first', '2'])
  await expect(rows.locator('[tabulator-field="bioreplicate"]')).toHaveText(['7', '2'])
  await expect(rows.locator('[tabulator-field="dataType"]')).toHaveText(['DIA-Lib', 'DDA'])
  await btn(page, 'Clear files').click()
  await expect(rows).toHaveCount(0)
  await expect(page.locator('.tabulator-header')).toBeVisible()
})

test('MSFragger keeps the desktop columns and the original setting values', async ({ page }) => {
  await nav(page, 'MSFragger')
  const peak = await page.getByRole('heading', { name: 'Peak matching' }).boundingBox()
  const digestion = await page.getByRole('heading', { name: 'Protein digestion' }).boundingBox()
  expect(peak!.y).toBe(digestion!.y)
  expect(peak!.x).toBeLessThan(digestion!.x)
  const mods = page.locator('.mods')
  await expect(mods).toHaveCount(2)
  expect((await mods.first().boundingBox())!.x).toBeLessThan((await mods.last().boundingBox())!.x)
  await field(page, 'msfragger.precursor_mass_lower').fill('-14')
  const search = page.getByLabel('Find parameters')
  await search.fill('precursor_mass_lower')
  await expect(page.locator('.field [name]')).toHaveCount(1)
  await expect(field(page, 'msfragger.precursor_mass_lower')).toHaveValue('-14')
  await search.clear()
  await expect(field(page, 'msfragger.precursor_mass_lower')).toHaveValue('-14')
  await nav(page, 'Quant')
  await field(page, 'ionquant.mbr').uncheck()
  await page.getByLabel('Raw parameters').check()
  await expect(field(page, 'ionquant.mbr')).toHaveValue('0')
})

test('Create/Edit TMT annotation formats channels, validates rules and saves to plex folder', async ({
  page,
}) => {
  const { data_mount } = await (await page.request.get('/api/config/runtime')).json()
  await importData(page, Buffer.from('/data/a/run.raw\tPlex1\t1\tDDA'))
  await nav(page, 'Quant')
  await btn(page, 'DDA Isobaric').click()
  await field(page, 'tmtintegrator.run-tmtintegrator').check()
  await field(page, 'tmtintegrator.channel_num').selectOption('TMT-6')
  await btn(page, 'Create/Edit').click()
  const dialog = page.getByRole('dialog', { name: 'Create/Edit TMT annotation' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Edit channel 126').fill('WT')
  await dialog.getByLabel('Edit channel 127N').fill('WT')
  await dialog.getByLabel('Edit channel 128C').fill('KO')
  await dialog.getByLabel('Edit channel 129N').fill('KO')
  await expect(dialog.getByRole('button', { name: 'Save to plex folder' })).toBeDisabled()
  await dialog.getByRole('row', { name: /^130C / }).getByRole('button', { name: 'NA' }).click()
  await dialog.getByRole('row', { name: /^131N / }).getByRole('button', { name: 'Bridge' }).click()
  await dialog.getByRole('button', { name: 'Auto-number Condition_1, _2…' }).click()
  const expected = '126 WT_1\n127N WT_2\n128C KO_1\n129N KO_2\n130C NA\n131N Bridge_Plex1\n'
  await expect(dialog.getByLabel('Generated annotation.txt')).toHaveText(expected)
  await dialog.getByRole('button', { name: 'Save to plex folder' }).click()
  await expect(dialog).toHaveCount(0)
  const savedPath = join(data_mount, 'a', 'Plex1_annotation.txt')
  await expect(page.getByRole('alert')).toContainText(`Saved annotation to ${savedPath}`)
  expect(readFileSync(savedPath, 'utf8')).toBe(expected)
})
