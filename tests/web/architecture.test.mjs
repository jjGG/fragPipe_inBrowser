import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve, relative } from 'node:path'
const frontend = resolve(import.meta.dirname, '../../frontend')
const src = join(frontend, 'src')
const read = (file) => readFileSync(file, 'utf8')
const files = readdirSync(src, { recursive: true }).filter((file) => file.endsWith('.ts'))

test('exact direct versions, local libraries and no JSX toolchain', () => {
  const pkg = JSON.parse(read(join(frontend, 'package.json')))
  const lock = JSON.parse(read(join(frontend, 'package-lock.json')))
  for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
    assert.match(version, /^\d+\.\d+\.\d+$/)
    assert.equal(lock.packages['node_modules/' + name].version, version)
    assert.doesNotMatch(name, /react|tailwind/i)
  }
  assert.ok(!readdirSync(src, { recursive: true }).some((file) => file.endsWith('tsx')))
  assert.doesNotMatch(read(join(frontend, 'index.html')), /(src|href)=["']https?:/)
})
test('shared library adapters, pure models, unique custom elements and no cycles', () => {
  const graph = new Map()
  const tags = []
  for (const file of files) {
    const code = read(join(src, file))
    if (file.startsWith('model/'))
      assert.doesNotMatch(code, /document\.|window\.|fetch\(|EventSource|localStorage/)
    for (const [, tag] of code.matchAll(/customElements\.define\(\s*['"]([^'"]+)/g)) tags.push(tag)
    const deps = []
    for (const [, spec] of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      if (!spec.startsWith('.')) {
        assert.ok(file.startsWith('shared/'), file + ' imports ' + spec)
        assert.match(spec, /^(lit|tabulator-tables|@codemirror)(\/|$)/)
      } else if (!spec.endsWith('.css')) {
        const local = relative(src, resolve(src, dirname(file), spec.replace(/\.js$/, '.ts')))
        if (file.startsWith('model/')) assert.match(local, /^(model\/|types\.ts$)/)
        deps.push(local)
      }
    }
    graph.set(file, deps)
  }
  assert.deepEqual(tags.sort(), ['fp-app', 'fp-manifest', 'fp-picker', 'fp-preview'])
  const visited = new Set()
  function visit(file, stack = []) {
    assert.ok(!stack.includes(file), [...stack, file].join(' -> '))
    if (visited.has(file)) return
    assert.ok(graph.has(file), file)
    for (const dep of graph.get(file)) visit(dep, [...stack, file])
    visited.add(file)
  }
  visit('app.ts')
  assert.deepEqual([...visited].sort(), files.sort())
})
