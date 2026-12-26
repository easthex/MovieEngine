---
name: movieengine-release-version
description: 在发布 MovieEngine 前，按 assets、codes 或 clean 模式为本地资源引用写入或清除时间戳版本号 ?v=...，用于刷新浏览器和 CDN 缓存。当用户要求“发布前加版本号”“统一刷新缓存版本”“给资源打版本”“清除版本号”或准备提交/部署 MovieEngine 页面时使用。
---

# MovieEngine 发布版本号

在发布 MovieEngine 前统一刷新静态资源版本号，避免 GitHub Pages / 浏览器缓存导致 HTML、CSS、JS、XML、图片、音频版本不一致。

## 执行步骤

1. 确认当前工作目录是 MovieEngine 项目根目录，并先查看 `git status`，不要覆盖用户未提交的其他改动。
2. 根据需要运行对应脚本，默认使用当前 UTC 时间戳 `YYYYMMDDHHMMSS`：

   ```bash
   node .agents/skills/movieengine-release-version/scripts/stamp-version.js --mode=assets
   node .agents/skills/movieengine-release-version/scripts/stamp-version.js --mode=codes
   node .agents/skills/movieengine-release-version/scripts/stamp-version.js --mode=clean
   ```

   如需指定版本号：

   ```bash
   node .agents/skills/movieengine-release-version/scripts/stamp-version.js --mode=assets --version=202612240001
   node .agents/skills/movieengine-release-version/scripts/stamp-version.js --mode=codes --version=202612240001
   ```

3. 脚本会原地更新以下位置，统一为同一个版本号：
   - 所有 HTML 文件（递归查找，排除 `dist/`）中的本地 `href` / `src` / `poster` 资源引用，包括 CSS、JS、XML、图片、音频、字体、页面链接等
   - `js/*.js` 中的 `import ... from './xxx.js'` 等模块引用
   - `js/edit.js`、`js/play.js` 中的 `BUILD_VERSION`
   - `mv/*.xml` 中的图片 / 音频 `src` 属性
   - 根目录可双击运行：
     - `ver-assets.bat`：只给 `assets/` 资源及引用加版本号
     - `ver-codes.bat`：只给非 `assets/` 的代码、页面和资源引用加版本号
     - `ver-clean.bat`：清除所有本地版本号

4. 执行后检查结果：
   - 运行 `git diff --stat` 查看改动范围
   - 用 grep 确认 HTML/JS/XML 中没有遗留旧的 `?v=` 或 `__BUILD_VERSION__`
   - 确认所有版本号一致
5. 默认**不要**自动 `git commit` 或 `git push`，除非用户明确要求。
6. 如果项目使用 `.github/workflows/pages.yml` 自动部署，提醒用户：该工作流会在部署时重新对 `dist/` 打最新时间戳版本；原地打版本主要用于直接提交源码 / 分支部署或本地测试。

## 注意事项

- 只修改版本号相关引用，不修改业务逻辑。
- 版本号必须只使用安全字符（字母、数字、点、下划线、连字符）。
- 如果 `git status` 显示有未提交改动，保留这些改动，只叠加版本号更新。
- 不要修改 `README.md`、`.github/`、`scripts/build.js` 等非资源引用文件。
