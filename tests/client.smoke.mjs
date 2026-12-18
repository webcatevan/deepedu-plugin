import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'

const reactPath = process.env.REACT_PATH ?? ''
let React = null
let renderToStaticMarkup = null
if (reactPath !== '') {
  try {
    const requireFrom = createRequire(join(reactPath, 'package.json'))
    React = requireFrom('react')
    renderToStaticMarkup = requireFrom('react-dom/server').renderToStaticMarkup
  } catch (error) {
    console.warn('[client.smoke] React unavailable, skipping:', error.message)
  }
}

let factoryPromise = null
function loadFactory() {
  if (factoryPromise === null) {
    factoryPromise = (async () => {
      let captured = null
      globalThis.window = {
        __ModuleLoader__: {
          load(definition) { captured = definition },
        },
      }
      await import('../lib/client.js')
      assert.ok(captured, 'client bundle should call window.__ModuleLoader__.load')
      assert.equal(captured.id, 'dsh-plugin-deepedu')
      return captured.factory
    })()
  }
  return factoryPromise
}

function fakeRequire(id) {
  if (id === 'react') return React
  throw new Error(`unexpected module request: ${id}`)
}

const skip = React === null ? 'set REACT_PATH to a package with react + react-dom' : false

test('apply 注册主面板与侧栏入口', { skip }, async () => {
  const factory = await loadFactory()
  const exports = factory(fakeRequire)
  const registrations = []
  globalThis.document = {
    createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
    head: { appendChild() {} },
  }
  const ctx = {
    effect(callback) { callback(); return () => {} },
    locale: { register() { return () => {} }, bind() { return (key) => key } },
    slots: {
      inject(slot, callback) { callback() },
      register(options, component) {
        registrations.push({ slot: options.name, options, component })
        return () => {}
      },
    },
  }
  exports.apply(ctx)
  assert.deepEqual(registrations.map((item) => item.slot).sort(), ['main', 'sidebar.panellist'])
  const sidebar = registrations.find((item) => item.slot === 'sidebar.panellist')
  assert.equal(sidebar.options.id, 'deepedu')
})

test('空态面板可静态渲染', { skip }, async () => {
  const factory = await loadFactory()
  const exports = factory(fakeRequire)
  globalThis.fetch = async () => ({
    ok: true,
    headers: { get: () => 'application/json' },
    json: async () => ({ vision: true }),
  })
  const html = renderToStaticMarkup(React.createElement(exports.DeepEduPanel))
  assert.match(html, /上传已作答试卷|Upload an answered paper|试卷诊断/)
})
