import { html, live, nothing, target, value } from '../shared/lit.js'
import type { Session } from '../shell/session.js'
import { chooseFile } from '../shell/files.js'
import type { Row } from '../model/manifest.js'

export function exportWorkflow(s: Session) {
  return html`<button @click=${() => s.attempt(() => s.saveWorkflow())}>Export workflow</button>`
}

// A workflow can be imported from disk. Only reproduce the text formatting used by FragPipe.
function description(markup: string) {
  const template = document.createElement('template')
  template.innerHTML = markup
  function format(node: Node): unknown {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent
    const children = Array.from(node.childNodes, format)
    switch (node.nodeName) {
      case 'P':
        return html`<p>${children}</p>`
      case 'BR':
        return html`<br />`
      case 'EM':
      case 'I':
        return html`<em>${children}</em>`
      case 'STRONG':
      case 'B':
        return html`<strong>${children}</strong>`
      case 'SCRIPT':
      case 'STYLE':
        return nothing
      default:
        return children
    }
  }
  return format(template.content)
}

export function workflow(s: Session) {
  const w = s.workflow
  const selected = s.imported ? 'imported' : w.name
  const favorite = s.favorites.includes(w.name)
  const matches = s.presets.filter(
    (p) =>
      p.name === selected ||
      ((!s.pinned || s.favorites.includes(p.name)) &&
        [p.name, p.category, p.description]
          .join(' ')
          .toLowerCase()
          .includes(s.presetFilter.toLowerCase())),
  )
  const mismatches = s.rows.filter((r) =>
    w.recommendedDataType === 'DIA' ? !r.dataType.includes('DIA') : r.dataType !== w.recommendedDataType,
  )
  const quick = Array.from(
    new Set([...s.favorites, 'LFQ-MBR', 'Basic-Search', 'TMT16', 'DIA-PredLib', 'Open']),
  )
    .filter((name) => s.presets.some((p) => p.name === name))
    .slice(0, 7)
  return html`<section class="preset" data-preset=${selected}>
      <h2>Workflows</h2>
      <p class="info">
        Select and load an option from the dropdown menu below to configure all the tools. Workflows can
        be customized, saved, and shared.
        <a
          href="https://fragpipe.nesvilab.org/docs/tutorial_fragpipe.html"
          target="_blank"
          rel="noreferrer"
          >See the tutorial</a
        >.
      </p>
      <div class="toolbar">
        <label
          >Select a workflow
          <select
            class="preset-list"
            aria-label="Workflow preset"
            @change=${(e: Event) => s.load(value(e))}
          >
            ${s.imported ? html`<option value="imported" selected>${w.name} (imported)</option>` : nothing}
            ${matches.map((p) => html`<option value=${p.name} .selected=${p.name === selected}>${p.name}</option>`)}
          </select></label
        >
        <button
          aria-label="Favorite preset"
          title="Favorite preset"
          class="star"
          ?disabled=${s.imported}
          aria-pressed=${favorite}
          @click=${() => s.toggleFavorite(w.name)}
        >
          ${favorite ? '★' : '☆'}
        </button>
        <span>or save current settings as workflow</span>${exportWorkflow(s)}
        <input
          hidden
          type="file"
          accept=".workflow,.properties,.txt"
          id="import-workflow"
          @change=${(e: Event) => chooseFile(e, (file) => s.load(file.name.replace(/\.workflow$/i, ''), file))}
        />
        <label class="button" for="import-workflow" tabindex="0" @keydown=${activate}
          >Import workflow</label
        >
        <button @click=${() => s.reset()}>Reset preset</button>

        <button class="push" popovertarget="presets">Preset details &amp; favorites…</button>
      </div>
      <div id="presets" popover>
        <header>
          <h2>Workflows (${s.presets.length})</h2>
          <button class="push" popovertarget="presets" aria-label="Close preset details">×</button>
        </header>
        <div class="toolbar">
          <input
            type="search"
            aria-label="Filter presets"
            placeholder="Filter presets"
            .value=${live(s.presetFilter)}
            @input=${(e: Event) => {
              s.presetFilter = value(e)
              s.draw()
            }}
          />
          <label
            ><input
              type="checkbox"
              .checked=${s.pinned}
              @change=${(e: Event) => {
                s.pinned = target(e).checked
                s.draw()
              }}
            />Favorites only</label
          >
        </div>
        <div class="toolbar quick">
          ${quick.map((name) => html`<button aria-pressed=${name === selected} @click=${() => s.load(name)}>${name}</button>`)}
        </div>

        <p><b>${w.name} · ${w.recommendedDataType}${w.recommendedImMs ? ' · IM-MS' : ''}</b></p>
        <p>${w.activeTools.join(' · ')}</p>
        ${w.configuredGroups.map(
          (g) =>
            html`<details>
              <summary>${g.tab_title} · ${g.items.length}</summary>
              <dl>
                ${g.items.map(
                  (item) =>
                    html`<dt>${item.label}</dt>
                      <dd>${item.display_value}</dd>`,
                )}
              </dl>
            </details>`,
        )}
      </div>
      <div class="description">
        ${description(s.params['workflow.description'] || w.cleanDescription)}
      </div>
    </section>
    <section>
      <h2>Global settings</h2>
      <div class="toolbar globals">
        ${['workflow.ram', 'workflow.threads'].map(
          (key) =>
            html`<label
              >${key === 'workflow.ram' ? 'RAM (GB, 0=auto)' : 'Parallelism'}
              <input
                type="number"
                min="0"
                name=${key}
                .value=${live(s.params[key])}
                @input=${(e: Event) => s.edit(key, value(e))}
            /></label>`,
        )}
      </div>
    </section>
    <section class="lcms">
      <h2>Input LC-MS files</h2>
      ${
        mismatches.length
          ? html`<div class="notice toolbar">
              ${mismatches.length} input(s) differ from the recommended acquisition type.
              <button
                @click=${() => s.replaceRows(s.rows.map((row) => ({ ...row, dataType: w.recommendedDataType })))}
              >
                Set all to ${w.recommendedDataType}
              </button>
            </div>`
          : nothing
      }
      <fp-manifest
        .session=${s}
        .rows=${s.rows}
        @rows-changed=${(e: CustomEvent<Row[]>) => s.replaceRows(e.detail)}
      ></fp-manifest>
    </section>`
}
export function activate(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).click()
  }
}
export function config(s: Session) {
  const c = s.config
  return html`<div class="toolbar globals">
      <img src="/fragpipe/fragpipe-128.png" alt="FragPipe" />
      <div>
        <h2>Configuration</h2>
        FragPipe v${c.fragpipe_target_version}
      </div>
      <b class="push">${
        c.local_exec_enabled && !c.docker_exec_enabled
          ? 'Local FragPipe enabled'
          : `Docker execution ${c.docker_exec_enabled ? 'enabled' : 'disabled'}`
      }</b>
    </div>
    <section>
      <h2>Engines</h2>
      <div class="toolbar">
        <label class="stretch">Data folder<input readonly .value=${c.data_mount} /></label>
      </div>
      <div class="grid">
        ${c.engine_tiles?.map(
          (tile) =>
            html`<article>
              <a href=${tile.url} target="_blank" rel="noreferrer">${tile.name}</a> ${tile.version}
              <small>${tile.kind}</small>
              <p>${tile.description}</p>
            </article>`,
        )}
      </div>
      <small>Versions describe the target worker. Availability depends on the local installation.</small>
    </section>
    <section>
      <h2>Supporting tools</h2>
      ${c.bundled_tools.map((tool) => tool.name).join('  ·  ')}
      <details>
        <summary>Versions and licenses</summary>
        <ul>
          ${c.bundled_tools.map((tool) => html`<li>${tool.name} ${tool.version} · ${tool.kind} · ${tool.license}</li>`)}
        </ul>
      </details>
    </section>
    <section>
      <h2>System information and folders</h2>
      <dl>
        ${Object.entries({
          'Prepared databases': c.databases_mount,
          'Work folder': c.jobs_mount,
          'Worker image': c.docker_image,
          'Docker CLI': c.docker_bin_path,
          'Worker executable': c.container_fragpipe_bin,
          'Local executable': c.local_fragpipe_bin || 'None',
          'External tools': c.external_tools_mount || 'None',
        }).map(
          ([label, v]) =>
            html`<dt>${label}</dt>
              <dd><code>${v}</code></dd>`,
        )}
      </dl>
      <p>
        Set <code>FRAGPIPE_DATA_DIR</code> in <code>.env</code> and restart the server to change the data
        folder. Paths inside this folder appear under <code>/data</code>.
      </p>
    </section>`
}
