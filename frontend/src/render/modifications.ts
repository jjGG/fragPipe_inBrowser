import type { Session } from '../shell/session.js'
import type { ModEntry } from '../types.js'
import { html, live, value, target } from '../shared/lit.js'
import { modsKeys } from '../model/settings.js'

export function modifications(s: Session, index: number, disabled: boolean) {
  const mods = index === 0 ? s.vars : s.fixed
  const name = index === 0 ? 'Variable' : 'Fixed'
  const set = (i: number, patch: Partial<ModEntry>) =>
    s.setMods(
      index,
      mods.map((m, n) => (n === i ? { ...m, ...patch } : m)),
    )
  return html`<fieldset class="mods" data-key=${modsKeys[index]} ?disabled=${disabled}>
    <legend class="visually-hidden">${name} modifications</legend>
    <div class="toolbar">
      ${
        index === 0
          ? html`<select
              aria-label="Common modifications"
              @change=${(e: Event) => {
                const item = s.schema.commonVarMods[Number(value(e))]
                if (item)
                  s.setMods(0, [
                    {
                      massDelta: item.massDelta,
                      sites: item.sites,
                      maxOccurrences: item.maxOccurrences,
                      enabled: true,
                    },
                    ...mods,
                  ])
                target(e).value = ''
              }}
            >
              <option value="" disabled selected>Add common mod…</option>
              ${s.schema.commonVarMods.map((item, i) => html`<option value=${i}>${item.name}</option>`)}
            </select>`
          : ''
      }
      <button
        @click=${() => s.setMods(index, [...mods, { massDelta: 0, sites: 'M', enabled: true, maxOccurrences: index === 0 ? 1 : -1 }])}
      >
        Add row
      </button>
      <button
        class="push"
        @click=${() => s.setMods(index, index === 0 ? s.workflow.varMods : s.workflow.fixMods)}
      >
        Reset to defaults
      </button>
    </div>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th>Enabled</th>
            <th>Site</th>
            <th>Mass delta</th>
            <th ?hidden=${index === 1}>Max occurrences</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${mods.map(
            (m, i) =>
              html`<tr>
                <td>
                  <input
                    aria-label="Enable ${name} ${i + 1}"
                    type="checkbox"
                    .checked=${live(m.enabled)}
                    @change=${(e: Event) => set(i, { enabled: target(e).checked })}
                  />
                </td>
                <td>
                  <input
                    aria-label="${name} sites ${i + 1}"
                    .value=${live(m.sites)}
                    @change=${(e: Event) => set(i, { sites: value(e) })}
                  />
                </td>
                <td>
                  <input
                    aria-label="${name} mass ${i + 1}"
                    type="number"
                    step="any"
                    .value=${live(String(m.massDelta))}
                    @change=${(e: Event) => set(i, { massDelta: +value(e) })}
                  />
                </td>
                <td ?hidden=${index === 1}>
                  <input
                    aria-label="${name} maximum ${i + 1}"
                    type="number"
                    ?disabled=${index === 1}
                    .value=${live(String(m.maxOccurrences))}
                    @change=${(e: Event) => set(i, { maxOccurrences: +value(e) })}
                  />
                </td>
                <td>
                  <button
                    aria-label="Remove ${name} ${i + 1}"
                    @click=${() =>
                      s.setMods(
                        index,
                        mods.filter((_, n) => n !== i),
                      )}
                  >
                    ×
                  </button>
                </td>
              </tr>`,
          )}
        </tbody>
      </table>
    </div>
  </fieldset>`
}
