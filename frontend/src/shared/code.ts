import { EditorState } from '@codemirror/state'
import { EditorView, lineNumbers } from '@codemirror/view'
import { LightElement } from './lit.js'
class Preview extends LightElement {
  static properties = { content: { attribute: false } }
  content = ''
  private editor?: EditorView
  override connectedCallback() {
    super.connectedCallback()
    this.requestUpdate()
  }
  override updated() {
    if (!this.editor)
      this.editor = new EditorView({
        parent: this,
        doc: this.content,
        extensions: [
          lineNumbers(),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': 'Generated file' }),
        ],
      })
    else if (this.content !== this.editor.state.doc.toString())
      this.editor.dispatch({
        changes: { from: 0, to: this.editor.state.doc.length, insert: this.content },
      })
  }
  override disconnectedCallback() {
    this.editor?.destroy()
    this.editor = undefined
    super.disconnectedCallback()
  }
}
customElements.define('fp-preview', Preview)
