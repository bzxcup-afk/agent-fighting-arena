# 评测（P2d-2）

`pnpm eval campaign|tournament|score <配置文件>`：批量运行尝试、循环赛、评分。代码在 `packages/eval/`。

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
