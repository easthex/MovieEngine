# MovieEngine (HTML + JS)

用 HTML + JavaScript 实现的 movie 播放器，参考 `E:\svn\Easytech-npl\Source\framework\EntityMovie.cpp`。

## 运行

浏览器通过 `fetch` 加载 XML，不能直接双击 `index.html`，需要本地 HTTP 服务。

推荐使用自带的零依赖服务器（会自动扫描 `mv/` 下所有 `.xml` 并列在页面列表中）：

- Windows 直接双击 `run.bat`：启动服务器并自动打开 `http://localhost:8080/`
- 或命令行：

```bash
cd E:/git/MovieEngine
node server.js --open
```

`--open` 会在服务启动后自动打开浏览器；不加则手动访问 `http://localhost:8080/`（可用 `node server.js 9000` 指定端口）。

## 自动版本发布（GitHub Pages）

推送到 `main` 时，`.github/workflows/pages.yml` 会自动执行 `node scripts/build.js`：

- 生成 `dist/` 发布目录
- 使用当前 UTC 时间戳作为版本号
- 给 HTML 中的 CSS / JS / 页面链接加上 `?v=时间戳`
- 给 JS 内部的 ES Module `import` 加上 `?v=时间戳`
- 给 `mv/*.xml` 中的资源 `src` 加上 `?v=时间戳`
- 通过 GitHub Actions 部署 `dist/` 到 GitHub Pages

注意：首次使用需要在仓库 `Settings -> Pages -> Build and deployment -> Source` 中选择 **GitHub Actions**。

本地也可以手动构建：

```bash
node scripts/build.js
```

如果直接提交源码 / 分支部署，发布前可以运行根目录的 `ver.bat`（或 `node .agents/skills/movieengine-release-version/scripts/stamp-version.js`），它会原地给所有 HTML 中的本地资源引用以及 JS import、XML src 加上时间戳版本号。也可以指定版本：`ver.bat --version=202612240001`。

也可以用其他静态服务器：

```bash
python -m http.server 8080
```

此时页面会尝试解析 `mv/` 目录列表自动列出所有 xml；若服务器不支持目录列表，则回退到 `mv/movies.json`。

## 页面

- `index.html`：首页介绍
- `edit.html`：编辑器 / 调试页，选择 movie 后预加载资源并显示进度条，加载完成后播放按钮才可用
- `play.html?mv=1`：全屏播放页，`mv=1` 对应 `mv/1.xml`，预加载资源并显示进度条，加载完成后自动播放

## 目录结构

- `index.html`：首页介绍
- `edit.html`：编辑器页面
- `play.html`：全屏播放页面
- `css/style.css`：页面样式
- `js/MovieNode.js`：对应 `CMovieNode` / `CMovieItem`，以及 XML 读取工具
- `js/MovieInfo.js`：对应 `CMovieInfo`，movie 顺序执行 clip，支持 `template` / `loop`
- `js/MovieClip.js`：对应 `CMovieClip`，clip 并发执行 action
- `js/MovieAction.js`：对应 `CMovieAction` 基类
- `js/MovieActionSound.js`：音效 action
- `js/MovieActionMusic.js`：音乐 action
- `js/MovieActionImage.js`：图片 action
- `js/MoviePlayer.js`：对应 `CEntityMovie`，管理当前 / 等待 / 并发 movie
- `js/MovieRuntime.js`：音频、场景、Canvas 图片绘制等运行时能力（舞台逻辑分辨率 960×540）
- `js/MoviePreloader.js`：收集并预加载 XML 中引用的图片 / 音频资源，提供进度回调
- `js/edit.js`：编辑页交互入口
- `js/play.js`：全屏播放页入口
- `mv/movie.xsd`：movie XML schema，根节点为 `<movie>`
- `mv/1.xml`、`mv/2.xml`、`mv/3.xml`：示例 movie（每个文件一个 movie）
- `mv/movies.json`：页面 movie 列表
- `assets/`：示例图片和音频

## movie XML 示例

```xml
<?xml version="1.0" encoding="utf-8"?>
<movie xmlns="mv" id="100" desc="示例">
  <clip>
    <music src="assets/music.wav" loop="true"/>
    <image src="assets/logo.svg" x="240" y="120" width="480" height="120" duration="3"/>
  </clip>
  <clip delay="0.5">
    <sound src="assets/sound.wav"/>
  </clip>
  <loop repeat="2">
    <clip>
      <image src="assets/circle.svg" x="420" y="280" width="120" height="120" duration="0.5"/>
    </clip>
  </loop>
</movie>
```

`image` 的 `duration > 0` 时显示指定秒数后移除；缺省或为 0 时图片保持显示，直到 movie 结束或停止时统一清除。图片通过 Canvas 2D 绘制，XML 中的 `x`、`y`、`width`、`height` 使用 960×540 逻辑坐标，舞台会随页面宽度等比缩放。
