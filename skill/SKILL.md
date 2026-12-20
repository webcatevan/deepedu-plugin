---
name: deepedu
description: 上传已作答试卷，诊断薄弱知识点并写入薄弱点本，生成学习示例，再出一套覆盖全部活跃薄弱点的模拟卷。用户要分析试卷薄弱点、查看薄弱点本或根据试卷出模拟卷时使用。
---

# DeepEdu 试卷诊断

把一份做完的卷子变成：确认对错 → 诊断薄弱点 → 学习示例 → 生成模拟卷。解析失败可以重试；覆盖率不到 100% 时先补齐未覆盖点，不要把未完成的模拟卷交给用户。总览里的已复习只统计相关薄弱点都已掌握的错题。

## 什么时候用

- 用户给出试卷图片路径，要求判断薄弱点或出模拟卷。
- 用户询问还有哪些薄弱点没掌握。
- 用户要导出模拟卷或诊断报告。

Agent 导入只接受图片绝对路径，不接受 PDF。PDF 请让用户在侧栏「DeepEdu」面板上传。

## 工具

| 工具 | 用途 |
| --- | --- |
| `deepedu__ingest_paper` | 导入图片，参数 `paths` |
| `deepedu__parse_paper` | 解析试卷 |
| `deepedu__submit_review` | 确认对错 |
| `deepedu__diagnose` | 诊断并写入薄弱点本 |
| `deepedu__list_weakpoints` | 列出薄弱点 |
| `deepedu__update_weakpoint` | `master` / `activate` / `delete` |
| `deepedu__generate_mock` | 生成模拟卷，覆盖率必须 100% |
| `deepedu__get_coverage` | 查看覆盖率 |
| `deepedu__list_papers` / `deepedu__get_paper` / `deepedu__delete_paper` | 历史 |

## 转述

先报正确率或得分、最弱的两点、建议先看哪张学习卡片。若问后续出卷，补一句当前活跃薄弱点数以及本套是否已 100% 覆盖。不要把 JSON 整段贴出。学生卷场景不提供答案。
