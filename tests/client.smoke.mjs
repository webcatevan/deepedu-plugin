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

test('题干把 dfrac 排成分式，结论各自成行', { skip }, async () => {
  const factory = await loadFactory()
  const exports = factory(fakeRequire)
  const html = exports.formulaHtml('已知 $\\odot M$ 的圆心在直线 $y=\\dfrac{1}{2}x+2$ 上，给出下列三个结论：①同时与 $x$ 轴相切；②面积最小值为 $4\\pi$；③点 $(1,0)$ 在圆外。')
  assert.match(html, /class="de-frac"/)
  assert.match(html, /<span>1<\/span><span>2<\/span>/)
  assert.doesNotMatch(html, /dfrac/)
  assert.match(html, /⊙/)
  assert.match(html, /π/)
  assert.match(html, /<br>①/)
  assert.match(html, /<br>②/)
  assert.match(html, /<br>③/)
})

test('学生卷 Word 不含答案，教师卷含答案', { skip }, async () => {
  const factory = await loadFactory()
  const exports = factory(fakeRequire)
  globalThis.document = {
    createElement() {
      const node = {
        textContent: '',
        querySelectorAll() { return [] },
      }
      Object.defineProperty(node, 'innerHTML', {
        set(value) { node.textContent = String(value).replace(/<[^>]+>/g, '') },
        get() { return node.textContent },
      })
      return node
    },
  }
  const paper = {
    title: '模拟卷',
    subject: '数学',
    grade: '初中',
    fullScore: 10,
    durationMin: 30,
    items: [{ type: 'choice', section: '选择题', stem: '1+1=?', options: ['A. 1', 'B. 2'], answer: 'B', explanation: '加法' }],
  }
  const student = new TextDecoder().decode(exports.buildPaperDocx(paper, false))
  const teacher = new TextDecoder().decode(exports.buildPaperDocx(paper, true))
  assert.match(student, /学生|模拟卷|1\+1/)
  assert.doesNotMatch(student, /答案：B/)
  assert.match(teacher, /答案：B/)
  assert.match(teacher, /解析：加法/)
})

test('确认页源码包含配图组件', async () => {
  const source = await import('node:fs/promises').then((fs) => fs.readFile(new URL('../lib/client.js', import.meta.url), 'utf8'))
  assert.match(source, /function QuestionFigure/)
  assert.match(source, /QuestionFigure, \{ paperId: paper && paper.id, question: question \}/)
})

test('空态面板可静态渲染', { skip }, async () => {
  const factory = await loadFactory()
  const exports = factory(fakeRequire)
  globalThis.fetch = async (path) => ({
    ok: true,
    headers: { get: () => 'application/json' },
    json: async () => (String(path).includes('dashboard')
      ? { kpis: { wrongTotal: 0 }, subjects: [], review: {}, trend: [], topWeak: [], recent: [], mistakes: [] }
      : { vision: true }),
  })
  const html = renderToStaticMarkup(React.createElement(exports.DeepEduPanel))
  assert.doesNotMatch(html, /学生错题管理工作台|Wrong-question workbench/)
  assert.match(html, /学习总览|拍照录入/)
})
