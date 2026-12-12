# 竞技场网页视觉风格

2026-12-05 起，`apps/arena` 全站统一为**格斗游戏电竞风**。新增页面或面板时沿用这一套，不要另起配色。

## 约定

- 设计变量都在 [style.css](../../apps/arena/src/style.css) 顶部的 `:root` 里：底色 `--bg`，面板 `--panel*`，分隔线 `--line*`，文字 `--text*`，P1 红 `--p1`，P2 青 `--p2`，高亮和排名用金色 `--gold`，字体 `--font-display`、`--font-body`、`--font-mono`。新样式引用这些变量，不写死颜色。
- 双色语义：P1、主按钮、当前导航项用红橙；P2、链接、焦点环用青色；名次、胜场、正式赛季用金色。
- 浮在 3D 画面上的面板（Esc 菜单、对战面板、回放条、分析面板、盲评面板、角色页控制条）共用一组毛玻璃样式，在 style.css 的“浮层面板”一节。新浮层加进这组选择器。
- 内容页（角色首页、角色页、赛事、作品页）用 `:is(#roster, #character, #board)` 共用标题、表格、卡片和元信息标签样式，不要再为单页复制一份。
- 标题用 Bahnschrift 窄体，前面加斜切色条。中文不要用斜体，合成出来的斜体很难看。斜体只用于数字和拉丁字，如连击数、名次、开场横幅。
- 角色卡左侧是名字首字的字标，颜色按作者模型家族取色相（`cardHue`，在 [roster-model.ts](../../apps/arena/src/roster-model.ts)），同一家族颜色一致。

## 布局注意

天梯实时观战或爬塔在同一页返回内容区。若终局「获胜」横幅仍盖在按钮上，检查 [`startPlay` 的释放流程](../../apps/arena/src/play.ts)是否清空横幅及其他对局浮层。内容页也通过 `data-mode` 隐藏这些层。验收时打完一场 BO3，确认结果仍在天梯面板内，横幅为空且下一场按钮可用。

回放页底部从上到下依次是 `#frame-panel`、`#hp-curve`、`#replay-bar`、`#help`，都是 fixed 定位。改其中一个的高度或内边距，要同步调整其余几个的 `bottom`。展开分析面板时，`#duel-bar` 移到左上，给底部腾出位置。

音乐控制条 `#bgm-ctl` 由 [bgm-ui.ts](../../apps/arena/src/bgm-ui.ts) 在第一次放音乐时挂上。如果当时回放条可见，就放进回放条、排在「分析」前面；否则加 `floating` 类，浮在右下角、`#help` 上方。选中的战斗曲序号记在 localStorage 的 `arena.bgm.battle`，曲目表在 [bgm-model.ts](../../apps/arena/src/bgm-model.ts)，加歌只改这个文件。

`#help` 现在是两行，约 36px 高：第一行写键位，第二行写出招方法。它和对战面板的操作说明表都由 [controls.ts](../../apps/arena/src/controls.ts) 生成，键名直接读 `P1_KEYS` / `P2_KEYS`。改键位或出招规则（`packages/sim/src/act.ts`）时，只需要同步改这一个文件，不要在 HTML 里手写操作说明。

赛季页最上面的「总评」柱状图和作品页的五项小条在 [overall-ui.ts](../../apps/arena/src/overall-ui.ts)，用纯 HTML/CSS 画，不引图表库。颜色：战斗 `--p1`，外形 `--p2`，好读 / 好看 / 流畅是 `--gold` 由浅到深；缺数据的段画虚线空框“待评”。

## 3D 画面风格

用 `?look=classic|pbr|toon` 选择角色与舞台的画面风格。战斗、回放、角色页、预览和盲评共用 `createStage` 与 `FighterView`。S3 默认风格为 `pbr`（2026-12-07 用户选定），由 `packages/render/src/look.ts` 管理，候选效果、曝光区间和设备实测见[三种风格对照](../eval/2026-12-07-render-look-comparison.md)。

- 盲评同一批截图使用固定 `--look` 和独立的 `--out` 目录。截图设置写入 `shot-settings.json`，`--only-missing` 按机位、尺寸和风格复用。
- Windows 若遇到截图已输出、命令却在清理 `arena-shots-*` 浏览器临时目录时报 `EPERM`，根因是 Chrome 主进程退出后子进程仍短暂占用配置目录。`captureBlindShots` 已改为等主进程退出并重试临时目录清理。用完整的 `pnpm eval blind-shots` 跑一轮确认退出码及输出张数。
- PBR 需要环境贴图才放开金属度：设备建不起环境贴图时，`effectiveMetalCap` 退回 classic 的 0.75，否则纯金属发黑。`arena_render_preview` 也走默认 PBR，软件渲染下一组 9 张约 32 s，单张远低于 30 s 超时（实测见对照记录的复审补充）。
