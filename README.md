# loadmoreonce

<!-- no-claude-badge:start -->
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-dc2626.svg)](./LICENSE) [![declauded](https://raw.githubusercontent.com/delip/declauded/main/declauded.svg)](https://github.com/delip/declauded)
<!-- no-claude-badge:end -->

给 **Degrees of Lewdity**（SugarCube + ModLoader）的一个小模组：**一次选中多个 zip 批量添加旁加载模组**。

> A tiny mod for Degrees of Lewdity that lets ModLoaderGui's sideload picker accept **multiple zip files at once**.

---

## 为什么需要它 / Why

ModLoaderGui 的「添加旁加载Mod」文件选择器写死了只接受 **1 个文件**：

```js
// Gui.ts (1.9.1)
if (!(f && f.length === 1)) {
    return Promise.reject(`Error: ${StringTable.InvalidFile}`);
}
```

装十几个模组就得重复「选文件 → 点添加」十几遍。这个模组在**运行时**把 GUI 打上补丁，不修改、不替换 ModLoaderGui 本体。

## 安装 / Install

1. 下载 `loadmoreonce.mod.zip`（把本仓库根目录打包即可，见下）
2. 游戏里按 **Alt+M** 打开 Mod 管理器（手机：点左下角灰色虚线框 **`Mod管理器`**）
3. 「选择要添加的旁加载Mod的Zip文件」选中 zip → 「添加旁加载Mod」→ 「重新载入」

> 更新时：同名模组不能共存，先在管理器里**移除**旧的 `loadmoreonce` 再装新的。

自己打包：

```bash
# 仓库根目录就是模组根目录，直接 zip 即可
zip -r loadmoreonce.mod.zip boot.json loadmoreonce.js
# Windows PowerShell
Compress-Archive -Path boot.json, loadmoreonce.js -DestinationPath loadmoreonce.mod.zip
```

## 使用 / Usage

打开 Mod 管理器后，文件选择器**可以多选**（Ctrl/Shift 点选，或框选，或手机上的长按多选），选好后点「添加旁加载Mod」，结果栏会显示：

```
Success: 5/5. 刷新页面后生效
Success: 4/5. 刷新页面后生效 | Failed: broken.mod.zip: bootJson无效
```

然后「重新载入」生效。

## 兼容性 / Compatibility

| 环境                    | 状态                                                       |
| ----------------------- | ---------------------------------------------------------- |
| 桌面 Chrome / Edge / Firefox | ✅ 已实测（`file://` 与 `http://` 两种打开方式都验证过）      |
| 安卓 Chrome / WebView   | ✅ 代码层兼容（无桌面专有 API）；系统选择器本身是否给多选取决于文件管理器 |
| iOS Safari 14.1+        | ✅ 预期可用（`DataTransfer` 自 14.1 起支持）                 |
| 更老的浏览器            | ✅ 自动走兜底路径（不依赖 `DataTransfer`，直接调模组加载器） |

实测记录（DoL 0.5.11.9 + ModLoaderGui 1.9.1）：

- `file://` 模式：`Success: 2/2`，两个模组都进入 IndexedDB 列表
- `http://` 模式（GM_config 渲染进 iframe）：`multiple: true` 正确设在 iframe 内
- 强制移除 `DataTransfer` 走兜底：`Success: 2/2`

## 原理 / How it works

运行时补丁 `window.modLoaderGui`，三件事：

1. **多选** —— 给旁加载文件输入加 `multiple`。只动这一个输入框，游戏里其它文件输入（例如存档导入）保持单选。
2. **串行导入** —— 包装 `Gui.loadAndAddMod`，逐个文件导入。

   > 必须串行：`IndexDBLoader.addMod()` 每处理一个文件都会「读出整个模组列表 → 修改 → 写回」，并发或不 await 的循环会静默丢条目。

3. **结果汇总** —— 把 `Success: n/N` 与失败清单写回 GUI 结果栏。

细节：

- ModLoaderGui 的 GM_config 表单**只有在 `gui.open()` 之后才渲染出 DOM**，所以补丁挂在 `gui.gui.open` 上（并带短轮询重试），而不是 `createGui()` 之后。
- GM_config 在 `file://` 下渲染进普通 div，在 `http(s)://` 下渲染进 iframe —— 两种情况都处理。
- 若上游改了字段 id / 方法名，补丁会**安全地什么都不做**（重试 60 秒后放弃并打印日志），不会报错。

## 限制 / Limitations

- 依赖 `ModLoaderGui >= 1.9.1`（`boot.json` 已声明依赖）。
- 依赖 ModLoaderGui 的内部结构（`#MyConfig_field_AddMod_I`、`Gui.loadAndAddMod`、`gui.gui.fields`）。
- 不限制文件类型（不像某些实现写死 `accept=".zip"`），所以 `.modpack` 之类也能选。

## 相关 / See also

- [ModLoaderGui PR #3](https://github.com/Lyoko-Jeremie/sugarcube-2-ModLoaderGui/pull/3) —— 上游把多选直接做进 `Gui.ts` 的 PR（本模组是不改本体、立即能用的替代方案）

## License

[MITNC-1.0](./LICENSE)
