# DeepEdu（dsh-plugin-deepedu）

DSH 插件：上传一份已作答试卷，确认识别出的对错，诊断薄弱点并写入薄弱点本，给出学习示例，再生成一套模拟卷。做对的题加深难度；后续出卷会随机复现仍活跃的历史薄弱点，覆盖率必须达到 100%。

- 侧栏入口「DeepEdu」
- 模型走宿主默认模型；解析试卷图片需要支持看图的模型
- 记录保存在 profile 的 `deepedu-workshop`

## 安装

```sh
dsh plugin --profile <profile> add /absolute/path/to/deepedu-plugin
```

或在插件管理里安装本地路径。若侧栏没有入口，重启一次应用。

## 使用

1. 打开「DeepEdu」，上传多页图片或 PDF（PDF 在浏览器拆成页图）。
2. 等待解析，核对待确认题目；可一键采纳高置信度结果。
3. 生成诊断，阅读优先薄弱点的学习示例。
4. 生成模拟卷，预览学生卷或教师卷并导出 Markdown。

## 开发与测试

```sh
node --test tests/host.test.mjs tests/coverage.test.mjs
REACT_PATH=/path/to/package/with/react node --test tests/client.smoke.mjs
```
