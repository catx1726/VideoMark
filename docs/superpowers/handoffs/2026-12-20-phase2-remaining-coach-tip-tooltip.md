# Handoff: 剩余母库同步项（Coach Tip / Tooltip 快捷键提示）

**日期**: 2026-12-20
**状态**: 已完成（2026-12-20，PR #8 Tooltip 提示 + PR #9 Coach Tip；本文档转为实施记录）
**前置**: PR #4（截图 IDB 剥离）、#5（跳转回退）、#6（本地备份）、#7（SOP 脚本）已合并 main
**母库**: /Users/shengmeng/Documents/code/2025/Highlight-Mark-Flow（local upstream）

## 任务 1: Tooltip 快捷键一次性提示（小，先做）

- **上游**: commit `0a280af`（feat(shortcut-hint): Tooltip 首次打开时一次性提示 Alt+S/D 快捷键，TDD）+ spec `f51645a`（内联实现）
- **语义**: 内容脚本高亮 Tooltip 首次打开时，一次性展示快捷键教学条；键位动态跟随用户自定义（settings.shortcuts）
- **适配点**: 本仓快捷键是视频标记（VIDEO_MARK_COMMAND / QUICK_VIDEO_MARK_COMMAND，config.ts），教学内容改为 `Ctrl/Cmd+Shift+L` 与静默标记 `Ctrl/Cmd+Shift+S`，而非 Alt+S/D
- **存储**: 一次性标志走 settings 或独立 storage key（母库用 settings 键，undefined-falsy 语义，spec `0f7b1c8` 有终审措辞）
- **测试**: 母库附回归测试（重复 show / 幂等），port 时按本仓 settings 结构改

## 任务 2: Coach Tip 首次引导（中）

- **上游**: PR #87（8 commits：`9ad62d6`→`98a671c`，含三轮 CR 处置）+ spec `fd09fb7`/`f51645a` 系列
- **语义**: UIManager 第三视图 CoachTip——首次createHighlight 时提示"学会即标记"，Options 增首次引导状态行 + 重新显示按钮（`99302c8`）；show() 清旧定时器防孤儿（`9ad62d6`）；hide 幂等（`c0e3353`）
- **适配点**:
  1. 本仓 contentScripts/uiManager.ts 结构与母库同名文件同源但已分叉（视频浮层：NotePopup/ScreenshotPreview）——CoachTip 作为第三视图挂载需对照本仓 uiManager 现状
  2. 触发事件从 createHighlight（文本高亮）改为首次视频标记成功（saveVideoMark success + notePopup 关闭后）
  3. 教学内容改为视频标记心智：「观看时静默打点（Ctrl/Cmd+Shift+S），事后在侧边栏批量打标签」
- **TDD**: 母库有 show/reshow/isReshowDisabled 回归测试集，port 后按本仓 settings 改造

## 注意事项

1. 本仓已建立「pre-commit lint-staged 会因修改文件的存量 lint 债务阻塞」——动 uiManager/i18n/settings 前先跑 `npx eslint <file>` 预检
2. 存量测试失败基线：search×1 + tagTree×4（未触碰文件，与功能无关）；存量 lint 债务 986 处（main）——建议单独立项治理（typecheck 换 vue-tsc 也在 roadmap §4）
3. 备份功能 3 条加固建议（isPlainObject 排除数组 / unzipSync 体积上限 / 孤儿截图无条件入库）见 PR #6 描述，可与 Coach Tip 一起做或单独 NIT
4. 上游又新增了 `de-ai-copy-check` / `promo-video-recording` skills 与 promo 录制管线——属发布运营资产，本仓定位不同，暂不移植（除非 Driver 要做落地页/宣传）

## 验证基线命令

```bash
npx vitest run        # 预期 5 存量失败之外全绿
npx tsc --noEmit      # 0 错
npm run build         # 三构建绿
```
