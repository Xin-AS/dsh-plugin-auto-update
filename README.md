# 插件每日自动更新（dsh-plugin-auto-update）

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

这是一个 DeepSeek Harness（DSH）的 Host + Client 插件：它使用宿主公开的 `pluginManager` 服务，每天检查已安装的第三方 npm 注册表插件，并在发现合适的新版本后调用宿主自己的 `updateBundle()` 完成更新。

它不需要 pnpm 在 `PATH` 中，不直接编辑 `package.json` 或 `node_modules`，也不会自动批准依赖的构建脚本。

> 当前版本：0.2.0。兼容 DSH `^0.3.0-rc.4`，当前在 DSH 0.3.0-rc.4 / Windows 上验证。

## 安装

- **插件市场 / 发现（收录通过后）**：在 DSH 的**插件 → 发现 / 开放插件市场**中安装 `dsh-plugin-auto-update`，重启或按提示重载后生效。目前尚未上架，请先用下面的方式。
- **从 GitHub 本地安装（开发）**：clone 本仓库后，在 DSH 的**插件 → 添加插件**中填写本目录的绝对路径。
- **npm（发布后）**：在插件页添加包名 `dsh-plugin-auto-update` 安装。

## 在界面选择要检测和更新的插件

1. 打开侧栏的 **插件** → **已安装** → 点击 **插件每日自动更新**。
2. 在页面里的 **检测与更新范围** 区域选择：
   - **全部可自动更新的插件**：检查所有符合条件的第三方注册表插件；
   - **仅所选插件**：只检查并更新下面勾选的插件，可勾选一个或多个。
3. 点击 **保存范围**。之后的每日检查会使用这个范围。
4. 点击 **立即检查并更新** 可以马上执行一次。它使用当前界面上的勾选
   （全部模式使用全部可更新插件），不会修改已经保存的每日范围。

**默认是安全的空范围**：`selectionMode: selected` 且 `selectedPackages: []`。
在面板里勾选插件并「保存范围」之前，定时检查不会更新任何插件；也可以显式把
`selectionMode` 设为 `all` 才会处理全部可更新插件。

只有当前列在「可自动更新的第三方插件」里的插件可以被选择。选择会通过
宿主的配置编辑器保存为该插件的 `selectionMode` 与 `selectedPackages`，
而不是写到别的配置文件。

## 安全须知

- 本插件只对**用户明确配置的范围**自动安装兼容且稳定的新版，**不会对每次更新逐次弹窗确认**。
- 默认不勾选任何插件，因此首次安装不会自动更新；需要先在面板里选择并保存范围（或显式设置 `selectionMode: all`）。
- 更新范围**包括跨主版本**，也没有空闲检测；如果当时正在使用被更新的插件，它可能短暂重载。
- 宿主报告 `restart-required` 时，插件不会自行重启 DSH；新版本在下次启动后生效。
- 插件不会自动批准依赖的构建脚本；遇到 `pendingBuilds` 时会停止并交由用户在 DSH 中确认。
- 如果不想自动安装，可在配置中把 `enabled` 设为 `false`，或保持默认范围、用 `skipPackages` 排除指定插件。
- 不要把它当作审计：自动更新意味着信任所选插件的新版本代码。安装本插件并启用即表示你同意上述行为。

## 更新范围

- **会更新**：宿主标记为 `update: 'registry'` 的第三方 profile 插件
  （即从 npm 注册表按版本安装的插件）。
- **不会更新**：
  - 随 DSH 提供的官方插件（跟随 DSH 本体升级）；
  - `link:` / `file:` 本地插件、Git 插件、压缩包安装的插件；
  - 预发布版本、已弃用的版本，或与当前 DSH 不兼容的版本；
  - 不声明 `dsh.bundle` 的版本；
  - 本插件自己（`dsh-plugin-auto-update`）。

每个版本是否可用由宿主的 `listVersions()` 判断；实际安装前宿主
`updateBundle()` 还会再检查一次兼容性，并在安装失败时尝试还原旧版本。

