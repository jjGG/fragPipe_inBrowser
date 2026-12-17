import { LitElement } from 'lit'
export { html, nothing } from 'lit'
export { live } from 'lit/directives/live.js'
export { keyed } from 'lit/directives/keyed.js'
export class LightElement extends LitElement {
  protected override createRenderRoot() {
    return this
  }
}
export function target(event: Event) {
  return event.currentTarget as HTMLInputElement
}
export const value = (event: Event) => target(event).value
