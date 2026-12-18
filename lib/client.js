/**
 * DeepEdu 浏览器半边：侧栏入口 + 全幅诊断面板。
 * @module dsh-plugin-deepedu/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-plugin-deepedu',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    var ReactModule = require('react')
    var React = ReactModule && ReactModule.default !== undefined ? ReactModule.default : ReactModule
    var h = React.createElement
    var useState = React.useState
    var useEffect = React.useEffect
    var useRef = React.useRef
    var useCallback = React.useCallback

    var NS = 'deepedu'
    var PANEL_ID = 'deepedu'
    var MAX_EDGE = 2000

    var TEXT = {
      zh: {
        panel: 'DeepEdu',
        title: '试卷诊断与模拟卷',
        subtitle: '上传已作答试卷，确认对错后诊断薄弱点，并生成覆盖历史薄弱点的模拟卷',
        drop: '点击选择图片或 PDF，或拖到这里',
        hint: '支持 JPG / PNG / WebP / PDF；建议能看到作答或批改痕迹',
        history: '历史',
        weakbook: '薄弱点本',
        parse: '开始解析',
        cancel: '取消任务',
        confirm: '提交确认并诊断',
        acceptHigh: '采纳高置信度结果',
        mock: '生成模拟卷',
        again: '再出一套',
        exportStudent: '导出学生卷',
        exportTeacher: '导出教师卷',
        exportDiag: '导出诊断',
        student: '学生卷',
        teacher: '教师卷',
        back: '返回',
        empty: '还没有记录',
      },
      en: {
        panel: 'DeepEdu',
        title: 'Paper diagnosis and mock exams',
        subtitle: 'Upload an answered paper, confirm results, then generate a mock paper that covers weak points',
        drop: 'Click to choose images or a PDF, or drop them here',
        hint: 'JPG / PNG / WebP / PDF. Answers or marks should be visible.',
        history: 'History',
        weakbook: 'Weak points',
        parse: 'Parse',
        cancel: 'Cancel',
        confirm: 'Confirm and diagnose',
        acceptHigh: 'Accept high-confidence results',
        mock: 'Generate mock paper',
        again: 'Generate another',
        exportStudent: 'Export student paper',
        exportTeacher: 'Export teacher paper',
        exportDiag: 'Export diagnosis',
        student: 'Student paper',
        teacher: 'Teacher paper',
        back: 'Back',
        empty: 'No records yet',
      },
    }

    var STYLES = ''
      + '.de-root{display:flex;flex-direction:column;height:100%;background:var(--dsh-bg,#0f1419);color:var(--dsh-fg,#e8eef4);font:14px/1.5 sans-serif}'
      + '.de-top{display:flex;gap:8px;align-items:center;padding:12px 16px;border-bottom:1px solid #2a3440}'
      + '.de-top h1{font-size:16px;margin:0;flex:1}'
      + '.de-body{flex:1;overflow:auto;padding:16px}'
      + '.de-drop{border:1px dashed #4b5b6b;border-radius:12px;padding:36px;text-align:center;cursor:pointer;background:#151c24}'
      + '.de-row{display:flex;gap:12px;flex-wrap:wrap}'
      + '.de-card{background:#151c24;border:1px solid #2a3440;border-radius:10px;padding:12px;margin:8px 0}'
      + '.de-btn{background:#2f6fed;color:#fff;border:0;border-radius:8px;padding:8px 12px;cursor:pointer}'
      + '.de-btn.secondary{background:#2a3440}'
      + '.de-btn:disabled{opacity:.5;cursor:not-allowed}'
      + '.de-input,select.de-input{background:#0f1419;color:inherit;border:1px solid #2a3440;border-radius:6px;padding:6px 8px}'
      + '.de-muted{color:#93a4b5}'
      + '.de-error{color:#ff8d8d}'
      + '.de-split{display:grid;grid-template-columns:minmax(240px,1fr) minmax(320px,1.2fr);gap:16px}'
      + '.de-page{max-width:100%;border-radius:8px;border:1px solid #2a3440}'
      + '.de-low{outline:1px solid #c9a227}'
      + '@media(max-width:900px){.de-split{grid-template-columns:1fr}}'

    function api(path, options) {
      return fetch(path, options).then(async function (response) {
        var type = response.headers.get('content-type') || ''
        var body = type.indexOf('application/json') >= 0 ? await response.json() : await response.blob()
        if (!response.ok) {
          var message = body && body.error && body.error.message ? body.error.message : ('请求失败 ' + response.status)
          var error = new Error(message)
          error.code = body && body.error && body.error.code
          throw error
        }
        return body
      })
    }

    function post(path, body) {
      return api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
    }

    function compressImage(file) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file)
        var image = new Image()
        image.onload = function () {
          var scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height))
          var canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(image.width * scale))
          canvas.height = Math.max(1, Math.round(image.height * scale))
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
          URL.revokeObjectURL(url)
          var mediaType = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
          var data = canvas.toDataURL(mediaType, 0.86).split(',')[1]
          resolve({ mediaType: mediaType, data: data })
        }
        image.onerror = function () { URL.revokeObjectURL(url); reject(new Error('图片无法读取')) }
        image.src = url
      })
    }

    async function pdfToPages(file) {
      var pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.min.mjs')
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.worker.min.mjs'
      var buffer = await file.arrayBuffer()
      var doc = await pdfjs.getDocument({ data: buffer }).promise
      var pages = []
      for (var n = 1; n <= doc.numPages; n += 1) {
        var page = await doc.getPage(n)
        var viewport = page.getViewport({ scale: 1.6 })
        var canvas = document.createElement('canvas')
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport }).promise
        pages.push({ mediaType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.86).split(',')[1] })
      }
      return pages
    }

    async function filesToPages(fileList) {
      var files = Array.prototype.slice.call(fileList || [])
      if (files.length === 1 && (files[0].type === 'application/pdf' || /\.pdf$/i.test(files[0].name))) {
        return { sourceType: 'pdf', pages: await pdfToPages(files[0]) }
      }
      var pages = []
      for (var i = 0; i < files.length; i += 1) {
        if (!/^image\/(jpeg|png|webp)$/.test(files[i].type)) throw new Error('仅支持 JPG、PNG、WebP 或 PDF')
        pages.push(await compressImage(files[i]))
      }
      return { sourceType: 'images', pages: pages }
    }

    function pollJob(jobId, onTick) {
      return new Promise(function (resolve, reject) {
        var timer = setInterval(async function () {
          try {
            var body = await api('/api/deepedu/job?id=' + encodeURIComponent(jobId))
            onTick(body.job)
            if (body.job.status === 'succeeded') { clearInterval(timer); resolve(body.job) }
            if (body.job.status === 'failed' || body.job.status === 'cancelled') {
              clearInterval(timer)
              reject(new Error((body.job.error && body.job.error.message) || body.job.stage))
            }
          } catch (error) {
            clearInterval(timer)
            reject(error)
          }
        }, 700)
      })
    }

    function DeepEduIcon() {
      return h('span', { style: { fontSize: 16 } }, '📘')
    }

    function DeepEduPanel() {
      var lang = (typeof navigator !== 'undefined' && /^en/i.test(navigator.language)) ? 'en' : 'zh'
      var t = TEXT[lang]
      var fileRef = useRef(null)
      var _view = useState('empty')
      var view = _view[0]
      var setView = _view[1]
      var _error = useState('')
      var error = _error[0]
      var setError = _error[1]
      var _config = useState(null)
      var config = _config[0]
      var setConfig = _config[1]
      var _paper = useState(null)
      var paper = _paper[0]
      var setPaper = _paper[1]
      var _parse = useState(null)
      var parse = _parse[0]
      var setParse = _parse[1]
      var _diagnosis = useState(null)
      var diagnosis = _diagnosis[0]
      var setDiagnosis = _diagnosis[1]
      var _job = useState(null)
      var job = _job[0]
      var setJob = _job[1]
      var _page = useState(1)
      var page = _page[0]
      var setPage = _page[1]
      var _history = useState([])
      var history = _history[0]
      var setHistory = _history[1]
      var _points = useState([])
      var points = _points[0]
      var setPoints = _points[1]
      var _mock = useState(null)
      var mock = _mock[0]
      var setMock = _mock[1]
      var _teacher = useState(false)
      var teacher = _teacher[0]
      var setTeacher = _teacher[1]
      var _meta = useState({ title: '', subject: '', grade: '' })
      var meta = _meta[0]
      var setMeta = _meta[1]
      var _busy = useState(false)
      var busy = _busy[0]
      var setBusy = _busy[1]

      useEffect(function () {
        api('/api/deepedu/config').then(setConfig).catch(function (err) { setError(err.message) })
      }, [])

      var refreshHistory = useCallback(function () {
        return api('/api/deepedu/papers').then(function (body) { setHistory(body.papers || []) })
      }, [])

      var refreshPoints = useCallback(function () {
        return api('/api/deepedu/weakpoints').then(function (body) { setPoints(body.points || []) })
      }, [])

      async function runJob(jobId) {
        setJob({ id: jobId, stage: '处理中', status: 'running' })
        var done = await pollJob(jobId, setJob)
        setJob(done)
        return done
      }

      async function openPaper(id) {
        var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(id))
        setPaper(bundle.meta)
        setParse(bundle.parse)
        setDiagnosis(bundle.diagnosis)
        setPage(1)
        if (bundle.meta.latestMockId && bundle.meta.coverage === 1) {
          var mockBody = await api('/api/deepedu/mock?id=' + encodeURIComponent(bundle.meta.latestMockId))
          setMock(mockBody.paper)
          setView('mock')
        } else if (bundle.diagnosis) setView('diagnosis')
        else if (bundle.parse) setView('review')
        else setView('parsing')
      }

      async function onFiles(fileList) {
        setError('')
        setBusy(true)
        try {
          var packed = await filesToPages(fileList)
          var uploaded = await post('/api/deepedu/papers', {
            pages: packed.pages,
            sourceType: packed.sourceType,
            title: meta.title,
            subject: meta.subject,
            grade: meta.grade,
          })
          setPaper(uploaded.paper)
          setView('parsing')
          var started = await post('/api/deepedu/parse', { paperId: uploaded.paper.id })
          await runJob(started.jobId)
          var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(uploaded.paper.id))
          setPaper(bundle.meta)
          setParse(bundle.parse)
          setView('review')
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }

      async function submitReview(acceptHigh) {
        setBusy(true)
        setError('')
        try {
          var reviewed = await post('/api/deepedu/review', {
            paperId: paper.id,
            title: paper.title,
            subject: paper.subject,
            grade: paper.grade,
            acceptHighConfidence: acceptHigh === true,
            questions: parse.questions,
          })
          setParse(reviewed.parse)
          if (!reviewed.ready) {
            setError('还有未知或未确认的题目，请先改完再诊断')
            return
          }
          var started = await post('/api/deepedu/diagnose', { paperId: paper.id })
          setView('parsing')
          await runJob(started.jobId)
          var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(paper.id))
          setPaper(bundle.meta)
          setDiagnosis(bundle.diagnosis)
          setView('diagnosis')
          refreshPoints()
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }

      async function makeMock() {
        setBusy(true)
        setError('')
        try {
          var started = await post('/api/deepedu/mock', { paperId: paper.id })
          setView('parsing')
          var done = await runJob(started.jobId)
          var mockId = done.result && done.result.paper && done.result.paper.id
          var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(paper.id))
          setPaper(bundle.meta)
          mockId = mockId || bundle.meta.latestMockId
          var mockBody = await api('/api/deepedu/mock?id=' + encodeURIComponent(mockId))
          setMock(mockBody.paper)
          setTeacher(false)
          setView('mock')
        } catch (err) {
          setError(err.message)
          setView('diagnosis')
        } finally {
          setBusy(false)
        }
      }

      async function exportKind(kind) {
        var query = '/api/deepedu/export?kind=' + encodeURIComponent(kind)
        if (paper) query += '&paper=' + encodeURIComponent(paper.id)
        if (mock) query += '&mock=' + encodeURIComponent(mock.id)
        var body = await api(query)
        var blob = new Blob([body.markdown], { type: 'text/markdown;charset=utf-8' })
        var url = URL.createObjectURL(blob)
        var link = document.createElement('a')
        link.href = url
        link.download = kind + '.md'
        link.click()
        URL.revokeObjectURL(url)
      }

      function updateQuestion(id, patch) {
        setParse({
          ...parse,
          questions: parse.questions.map(function (question) {
            return question.id === id ? { ...question, ...patch, reviewed: true } : question
          }),
        })
      }

      var body
      if (view === 'history') {
        body = h('div', null,
          h('button', { className: 'de-btn secondary', onClick: function () { setView(paper ? 'diagnosis' : 'empty') } }, t.back),
          history.length === 0 ? h('p', { className: 'de-muted' }, t.empty) : history.map(function (item) {
            return h('div', { className: 'de-card', key: item.id },
              h('div', null, (item.title || item.id) + ' · ' + (item.subject || '')),
              h('div', { className: 'de-muted' }, (item.status || '') + ' · 覆盖率 ' + (item.coverage == null ? '-' : Math.round(item.coverage * 100) + '%')),
              h('button', { className: 'de-btn', onClick: function () { openPaper(item.id) } }, '打开'),
              h('button', { className: 'de-btn secondary', onClick: async function () {
                if (!confirm('删除这份记录？')) return
                await post('/api/deepedu/delete', { id: item.id })
                refreshHistory()
              } }, '删除'))
          }))
      } else if (view === 'weakbook') {
        body = h('div', null,
          h('button', { className: 'de-btn secondary', onClick: function () { setView(paper ? 'diagnosis' : 'empty') } }, t.back),
          h('button', { className: 'de-btn', onClick: function () { exportKind('weakpoints') } }, '导出薄弱点本'),
          points.length === 0 ? h('p', { className: 'de-muted' }, t.empty) : points.map(function (point) {
            return h('div', { className: 'de-card', key: point.id },
              h('div', null, point.subject + ' / ' + point.name),
              h('div', { className: 'de-muted' }, point.status + ' · 出现 ' + point.hitCount + ' 次'),
              point.status === 'active'
                ? h('button', { className: 'de-btn', onClick: async function () { await post('/api/deepedu/weakpoints/update', { id: point.id, action: 'master' }); refreshPoints() } }, '标为已掌握')
                : h('button', { className: 'de-btn secondary', onClick: async function () { await post('/api/deepedu/weakpoints/update', { id: point.id, action: 'activate' }); refreshPoints() } }, '重新激活'))
          }))
      } else if (view === 'parsing') {
        body = h('div', { className: 'de-card' },
          h('p', null, job ? job.stage : '处理中'),
          h('p', { className: 'de-muted' }, job ? ((job.done || 0) + ' / ' + (job.total || 1)) : ''),
          job && job.id ? h('button', { className: 'de-btn secondary', onClick: function () { post('/api/deepedu/job/cancel', { jobId: job.id }) } }, t.cancel) : null)
      } else if (view === 'review' && parse) {
        body = h('div', { className: 'de-split' },
          h('div', null,
            paper ? h('img', { className: 'de-page', alt: 'page', src: '/api/deepedu/page?paper=' + encodeURIComponent(paper.id) + '&n=' + page }) : null,
            h('div', { className: 'de-row' },
              h('button', { className: 'de-btn secondary', disabled: page <= 1, onClick: function () { setPage(page - 1) } }, '上一页'),
              h('span', null, '第 ' + page + ' / ' + paper.pageCount + ' 页'),
              h('button', { className: 'de-btn secondary', disabled: page >= paper.pageCount, onClick: function () { setPage(page + 1) } }, '下一页'))),
          h('div', null,
            h('div', { className: 'de-row' },
              h('input', { className: 'de-input', placeholder: '学科', value: paper.subject || '', onChange: function (e) { setPaper({ ...paper, subject: e.target.value }) } }),
              h('input', { className: 'de-input', placeholder: '年级', value: paper.grade || '', onChange: function (e) { setPaper({ ...paper, grade: e.target.value }) } })),
            parse.questions.map(function (question) {
              var low = question.confidence < ((config && config.reviewConfidence) || 0.85) || question.result === 'unknown'
              return h('div', { className: 'de-card' + (low ? ' de-low' : ''), key: question.id },
                h('div', null, '第 ' + question.number + ' 题 · ' + question.section),
                h('div', { className: 'de-muted' }, question.stem),
                h('div', null, '作答：' + (question.studentAnswer || '（空）')),
                h('select', {
                  className: 'de-input',
                  value: question.result,
                  onChange: function (e) { updateQuestion(question.id, { result: e.target.value }) },
                }, ['correct', 'wrong', 'partial', 'blank', 'unknown'].map(function (value) {
                  return h('option', { key: value, value: value }, value)
                })))
            }),
            h('div', { className: 'de-row' },
              h('button', { className: 'de-btn secondary', disabled: busy, onClick: function () { submitReview(true) } }, t.acceptHigh),
              h('button', { className: 'de-btn', disabled: busy, onClick: function () { submitReview(false) } }, t.confirm))))
      } else if (view === 'diagnosis' && diagnosis) {
        body = h('div', null,
          h('div', { className: 'de-card' },
            h('p', null, diagnosis.summary),
            h('p', { className: 'de-muted' }, '正确率 ' + Math.round((diagnosis.accuracy || 0) * 100) + '%')),
          (diagnosis.weakPoints || []).map(function (point) {
            return h('div', { className: 'de-card', key: point.id },
              h('h3', null, point.priority + '. ' + point.name),
              h('p', null, point.evidence),
              point.examplesReady ? (point.examples || []).map(function (example, index) {
                return h('div', { key: index },
                  h('strong', null, example.title),
                  h('p', null, example.problem),
                  h('p', { className: 'de-muted' }, example.thinking),
                  h('p', null, example.solution))
              }) : h('button', { className: 'de-btn secondary', onClick: async function () {
                var started = await post('/api/deepedu/examples', { paperId: paper.id, weakPointId: point.id })
                setView('parsing')
                await runJob(started.jobId)
                var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(paper.id))
                setDiagnosis(bundle.diagnosis)
                setView('diagnosis')
              } }, '生成学习示例'))
          }),
          h('div', { className: 'de-row' },
            h('button', { className: 'de-btn', disabled: busy, onClick: makeMock }, t.mock),
            h('button', { className: 'de-btn secondary', onClick: function () { exportKind('diagnosis') } }, t.exportDiag),
            h('button', { className: 'de-btn secondary', onClick: function () { refreshPoints(); setView('weakbook') } }, t.weakbook)))
      } else if (view === 'mock' && mock) {
        var shown = mock
        body = h('div', null,
          h('div', { className: 'de-card' },
            h('h2', null, shown.title),
            h('p', { className: 'de-muted' }, '覆盖率 ' + Math.round((shown.coverage || 0) * 100) + '% · 主体满分 ' + shown.fullScore),
            h('div', { className: 'de-row' },
              h('button', { className: 'de-btn secondary', onClick: async function () {
                setTeacher(false)
                var body = await api('/api/deepedu/mock?id=' + encodeURIComponent(mock.id))
                setMock(body.paper)
              } }, t.student),
              h('button', { className: 'de-btn secondary', onClick: async function () {
                setTeacher(true)
                var body = await api('/api/deepedu/mock/teacher?id=' + encodeURIComponent(mock.id))
                setMock(body.paper)
              } }, t.teacher))),
          (shown.groups || []).length && !teacher ? null : null,
          (shown.items || []).map(function (item) {
            var group = (shown.groups || []).find(function (entry) { return entry.id === item.groupId })
            return h('div', { className: 'de-card', key: item.id },
              group ? h('p', { className: 'de-muted' }, group.material) : null,
              h('strong', null, item.section + ' · ' + item.id),
              h('p', null, item.stem),
              (item.options || []).map(function (option) { return h('div', { key: option }, option) }),
              teacher ? h('p', null, '答案：' + (item.answer || '') + '  解析：' + (item.explanation || '')) : null)
          }),
          h('div', { className: 'de-row' },
            h('button', { className: 'de-btn', onClick: function () { exportKind('mock') } }, t.exportStudent),
            h('button', { className: 'de-btn secondary', onClick: function () { exportKind('mock-answer') } }, t.exportTeacher),
            h('button', { className: 'de-btn secondary', onClick: makeMock }, t.again),
            h('button', { className: 'de-btn secondary', onClick: function () { setView('diagnosis') } }, t.back)))
      } else {
        body = h('div', null,
          h('p', { className: 'de-muted' }, t.subtitle),
          config && config.vision === false ? h('p', { className: 'de-error' }, '当前模型不支持图片，解析试卷前请先更换视觉模型。') : null,
          h('div', { className: 'de-row' },
            h('input', { className: 'de-input', placeholder: '考试名称', value: meta.title, onChange: function (e) { setMeta({ ...meta, title: e.target.value }) } }),
            h('input', { className: 'de-input', placeholder: '学科', value: meta.subject, onChange: function (e) { setMeta({ ...meta, subject: e.target.value }) } }),
            h('input', { className: 'de-input', placeholder: '年级', value: meta.grade, onChange: function (e) { setMeta({ ...meta, grade: e.target.value }) } })),
          h('div', {
            className: 'de-drop',
            onClick: function () { fileRef.current && fileRef.current.click() },
            onDragOver: function (e) { e.preventDefault() },
            onDrop: function (e) { e.preventDefault(); onFiles(e.dataTransfer.files) },
          }, h('p', null, t.drop), h('p', { className: 'de-muted' }, t.hint)),
          h('input', {
            ref: fileRef,
            type: 'file',
            accept: 'image/jpeg,image/png,image/webp,application/pdf',
            multiple: true,
            style: { display: 'none' },
            onChange: function (e) { onFiles(e.target.files) },
          }))
      }

      return h('div', { className: 'de-root' },
        h('div', { className: 'de-top' },
          h('h1', null, t.title),
          h('button', { className: 'de-btn secondary', onClick: function () { refreshHistory(); setView('history') } }, t.history),
          h('button', { className: 'de-btn secondary', onClick: function () { refreshPoints(); setView('weakbook') } }, t.weakbook),
          h('button', { className: 'de-btn secondary', onClick: function () { setView('empty'); setPaper(null); setParse(null); setDiagnosis(null); setMock(null) } }, '新试卷')),
        h('div', { className: 'de-body' },
          error ? h('p', { className: 'de-error' }, error) : null,
          body))
    }

    exports.inject = ['slots', 'locale']
    exports.PANEL_ID = PANEL_ID
    exports.DeepEduPanel = DeepEduPanel
    exports.apply = function apply(ctx) {
      ctx.effect(function () { return ctx.locale.register(NS, { zh: TEXT.zh, en: TEXT.en }) }, 'deepedu: locale')
      ctx.effect(function () {
        var tag = document.createElement('style')
        tag.dataset.plugin = 'deepedu'
        tag.textContent = STYLES
        document.head.appendChild(tag)
        return function () { tag.remove() }
      }, 'deepedu: styles')
      var t = ctx.locale.bind(NS)
      ctx.slots.inject('main', function () {
        return ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, DeepEduPanel)
      })
      ctx.slots.inject('sidebar.panellist', function () {
        return ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 7,
          label: function () { return t('panel') },
          locale: NS,
        }, DeepEduIcon)
      })
    }
    return module.exports
  },
})
