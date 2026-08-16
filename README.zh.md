# DeepSeek Harness Bridge for Codex

在 Codex 中调用本机的 DeepSeek Harness 编程代理，支持明确的任务交接、运行状态查看、任务取消，以及由 Codex 独立复核的结果回传。

> **社区项目声明：** 本插件是非官方、由社区维护的开源项目，与 DeepSeek、OpenAI 或 Codex 项目不存在隶属、背书或赞助关系。

## 插件能做什么

DeepSeek Harness Bridge 将 Codex 工作区与本机安装的 DeepSeek Harness 连接起来，适合处理范围明确、时长可控的编码和审计任务，不定位为无人监管的无限自动化工具。

- 从 Codex 把一个编码任务或工作区审计任务交给本机 DeepSeek Harness。
- 默认使用只读模式；只有在明确授权时，才选择允许修改工作区的模式。
- 任务运行期间查看状态，结束后读取执行结果。
- 当需求发生变化或任务不再需要时，取消正在运行的任务。
- 对工作区、执行时长和输出内容做边界控制，减少失控运行的风险。
- 把结果交回 Codex，由 Codex 独立检查工作区和验证结果。

插件不会自动发布代码、不会自行批准修改，也不会把代理返回的结果直接视为正确结果。最终的检查、取舍和发布决定仍然由 Codex 和用户负责。

## 可以这样使用

```text
把这个范围明确的编码任务交给本机 DeepSeek Harness，并由 Codex 复核结果。
```

```text
让本机 DeepSeek Harness 以只读模式审计当前工作区，不要修改文件，只报告风险。
```

```text
查看当前 DeepSeek Harness 任务的状态。
```

```text
取消当前的 DeepSeek Harness 任务。
```

## 使用条件

- 支持本地插件的 Codex。
- 电脑上可用的 Node.js。
- 已下载并构建完成、可以在本机运行的 DeepSeek Harness。
- 已在本机 Harness 中配置好要使用的模型或服务商。

本插件不包含 DeepSeek Harness，不负责下载模型，也不会把服务商密钥存入本仓库。请在本机单独配置 Harness，并将 API 密钥保存在本地配置中。

## 安装与配置

1. 将本仓库克隆或下载到 Codex 支持的本地插件目录。
2. 打开 `.mcp.json`，把 `DEEPSEEK_HARNESS_REPO` 设置为本机、已经构建好的 DeepSeek Harness 仓库绝对路径。如果当前插件加载器不支持 `${PLUGIN_ROOT}` 占位符，也请将脚本参数改为 `scripts/mcp-server.mjs` 的绝对路径。
3. 重启 Codex，使插件重新加载。
4. 建议先执行一次只读审计；只有确实授权并准备复核时，才使用 workspace-write 模式。

仓库中的配置故意使用占位符。公开仓库或公开 fork 中不要提交本机绝对路径、API 密钥、访问令牌或私有服务地址。

## 权限与安全边界

新任务默认是只读权限。编码修改任务需要显式选择 workspace-write。每个任务都绑定一个现有工作区，具有执行时限，并且可以从 Codex 取消；输出也有大小限制，避免异常进程持续产生大量日志。

这些边界用于减少误操作，但不能替代人工复核、目标确认和敏感信息保护。如果工作区内包含敏感内容，请先确认本机 Harness 的配置和运行方式符合你的安全要求。

## 当前版本范围

这是一个以 Codex 与本机 Harness 交接为核心的早期社区版本，用户侧功能保持简洁：

- 启动一个有边界的任务；
- 查看任务状态；
- 获取任务结果；
- 必要时取消任务。

当前版本不提供托管执行、模型市场、自动 Git 提交、自动 GitHub 发布，也不代表 DeepSeek 或 OpenAI 的官方集成。

## 常见排查

如果插件无法启动任务，请依次检查：

1. `DEEPSEEK_HARNESS_REPO` 是否指向正确的本机仓库；
2. DeepSeek Harness 的命令行运行时是否已经构建完成；
3. 本机 Harness 配置能否脱离 Codex 正常运行；
4. 当前用户是否能访问所选工作区；
5. 修改 `.mcp.json` 后是否重启了 Codex。

## 许可证

本项目采用 [MIT License](LICENSE) 开源。

## 免责声明

“DeepSeek”、“DeepSeek Harness”、“Codex”以及“OpenAI”在此仅用于说明兼容性和集成场景，相关名称和商标归其各自所有者。本仓库是独立的社区项目。
