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
- `sprite.html`：序列帧精灵调试页，从下拉列表选择序列帧 XML（自动扫描 assets/*.xml），预加载序列帧与贴图后逐个播放全部动作，支持翻转、缩放、调速、逐帧步进、帧条点击跳转和命中帧日志（支持 `?src=...&anim=attack` 参数）
- `play.html?mv=test1`：全屏播放页，`mv=test1` 对应 `mv/test1.xml`，预加载资源并显示进度条，加载完成后自动播放

## 目录结构

- `index.html`：首页介绍
- `edit.html`：编辑器页面
- `sprite.html`：序列帧精灵调试页面
- `play.html`：全屏播放页面
- `css/style.css`：页面样式
- `js/MovieNode.js`：对应 `CMovieNode` / `CMovieItem`，以及 XML 读取工具
- `js/MovieInfo.js`：对应 `CMovieInfo`，movie 顺序执行 clip，支持 `template` / `loop`
- `js/MovieClip.js`：对应 `CMovieClip`，clip 并发执行 action
- `js/MovieAction.js`：对应 `CMovieAction` 基类
- `js/MovieActionSound.js`：音效 action（支持 begin / end / duration）
- `js/MovieActionMusic.js`：音乐 action（支持 begin / end / duration / loop）
- `js/MovieEasing.js`：缓动函数（Cocos TweenEasing 风格命名）
- `js/MovieTween.js`：Tween 成员类（不是 action，负责单属性插值）
- `js/MovieActionVisual.js`：可视化组件 action 公共基类（mode、子节点 tween）
- `js/MovieActionImage.js`：图片 action（支持子节点 tween、mode、变换属性）
- `js/MovieActionLabel.js`：Canvas 标签文本 action（支持子节点 tween、mode、font / size / color 等文本属性）
- `js/MovieActionSprite.js`：序列帧精灵 action（动画 / 朝向翻转 / 命中帧 / 子节点 tween）
- `js/SpriteDef.js`：解析序列帧描述 XML（`<sprite>` / `<animation>` / `<frame>`）
- `js/MovieActionChoice.js`：Canvas 内绘制的选择弹层 action（支持子节点 tween / effect，option 可指定 movie 或 clip）
- `js/MovieActionJump.js`：立即跳转到指定 movie 或 clip（无 UI，不阻塞 clip）
- `js/MovieActionMove.js`：移动指定 id 的场景元素（支持 duration 动画和 easing）
- `js/MovieActionRemove.js`：删除指定 id 的场景元素（图片 / 精灵 / 音乐 / 音效）
- `js/MovieActionClear.js`：清空舞台上所有图片 / 精灵 / 音乐 / 音效对象
- `js/MovieLoader.js`：加载 movie XML、模板和 choice option / jump 跳转目标 movie，维护缓存
- `js/MoviePlayer.js`：对应 `CEntityMovie`，管理当前 / 等待 / 并发 movie
- `js/MovieClock.js`：统一主时钟（优先 AudioContext.currentTime，不可用时回退 performance.now）
- `js/MovieRuntime.js`：Web Audio 音频、场景、Canvas 图片 / 精灵 / Choice 绘制等运行时能力（舞台逻辑分辨率 960×540）
- `js/MoviePreloader.js`：收集并预加载 XML 中引用的图片 / 精灵 / 音频资源，提供进度回调
- `js/MovieRecorder.js`：将舞台画面与音频实时录制为视频（WebM / MP4）
- `js/edit.js`：编辑页交互入口
- `js/sprite.js`：序列帧调试页交互入口
- `js/play.js`：全屏播放页入口
- `mv/movie.xsd`：movie XML schema，根节点为 `<movie>`
- `mv/test1.xml`、`mv/test2.xml`、`mv/test3.xml`：示例 movie（每个文件一个 movie，根节点 `id` 与文件名一致，如 `id="test1"`）
- `mv/test4.xml`：选择跳转示例
- `mv/test5.xml`：移动与删除示例
- `mv/test6.xml`：序列帧精灵示例
- `mv/test7.xml`：Tween / 缓动 / Canvas Choice 综合测试
- `mv/story0.xml`：明末MV - 白姊芸的追忆
- `mv/npc.xml`：NPC 图片翻转 / 扭曲 / 抖动效果示例（npl001~npl003）
- `mv/movies.json`：页面 movie 列表
- `assets/`：示例图片和音频
- `assets/sprite_wuchang.png`、`assets/sprite_wuchang.xml`：Q 版角色「无常」序列帧贴图与描述
- `assets/sprites.json`：序列帧 XML 列表（静态部署时的回退清单，调试页优先使用 `api/sprites` 和目录列表）
- `scripts/gen-sprite-wuchang.js`：生成上述序列帧贴图 / 描述的脚本（程序化矢量绘制 + 无头浏览器栅格化）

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

`image` 的 `duration > 0` 时显示指定秒数后移除；缺省或为 0 时图片保持显示，有子节点 `<tween>` 时等待 tween 完成，否则立即完成。图片通过 Canvas 2D 绘制，XML 中的 `x`、`y`、`width`、`height` 使用 960×540 逻辑坐标，舞台会随页面宽度等比缩放。

`label` 同样通过 Canvas 2D 绘制并纳入场景元素管理：

```xml
<label id="caption" text="story0002.png" x="24" y="496"
       font="Microsoft YaHei" size="28" color="#ffffff" duration="5">
  <tween effect="fadeIn" duration="0.5" easing="quadOut"/>
</label>
```

- `text`：显示文本，支持 `\n` 换行；`mode="update"` 更新已有元素时可省略
- `x` / `y`：文本锚点坐标，默认 `align="left"`、`baseline="top"` 时为左上角
- `font` / `size` / `color`：字体族、字号（像素）、颜色，默认字号 24、颜色 `#ffffff`
- `stroke-color` / `stroke-width` / `stroke-opacity`：文字描边颜色、宽度、透明度，默认 `#000000` / `0` / `1`（宽度为 0 不描边）
- `align`：`left` / `center` / `right`；`baseline`：`top` / `middle` / `bottom`
- `width`：最大换行宽度，0 表示不自动换行；`lineHeight`：行高，缺省为 `size * 1.2`
- `bold` / `italic`：是否加粗 / 斜体
- 支持 `duration`、`mode`、`opacity`、`rotation`、`scale`、`scaleX`、`scaleY`、`skewX`、`skewY`、`offsetX`、`offsetY` 及子节点 `<tween>`

## Tween / 缓动 / 入场效果

`image` / `label` / `sprite` / `choice` 支持子节点 `<tween>`，每个 `<tween>` 是 action 的成员对象（不是独立 action）：

```xml
<image id="title" src="assets/logo.svg" x="240" y="60" width="480" height="120">
  <tween property="opacity" from="0" to="1" duration="0.6" easing="cubicOut"/>
  <tween property="offsetX" from="-300" to="0" duration="0.6" easing="cubicOut"/>
</image>

<image id="hero" src="assets/logo.svg" x="240" y="60" width="480" height="120">
  <tween effect="flyIn" direction="left" distance="300" duration="0.8" easing="backOut"/>
</image>
```

- `property` / `from` / `to`：属性动画；`from` 缺省取启动时当前值，`to` 必填
- `effect`：入场/动效预设，支持 `fadeIn` / `flyIn` / `zoomIn` / `spinIn` / `flipInX` / `flipInY` / `shake` / `wobble` / `flashbackIn`
- `duration` / `delay` / `easing`：每个子 tween 独立配置
- `repeat` / `yoyo`：重复次数与往返播放，`shake` / `wobble` 常配合使用
- 支持的属性：`x`、`y`、`width`、`height`、`size`、`strokeWidth`、`strokeOpacity`、`opacity`、`rotation`（角度）、`scale`、`scaleX`、`scaleY`、`skewX`、`skewY`（倾斜角度）、`grayscale`、`sepia`、`blur`、`brightness`、`contrast`、`vignette`、`offsetX`、`offsetY`
- `image` / `label` / `sprite` 支持 `mode="replace|update"`（默认 `replace`）：`replace` 完整替换未写属性回默认值；`update` 只覆盖显式写出的属性，未写属性保留当前值
- 同 id 再次声明会接管已有对象并停止旧 action 的 tween；`mode="update"` 不写子 tween 时表示停止旧 tween、保留当前属性
- `move` 支持 `easing` 属性，例如 `<move target="ball" x="600" duration="2" easing="cubicInOut"/>`

## 音频

`<music>` 和 `<sound>` 与图片 / 精灵一样纳入场景元素管理：

```xml
<clip>
  <!-- 播放音频 2~5 秒（绝对秒数），不阻塞 clip -->
  <music id="bgm" src="assets/music.wav" begin="2" end="5"/>
  <sound id="hit" src="assets/sound.wav"/>
</clip>
<clip delay="3">
  <remove id="bgm"/>
</clip>
<clip delay="5">
  <clear/>
</clip>
```

- `begin` / `end`：音频播放区间，`begin` 为起始秒数，`end` 为绝对结束秒数（不是持续长度）；`end` 缺省或为 0 表示不限制
- `duration`：action 生命周期，`> 0` 时等待指定秒数后停止移除并完成（会阻塞 clip）；缺省或为 0 时启动后立即完成，不阻塞 clip
- 音频会在 `end`、`duration` 到期、自然结束、`remove`、`clear` 或 movie 停止中最先发生的时刻停止
- `loop`（仅 music）：是否循环播放；指定 `begin` / `end` 时在 `begin~end` 区间内循环
- `crossfade`（仅 music）：切换背景音乐时的 gain 交叉淡化秒数，默认 `0.025`（25ms）；设为 `0` 可关闭
- `id`：可供 `remove` 删除；`clear` 会同时清空图片、精灵、音乐和音效
- 音频与动画共用 Web Audio AudioContext 主时钟；暂停/继续同步冻结和恢复
- 页面隐藏时自动暂停播放和音频，恢复可见后继续

## Canvas Choice

`choice` 弹层改为 Canvas 内绘制，因此会被视频录制捕获，并支持子节点 `<tween>` 或 `effect` 属性做入场缓动：

```xml
<choice id="pick" text="请选择操作" effect="zoomIn" scaleFrom="0.7" duration="0.4" easing="backOut">
  <option text="重新播放" clip="start"/>
  <option text="跳转到 test1" movie="test1"/>
</choice>
```

- 弹层与选项支持鼠标 / 触摸点击和 hover 高亮
- 弹层是 Canvas 对象，会出现在编辑器对象窗口中，也受 `clear` / `remove` 管理
- 暂停时入场 tween 自动冻结

## Jump 跳转

`jump` 是无界面的跳转 action：clip 播放到它（或 `delay` 到期）时立即执行跳转，自身立即完成、不阻塞 clip。

```xml
<jump movie="test1"/>
<jump clip="start"/>
```

- 属性：`movie` / `clip`（同时存在时优先执行 `movie`）、`delay`、`id`
- `movie`：中断当前 movie，直接执行新的 movie（会清空等待队列）
- `clip`：自动结束当前 clip，跳转到当前 movie 下指定 id 的 clip；仅未指定 `movie` 时有效
- 需要用户点击选择去向时用 `choice` + `option`，自动流转用 `jump`

## 从指定 clip 开始测试

`play.html` 和 `edit.html` 支持通过 URL 参数 `clip` 指定起始 clip：

```text
play.html?mv=npl&clip=flipInX
play.html?mv=npl&clip=5
edit.html?mv=npl&clip=flipInX
```

- 优先按 `<clip id="...">` 匹配
- 没有匹配到 id 时，按数字序号匹配（从 1 开始，`0` 也表示第一个）
- `edit.html` 还支持 `mv` 参数自动选中对应 movie

## 生成视频

`edit.html` 控制面板中的“生成视频”按钮会从头播放当前选中的 movie，并实时录制舞台画面与音频，播放完成后自动下载视频文件。

- 输出分辨率为 1280×720，帧率 30fps，直接按导出分辨率重绘场景
- 文件格式取决于浏览器 `MediaRecorder` 支持：Chrome / Edge 通常为 WebM（VP9/VP8 + Opus），Safari 可能为 MP4
- 录制期间“停止”按钮会变为“取消生成”，可中止录制
- 依赖浏览器 `MediaRecorder` 与 `canvas.captureStream`；不支持的浏览器会禁用按钮并给出日志提示

## 序列帧精灵

`<sprite>` 播放序列帧动画，`src` 指向序列帧描述 XML，`x`/`y` 为锚点（脚底中心）在舞台上的逻辑坐标：

```xml
<clip>
  <sprite id="hero" src="assets/sprite_wuchang.xml" x="420" y="440" animation="attack"/>
  <sprite id="hero2" src="assets/sprite_wuchang.xml" x="600" y="440" animation="run" facing="left" scale="0.8"/>
  <move target="hero2" x="300" duration="1"/>
</clip>
```

属性：

- `src`：序列帧描述 XML（必填）
- `x`、`y`：锚点（脚底中心）坐标，缺省 0
- `animation`：动画名，缺省使用 XML 的 `defaultAnimation`
- `facing`：`right`（默认）或 `left`，`left` 时水平翻转
- `scale`：缩放倍数，缺省 1
- `loop`：覆盖动画 XML 里的 `loop` 设置
- `duration`：播放时长（秒）；`> 0` 时到期移除并完成；缺省或 0 时，循环动画持续播放（action 立即完成，元素保留），非循环动画播放一遍后停在最后一帧并完成
- `delay`、`id`：同其他 action；`id` 可用于 `move` / `remove`。未指定 `id` 时自动生成不重复的随机 id；指定相同 `id` 且该元素仍在场上时，不重复创建，而是原地更新（替换）已有元素

`assets/sprite_wuchang.xml` 的结构：

```xml
<sprite name="wuchang" texture="sprite_wuchang.png" width="2560" height="1536"
        frameWidth="320" frameHeight="256" anchorX="160" anchorY="240"
        defaultAnimation="wait" flipX="true">
  <animation name="attack" fps="14" loop="false" hitFrame="3" frameCount="8">
    <frame name="attack_0" x="0" y="512" width="320" height="256"/>
    ...
  </animation>
</sprite>
```

- `texture` 相对描述 XML 所在目录解析；`anchorX`/`anchorY` 是单帧内锚点像素坐标
- `hitFrame` 为动作内 0 起始的帧序号；播放到该帧时触发 `movieRuntime.onSpriteHit(detail)` 回调，并在 canvas 上派发 `sprite-hit` 事件（`detail = { id, src, animation, frameIndex, record }`）
- 角色只有一个朝向（默认面朝右），面朝左由 `facing="left"` 水平翻转
- 动作与帧数：`wait`(4) `walk`(6) `run`(6) `attack`(8, hitFrame=3) `hurt`(3) `weak`(4) `dead`(8, 末帧倒地定格) `cast`(6, hitFrame=2)，共 45 帧，8 列 × 6 行，单帧 320×256
- 重新生成贴图 / 描述：`node scripts/gen-sprite-wuchang.js`（需要本机安装 Edge 或 Chrome）
