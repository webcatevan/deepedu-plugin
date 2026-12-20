/**
 * DeepEdu 浏览器半边：错题管理工作台 + 试卷诊断闭环。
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
        subtitle: '智能收集 · 错因分析 · 精准提升',
        drop: '点击选择图片或 PDF，或拖到这里；也可连续粘贴图片',
        hint: '支持 JPG / PNG / WebP / PDF。可一张张粘贴，确认页序后再开始解析',
        history: '学习报告',
        weakbook: '复习计划',
        parse: '开始解析',
        cancel: '取消任务',
        confirm: '提交确认并诊断',
        acceptHigh: '采纳高置信度结果',
        mock: '生成模拟卷',
        again: '再出一套',
        exportStudent: '导出学生卷',
        exportTeacher: '导出教师卷',
        exportType: '选择可打印的文件类型',
        cancelExport: '取消',
        exportDiag: '导出诊断',
        student: '学生卷',
        teacher: '教师卷',
        back: '返回总览',
        empty: '还没有记录',
        retry: '用已上传页图重新解析',
        repair: '补齐未覆盖点',
        continueMock: '继续生成未完成题目',
        rediagnose: '重新诊断',
        nextLoop: '做完这套模拟卷后，把作答页重新上传，才会进入下一轮诊断并回写薄弱点本。',
        quickAnswer: '先在这里作答，再查看答案',
        overview: '学习总览',
        mistakes: '错题管理',
        analysis: '学情分析',
        review: '复习计划',
        train: '专项训练',
        reports: '学习报告',
        graph: '知识图谱',
        settings: '个人设置',
        photo: '拍照录入',
        blankAll: '全部标为未作答',
        listening: '原卷含听力或口语。模拟卷用文字稿代替，不播放音频，也不做口语评分。',
      },
      en: {
        panel: 'DeepEdu',
        subtitle: 'Collect · Diagnose · Improve',
        drop: 'Click to choose images or a PDF, drop them here, or paste images one by one',
        hint: 'JPG / PNG / WebP / PDF. Paste pages in order, then rearrange before parsing.',
        history: 'Reports',
        weakbook: 'Review plan',
        parse: 'Parse',
        cancel: 'Cancel',
        confirm: 'Confirm and diagnose',
        acceptHigh: 'Accept high-confidence results',
        mock: 'Generate mock paper',
        again: 'Generate another',
        exportStudent: 'Export student paper',
        exportTeacher: 'Export teacher paper',
        exportType: 'Choose a printable file type',
        cancelExport: 'Cancel',
        exportDiag: 'Export diagnosis',
        student: 'Student paper',
        teacher: 'Teacher paper',
        back: 'Back to overview',
        empty: 'No records yet',
        retry: 'Parse the uploaded pages again',
        repair: 'Fill uncovered points',
        continueMock: 'Finish remaining mock items',
        rediagnose: 'Diagnose again',
        nextLoop: 'After finishing this mock paper offline, upload the answered pages as a new paper to start the next diagnosis.',
        quickAnswer: 'Write your answer here, then reveal the key',
        overview: 'Overview',
        mistakes: 'Mistakes',
        analysis: 'Analysis',
        review: 'Review plan',
        train: 'Practice',
        reports: 'Reports',
        graph: 'Knowledge map',
        settings: 'Settings',
        photo: 'Upload paper',
        blankAll: 'Mark all unanswered',
        listening: 'This paper includes listening or speaking. The mock paper uses a written script and does not play audio or score speaking.',
      },
    }

    var NAV = [
      { id: 'overview', key: 'overview', icon: '⌂' },
      { id: 'mistakes', key: 'mistakes', icon: '☰' },
      { id: 'analysis', key: 'analysis', icon: '◔' },
      { id: 'review', key: 'review', icon: '↻' },
      { id: 'train', key: 'train', icon: '✎' },
      { id: 'reports', key: 'reports', icon: '▤' },
      { id: 'graph', key: 'graph', icon: '⬡' },
      { id: 'settings', key: 'settings', icon: '⚙' },
    ]

    var limits = { maxPdfBytes: 32 * 1024 * 1024, maxImageBytes: 12 * 1024 * 1024, maxPages: 20 }
    var RESULT_LABEL = {
      zh: { correct: '对', wrong: '错', partial: '部分对', blank: '未作答', unknown: '未知' },
      en: { correct: 'Correct', wrong: 'Wrong', partial: 'Partial', blank: 'Blank', unknown: 'Unknown' },
    }
    var ERROR_LABEL = {
      zh: { concept: '概念不清', misread: '审题偏差', calculation: '计算失误', steps: '步骤缺失', expression: '表达不完整', blank: '未作答', other: '其他' },
      en: { concept: 'Concept', misread: 'Misread', calculation: 'Calculation', steps: 'Missing steps', expression: 'Incomplete', blank: 'Blank', other: 'Other' },
    }
    var STATUS_LABEL = {
      zh: { uploaded: '已上传', parsing: '解析中', needs_review: '待确认', diagnosed: '已诊断', generating: '出卷中', ready: '可导出', failed: '解析失败' },
      en: { uploaded: 'Uploaded', parsing: 'Parsing', needs_review: 'Needs review', diagnosed: 'Diagnosed', generating: 'Generating', ready: 'Ready', failed: 'Failed' },
    }

    function currentLang() {
      var lang = ''
      try { lang = (document.documentElement && document.documentElement.lang) || '' } catch (error) { lang = '' }
      if (!lang && typeof navigator !== 'undefined') lang = navigator.language || 'zh'
      return /^en/i.test(lang) ? 'en' : 'zh'
    }

    function escapeHtml(text) {
      return String(text ?? '').replace(/[&<>"']/g, function (ch) {
        return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
      })
    }

    function renderMath(src) {
      var text = escapeHtml(src)
      for (var i = 0; i < 4; i += 1) {
        text = text.replace(/\\[dt]?frac\{([^{}]+)\}\{([^{}]+)\}/g, '<span class="de-frac"><span>$1</span><span>$2</span></span>')
        text = text.replace(/\\sqrt\{([^{}]+)\}/g, '√<span class="de-sqrt">$1</span>')
        text = text.replace(/\\text\{([^{}]+)\}/g, '$1')
        text = text.replace(/\\mathrm\{([^{}]+)\}/g, '$1')
      }
      text = text.replace(/\^\{([^{}]+)\}/g, '<sup>$1</sup>').replace(/\^([A-Za-z0-9+\-])/g, '<sup>$1</sup>')
      text = text.replace(/_\{([^{}]+)\}/g, '<sub>$1</sub>').replace(/_([A-Za-z0-9])/g, '<sub>$1</sub>')
      var symbols = [['\\times', '×'], ['\\cdot', '·'], ['\\leq', '≤'], ['\\geq', '≥'], ['\\neq', '≠'], ['\\left', ''], ['\\right', ''], ['\\le', '≤'], ['\\ge', '≥'], ['\\pi', 'π'], ['\\triangle', '△'], ['\\odot', '⊙'], ['\\angle', '∠'], ['\\circ', '°'], ['\\pm', '±'], ['\\infty', '∞'], ['\\perp', '⊥'], ['\\parallel', '∥'], ['\\approx', '≈'], ['\\cdots', '⋯'], ['\\cong', '≌'], ['\\therefore', '∴'], ['\\because', '∵']]
      symbols.forEach(function (pair) { text = text.split(pair[0]).join(pair[1]) })
      return text
    }

    function formulaHtml(text) {
      var raw = String(text ?? '').replace(/([^\n])([①②③④⑤⑥⑦⑧⑨⑩])/g, '$1\n$2')
      var html = ''
      var re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g
      var last = 0
      var match
      while ((match = re.exec(raw))) {
        html += escapeHtml(raw.slice(last, match.index)).replace(/\n/g, '<br>')
        html += '<span class="de-math">' + renderMath(match[1] || match[2]) + '</span>'
        last = match.index + match[0].length
      }
      html += escapeHtml(raw.slice(last)).replace(/\n/g, '<br>')
      return html
    }

    function Formula(props) {
      if (!props.text) return null
      return h('div', { className: props.className || 'de-formula', dangerouslySetInnerHTML: { __html: formulaHtml(props.text) } })
    }

    function paperPlainText(text) {
      var html = formulaHtml(text)
      var box = document.createElement('div')
      box.innerHTML = html
      box.querySelectorAll('.de-frac').forEach(function (node) {
        var parts = node.querySelectorAll('span')
        node.textContent = '(' + (parts[0] ? parts[0].textContent : '') + ')/(' + (parts[1] ? parts[1].textContent : '') + ')'
      })
      return (box.textContent || '').replace(/\u00a0/g, ' ').trim()
    }

    function paperFileName(paper, withAnswer, extension) {
      var title = String(paper && paper.title || '模拟卷').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60)
      return title + (withAnswer ? '-教师卷.' : '-学生卷.') + extension
    }

    function paperBlocks(paper, withAnswer) {
      var blocks = [
        { text: paperPlainText(paper.title || '模拟卷'), size: 22, gap: 10 },
        { text: '学科：' + (paper.subject || '') + '    年级：' + (paper.grade || ''), size: 14, gap: 4 },
        { text: '满分：' + (paper.fullScore || '') + '    建议用时：' + (paper.durationMin || '') + ' 分钟', size: 14, gap: 12 },
      ]
      if (paper.listeningNotice) blocks.push({ text: '原卷含听力或口语，本卷用文字稿代替。', size: 13, gap: 10 })
      var section = null
      var groupId = null
      ;(paper.items || []).forEach(function (item, index) {
        if (item.section && item.section !== section) {
          section = item.section
          blocks.push({ text: section, size: 18, gap: 10 })
        }
        if (item.groupId && item.groupId !== groupId) {
          groupId = item.groupId
          var group = (paper.groups || []).find(function (entry) { return entry.id === item.groupId })
          if (group && group.material) blocks.push({ text: paperPlainText(group.material), size: 14, gap: 8 })
        }
        blocks.push({ text: (index + 1) + '. ' + paperPlainText(item.stem || ''), size: 15, gap: 6 })
        ;(item.options || []).forEach(function (option) {
          blocks.push({ text: paperPlainText(option), size: 14, gap: 3 })
        })
        if (withAnswer) {
          blocks.push({ text: '答案：' + paperPlainText(item.answer || ''), size: 14, gap: 3 })
          blocks.push({ text: '解析：' + paperPlainText(item.explanation || ''), size: 14, gap: 10 })
        } else if (item.type !== 'choice') {
          blocks.push({ text: ' ', size: 15, gap: 4 })
          blocks.push({ text: ' ', size: 15, gap: 4 })
          blocks.push({ text: ' ', size: 15, gap: 10 })
        } else {
          blocks.push({ text: ' ', size: 8, gap: 8 })
        }
      })
      return blocks
    }

    function crc32(bytes) {
      var crc = 0xffffffff
      for (var i = 0; i < bytes.length; i += 1) {
        crc ^= bytes[i]
        for (var bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
      }
      return (crc ^ 0xffffffff) >>> 0
    }

    function zipStore(files) {
      var encoder = new TextEncoder()
      var locals = []
      var centrals = []
      var offset = 0
      files.forEach(function (file) {
        var name = encoder.encode(file.name)
        var data = file.data
        var crc = crc32(data)
        var local = new Uint8Array(30 + name.length + data.length)
        var view = new DataView(local.buffer)
        view.setUint32(0, 0x04034b50, true)
        view.setUint16(8, 0, true)
        view.setUint32(14, crc, true)
        view.setUint32(18, data.length, true)
        view.setUint32(22, data.length, true)
        view.setUint16(26, name.length, true)
        local.set(name, 30)
        local.set(data, 30 + name.length)
        var central = new Uint8Array(46 + name.length)
        var centralView = new DataView(central.buffer)
        centralView.setUint32(0, 0x02014b50, true)
        centralView.setUint16(10, 0, true)
        centralView.setUint32(16, crc, true)
        centralView.setUint32(20, data.length, true)
        centralView.setUint32(24, data.length, true)
        centralView.setUint16(28, name.length, true)
        centralView.setUint32(42, offset, true)
        central.set(name, 46)
        locals.push(local)
        centrals.push(central)
        offset += local.length
      })
      var centralSize = centrals.reduce(function (sum, item) { return sum + item.length }, 0)
      var end = new Uint8Array(22)
      var endView = new DataView(end.buffer)
      endView.setUint32(0, 0x06054b50, true)
      endView.setUint16(8, files.length, true)
      endView.setUint16(10, files.length, true)
      endView.setUint32(12, centralSize, true)
      endView.setUint32(16, offset, true)
      var out = new Uint8Array(offset + centralSize + 22)
      var cursor = 0
      locals.concat(centrals, [end]).forEach(function (part) {
        out.set(part, cursor)
        cursor += part.length
      })
      return out
    }

    function xmlEscape(text) {
      return String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    }

    function buildPaperDocx(paper, withAnswer) {
      var encoder = new TextEncoder()
      var paragraphs = paperBlocks(paper, withAnswer).map(function (block) {
        var size = Math.round(block.size * 2)
        return '<w:p><w:pPr><w:spacing w:after="' + Math.round(block.gap * 20) + '"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman"/><w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/></w:rPr><w:t xml:space="preserve">' + xmlEscape(block.text) + '</w:t></w:r></w:p>'
      }).join('')
      var documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
        + paragraphs
        + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567"/></w:sectPr>'
        + '</w:body></w:document>'
      return zipStore([
        { name: '[Content_Types].xml', data: encoder.encode('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>') },
        { name: '_rels/.rels', data: encoder.encode('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>') },
        { name: 'word/document.xml', data: encoder.encode(documentXml) },
      ])
    }

    function dataUrlBytes(url) {
      var binary = atob(String(url).split(',')[1] || '')
      var bytes = new Uint8Array(binary.length)
      for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
      return bytes
    }

    function wrapCanvasText(ctx, text, width) {
      var lines = []
      String(text || ' ').split('\n').forEach(function (paragraph) {
        var current = ''
        Array.from(paragraph || ' ').forEach(function (ch) {
          var next = current + ch
          if (current !== '' && ctx.measureText(next).width > width) {
            lines.push(current)
            current = ch
          } else current = next
        })
        lines.push(current)
      })
      return lines
    }

    function buildPaperPdf(paper, withAnswer) {
      var pageWidth = 1240
      var pageHeight = 1754
      var margin = 84
      var pages = []
      var canvas = document.createElement('canvas')
      canvas.width = pageWidth
      canvas.height = pageHeight
      var ctx = canvas.getContext('2d')
      function startPage() {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, pageWidth, pageHeight)
        ctx.fillStyle = '#111111'
        ctx.textBaseline = 'top'
      }
      startPage()
      var y = margin
      paperBlocks(paper, withAnswer).forEach(function (block) {
        ctx.font = block.size + 'px "Songti SC","STSong","SimSun","PingFang SC",serif'
        var lines = wrapCanvasText(ctx, block.text, pageWidth - margin * 2)
        var lineHeight = Math.round(block.size * 1.55)
        lines.forEach(function (line) {
          if (y + lineHeight > pageHeight - margin) {
            pages.push(canvas.toDataURL('image/jpeg', 0.92))
            startPage()
            y = margin
            ctx.font = block.size + 'px "Songti SC","STSong","SimSun","PingFang SC",serif'
          }
          ctx.fillText(line, margin, y)
          y += lineHeight
        })
        y += block.gap
      })
      pages.push(canvas.toDataURL('image/jpeg', 0.92))
      return pdfFromJpegs(pages, pageWidth, pageHeight, 595.28, 841.89)
    }

    function pdfFromJpegs(images, width, height, pageWidth, pageHeight) {
      var encoder = new TextEncoder()
      var objects = []
      function add(content) {
        objects.push(content)
        return objects.length
      }
      var pageIds = []
      images.forEach(function (url) {
        var jpeg = dataUrlBytes(url)
        var imageId = add({ dict: '<< /Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>', stream: jpeg })
        var content = encoder.encode('q ' + pageWidth + ' 0 0 ' + pageHeight + ' 0 0 cm /Im' + imageId + ' Do Q')
        var contentId = add({ dict: '<< /Length ' + content.length + ' >>', stream: content })
        pageIds.push({ imageId: imageId, contentId: contentId })
      })
      var pagesId = objects.length + pageIds.length + 1
      var kids = []
      pageIds.forEach(function (page) {
        var pageId = add({ dict: '<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 ' + pageWidth + ' ' + pageHeight + '] /Resources << /XObject << /Im' + page.imageId + ' ' + page.imageId + ' 0 R >> >> /Contents ' + page.contentId + ' 0 R >>' })
        kids.push(pageId + ' 0 R')
      })
      add({ dict: '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + kids.length + ' >>' })
      var catalogId = add({ dict: '<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>' })
      var chunks = [encoder.encode('%PDF-1.4\n')]
      var offsets = [0]
      var position = chunks[0].length
      objects.forEach(function (object, index) {
        offsets.push(position)
        var head = encoder.encode((index + 1) + ' 0 obj\n' + object.dict + '\n')
        chunks.push(head)
        position += head.length
        if (object.stream) {
          var streamHead = encoder.encode('stream\n')
          var streamTail = encoder.encode('\nendstream\n')
          chunks.push(streamHead, object.stream, streamTail)
          position += streamHead.length + object.stream.length + streamTail.length
        }
        var end = encoder.encode('endobj\n')
        chunks.push(end)
        position += end.length
      })
      var xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
      for (var i = 1; i < offsets.length; i += 1) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
      xref += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root ' + catalogId + ' 0 R >>\nstartxref\n' + position + '\n%%EOF'
      chunks.push(encoder.encode(xref))
      var total = chunks.reduce(function (sum, part) { return sum + part.length }, 0)
      var out = new Uint8Array(total)
      var cursor = 0
      chunks.forEach(function (part) {
        out.set(part, cursor)
        cursor += part.length
      })
      return out
    }

    function downloadBytes(bytes, name, type) {
      var blob = new Blob([bytes], { type: type })
      var url = URL.createObjectURL(blob)
      var link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      URL.revokeObjectURL(url)
    }

    function FigureCrop(props) {
      var box = props.box
      var src = props.src
      var _url = useState('')
      var url = _url[0]
      var setUrl = _url[1]
      useEffect(function () {
        if (!src) return undefined
        if (!box) {
          setUrl(src)
          return undefined
        }
        var cancelled = false
        var image = new Image()
        image.onload = function () {
          if (cancelled) return
          var pad = 0.03
          var left = Math.max(0, box.x - pad)
          var top = Math.max(0, box.y - pad)
          var right = Math.min(1, box.x + box.w + pad)
          var bottom = Math.min(1, box.y + box.h + pad + 0.02)
          var sx = Math.max(0, Math.round(left * image.naturalWidth))
          var sy = Math.max(0, Math.round(top * image.naturalHeight))
          var sw = Math.max(1, Math.round((right - left) * image.naturalWidth))
          var sh = Math.max(1, Math.round((bottom - top) * image.naturalHeight))
          if (sx + sw > image.naturalWidth) sw = image.naturalWidth - sx
          if (sy + sh > image.naturalHeight) sh = image.naturalHeight - sy
          var canvas = document.createElement('canvas')
          canvas.width = sw
          canvas.height = sh
          canvas.getContext('2d').drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh)
          setUrl(canvas.toDataURL('image/png'))
        }
        image.onerror = function () { if (!cancelled) setUrl(src) }
        image.src = src
        return function () { cancelled = true }
      }, [src, box && box.x, box && box.y, box && box.w, box && box.h])
      if (!url) return null
      return h('img', { className: 'de-figure', alt: '配图', src: url })
    }

    function QuestionFigure(props) {
      var question = props.question
      if (!question || question.needsFigure !== true || !props.paperId) return null
      var page = question.figurePage || question.page || 1
      return h(FigureCrop, {
        src: '/api/deepedu/page?paper=' + encodeURIComponent(props.paperId) + '&n=' + page,
        box: question.figureBox,
      })
    }

    var STYLES = ''
      + '.de-root{display:flex;height:100%;background:radial-gradient(1200px 600px at 80% -10%,#0d3b48 0%,#04151c 46%,#020b10 100%);color:#e8f6f4;font:14px/1.45 "PingFang SC","Noto Sans SC",sans-serif}'
      + '.de-side{width:168px;flex:none;padding:18px 12px;border-right:1px solid rgba(80,210,200,.16);background:rgba(3,18,24,.72);display:flex;flex-direction:column;gap:6px}'
      + '.de-brand{display:flex;gap:8px;align-items:center;padding:4px 8px 14px;font-weight:700;letter-spacing:.04em}'
      + '.de-brand i{width:22px;height:22px;border-radius:7px;background:linear-gradient(135deg,#1ad6c4,#3b82f6);display:inline-block}'
      + '.de-nav{display:flex;align-items:center;gap:8px;width:100%;border:0;background:transparent;color:#9ec4c0;border-radius:10px;padding:9px 10px;cursor:pointer;text-align:left}'
      + '.de-nav.on{background:linear-gradient(90deg,#14b8a6,#0ea5e9);color:#fff}'
      + '.de-main{flex:1;min-width:0;display:flex;flex-direction:column}'
      + '.de-top{display:flex;justify-content:space-between;gap:12px;align-items:flex-end;padding:18px 20px 8px}'
      + '.de-top h1{margin:0;font-size:22px}'
      + '.de-top p{margin:4px 0 0;color:#8fb8b4}'
      + '.de-body{flex:1;overflow:auto;padding:8px 20px 20px}'
      + '.de-kpis,.de-charts,.de-actions{display:grid;gap:12px}'
      + '.de-kpis{grid-template-columns:repeat(4,minmax(0,1fr))}'
      + '.de-charts{grid-template-columns:1.2fr .9fr;margin-top:12px}'
      + '.de-actions{grid-template-columns:repeat(4,minmax(0,1fr));margin-top:12px}'
      + '.de-card{background:linear-gradient(180deg,rgba(10,42,52,.92),rgba(6,26,34,.92));border:1px solid rgba(70,200,190,.18);border-radius:16px;padding:14px}'
      + '.de-kpi .label{color:#9ec4c0;font-size:12px}'
      + '.de-kpi .value{font-size:28px;font-weight:700;margin:6px 0 2px}'
      + '.de-kpi .delta{font-size:12px;color:#5eead4}'
      + '.de-up{color:#5eead4}.de-down{color:#fda4af}'
      + '.de-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-weight:600}'
      + '.de-bars{display:flex;align-items:flex-end;gap:10px;height:150px}'
      + '.de-bar{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end}'
      + '.de-bar i{display:block;width:100%;max-width:28px;border-radius:8px 8px 4px 4px;background:linear-gradient(180deg,#5eead4,#0f766e);box-shadow:0 0 16px rgba(45,212,191,.25)}'
      + '.de-bar.alt i{background:linear-gradient(180deg,#fbbf24,#b45309)}'
      + '.de-bar span,.de-muted{color:#8fb8b4;font-size:12px}'
      + '.de-donut-wrap{display:flex;gap:16px;align-items:center}'
      + '.de-donut{width:120px;height:120px;border-radius:50%;display:grid;place-items:center;position:relative}'
      + '.de-donut:after{content:"";position:absolute;inset:16px;border-radius:50%;background:#072028}'
      + '.de-donut b,.de-donut small{position:relative;z-index:1;display:block;text-align:center}'
      + '.de-donut b{font-size:26px}.de-donut small{color:#8fb8b4}'
      + '.de-top5{display:flex;flex-direction:column;gap:8px}'
      + '.de-top5-row{display:grid;grid-template-columns:22px 1fr 42px;gap:8px;align-items:center}'
      + '.de-meter{height:8px;border-radius:99px;background:#12343d;overflow:hidden}'
      + '.de-meter i{display:block;height:100%;background:linear-gradient(90deg,#f59e0b,#2dd4bf)}'
      + '.de-table{width:100%;border-collapse:collapse;font-size:13px}'
      + '.de-table th,.de-table td{padding:9px 6px;border-bottom:1px solid rgba(80,160,150,.12);text-align:left;vertical-align:middle}'
      + '.de-table th{color:#8fb8b4;font-weight:500}'
      + '.de-tag{display:inline-block;border-radius:999px;padding:1px 8px;font-size:12px}'
      + '.de-tag.bad{background:#7f1d1d;color:#fecaca}.de-tag.mid{background:#78350f;color:#fde68a}.de-tag.ok{background:#14532d;color:#bbf7d0}'
      + '.de-chip{display:inline-block;border-radius:8px;padding:1px 7px;background:#12343d}'
      + '.de-act{border:0;background:transparent;color:#5eead4;cursor:pointer;padding:0 6px}'
      + '.de-tile{cursor:pointer;border:1px solid rgba(70,200,190,.18);background:rgba(8,32,40,.9);border-radius:16px;padding:14px;color:inherit;text-align:left}'
      + '.de-tile b{display:block;margin-bottom:4px}'
      + '.de-drop{border:1px dashed #3d8f88;border-radius:16px;padding:36px;text-align:center;cursor:pointer;background:rgba(8,32,40,.8)}'
      + '.de-thumbs{display:flex;flex-wrap:wrap;gap:12px;margin-top:14px}'
      + '.de-thumb{width:132px;background:rgba(8,32,40,.9);border:1px solid rgba(70,200,190,.18);border-radius:12px;padding:8px}'
      + '.de-thumb img{width:100%;height:150px;object-fit:cover;border-radius:8px;display:block;background:#04151c}'
      + '.de-thumb .cap{display:flex;justify-content:space-between;align-items:center;margin-top:6px;font-size:12px;color:#8fb8b4}'
      + '.de-thumb .ops{display:flex;gap:4px;margin-top:6px}'
      + '.de-thumb .ops button{flex:1;border:0;border-radius:8px;padding:4px 0;background:#12343d;color:#e8f6f4;cursor:pointer}'
      + '.de-thumb.dragging{opacity:.55}'
      + '.de-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}'
      + '.de-btn{background:linear-gradient(90deg,#14b8a6,#0ea5e9);color:#fff;border:0;border-radius:10px;padding:8px 12px;cursor:pointer}'
      + '.de-btn.secondary{background:#12343d}'
      + '.de-btn:disabled{opacity:.5;cursor:not-allowed}'
      + '.de-input,select.de-input{background:#04151c;color:inherit;border:1px solid #1e4a52;border-radius:8px;padding:6px 8px}'
      + '.de-error{color:#fda4af}'
      + '.de-split{display:grid;grid-template-columns:minmax(240px,1fr) minmax(320px,1.2fr);gap:16px}'
      + '.de-page{max-width:100%;border-radius:8px;border:1px solid #1e4a52}'
      + '.de-figure{display:block;max-width:100%;max-height:280px;margin:8px 0;border-radius:8px;border:1px solid #1e4a52;background:#fff}'
      + '.de-low{outline:1px solid #c9a227}'
      + '.de-graph{display:flex;flex-wrap:wrap;gap:8px}'
      + '.de-node{border-radius:12px;padding:8px 10px;background:#0c2c36;border:1px solid #1e4a52}'
      + '.de-formula{white-space:normal}'
      + '.de-math{font-family:"Times New Roman",serif}'
      + '.de-frac{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;margin:0 2px;font-size:.92em}'
      + '.de-frac span:first-child{border-bottom:1px solid currentColor;padding:0 3px}'
      + '.de-sqrt{border-top:1px solid currentColor;padding:0 2px}'
      + 'textarea.de-input{width:100%;min-height:54px;resize:vertical;box-sizing:border-box}'
      + '.de-fields{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}'
      + '.de-fields label,.de-field{display:flex;flex-direction:column;gap:4px;font-size:12px;color:#8fb8b4}'
      + '.de-qhead{display:flex;justify-content:space-between;gap:8px;cursor:pointer}'
      + '@media(max-width:980px){.de-kpis,.de-actions{grid-template-columns:repeat(2,minmax(0,1fr))}.de-charts{grid-template-columns:1fr}.de-side{width:148px}.de-fields{grid-template-columns:1fr}}'
      + '@media(max-width:720px){.de-root{flex-direction:column}.de-side{width:auto;flex-direction:row;overflow:auto;border-right:0;border-bottom:1px solid rgba(80,210,200,.16)}.de-brand{padding-bottom:4px}.de-split{grid-template-columns:1fr}}'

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

    function emptyDashboard() {
      return {
        kpis: { wrongTotal: 0, wrongWeekDelta: 0, newThisWeek: 0, newWeekDelta: 0, reviewed: 0, reviewedWeekDelta: 0, masteryLift: 0, masteryLiftDelta: 0 },
        subjects: ['数学', '语文', '英语', '物理', '化学', '其他'].map(function (name) { return { name: name, count: 0 } }),
        review: { rate: 0, reviewed: 0, pending: 0, weekDelta: 0 },
        trend: [],
        topWeak: [],
        recent: [],
        mistakes: [],
        papers: 0,
        activeWeak: 0,
        masteredWeak: 0,
        latestPaperId: null,
      }
    }

    function signed(value, suffix) {
      var n = Number(value) || 0
      var mark = n > 0 ? '+' : ''
      return mark + n + (suffix || '')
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

    async function loadPdfjs() {
      try {
        var local = await import('/api/deepedu/asset?name=pdf.min.mjs')
        local.GlobalWorkerOptions.workerSrc = '/api/deepedu/asset?name=pdf.worker.min.mjs'
        return local
      } catch (error) {
        var remote = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.min.mjs')
        remote.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.worker.min.mjs'
        return remote
      }
    }

    async function pdfToPages(file) {
      if (file.size > limits.maxPdfBytes) throw new Error('PDF 超过 ' + Math.round(limits.maxPdfBytes / 1024 / 1024) + ' MB')
      var pdfjs = await loadPdfjs()
      var buffer = await file.arrayBuffer()
      var doc = await pdfjs.getDocument({ data: buffer }).promise
      if (doc.numPages > limits.maxPages) throw new Error('最多 ' + limits.maxPages + ' 页')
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
        var type = files[i].type || ''
        if (type !== '' && !/^image\/(jpeg|png|webp)$/.test(type)) throw new Error('仅支持 JPG、PNG、WebP 或 PDF')
        if (files[i].size > limits.maxImageBytes) throw new Error('单张图片超过 ' + Math.round(limits.maxImageBytes / 1024 / 1024) + ' MB')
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

    function SubjectChart(props) {
      var subjects = props.subjects || []
      var max = Math.max.apply(null, [1].concat(subjects.map(function (item) { return item.count })))
      return h('div', { className: 'de-card' },
        h('div', { className: 'de-head' }, '错题学科分布'),
        h('div', { className: 'de-bars' }, subjects.map(function (item, index) {
          return h('div', { className: 'de-bar' + (index % 2 ? ' alt' : ''), key: item.name },
            h('b', null, String(item.count)),
            h('i', { style: { height: Math.max(8, Math.round(item.count / max * 100)) + '%' } }),
            h('span', null, item.name))
        })))
    }

    function ReviewDonut(props) {
      var review = props.review || { rate: 0, reviewed: 0, pending: 0, weekDelta: 0 }
      var rate = Math.max(0, Math.min(100, review.rate || 0))
      return h('div', { className: 'de-card' },
        h('div', { className: 'de-head' }, '复习完成情况'),
        h('div', { className: 'de-donut-wrap' },
          h('div', {
            className: 'de-donut',
            style: { background: 'conic-gradient(#2dd4bf 0 ' + rate + '%, #16343c ' + rate + '% 100%)' },
          }, h('div', null, h('b', null, rate.toFixed(1) + '%'), h('small', null, '复习率'))),
          h('div', null,
            h('p', null, '已复习  ', h('b', null, String(review.reviewed || 0))),
            h('p', null, '待复习  ', h('b', null, String(review.pending || 0))),
            h('p', { className: (review.weekDelta || 0) >= 0 ? 'de-up' : 'de-down' }, '较上周  ' + signed(review.weekDelta || 0, '%')))))
    }

    function TrendChart(props) {
      var trend = props.trend || []
      var max = Math.max.apply(null, [1].concat(trend.map(function (item) { return Math.max(item.added, item.reviewed) })))
      var w = 360
      var hgt = 168
      var padX = 18
      var padB = 28
      var slot = trend.length > 0 ? (w - padX * 2) / trend.length : w
      var points = trend.map(function (item, index) {
        var x = padX + slot * index + slot / 2
        var y = hgt - padB - (item.added / max) * (hgt - padB - 16)
        return x + ',' + y
      }).join(' ')
      return h('div', { className: 'de-card' },
        h('div', { className: 'de-head' }, '错题趋势分析', h('span', { className: 'de-muted' }, '近 7 天  新增 / 已复习')),
        trend.length === 0 ? h('p', { className: 'de-muted' }, '诊断完成后会显示近 7 天错题变化。') : h('svg', { viewBox: '0 0 ' + w + ' ' + hgt, style: { width: '100%', height: 168 } },
          trend.map(function (item, index) {
            var bh = Math.max(4, (item.reviewed / max) * (hgt - padB - 16))
            var x = padX + slot * index + slot / 2 - 6
            return h('g', { key: item.date || item.label },
              h('rect', { x: x, y: hgt - padB - bh, width: 12, height: bh, rx: 4, fill: '#14b8a6', opacity: 0.75 }),
              h('text', { x: padX + slot * index + slot / 2, y: hgt - 8, fill: '#8fb8b4', fontSize: 11, textAnchor: 'middle' }, item.label))
          }),
          h('polyline', { fill: 'none', stroke: '#67e8f9', strokeWidth: 2.5, points: points }),
          trend.map(function (item, index) {
            var x = padX + slot * index + slot / 2
            var y = hgt - padB - (item.added / max) * (hgt - padB - 16)
            return h('circle', { key: 'p' + index, cx: x, cy: y, r: 3, fill: '#67e8f9' })
          })))
    }

    function WeakTop(props) {
      var items = props.items || []
      return h('div', { className: 'de-card' },
        h('div', { className: 'de-head' }, '薄弱知识点 TOP5'),
        items.length === 0 ? h('p', { className: 'de-muted' }, '完成一次诊断后，这里会按出现次数排出薄弱点。') : h('div', { className: 'de-top5' }, items.map(function (item) {
          return h('div', { className: 'de-top5-row', key: item.id },
            h('b', null, String(item.rank)),
            h('div', null, h('div', null, item.name), h('div', { className: 'de-meter' }, h('i', { style: { width: item.score + '%' } }))),
            h('span', { className: 'de-muted' }, (item.hitCount || 0) + ' 次'))
        })))
    }

    function MistakeTable(props) {
      var rows = props.rows || []
      var empty = props.empty
      return h('table', { className: 'de-table' },
        h('thead', null, h('tr', null, ['学科', '题目摘要', '错误原因', '知识点', '掌握状态', '操作'].map(function (label) {
          return h('th', { key: label }, label)
        }))),
        h('tbody', null, rows.length === 0
          ? h('tr', null, h('td', { colSpan: 6, className: 'de-muted' }, empty || '还没有错题。上传一份已作答试卷并完成诊断后，会汇总到这里。'))
          : rows.map(function (item) {
            var tone = item.mastery === '已掌握' ? 'ok' : item.mastery === '掌握中' ? 'mid' : 'bad'
            return h('tr', { key: item.id },
              h('td', null, h('span', { className: 'de-chip' }, item.subject || '其他')),
              h('td', null, h(Formula, { text: item.stem }), h(QuestionFigure, { paperId: item.paperId, question: item })),
              h('td', null, item.errorReason),
              h('td', null, item.knowledge),
              h('td', null, h('span', { className: 'de-tag ' + tone }, item.mastery)),
              h('td', null,
                h('button', { className: 'de-act', onClick: function () { props.onExplain(item) } }, 'AI讲解'),
                h('button', { className: 'de-act', onClick: function () { props.onReview(item) } }, '去复习')))
          })))
    }

    function DeepEduPanel() {
      var lang = currentLang()
      var t = TEXT[lang]
      var fileRef = useRef(null)
      var _view = useState('overview')
      var view = _view[0]
      var setView = _view[1]
      var _error = useState('')
      var error = _error[0]
      var setError = _error[1]
      var _config = useState(null)
      var config = _config[0]
      var setConfig = _config[1]
      var _dash = useState(emptyDashboard())
      var dash = _dash[0]
      var setDash = _dash[1]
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
      var _exportPick = useState(null)
      var exportPick = _exportPick[0]
      var setExportPick = _exportPick[1]
      var teacher = _teacher[0]
      var setTeacher = _teacher[1]
      var _meta = useState({ title: '', subject: '', grade: '' })
      var meta = _meta[0]
      var setMeta = _meta[1]
      var _busy = useState(false)
      var busy = _busy[0]
      var setBusy = _busy[1]
      var _settingsDraft = useState('')
      var settingsDraft = _settingsDraft[0]
      var setSettingsDraft = _settingsDraft[1]
      var _query = useState('')
      var query = _query[0]
      var setQuery = _query[1]
      var _drafts = useState([])
      var drafts = _drafts[0]
      var setDrafts = _drafts[1]
      var draftsRef = useRef([])
      var appendQueue = useRef(Promise.resolve())
      var _sourceType = useState('images')
      var sourceType = _sourceType[0]
      var setSourceType = _sourceType[1]
      var _dragFrom = useState(-1)
      var dragFrom = _dragFrom[0]
      var setDragFrom = _dragFrom[1]
      var _coverage = useState(null)
      var coverage = _coverage[0]
      var setCoverage = _coverage[1]
      var _pointFilter = useState('active')
      var pointFilter = _pointFilter[0]
      var setPointFilter = _pointFilter[1]
      var _revealed = useState({})
      var revealed = _revealed[0]
      var setRevealed = _revealed[1]
      var _answers = useState({})
      var answers = _answers[0]
      var setAnswers = _answers[1]

      function writeDrafts(next) {
        draftsRef.current = next
        setDrafts(next)
      }

      function maxPages() {
        return (config && config.limits && config.limits.maxPages) || 20
      }

      function moveDraft(from, to) {
        if (from === to || from < 0 || to < 0 || from >= draftsRef.current.length || to >= draftsRef.current.length) return
        var next = draftsRef.current.slice()
        var item = next.splice(from, 1)[0]
        next.splice(to, 0, item)
        writeDrafts(next)
      }

      var refreshDash = useCallback(function () {
        return api('/api/deepedu/dashboard').then(function (body) {
          setDash({ ...emptyDashboard(), ...body, kpis: { ...emptyDashboard().kpis, ...(body.kpis || {}) } })
        }).catch(function () {})
      }, [])

      useEffect(function () {
        api('/api/deepedu/config').then(function (body) {
          setConfig(body)
          if (body && body.limits) limits = { ...limits, ...body.limits }
          if (body && body.followDefault) setSettingsDraft('')
          else if (body && body.model) setSettingsDraft(body.model.provider + '/' + body.model.model)
        }).catch(function (err) { setError(err.message) })
        refreshDash()
      }, [refreshDash])

      useEffect(function () {
        function onPaste(event) {
          if (!event.clipboardData) return
          var files = []
          var items = event.clipboardData.items || []
          for (var i = 0; i < items.length; i += 1) {
            if (items[i].kind === 'file' && (!items[i].type || items[i].type.indexOf('image/') === 0 || items[i].type === 'application/pdf')) {
              var file = items[i].getAsFile()
              if (file) files.push(file)
            }
          }
          if (files.length === 0 && event.clipboardData.files) {
            files = Array.prototype.slice.call(event.clipboardData.files).filter(function (file) {
              return !file.type || file.type.indexOf('image/') === 0 || file.type === 'application/pdf'
            })
          }
          if (files.length === 0) return
          event.preventDefault()
          enqueueFiles(files)
        }
        document.addEventListener('paste', onPaste)
        return function () { document.removeEventListener('paste', onPaste) }
      }, [config])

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

      async function showCoverage(mockId) {
        var body = await api('/api/deepedu/mock/coverage?id=' + encodeURIComponent(mockId))
        var ledger = await api('/api/deepedu/weakpoints')
        var names = {}
        ;(ledger.points || []).forEach(function (point) { names[point.id] = point.name })
        var info = body.coverage || {}
        setCoverage({
          mockId: mockId,
          coverage: info.coverage || 0,
          incomplete: info.incomplete === true,
          uncovered: (info.uncoveredPointIds || []).map(function (id) { return names[id] || id }),
        })
        setView('coverage')
      }

      async function openPaper(id, prefer) {
        var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(id))
        setPaper(bundle.meta)
        setParse(bundle.parse)
        setDiagnosis(bundle.diagnosis)
        setPage(1)
        setCoverage(null)
        if (bundle.meta.latestMockId && bundle.meta.coverage != null && bundle.meta.coverage < 1 && prefer !== 'diagnosis') {
          await showCoverage(bundle.meta.latestMockId)
          return
        }
        if ((prefer === 'mock' || (bundle.meta.latestMockId && bundle.meta.coverage === 1)) && bundle.meta.latestMockId && bundle.meta.coverage === 1) {
          var mockBody = await api('/api/deepedu/mock?id=' + encodeURIComponent(bundle.meta.latestMockId))
          setMock(mockBody.paper)
          setView('mock')
        } else if (bundle.diagnosis) setView('diagnosis')
        else if (bundle.parse) setView('confirm')
        else setView('retry')
      }

      async function retryParse(paperId) {
        var id = paperId || (paper && paper.id)
        if (!id) return
        setBusy(true)
        setError('')
        setView('parsing')
        try {
          var started = await post('/api/deepedu/parse', { paperId: id })
          await runJob(started.jobId)
          var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(id))
          setPaper(bundle.meta)
          setParse(bundle.parse)
          setDiagnosis(bundle.diagnosis)
          setView('confirm')
          refreshDash()
        } catch (err) {
          setError(err.message)
          setView('retry')
        } finally {
          setBusy(false)
        }
      }

      function enqueueFiles(fileList) {
        var files = Array.prototype.slice.call(fileList || [])
        if (files.length === 0) return
        appendQueue.current = appendQueue.current.then(function () { return appendFiles(files) }, function () { return appendFiles(files) })
      }

      async function appendFiles(fileList) {
        setError('')
        setBusy(true)
        setView('upload')
        try {
          var packed = await filesToPages(fileList)
          var incoming = packed.pages.map(function (page) {
            return {
              id: 'pg_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
              mediaType: page.mediaType,
              data: page.data,
            }
          })
          var previous = draftsRef.current.length
          var next = draftsRef.current.concat(incoming)
          if (next.length > maxPages()) throw new Error('最多 ' + maxPages() + ' 页')
          writeDrafts(next)
          if (previous === 0 && packed.sourceType === 'pdf') setSourceType('pdf')
          else setSourceType('images')
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }

      async function submitDrafts() {
        if (draftsRef.current.length === 0) {
          setError('请先粘贴或选择试卷图片')
          return
        }
        setError('')
        setBusy(true)
        var uploaded = null
        try {
          uploaded = await post('/api/deepedu/papers', {
            pages: draftsRef.current.map(function (page) { return { mediaType: page.mediaType, data: page.data } }),
            sourceType: sourceType,
            title: meta.title,
            subject: meta.subject,
            grade: meta.grade,
          })
          writeDrafts([])
          setPaper(uploaded.paper)
          setView('parsing')
          var started = await post('/api/deepedu/parse', { paperId: uploaded.paper.id })
          await runJob(started.jobId)
          var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(uploaded.paper.id))
          setPaper(bundle.meta)
          setParse(bundle.parse)
          setView('confirm')
          refreshDash()
        } catch (err) {
          setError(err.message)
          if (uploaded && uploaded.paper) {
            setPaper(uploaded.paper)
            setView('retry')
          }
        } finally {
          setBusy(false)
        }
      }

      async function submitReview(acceptHigh, markAllBlank) {
        setBusy(true)
        setError('')
        try {
          var reviewed = await post('/api/deepedu/review', {
            paperId: paper.id,
            title: paper.title,
            subject: paper.subject,
            grade: paper.grade,
            acceptHighConfidence: acceptHigh === true,
            markAllBlank: markAllBlank === true,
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
          refreshDash()
        } catch (err) {
          setError(err.message)
          try {
            var failedBundle = paper ? await api('/api/deepedu/paper?id=' + encodeURIComponent(paper.id)) : null
            if (failedBundle && failedBundle.diagnosis) {
              setPaper(failedBundle.meta)
              setDiagnosis(failedBundle.diagnosis)
              setView('diagnosis')
            } else if (failedBundle && failedBundle.parse) {
              setPaper(failedBundle.meta)
              setParse(failedBundle.parse)
              setView('confirm')
            } else setView('confirm')
          } catch (ignored) {
            setView(parse ? 'confirm' : 'retry')
          }
        } finally {
          setBusy(false)
        }
      }

      async function retryDiagnose() {
        if (!paper) return
        setBusy(true)
        setError('')
        setView('parsing')
        try {
          var started = await post('/api/deepedu/diagnose', { paperId: paper.id })
          await runJob(started.jobId)
          var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(paper.id))
          setPaper(bundle.meta)
          setParse(bundle.parse)
          setDiagnosis(bundle.diagnosis)
          setView('diagnosis')
          refreshPoints()
          refreshDash()
        } catch (err) {
          setError(err.message)
          setView(parse ? 'confirm' : 'retry')
        } finally {
          setBusy(false)
        }
      }

      async function makeMock(paperId) {
        var id = paperId || (paper && paper.id)
        if (!id) {
          setView('train')
          return
        }
        setBusy(true)
        setError('')
        try {
          var started = await post('/api/deepedu/mock', { paperId: id })
          setView('parsing')
          var done = await runJob(started.jobId)
          var mockId = done.result && done.result.paper && done.result.paper.id
          var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(id))
          setPaper(bundle.meta)
          setDiagnosis(bundle.diagnosis)
          mockId = mockId || bundle.meta.latestMockId
          var mockBody = await api('/api/deepedu/mock?id=' + encodeURIComponent(mockId))
          setMock(mockBody.paper)
          setTeacher(false)
          setView('mock')
          refreshDash()
        } catch (err) {
          setError(err.message)
          try {
            var failed = await api('/api/deepedu/paper?id=' + encodeURIComponent(id))
            setPaper(failed.meta)
            setDiagnosis(failed.diagnosis)
            if (failed.meta.latestMockId && failed.meta.coverage != null && failed.meta.coverage < 1) {
              await showCoverage(failed.meta.latestMockId)
              return
            }
          } catch (ignored) {}
          setView(diagnosis || id ? 'diagnosis' : 'train')
        } finally {
          setBusy(false)
        }
      }

      async function repairCoverage() {
        if (!coverage || !coverage.mockId) return
        setBusy(true)
        setError('')
        try {
          var started = await post('/api/deepedu/mock/repair', { mockId: coverage.mockId })
          setView('parsing')
          var done = await runJob(started.jobId)
          var mockId = (done.result && done.result.paper && done.result.paper.id) || coverage.mockId
          var bundle = await api('/api/deepedu/paper?id=' + encodeURIComponent(paper.id))
          setPaper(bundle.meta)
          if (bundle.meta.coverage === 1) {
            var mockBody = await api('/api/deepedu/mock?id=' + encodeURIComponent(bundle.meta.latestMockId || mockId))
            setMock(mockBody.paper)
            setView('mock')
          } else if (bundle.meta.latestMockId) {
            await showCoverage(bundle.meta.latestMockId)
          }
          refreshDash()
        } catch (err) {
          setError(err.message)
          if (paper && paper.latestMockId) await showCoverage(paper.latestMockId).catch(function () { setView('diagnosis') })
        } finally {
          setBusy(false)
        }
      }

      async function exportKind(kind) {
        var queryPath = '/api/deepedu/export?kind=' + encodeURIComponent(kind)
        if (paper) queryPath += '&paper=' + encodeURIComponent(paper.id)
        if (mock) queryPath += '&mock=' + encodeURIComponent(mock.id)
        var body = await api(queryPath)
        var blob = new Blob([body.markdown], { type: 'text/markdown;charset=utf-8' })
        var url = URL.createObjectURL(blob)
        var link = document.createElement('a')
        link.href = url
        link.download = kind + '.md'
        link.click()
        URL.revokeObjectURL(url)
      }

      async function exportPaper(kind, format) {
        try {
          setError('')
          if (format === 'markdown') {
            await exportKind(kind)
            setExportPick(null)
            return
          }
          var withAnswer = kind === 'mock-answer'
          var path = (withAnswer ? '/api/deepedu/mock/teacher?id=' : '/api/deepedu/mock?id=') + encodeURIComponent(mock.id)
          var body = await api(path)
          var paperDoc = body.paper
          if (format === 'word') downloadBytes(buildPaperDocx(paperDoc, withAnswer), paperFileName(paperDoc, withAnswer, 'docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
          else downloadBytes(buildPaperPdf(paperDoc, withAnswer), paperFileName(paperDoc, withAnswer, 'pdf'), 'application/pdf')
          setExportPick(null)
        } catch (err) {
          setError(err.message)
        }
      }

      function updateQuestion(id, patch) {
        setParse({
          ...parse,
          questions: parse.questions.map(function (question) {
            return question.id === id ? { ...question, ...patch, reviewed: true } : question
          }),
        })
      }

      function openUpload() { setView('upload') }
      function openExplain(item) {
        if (item && item.paperId) openPaper(item.paperId)
        else if (dash.latestPaperId) openPaper(dash.latestPaperId)
        else openUpload()
      }
      async function openReview(item) {
        var id = (item && item.paperId) || dash.latestPaperId
        if (!id) { setView('review'); refreshPoints(); return }
        await openPaper(id)
      }

      function navTo(id) {
        setError('')
        if (id === 'review' || id === 'graph') refreshPoints()
        if (id === 'reports' || id === 'train') refreshHistory()
        if (id === 'overview' || id === 'mistakes' || id === 'analysis' || id === 'graph') refreshDash()
        setView(id)
      }

      var filtered = (dash.mistakes || []).filter(function (item) {
        if (!query) return true
        var blob = [item.subject, item.stem, item.errorReason, item.knowledge, item.mastery].join(' ')
        return blob.indexOf(query) >= 0
      })

      var body
      if (view === 'upload') {
        body = h('div', null,
          h('div', { className: 'de-head' }, '拍照录入'),
          h('p', { className: 'de-muted' }, t.subtitle),
          config && config.vision === false ? h('p', { className: 'de-error' }, '当前模型不支持图片，解析试卷前请先更换视觉模型。') : null,
          h('div', { className: 'de-row' },
            h('input', { className: 'de-input', placeholder: '考试名称', value: meta.title, onChange: function (e) { setMeta({ ...meta, title: e.target.value }) } }),
            h('input', { className: 'de-input', placeholder: '学科', value: meta.subject, onChange: function (e) { setMeta({ ...meta, subject: e.target.value }) } }),
            h('input', { className: 'de-input', placeholder: '年级', value: meta.grade, onChange: function (e) { setMeta({ ...meta, grade: e.target.value }) } })),
          h('div', {
            className: 'de-drop',
            tabIndex: 0,
            onClick: function () { fileRef.current && fileRef.current.click() },
            onDragOver: function (e) { e.preventDefault() },
            onDrop: function (e) { e.preventDefault(); enqueueFiles(e.dataTransfer.files) },
          }, h('p', null, t.drop), h('p', { className: 'de-muted' }, t.hint)),
          h('input', {
            ref: fileRef,
            type: 'file',
            accept: 'image/jpeg,image/png,image/webp,application/pdf',
            multiple: true,
            style: { display: 'none' },
            onChange: function (e) { enqueueFiles(e.target.files); e.target.value = '' },
          }),
          drafts.length === 0 ? null : h('div', { className: 'de-thumbs' }, drafts.map(function (item, index) {
            return h('div', {
              className: 'de-thumb' + (dragFrom === index ? ' dragging' : ''),
              key: item.id,
              draggable: true,
              onDragStart: function () { setDragFrom(index) },
              onDragOver: function (e) { e.preventDefault() },
              onDrop: function (e) {
                e.preventDefault()
                e.stopPropagation()
                moveDraft(dragFrom, index)
                setDragFrom(-1)
              },
            },
              h('img', { alt: '第 ' + (index + 1) + ' 页', src: 'data:' + item.mediaType + ';base64,' + item.data }),
              h('div', { className: 'cap' }, h('span', null, '第 ' + (index + 1) + ' 页'), h('button', {
                className: 'de-act',
                onClick: function () { writeDrafts(draftsRef.current.filter(function (page) { return page.id !== item.id })) },
              }, '删除')),
              h('div', { className: 'ops' },
                h('button', { disabled: index === 0, onClick: function () { moveDraft(index, index - 1) } }, '前移'),
                h('button', { disabled: index === drafts.length - 1, onClick: function () { moveDraft(index, index + 1) } }, '后移')))
          })),
          h('div', { className: 'de-row', style: { marginTop: 12 } },
            h('button', { className: 'de-btn', disabled: busy || drafts.length === 0, onClick: submitDrafts }, '开始解析'),
            drafts.length ? h('button', { className: 'de-btn secondary', disabled: busy, onClick: function () { writeDrafts([]) } }, '清空页图') : null,
            h('span', { className: 'de-muted' }, drafts.length ? ('已收录 ' + drafts.length + ' 页，可拖动或点前移/后移调整顺序') : '粘贴或选择后会按顺序排在这里')))
      } else if (view === 'mistakes') {
        body = h('div', { className: 'de-card' },
          h('div', { className: 'de-head' }, '错题管理', h('input', { className: 'de-input', placeholder: '搜索题目、学科或知识点', value: query, onChange: function (e) { setQuery(e.target.value) } })),
          h(MistakeTable, { rows: filtered, onExplain: openExplain, onReview: openReview }))
      } else if (view === 'analysis') {
        body = h('div', null,
          h('div', { className: 'de-charts' }, h(SubjectChart, { subjects: dash.subjects }), h(ReviewDonut, { review: dash.review })),
          h('div', { className: 'de-charts' }, h(TrendChart, { trend: dash.trend }), h(WeakTop, { items: dash.topWeak })))
      } else if (view === 'review') {
        var visiblePoints = points.filter(function (point) { return pointFilter === 'all' || point.status === pointFilter })
        body = h('div', null,
          h('div', { className: 'de-row' },
            h('button', { className: 'de-btn', onClick: function () { exportKind('weakpoints') } }, '导出薄弱点本'),
            h('button', { className: 'de-btn secondary', onClick: function () { setPointFilter('active') } }, '只看待复习'),
            h('button', { className: 'de-btn secondary', onClick: function () { setPointFilter('mastered') } }, '只看已掌握'),
            h('button', { className: 'de-btn secondary', onClick: function () { setPointFilter('all') } }, '全部'),
            dash.latestPaperId ? h('button', { className: 'de-btn secondary', onClick: function () { var id = dash.latestPaperId; openPaper(id).then(function () { return makeMock(id) }) } }, '按计划出模拟卷') : null),
          h('p', { className: 'de-muted' }, '活跃 ' + points.filter(function (point) { return point.status === 'active' }).length + ' 个 · 已掌握 ' + points.filter(function (point) { return point.status === 'mastered' }).length + ' 个'),
          visiblePoints.length === 0 ? h('p', { className: 'de-muted' }, t.empty) : visiblePoints.map(function (point) {
            var sources = (point.sources || []).map(function (source) { return source.paperId + ' 第' + (source.questionIds || []).join('、') + '题' }).join('；')
            return h('div', { className: 'de-card', key: point.id },
              h('div', null, point.subject + ' / ' + point.name),
              h('div', { className: 'de-muted' }, (point.status === 'mastered' ? '已掌握' : '待复习') + ' · 出现 ' + point.hitCount + ' 次 · 最近错因 ' + ((ERROR_LABEL[lang] || ERROR_LABEL.zh)[point.lastErrorType] || '其他')),
              h('div', { className: 'de-muted' }, '来源：' + (sources || '未记录')),
              h('div', { className: 'de-muted' }, '最近覆盖模拟卷：' + (point.lastCoveredMockId || '还没有')),
              h('div', { className: 'de-row' },
                point.status === 'active'
                  ? h('button', { className: 'de-btn', onClick: async function () { await post('/api/deepedu/weakpoints/update', { id: point.id, action: 'master' }); refreshPoints(); refreshDash() } }, '标为已掌握')
                  : h('button', { className: 'de-btn secondary', onClick: async function () { await post('/api/deepedu/weakpoints/update', { id: point.id, action: 'activate' }); refreshPoints(); refreshDash() } }, '重新激活'),
                h('button', { className: 'de-btn secondary', onClick: async function () {
                  if (!confirm('从薄弱点本删除这条？')) return
                  await post('/api/deepedu/weakpoints/update', { id: point.id, action: 'delete' })
                  refreshPoints()
                  refreshDash()
                } }, '删除')))
          }))
      } else if (view === 'train') {
        body = h('div', null,
          h('p', { className: 'de-muted' }, '选择一份已诊断试卷，生成覆盖全部活跃薄弱点的模拟卷。做对的题会加深。'),
          history.length === 0 ? h('p', { className: 'de-muted' }, t.empty) : history.map(function (item) {
            return h('div', { className: 'de-card', key: item.id },
              h('div', null, (item.title || item.id) + ' · ' + (item.subject || '')),
              h('div', { className: 'de-muted' }, ((STATUS_LABEL[lang] || STATUS_LABEL.zh)[item.status] || item.status || '') + ' · 正确率 ' + (item.accuracy == null ? '-' : Math.round(item.accuracy * 100) + '%')),
              h('button', { className: 'de-btn', disabled: item.status !== 'diagnosed' && item.status !== 'ready' && !item.hasMock, onClick: function () { openPaper(item.id, item.hasMock && item.coverage === 1 ? 'mock' : undefined) } }, item.hasMock && item.coverage === 1 ? '查看模拟卷' : '打开并训练'))
          }))
      } else if (view === 'reports') {
        body = h('div', null,
          history.length === 0 ? h('p', { className: 'de-muted' }, t.empty) : history.map(function (item) {
            return h('div', { className: 'de-card', key: item.id },
              h('div', null, (item.title || item.id) + ' · ' + (item.subject || '')),
              h('div', { className: 'de-muted' }, ((STATUS_LABEL[lang] || STATUS_LABEL.zh)[item.status] || item.status || '') + ' · 覆盖率 ' + (item.coverage == null ? '-' : Math.round(item.coverage * 100) + '%')),
              h('div', { className: 'de-row' },
                h('button', { className: 'de-btn', onClick: function () { openPaper(item.id) } }, item.status === 'needs_review' ? '继续确认' : '打开'),
                item.status === 'failed' || item.status === 'uploaded' || item.status === 'needs_review' ? h('button', { className: 'de-btn secondary', onClick: function () { retryParse(item.id) } }, t.retry) : null,
                h('button', { className: 'de-btn secondary', onClick: async function () {
                  if (!confirm('删除这份记录？')) return
                  await post('/api/deepedu/delete', { id: item.id })
                  refreshHistory()
                  refreshDash()
                } }, '删除')))
          }))
      } else if (view === 'graph') {
        var groups = {}
        ;(points.length ? points : (dash.topWeak || [])).forEach(function (point) {
          var key = point.subject || '其他'
          groups[key] = groups[key] || []
          groups[key].push(point)
        })
        var keys = Object.keys(groups)
        body = h('div', null,
          h('p', { className: 'de-muted' }, '按学科聚合仍在跟踪的知识点。完成诊断后节点会更新。'),
          keys.length === 0 ? h('p', { className: 'de-muted' }, t.empty) : keys.map(function (key) {
            return h('div', { className: 'de-card', key: key },
              h('div', { className: 'de-head' }, key),
              h('div', { className: 'de-graph' }, groups[key].map(function (point) {
                return h('div', { className: 'de-node', key: point.id || point.name },
                  (point.name || '') + (point.status ? ' · ' + (point.status === 'mastered' ? '已掌握' : '待巩固') : ''))
              })))
          }))
      } else if (view === 'settings') {
        var models = (config && config.models) || []
        body = h('div', { className: 'de-card' },
          h('div', { className: 'de-head' }, '个人设置'),
          h('p', null, '当前模型：' + ((config && config.model && config.model.label) || '跟随 Agent')),
          h('label', { className: 'de-field' }, '解析和出卷使用的模型',
            h('select', {
              className: 'de-input',
              value: settingsDraft,
              onChange: function (e) { setSettingsDraft(e.target.value) },
            }, [h('option', { key: '', value: '' }, '跟随 Agent 默认模型')].concat(models.map(function (item) {
              return h('option', { key: item.provider + '/' + item.model, value: item.provider + '/' + item.model },
                (item.providerName || item.provider) + ' / ' + (item.label || item.model) + (item.vision === false ? '（不支持看图）' : ''))
            })))),
          h('div', { className: 'de-row', style: { marginTop: 10 } },
            h('button', {
              className: 'de-btn',
              disabled: busy,
              onClick: async function () {
                setBusy(true)
                setError('')
                try {
                  var payload = settingsDraft === ''
                    ? { followDefault: true }
                    : { provider: settingsDraft.split('/')[0], model: settingsDraft.slice(settingsDraft.indexOf('/') + 1) }
                  var next = await post('/api/deepedu/settings', payload)
                  setConfig(next)
                  if (next.followDefault) setSettingsDraft('')
                  else if (next.model) setSettingsDraft(next.model.provider + '/' + next.model.model)
                } catch (err) {
                  setError(err.message)
                } finally {
                  setBusy(false)
                }
              },
            }, '保存模型')),
          h('p', null, '图片解析：' + (config && config.vision === false ? '当前模型不支持看图' : '可用')),
          config && config.warning ? h('p', { className: 'de-error' }, config.warning) : null,
          h('p', { className: 'de-muted' }, '试卷图片需要支持看图的模型。记录保存在本机 profile 的 deepedu-workshop。诊断会写入薄弱点本，后续模拟卷覆盖率必须 100%。'))
      } else if (view === 'parsing') {
        body = h('div', { className: 'de-card' },
          h('p', null, job ? job.stage : '处理中'),
          h('p', { className: 'de-muted' }, job ? ((job.done || 0) + ' / ' + (job.total || 1)) : ''),
          job && job.id ? h('button', { className: 'de-btn secondary', onClick: function () { post('/api/deepedu/job/cancel', { jobId: job.id }) } }, t.cancel) : null,
          error && parse ? h('button', { className: 'de-btn secondary', disabled: busy, onClick: function () { setView('confirm') } }, '返回确认表') : null)
      } else if (view === 'retry') {
        body = h('div', { className: 'de-card' },
          h('p', null, '这份试卷还没有可用的解析结果。已上传的页图还在，可以直接重新解析。'),
          h('button', { className: 'de-btn', disabled: busy || !paper, onClick: function () { retryParse() } }, t.retry))
      } else if (view === 'coverage' && coverage) {
        body = h('div', { className: 'de-card' },
          h('p', null, coverage.incomplete ? '模拟卷还有题目没有生成完成，还不能预览或导出学生卷。' : ('覆盖率 ' + Math.round((coverage.coverage || 0) * 100) + '%，还不能预览或导出学生卷。')),
          h('p', null, coverage.incomplete ? '未完成题目会在继续生成时补齐，已经生成的题目会保留。' : ('未覆盖：' + ((coverage.uncovered || []).join('、') || '未知'))),
          h('div', { className: 'de-row' },
            h('button', { className: 'de-btn', disabled: busy, onClick: repairCoverage }, coverage.incomplete ? t.continueMock : t.repair),
            h('button', { className: 'de-btn secondary', onClick: function () { setView('diagnosis') } }, '返回诊断')))
      } else if (view === 'confirm' && parse) {
        body = h('div', { className: 'de-split' },
          h('div', null,
            paper ? h('img', { className: 'de-page', alt: 'page', src: '/api/deepedu/page?paper=' + encodeURIComponent(paper.id) + '&n=' + page }) : null,
            h('div', { className: 'de-row' },
              h('button', { className: 'de-btn secondary', disabled: page <= 1, onClick: function () { setPage(page - 1) } }, '上一页'),
              h('span', null, '第 ' + page + ' / ' + paper.pageCount + ' 页'),
              h('button', { className: 'de-btn secondary', disabled: page >= paper.pageCount, onClick: function () { setPage(page + 1) } }, '下一页')),
            parse.listening ? h('p', { className: 'de-muted' }, t.listening) : null),
          h('div', null,
            h('div', { className: 'de-row' },
              h('input', { className: 'de-input', placeholder: '考试名称', value: paper.title || '', onChange: function (e) { setPaper({ ...paper, title: e.target.value }) } }),
              h('input', { className: 'de-input', placeholder: '学科', value: paper.subject || '', onChange: function (e) { setPaper({ ...paper, subject: e.target.value }) } }),
              h('input', { className: 'de-input', placeholder: '年级', value: paper.grade || '', onChange: function (e) { setPaper({ ...paper, grade: e.target.value }) } })),
            parse.blankPaper ? h('p', { className: 'de-muted' }, '这是一份没有作答的空白卷。请逐题勾选对错后再诊断，也可以全部标为未作答。') : null,
            parse.questions.map(function (question) {
              var low = question.confidence < ((config && config.reviewConfidence) || 0.85) || question.result === 'unknown' || question.reviewed !== true && question.confidence < ((config && config.reviewConfidence) || 0.85)
              return h('div', { className: 'de-card' + (low ? ' de-low' : ''), key: question.id },
                h('div', { className: 'de-qhead', onClick: function () { setPage(question.page || 1) } },
                  h('span', null, '第 ' + question.number + ' 题 · ' + question.section + ' · 第 ' + question.page + (question.pageEnd && question.pageEnd !== question.page ? '-' + question.pageEnd : '') + ' 页'),
                  h('span', { className: 'de-muted' }, '置信度 ' + Math.round((question.confidence || 0) * 100) + '%')),
                h('textarea', { className: 'de-input', value: question.stem || '', onChange: function (e) { updateQuestion(question.id, { stem: e.target.value }) } }),
                h(Formula, { text: question.stem }),
                h(QuestionFigure, { paperId: paper && paper.id, question: question }),
                question.groupMaterial ? h(Formula, { className: 'de-muted', text: question.groupMaterial }) : null,
                question.optionsIncomplete ? h('p', { className: 'de-error' }, '选项依赖原图，请对照左侧页面核对，并补全选项文字。') : null,
                (question.options || []).length ? h(Formula, { text: question.options.join('\n') }) : null,
                h('div', { className: 'de-fields' },
                  h('label', null, '学生作答', h('textarea', { className: 'de-input', value: question.studentAnswer || '', onChange: function (e) { updateQuestion(question.id, { studentAnswer: e.target.value }) } })),
                  h('label', null, '参考答案', h('textarea', { className: 'de-input', value: question.referenceAnswer || '', onChange: function (e) { updateQuestion(question.id, { referenceAnswer: e.target.value }) } })),
                  h('label', null, '考点', h('input', { className: 'de-input', value: (question.knowledgePoints || []).join('、'), onChange: function (e) { updateQuestion(question.id, { knowledgePoints: e.target.value.split(/[、,，]/).map(function (item) { return item.trim() }).filter(Boolean) }) } })),
                  h('label', null, '选项', h('textarea', { className: 'de-input', value: (question.options || []).join('\n'), onChange: function (e) { updateQuestion(question.id, { options: e.target.value.split('\n').map(function (item) { return item.trim() }).filter(Boolean) }) } })),
                  h('label', null, '满分', h('input', { className: 'de-input', type: 'number', value: question.maxScore || 0, onChange: function (e) { updateQuestion(question.id, { maxScore: Number(e.target.value) }) } })),
                  h('label', null, '得分', h('input', { className: 'de-input', type: 'number', value: question.earnedScore == null ? '' : question.earnedScore, onChange: function (e) { updateQuestion(question.id, { earnedScore: e.target.value === '' ? null : Number(e.target.value) }) } }))),
                h('div', { className: 'de-row', style: { marginTop: 8 } },
                  h('select', {
                    className: 'de-input',
                    value: question.result,
                    onChange: function (e) { updateQuestion(question.id, { result: e.target.value }) },
                  }, ['correct', 'wrong', 'partial', 'blank', 'unknown'].map(function (value) {
                    return h('option', { key: value, value: value }, (RESULT_LABEL[lang] || RESULT_LABEL.zh)[value])
                  })),
                  question.reviewed ? h('span', { className: 'de-tag ok' }, '已确认') : h('button', { className: 'de-btn secondary', onClick: function () { updateQuestion(question.id, { reviewed: true }) } }, '确认此题')))
            }),
            h('div', { className: 'de-row' },
              h('button', { className: 'de-btn secondary', disabled: busy, onClick: function () { submitReview(true) } }, t.acceptHigh),
              parse.blankPaper ? h('button', { className: 'de-btn secondary', disabled: busy, onClick: function () {
                if (!confirm('确认这是空白卷，并把全部题目标为未作答？')) return
                submitReview(false, true)
              } }, t.blankAll) : null,
              h('button', { className: 'de-btn secondary', disabled: busy, onClick: function () { retryParse() } }, t.retry),
              paper && paper.status === 'needs_review' ? h('button', { className: 'de-btn secondary', disabled: busy, onClick: retryDiagnose }, t.rediagnose) : null,
              h('button', { className: 'de-btn', disabled: busy, onClick: function () { submitReview(false) } }, t.confirm))))
      } else if (view === 'diagnosis' && diagnosis) {
        var counts = diagnosis.counts || {}
        body = h('div', null,
          h('div', { className: 'de-card' },
            h('p', null, diagnosis.summary),
            h('p', { className: 'de-muted' }, '正确率 ' + Math.round((diagnosis.accuracy || 0) * 100) + '%' + (diagnosis.score ? ' · 得分 ' + diagnosis.score.earned + ' / ' + diagnosis.score.full : '')),
            h('p', { className: 'de-muted' }, '对 ' + (counts.correct || 0) + ' · 错 ' + (counts.wrong || 0) + ' · 部分对 ' + (counts.partial || 0) + ' · 未作答 ' + (counts.blank || 0)),
            parse && parse.listening ? h('p', { className: 'de-muted' }, t.listening) : null,
            h('p', { className: 'de-muted' }, '本次模拟卷需要覆盖 ' + ((diagnosis.weakPoints || []).length) + ' 个本卷薄弱点，以及薄弱点本里仍活跃的历史点。'),
            h('button', { className: 'de-btn secondary', onClick: function () { navTo('review') } }, '查看薄弱点本')),
          h('div', { className: 'de-card' },
            h('div', { className: 'de-head' }, '逐题'),
            (diagnosis.questions || []).map(function (question) {
              var source = ((parse && parse.questions) || []).find(function (item) { return item.id === question.id }) || question
              return h('div', { key: question.id, style: { marginBottom: 10 } },
                h('div', null, '第 ' + question.number + ' 题 · ' + ((RESULT_LABEL[lang] || RESULT_LABEL.zh)[question.result] || question.result) + ' · ' + ((ERROR_LABEL[lang] || ERROR_LABEL.zh)[question.errorType] || '其他')),
                h(Formula, { className: 'de-muted', text: question.stem }),
                h(QuestionFigure, { paperId: paper && paper.id, question: source }),
                h(Formula, { className: 'de-muted', text: '作答：' + (question.studentAnswer || '（空）') + ' · 参考：' + (question.referenceAnswer || '（无）') }))
            })),
          (diagnosis.strongPoints || []).length ? h('div', { className: 'de-card' },
            h('div', { className: 'de-head' }, '已掌握'),
            h('p', { className: 'de-muted' }, '模拟卷会在这些点上加深。'),
            (diagnosis.strongPoints || []).map(function (point) { return h('div', { key: point.name }, point.name) })) : null,
          (diagnosis.weakPoints || []).map(function (point) {
            return h('div', { className: 'de-card', key: point.id },
              h('h3', null, point.priority + '. ' + point.name + ' · ' + (point.level === 'unstable' ? '不稳' : '未掌握')),
              h('p', null, point.evidence),
              point.examplesReady ? (point.examples || []).map(function (example, index) {
                var checkKey = point.id + '-' + index
                return h('div', { key: index },
                  h('strong', null, example.title),
                  h(Formula, { text: example.problem }),
                  h(Formula, { className: 'de-muted', text: example.thinking }),
                  h(Formula, { text: example.solution }),
                  (example.pitfalls || []).map(function (pitfall, pitIndex) { return h('p', { className: 'de-muted', key: pitIndex }, '易错：' + pitfall) }),
                  example.quickCheck && example.quickCheck.problem ? h('div', null,
                    h('p', null, '马上练'),
                    h(Formula, { text: example.quickCheck.problem }),
                    h('textarea', {
                      className: 'de-input',
                      placeholder: t.quickAnswer,
                      value: answers[checkKey] || '',
                      onChange: function (e) { setAnswers({ ...answers, [checkKey]: e.target.value }) },
                    }),
                    h('button', { className: 'de-btn secondary', onClick: function () { setRevealed({ ...revealed, [checkKey]: true }) } }, '查看答案'),
                    revealed[checkKey] ? h(Formula, { text: '答案：' + (example.quickCheck.answer || '') }) : null) : null)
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
            h('button', { className: 'de-btn', disabled: busy, onClick: function () { makeMock(paper && paper.id) } }, t.mock),
            h('button', { className: 'de-btn secondary', disabled: busy, onClick: retryDiagnose }, t.rediagnose),
            h('button', { className: 'de-btn secondary', onClick: function () { exportKind('diagnosis') } }, t.exportDiag),
            h('button', { className: 'de-btn secondary', onClick: function () { setView('overview'); refreshDash() } }, t.back)))
      } else if (view === 'mock' && mock) {
        var shown = mock
        body = h('div', null,
          h('div', { className: 'de-card' },
            h('h2', null, shown.title),
            h('p', { className: 'de-muted' }, '覆盖率 ' + Math.round((shown.coverage || 0) * 100) + '% · 主体满分 ' + shown.fullScore + ' · 建议 ' + (shown.durationMin || '') + ' 分钟'),
            shown.listeningNotice ? h('p', { className: 'de-muted' }, t.listening) : null,
            h('p', { className: 'de-muted' }, '做对的题已加深。'),
            h('p', { className: 'de-muted' }, t.nextLoop),
            h('div', { className: 'de-row' },
              h('button', { className: 'de-btn secondary', onClick: async function () {
                setTeacher(false)
                var next = await api('/api/deepedu/mock?id=' + encodeURIComponent(mock.id))
                setMock(next.paper)
              } }, t.student),
              h('button', { className: 'de-btn secondary', onClick: async function () {
                setTeacher(true)
                var next = await api('/api/deepedu/mock/teacher?id=' + encodeURIComponent(mock.id))
                setMock(next.paper)
              } }, t.teacher))),
          (shown.items || []).map(function (item) {
            var group = (shown.groups || []).find(function (entry) { return entry.id === item.groupId })
            return h('div', { className: 'de-card', key: item.id },
              group ? h(Formula, { className: 'de-muted', text: group.material }) : null,
              h('strong', null, item.section + ' · ' + item.id),
              h(Formula, { text: item.stem }),
              (item.options || []).map(function (option) { return h(Formula, { key: option, text: option }) }),
              teacher ? h(Formula, { text: '答案：' + (item.answer || '') + '  解析：' + (item.explanation || '') }) : null)
          }),
          exportPick ? h('div', { className: 'de-card' },
            h('p', null, exportPick === 'mock-answer' ? t.exportTeacher : t.exportStudent),
            h('p', { className: 'de-muted' }, t.exportType),
            h('div', { className: 'de-row' },
              h('button', { className: 'de-btn', onClick: function () { exportPaper(exportPick, 'pdf') } }, 'PDF'),
              h('button', { className: 'de-btn', onClick: function () { exportPaper(exportPick, 'word') } }, 'Word'),
              h('button', { className: 'de-btn secondary', onClick: function () { exportPaper(exportPick, 'markdown') } }, 'Markdown'),
              h('button', { className: 'de-btn secondary', onClick: function () { setExportPick(null) } }, t.cancelExport))) : null,
          h('div', { className: 'de-row' },
            h('button', { className: 'de-btn', onClick: function () { setExportPick('mock') } }, t.exportStudent),
            h('button', { className: 'de-btn secondary', onClick: function () { setExportPick('mock-answer') } }, t.exportTeacher),
            h('button', { className: 'de-btn secondary', onClick: function () { makeMock(paper && paper.id) } }, t.again),
            h('button', { className: 'de-btn secondary', onClick: function () { setView('diagnosis') } }, '返回诊断')))
      } else {
        var kpis = dash.kpis
        body = h('div', null,
          h('div', { className: 'de-kpis' }, [
            { label: '错题总数', value: kpis.wrongTotal + ' 题', delta: '较上周 ' + signed(kpis.wrongWeekDelta) },
            { label: '本周新增', value: kpis.newThisWeek + ' 题', delta: '较上周 ' + signed(kpis.newWeekDelta) },
            { label: '已复习', value: kpis.reviewed + ' 题', delta: '较上周 ' + signed(kpis.reviewedWeekDelta) },
            { label: '掌握提升', value: signed(kpis.masteryLift, '%').replace('+', ''), delta: '较上周 ' + signed(kpis.masteryLiftDelta) },
          ].map(function (item) {
            return h('div', { className: 'de-card de-kpi', key: item.label },
              h('div', { className: 'label' }, item.label),
              h('div', { className: 'value' }, item.value),
              h('div', { className: 'delta' }, item.delta))
          })),
          h('div', { className: 'de-charts' }, h(SubjectChart, { subjects: dash.subjects }), h(ReviewDonut, { review: dash.review })),
          h('div', { className: 'de-charts' }, h(TrendChart, { trend: dash.trend }), h(WeakTop, { items: dash.topWeak })),
          h('div', { className: 'de-card', style: { marginTop: 12 } },
            h('div', { className: 'de-head' }, '近期错题（最新 5 条）', h('button', { className: 'de-act', onClick: function () { navTo('mistakes') } }, '查看全部')),
            h(MistakeTable, { rows: dash.recent, onExplain: openExplain, onReview: openReview })),
          h('div', { className: 'de-head', style: { marginTop: 14 } }, '常用功能'),
          h('div', { className: 'de-actions' }, [
            { title: '拍照录入', desc: '一键收集错题', go: openUpload },
            { title: 'AI讲解', desc: '错题智能解析', go: function () { openExplain() } },
            { title: '复习计划', desc: '定制提升方案', go: function () { navTo('review') } },
            { title: '学情报告', desc: '掌握情况分析', go: function () { navTo('analysis') } },
          ].map(function (item) {
            return h('button', { className: 'de-tile', key: item.title, onClick: item.go }, h('b', null, item.title), h('span', { className: 'de-muted' }, item.desc))
          })),
          dash.papers === 0 ? h('p', { className: 'de-muted', style: { marginTop: 12 } }, '还没有试卷记录。先用「拍照录入」上传一份已作答试卷。') : null)
      }

      var navId = ['overview', 'mistakes', 'analysis', 'review', 'train', 'reports', 'graph', 'settings'].indexOf(view) >= 0 ? view : 'overview'

      return h('div', { className: 'de-root' },
        h('aside', { className: 'de-side' },
          h('div', { className: 'de-brand' }, h('i', null), '智能学习中心'),
          NAV.map(function (item) {
            return h('button', {
              className: 'de-nav' + (navId === item.id ? ' on' : ''),
              key: item.id,
              onClick: function () { navTo(item.id) },
            }, item.icon + '  ' + t[item.key])
          })),
        h('div', { className: 'de-main' },
          h('div', { className: 'de-top' },
            h('div', null, h('p', null, t.subtitle)),
            h('div', { className: 'de-row' },
              h('button', { className: 'de-btn', onClick: openUpload }, t.photo),
              paper ? h('button', { className: 'de-btn secondary', onClick: function () { setView('overview'); refreshDash() } }, t.back) : null)),
          h('div', { className: 'de-body' },
            error ? h('p', { className: 'de-error' }, error) : null,
            body)))
    }

    exports.inject = ['slots', 'locale']
    exports.PANEL_ID = PANEL_ID
    exports.DeepEduPanel = DeepEduPanel
    exports.formulaHtml = formulaHtml
    exports.buildPaperDocx = buildPaperDocx
    exports.paperBlocks = paperBlocks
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
