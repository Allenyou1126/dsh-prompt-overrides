# dsh-prompt-overrides

在 Agent Preset 的 Cordis 配置中，按名称覆盖系统提示词段落。

兼容 DSH `^0.2.3-alpha.4 || ^0.3.0-rc.1`；开发和集成测试使用 `0.3.0-rc.1`。

仓库：<https://github.com/Allenyou1126/dsh-prompt-overrides>

## 安装

### 从 GitHub 安装

```sh
dsh plugin --profile <profile> add github:Allenyou1126/dsh-prompt-overrides
```

也可以在 **Plugins > Add plugin** 中填入 `github:Allenyou1126/dsh-prompt-overrides`。

`lib/` 是构建产物；为了支持从 GitHub 直接安装，本仓库会提交它。改源码后请先执行 `pnpm run build` 再发布。

### 从本地目录安装

本目录是一个 DSH Host bundle。用 Plugin Manager 安装：

- 在 **Plugins > Add plugin** 中选择本目录；或
- 由 `plugin_manager` 的 `install_bundle` 指向本目录。

安装后 Plugins 中会出现一个默认禁用的 `prompt-overrides` 行。不要启用它，除非你想让覆盖在 Host 全局生效；真正的用法是在 preset 的 `plugins` 列表里挂载它。

## 在 preset 中使用

在 preset 定义的 `plugins` 列表中加入：

```yaml
- id: prompt-overrides
  name: dsh-prompt-overrides
  config:
    sections:
      - name: deployment:persona-prefix
        text: |
          你是一个……
      - name: tool:bash
        text: '运行命令前先确认……'
```

- **自定义 preset bundle**：把这段 row 加到 preset 声明（`@deepseek-ai/dsh-agent-preset` 行）的 `config.plugins` 列表里，例如 bundle 的 `cordis.patch.yml`。
- 插件 bundle 必须安装在**同一个 profile**。preset 子行从 profile 解析包名，不会从 preset bundle 自己的 `node_modules` 解析。

## Config

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `sections` | 是 | 非空数组 |
| `sections[].name` | 是 | 目标 section 的精确名称；不能为空白；同一行内不能重复 |
| `sections[].text` | 是 | 替换文本；空字符串表示清空该段落 |

## 行为

- 插件在所在 scope 注册一个 `system-prompt/assemble` 监听器；对 assembly 中同名 section 替换 `text`，保留 `order`、`interpolate`、`replacement` 等属性。
- 作用域：preset 挂载的插件只影响该 preset 及其子 agent；兄弟 preset 和 Host 全局 scope 不受影响。
- 目标 section 已注册但当前文本为空时，仍会写入配置文本。
- `text: ''` 清空该段落。
- 同一 preset 挂多行时，后挂载的行胜出；同一行内重名会在加载期报错。
- 目标 section 不存在时不注入；首次 assembly 对未命中的名称打一次 warning。
- `complete: true` 的 section 无法通过 waterfall 覆盖（注册表在 waterfall 后强制恢复它），会跳过并 warning。
- 原 section 被注销后，覆盖自然失效。

## 为什么不是 `ctx.systemPrompt.section()`

`section()` 要求显式 `order`，而本插件的 Config 只有 `name` 和 `text`；猜一个 order 会让段落移动到错误位置。改用 presentation waterfall 原地替换文本，保留位置和注销生命周期。若你需要直接注册同名 section，可在每项加 `order` 后自行调用 `section()`，或修改本插件。

## 开发

```sh
pnpm install
pnpm run check
```

集成测试先加载 `@deepseek-ai/dsh-session-data-persisted`，再加载依赖它的 `@deepseek-ai/dsh-session-projection` 和 `@deepseek-ai/dsh-system-prompt`，覆盖 preset scope、子 agent scope、懒注册、空文本、销毁恢复、非法配置和 complete section。

`test/fixtures/prompt-override-smoke/` 是一个临时 preset bundle：安装到 profile 后，可在 Web GUI 选择 “Prompt override smoke test”，验证模型看到的是 `SMOKE-OVERRIDE-PERSONA` 而不是 `SMOKE-ORIGINAL-PERSONA`。它不随安装包发布，验证完应移除。
