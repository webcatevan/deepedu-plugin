export function diagnosisMarkdown(meta, diagnosis) {
  const lines = [
    `# ${meta.title || '试卷'} 诊断报告`,
    '',
    `- 学科：${meta.subject || '未填'}`,
    `- 年级：${meta.grade || '未填'}`,
    `- 正确率：${Math.round((diagnosis.accuracy ?? 0) * 100)}%`,
    diagnosis.score ? `- 得分：${diagnosis.score.earned} / ${diagnosis.score.full}` : '',
    diagnosis.counts ? `- 对 ${diagnosis.counts.correct} · 错 ${diagnosis.counts.wrong} · 部分对 ${diagnosis.counts.partial} · 未作答 ${diagnosis.counts.blank}` : '',
    '',
    diagnosis.summary || '',
    '',
    '## 逐题',
  ]
  for (const question of diagnosis.questions ?? []) {
    lines.push(`- 第 ${question.number} 题 · ${question.result} · ${question.errorType || 'other'} · ${(question.knowledgePoints ?? []).join('、')}`)
  }
  lines.push('', '## 薄弱点', '')
  for (const point of diagnosis.weakPoints ?? []) {
    lines.push(`### ${point.priority}. ${point.name}`, '', point.evidence || '', '')
    for (const example of point.examples ?? []) {
      lines.push(`#### ${example.title}`, '', example.problem, '', `思路：${example.thinking}`, '', example.solution, '')
      for (const pitfall of example.pitfalls ?? []) lines.push(`- 易错：${pitfall}`)
      if (example.quickCheck?.problem) lines.push('', `马上练：${example.quickCheck.problem}`, `答案：${example.quickCheck.answer || ''}`, '')
    }
  }
  lines.push('## 已掌握', '')
  for (const point of diagnosis.strongPoints ?? []) lines.push(`- ${point.name}`)
  return lines.join('\n')
}

export function weakpointsMarkdown(ledger) {
  const lines = ['# 薄弱点本', '']
  for (const point of ledger.points ?? []) {
    lines.push(`- [${point.status === 'active' ? '活跃' : '已掌握'}] ${point.subject} / ${point.name}（出现 ${point.hitCount} 次）`)
  }
  return lines.join('\n')
}

export function mockMarkdown(paper, withAnswer) {
  const lines = [
    `# ${paper.title}`,
    '',
    `- 学科：${paper.subject || ''}`,
    `- 年级：${paper.grade || ''}`,
    `- 主体满分：${paper.fullScore}`,
    paper.extraCount ? `- 附加复现题：${paper.extraCount}（不计入主体满分）` : '',
    `- 薄弱点覆盖率：${Math.round((paper.coverage ?? 0) * 100)}%`,
    paper.listeningNotice ? '- 原卷含听力或口语，本模拟卷用文字稿代替，不播放音频、不评分口语。' : '',
    '',
  ].filter((line, index, all) => line !== '' || all[index - 1] !== '')
  let currentGroup = null
  let currentSection = null
  for (const item of paper.items ?? []) {
    if (item.section && item.section !== currentSection) {
      currentSection = item.section
      lines.push(`## ${currentSection}`, '')
    }
    if (item.groupId && item.groupId !== currentGroup) {
      currentGroup = item.groupId
      const group = (paper.groups ?? []).find((entry) => entry.id === item.groupId)
      if (group?.material) lines.push(group.material, '')
    }
    lines.push(`### ${item.id}`, '', item.stem, '')
    for (const option of item.options ?? []) lines.push(`- ${option}`)
    if ((item.options ?? []).length > 0) lines.push('')
    if (withAnswer) {
      lines.push(`**答案**：${item.answer || ''}`, '', `**解析**：${item.explanation || ''}`, '')
    }
  }
  return lines.join('\n')
}
