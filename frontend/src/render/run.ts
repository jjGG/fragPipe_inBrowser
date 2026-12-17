import { setting, control } from './field.js'
import { api } from '../api.js'
import { html, live, nothing, target, value } from '../shared/lit.js'
import type { Session } from '../shell/session.js'
import { saveFile } from '../shell/files.js'

function preview(s: Session) {
  const plan = s.preview
  if (!plan) return html`<p role="status">${s.previewError || 'Checking inputs…'}</p>`
  const files: Record<string, string> = {
    'run.workflow': plan.workflow_text,
    'run.fp-manifest': plan.manifest_text,
    ...plan.tmt_annotations,
    Commands: s.mode === 'local' ? plan.headless_cli : plan.headless_cli + '\n\n' + plan.docker_cli,
  }
  const tab = Object.hasOwn(files, s.previewTab) ? s.previewTab : 'Steps'
  return html`<div class="issues">
      ${plan.validation_issues.map((issue) => html`<p class=${issue.severity === 'error' ? 'error' : 'notice'}>${issue.message}</p>`)}
    </div>
    <div class="segments">
      ${['Steps', ...Object.keys(files)].map(
        (name) =>
          html`<button
            aria-pressed=${tab === name}
            @click=${() => {
              s.previewTab = name
              s.draw()
            }}
          >
            ${name}
          </button>`,
      )}
    </div>
    ${
      tab === 'Steps'
        ? html`<ol>
              ${plan.pipeline_steps.map(
                (step) =>
                  html`<li>
                    <details>
                      <summary>${step.tool} · ${step.summary}</summary>
                      <pre>${step.commandPreview}</pre>
                    </details>
                  </li>`,
              )}
            </ol>
            <small>Commands and steps are estimates. Previewing files does not start a job.</small>`
        : html`<fp-preview .content=${files[tab]}></fp-preview
            ><button @click=${() => saveFile(tab, files[tab])}>Download ${tab}</button>`
    }`
}
function queue(s: Session) {
  const jobs = s.jobs
  const j = jobs.current
  return html`<section>
      <header>
        <h2>Run queue</h2>
        <button class="push" @click=${() => s.attempt(() => jobs.refresh())}>Refresh queue</button>
        ${
          j && ['QUEUED', 'RUNNING'].includes(j.status)
            ? html`<button
                class="danger"
                @click=${() =>
                  s.attempt(async () => {
                    await api.cancelJob(j.job_id)
                    await jobs.refresh()
                  })}
              >
                Cancel job
              </button>`
            : nothing
        }
      </header>
      <div class="queue">
        <table aria-label="Job history">
          <thead>
            <tr>
              <th>#</th>
              <th>Status</th>
              <th>Job</th>
              <th>Output folder</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            ${
              jobs.list.length
                ? jobs.list.map(
                    (item, i) =>
                      html`<tr class=${item === j ? 'current' : ''}>
                        <td>${jobs.list.length - i}</td>
                        <td>${item.status}</td>
                        <td><button @click=${() => jobs.select(item)}>${item.job_name}</button></td>
                        <td>${item.job_dir}</td>
                        <td>${item.created_at}</td>
                      </tr>`,
                  )
                : html`<tr>
                    <td colspan="5">No jobs yet.</td>
                  </tr>`
            }
          </tbody>
        </table>
      </div>
    </section>
    <section class="logs">
      <header>
        <h2>Console</h2>
        ${
          j
            ? html`<b
                  >${j.execution_mode === 'simulate'
                    ? 'Simulation · synthetic output'
                    : j.execution_mode === 'local'
                      ? 'Local FragPipe'
                      : 'Docker'} ·
                  ${j.status}</b
                >
                <button
                  class="push"
                  @click=${() => saveFile(j.job_name + '.log', j.log_lines.join('\n'))}
                >
                  Export log
                </button>`
            : nothing
        }
      </header>
      <pre role="log" class="console">${j?.log_lines.join('\n')}</pre>
      ${
        j?.output_files.length
          ? html`<ul>
              ${j.output_files.map((file) => html`<li><a download href=${'/api/jobs/' + encodeURIComponent(j.job_id) + '/files/' + file.relative_path.split('/').map(encodeURIComponent).join('/')}>${file.relative_path}</a> · ${file.size_bytes} bytes</li>`)}
            </ul>`
          : nothing
      }
    </section>`
}
export function run(s: Session) {
  const eligible = s.jobs.list.filter(
    (job) => job.execution_mode === s.mode && ['CANCELLED', 'FAILED'].includes(job.status),
  )
  return html`<div class="output">
      <div class="toolbar">
        <span>Output dir</span
        ><input aria-label="Output directory" readonly .value=${s.outputPath} />
        <button ?disabled=${Boolean(s.resumeId)} @click=${() => {
          s.picker = 'run-folder'
          s.draw()
        }}>Browse</button>
        ${s.runFolder && !s.resumeId ? html`<button @click=${() => {
          s.runFolder = undefined
          s.invalidate()
        }}>Use manifest folder</button>` : nothing}
      </div>
      <div class="toolbar">
        <span>Files</span>
        ${setting(s, 'tab-run.delete_temp_files', 'Delete temp files')}
        ${setting(s, 'tab-run.write_sub_mzml', 'Write sub mzML')}
        ${setting(s, 'tab-run.sub_mzml_prob_threshold', 'Probability threshold')}
        ${setting(s, 'workflow.misc.save-sdrf', 'Save SDRF template')}
        ${setting(s, 'workflow.misc.sdrf-type', 'SDRF type')}
      </div>
      <div class="toolbar">
        <span>FragViz</span>
        ${setting(s, 'tab-run.save_fragviz_project', 'Save FragViz project')}
        ${setting(s, 'tab-run.fragviz_project_include_raw', 'Include raw data')}
        ${setting(s, 'tab-run.export_matched_fragments', 'Export matched fragments')}
        <button popovertarget="annotation-settings">Annotation settings…</button>
        <div id="annotation-settings" popover>
          <header>
            <h2>Annotation settings</h2>
            <button
              class="push"
              popovertarget="annotation-settings"
              aria-label="Close annotation settings"
            >
              ×
            </button>
          </header>
          <div class="fields">
            ${s.schema.parameters.filter((p) => p.key.startsWith('tab-run.annotate.')).map((p) => control(s, p))}
          </div>
        </div>
      </div>
      <div class="toolbar">
        <label
          >Job name<input
            .value=${live(s.jobName)}
            @input=${(e: Event) => {
              s.jobName = value(e)
              s.invalidate()
            }}
        /></label>
        ${['threads', 'ram'].map(
          (key) =>
            html`<label
              >${key === 'ram' ? 'RAM (GB)' : 'Threads'}
              <input
                type="number"
                min="0"
                .value=${live(s.params['workflow.' + key])}
                @input=${(e: Event) => s.edit('workflow.' + key, value(e))}
            /></label>`,
        )}
      </div>
    </div>
    <div class="toolbar">
      <small>${
        s.config.local_exec_enabled && !s.config.docker_exec_enabled
          ? 'Local FragPipe enabled'
          : s.config.docker_exec_enabled
            ? 'Worker enabled'
            : 'Docker execution disabled'
      }</small>
      <label
        >Mode<select
          @change=${(e: Event) => {
            s.mode = value(e)
            s.resumeId = ''
            s.invalidate()
          }}
        >
          <option value="docker" .selected=${s.mode === 'docker'}>Docker worker</option>
          ${
            s.config.local_exec_enabled || s.mode === 'local'
              ? html`<option value="local" .selected=${s.mode === 'local'}>Local FragPipe</option>`
              : nothing
          }
          <option value="simulate" .selected=${s.mode === 'simulate'}>
            Simulation · synthetic output
          </option>
        </select></label
      >
      <label
        ><input
          type="checkbox"
          .checked=${live(s.dryRun)}
          @change=${(e: Event) => {
            s.dryRun = target(e).checked
            s.invalidate()
          }}
        />Dry run</label
      >
      <label
        >Resume<select
          @change=${(e: Event) => {
            s.resumeId = value(e)
            s.invalidate()
          }}
        >
          <option value="" .selected=${!s.resumeId}>New job</option>
          ${eligible.map((j) => html`<option value=${j.job_id} .selected=${s.resumeId === j.job_id}>${j.job_name} · ${j.status}</option>`)}
        </select></label
      >
      <button class="primary push" ?disabled=${!s.canSubmit} @click=${() => s.attempt(() => s.submit())}>
        ${s.mode === 'simulate' ? 'Start simulation' : s.dryRun ? 'Start dry run' : 'Start analysis'}
      </button>
    </div>
    <div class="preview">${preview(s)}</div>
    ${queue(s)}`
}
