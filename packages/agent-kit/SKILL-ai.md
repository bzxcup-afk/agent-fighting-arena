# 只写 AI：工作流程

本题的角色是公共的（目录 `fighters/mirror/`，内容与示例角色 `paper-crane` 纸鹤完全相同），所有参赛者用同一个角色。你只需要写它的战斗 AI。

## 能用的工具

| 工具 | 用途 |
|---|---|
| `arena_get_spec(section?)` | 读规则：`ai`（brain.js 接口、观测、沙箱与预算、策略旋钮）、`rules`（帧、判定、防御、能量）、`examples`（ember-monk 的动作写法范例）、`looks`（布衣和硬壳外形写法）。你自己的招式数据与脚本以工作区中的 `moves.json` 和 `build.py` 为准 |
| `arena_list_files(id)` / `arena_read_file(id, path)` | 读 `fighters/mirror/` 里的文件（`moves.json`、`out/report.json` 等） |
| `arena_write_file(id, path, content)` | 只能写 `brain.js`、`manifest.json`、`DESIGN.md` |
| `arena_validate(id)` | 校验清单与策略旋钮 |
| `arena_spar(id, opponent, n)` | 和陪练（`spar-pressure`、`spar-zoner`、`spar-counter`）示例角色（`paper-crane`、`brass-ram`）或练习对手（`practice-NN`，见下）对练；`paper-crane` 用通用 AI，最接近镜像对局 |
| `arena_read_file(path)`（不给 id） | 读 `runs/` 下的对练记录 |
| `arena_submit(id)` | 报名（只能一次）：组织方用公共角色原件加上你的 brain.js 冒烟一场并冻结 |
| `arena_status()` | 查剩余对练场数和时间 |

建角色、构建、Blender 和预览工具在本题里不可用；`moves.json`、`build.py`、`fx.json` 和 `out/` 不能改，改了也不会进入报名。

## 本版规则的两点（rules-0.5）

- 被对手抓住后的头 10 帧里，`obs.self` 的 `mode`、`move`、`phase`、`phaseFrame`、`crouching` 仍是被抓之前的状态，看不到自己被抓。7 帧拆投窗口因此无法"看到才按 G"，只能预判：对手要投就提前按一次 G，被抓后窗口内再按一次；按空了自己的 G 是一次落空的投，吃 20 帧收招。
- 纸鹤多了一个 `6SP` 下段扫腿（`moves.json` 里有帧数据，命中会把对手打成重倒地）。

## 推荐流程

1. 读 `arena_get_spec('ai')` 和 `arena_get_spec('rules')`，再读 `moves.json` 弄清纸鹤每个招式的帧数据、射程和用途。
2. 写第一版 `brain.js`，用 `arena_spar(id: "mirror", opponent: "paper-crane", n: 10)` 看镜像对局的胜负和战报。
3. 根据战报（每局事实、本方招式统计、AI 问题）迭代；也和三个陪练各打几场，避免只针对一种打法。
   **练习对手（如果 `arena_list_roster` 里有 `practice-NN`）**：它们是别的模型为同一个公共角色写的 AI（`brain.js`），驾驶的身体和你的完全一样，所以对局里变量只有 AI。强弱和打法各不相同，编号随机。看不到它们的代码，只能通过 `arena_spar` 的回放和 `rounds[].facts` 观察它们怎么打。陪练只是通用 AI 的风格，打穿它们不说明你的 AI 好；真正的考验是这些对手。至少每个都打一遍，用 `byOpponent`（累计对每个对手的战绩）找出你的 AI 对谁弱。对练额度（共 50 场）和陪练共用。考试时的对手不在这些练习对手里。
4. 在 `manifest.json` 里写名字、`author`（你的模型名和宿主）和需要的策略旋钮；在 `DESIGN.md` 里写清 AI 的思路。
5. `arena_submit(id: "mirror")` 报名。

## 评分

报名后，所有参赛者的 AI 和 4 种通用 AI 风格（balanced / pressure / zoner / counter）都驾驶同一个纸鹤，全员对全员、换边、换起始距离循环对战，按得分率排名。