## 调度

默认每 24 小时检查一次。插件激活后等待 15 秒进行首次检查（或补上错过的
检查），之后每 10 分钟查看一次是否到点；默认空范围时不会发起更新检查。
上次检查完成时间保存在
`%DSH_HOME%\storages\plugin-auto-update\state.json`；即使重启 DSH，也不会在
24 小时内重复检查。

DSH 必须正在运行，定时器才会工作。若检查时 DSH 已关闭，下次启动后会
按 `lastCheckAt` 补查。

## 配置

在 profile 的 `cordis.patch.yml` 中覆盖本插件的 `config` 即可：

```yaml
- id: plugin-auto-update
  config:
    enabled: true
    intervalHours: 24
    startupDelayMs: 15000
    maxUpdatesPerRun: 10
    selectionMode: selected
    selectedPackages: []
    skipPackages: []
```

- `enabled`：设为 `false` 可暂停；也可以在「插件」页关闭本组合包。
- `intervalHours`：检查间隔（小时），默认也是 24。
- `startupDelayMs`：DSH 启动后等待多久再检查，默认 15000 毫秒。
- `maxUpdatesPerRun`：每轮最多更新几个插件；其余留到下一轮。
- `selectionMode`：默认 `selected`，只处理 `selectedPackages` 里的插件；
  `all` 会处理所有可更新的第三方注册表插件，请仅在明确知情时使用。
- `selectedPackages`：包名数组，例如 `[dsh-pet]` 或
  `[dsh-pet, dsh-context]`。在界面选择 **仅所选插件** 时至少要有一个。
- `skipPackages`：永不自动更新的包名列表；本插件始终受保护。

## 权限与数据

- 只读写本机 `%DSH_HOME%` 下的配置文件与 `storages/plugin-auto-update/state.json`，不发送遥测；本插件自身不发起外部网络请求。
- 实际的版本查询、下载和安装由宿主 `pluginManager` 向配置的 npm 注册表发起并完成；本插件不自行执行 pnpm，不直接改 `node_modules`。
- 浏览器到 Host 的设置/手动执行接口通过 `connection.fetch.register` 注册，由 DSH Connection 认证并仅允许已认证 owner peer 访问。

## 状态与排错

状态文件：`%DSH_HOME%\storages\plugin-auto-update\state.json`。

关键字段：

- `lastStatus`：`ok` / `partial` / `failed` / `running`；
- `lastCheckAt`、`nextCheckAt`：上次自动检查完成与下次自动检查时间的毫秒时间戳；
- `lastRunSource`：最近一次结果是 `schedule`（定时）还是 `manual`（立即执行）；
- `lastManualAt`：最近一次手动执行的时间；手动执行不会重置每日检查时间；
- `lastReport.checked`：每个插件的 `status`，如 `updated`、`up-to-date`、
  `check-failed`、`update-failed`、`deferred`；
- `lastReport.errors`：检查或更新失败的原因；
- `lastReport.checked[].update.application`：宿主返回的应用状态；
  `restart-required` 表示文件已更新，但需要重启 DSH 才加载新版本。
- `runs`：最近 20 次检查的简短记录。

常见状态：

- `updated`：新版本已经应用（`applied`）。
- `updated-restart-required`：更新已写入磁盘，但宿主要求重启后生效。
- `update-failed` + `pendingBuilds`：新版本需要批准依赖构建脚本，
  本插件不会代你批准；请在 DSH 中手动确认后重试。
- `check-failed`：注册表不可达或版本查询失败；24 小时后的下一轮会重试。

## 卸载

在「插件」页找到「插件每日自动更新」并移除即可。卸载后定时器随插件
一起停止。

## 测试

```powershell
node --test --test-isolation=none "test/*.test.mjs"
```

## 许可证

MIT © 2026 Xin-AS。详见 [LICENSE](./LICENSE)。
