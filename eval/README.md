# 评测（P2d-2）

`pnpm eval campaign|tournament|score <配置文件>`：批量运行尝试、循环赛、评分。代码在 `packages/eval/`。

`pnpm eval publish <配置文件> [--out <目录>]`：把已跑完循环赛的战役发布成一个**不可变的版本**（默认 `apps/arena/public`，不进 git）。发布前逐场核对回放里的帧表哈希、AI 哈希与当前作品一致，全部对局的规则、平衡版本、D 一致；有出错场次、作品集合不一致或哈希对不上时拒绝。输出：

- `campaigns/<名>/v<N>/board.json`：排名、作品（含溯源字段）、分项分、每场对局摘要（与 `score` 同口径），以及 `snapshot`（版本号、赛果 id、规则 / 平衡版本 / D、循环赛参数、引擎提交、回放摘要、自助法参数）；
- `campaigns/<名>/v<N>/fighters.json` 与 `fighters/<entryId>/`：每件作品的渲染产物；
- `campaigns/<名>/v<N>/own|generic/<index>.json`：每场回放（去掉了本机路径）；
- `campaigns/<名>/versions.json`、`campaigns/index.json`：版本列表与战役列表；
- **`eval/results/<名>.json`（进 git）**：账本，每个版本一条。

赛果 id 是 board 去掉发布时间、发布者和版本号后的 sha256：同一份赛果在任何机器上重新发布得到同一个 id，不会生成新版本；账本里已有、本机缺文件时按账本的版本号重新生成。新版本生成后要提交账本。版本目录先写到临时目录再整体改名，失败不留半成品，旧版本永不改动。

然后 `pnpm arena`，打开 `http://127.0.0.1:5190/?mode=board&campaign=<名>`。

## 锚点对手（`eval/anchors/`）

锚点是早先几次验收 / 试跑里模型做出的报名作品，**原样冻结**（源文件 + 当时报名时的构建产物 `out/`），每次循环赛都在场：

- 三个陪练已经被打穿（这几件作品对它们都在 95% 以上），不能再区分强弱；
- 不同战役都和同一组锚点打，分数才能跨战役比较。

`anchors.json` 记录每个锚点的来源、模型、宿主和 v2 报名哈希（源文件 + 完整 `out/frames.json`）。`ensureAnchorsBuilt` 每次循环赛前核对哈希，对不上就拒绝开打。

为什么连 `out/` 一起提交：容器构建的 GLB 目前不是逐字节可复现的（同一份源文件多次构建，`fighter.glb` 不同，帧表相同），重新构建会改变 v2 哈希。冻结原产物才能保证锚点就是当时报名、当时对练的那件作品。

### 加新锚点

由用户决定，不自动加入：把报名目录的源文件和 `out/`（`frames.json`、`fighter.glb`、`anim.json`）拷进 `eval/anchors/<id>/`，用 `submissionHash(源文件, 目录, 2)` 算哈希，连同来源、模型、宿主追加到 `anchors.json`。改动锚点会让新旧战役的分数不可比，报告里要写明。

## 题目

- `eval/tasks/public/`：公开题，提交进 git。
- `eval/tasks/private/`：不公开变体题，已加入 `.gitignore`，不提交。
