# 本地对战（P0c）

## 运行

1. 构建角色产物（需要 Blender 4.5，见 `packages/bake`）：`pnpm arena:prepare`（加 `-- --rebuild` 强制重建）
2. 启动：`pnpm arena`，打开 http://127.0.0.1:5190/
3. 选角色：`?p1=paper-crane&p2=brass-ram`

## 模式（URL 参数，或按 Esc 打开菜单）

- `?mode=local`（默认）：本地双人
- `?mode=cpu&p1=paper-crane&p2=spar-pressure`：P1 键盘，P2 由 AI 操控；`p2brain=generic:zoner` 换通用 AI 风格
- `?mode=watch&p1=spar-zoner&p2=spar-counter&seed=7`：AI 对 AI；同一个 `seed` 与 `pnpm fight match … --seed 7` 的对局完全相同
- `?mode=duel[&p1=…&p2=…&p1brain=…&p2brain=…&seed=…]`：**对战台**。选两个角色和各自的 AI（自带 / 通用风格），点"开打"，网页里无界面打完整场（约一秒），自动进回放并开播（空格播放 / 暂停，←/→ 逐帧，A 分析面板）；"再来一场"换种子，"换对手"回到选择面板，"导出记录"存 .json。同一个种子和选择与 `pnpm fight match … --seed N` 逐帧一致。选择会写进地址栏，可以分享。下拉框里是**角色**：本地 `fighters/` 的角色，加上每个已发布战役最新版本里的全部作品（deepseek、grok 等模型做的角色、锚点、基线），按作者分组，战役只作为出处写在尾注里；锚点和基线重复出现时只留一份。战役作品在地址栏里的写法是 `<战役>:<作品 id>`。旧赛季（如 rules-0.3）的作品按当前规则重打，结果可能与当年榜上不同；没发布过的作品不在列表里。Esc 菜单的模式里也有"对战台"。
- `?mode=replay`：把 `pnpm fight` 或 F6 导出的 `.json` 拖进页面；开发时也可以 `?mode=replay&src=/@fs/<绝对路径>`
- `?mode=board&campaign=p2-first[&v=1]`：战役排名页（需先 `pnpm eval publish eval/campaigns/p2-first.json`）。不带 `v` 打开最新版本；页面顶部可以切换版本，旧版本有提示；页面里的回放、外形、Esc 菜单链接都留在当前版本。`set=generic` 切到通用 AI 成绩。只发布了一个战役时，`?mode=board` 直接打开它。
- `?mode=work&campaign=p2-first&v=2&entry=<entryId>[&set=generic]`：作品页。左边是作品的 `DESIGN.md`，右边是帧数据、成本和它在循环赛里实际的招式使用统计，下面是逐个对手的战绩和回放。排名页的作品卡上有入口。回放页下方常驻帧面板（双方当前招式所处帧段、帧数优势、血量与能量）和可点击的血量曲线。
- `?mode=blind&campaign=p2-first`：美术盲评页（需先 `pnpm eval blind eval/campaigns/p2-first.json`）。左右两件匿名作品，"外形"视图同步转台，"招式"视图同步慢放同一个招式；回答两个问题后 Enter 提交。投票存在浏览器里，可导出 / 导入。招式视图不含特效（只看动作本身）。盲性只针对页面与网址：用开发者工具仍可通过作品哈希反查别名，评审时请不要查。
- `?mode=replay&campaign=<名>&set=own|generic&match=<index>`：战役里的一场回放，两边按作品键对上角色（不同作品的角色 id 可能相同）。
- `?mode=preview&campaign=<名>&p1=<entryId>&view=side`：看战役作品的外形。

对战中按 F6 导出回放；回放中：Space 播放 / 暂停，←/→ 逐帧（Shift ×10），[ / ] 上一个 / 下一个命中，F1 判定层。右侧面板解说当前帧之前的最近一次命中：来自哪一帧、哪个部位、碰到受击框还是受击延伸、反击 / 连段 / 增益等规则。

## 特效 fx.json

每个招式最多 3 个发射器和 1 条拖尾，挂在骨骼或挂点上；字段说明见 `packages/spec/src/fx.ts`。

## 键位

| | 移动 | L | H | SP | G |
|---|---|---|---|---|---|
| P1 | W A S D | J | K | L | U |
| P2 | 方向键 | 小键盘 1 / `,` | 小键盘 2 / `.` | 小键盘 3 / `/` | 小键盘 0 / M |

系统键：F1 判定调试层 · F2 暂停 · F3 暂停时步进一帧 · Enter 对局结束后重开。

## 说明

- 画面上的招式动作按模拟的招式帧号逐帧定位，和判定始终对齐；调试层画的是模拟实际使用的判定。
- 渲染层只读模拟状态；所有改动都经过 `LocalMatch.tick → step`。
