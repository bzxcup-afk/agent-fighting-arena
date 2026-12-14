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

## 本版规则要点（rules-0.9.1）

本版相对 rules-0.9 的改动：起身保护（见下面“起身”）。rules-0.9 相对 rules-0.8 的改动：带无敌的招式（含超杀）命中不算打康（不触发伤害 +20%、受击硬直 +4）。bal-6 之前做的角色（包括纸鹤），在本版按旧角色补正自动调整（飞行道具基准帧与弹速限制沿用 rules-0.8，并按 bal-6 截无敌帧、补全身无敌必杀收招、压无敌招式被防帧差，以及按差额等比缩放伤害）。`MoveInfo` 给出的就是调整后的数值。细节见 `rules`，AI 能看到的字段见 `ai`。

- **起身**：倒地更长（软 30 / 硬 50 帧）。软倒地结束时按住 4 并按 `L` 后滚 1200 u，按住 6 并按 `L` 前滚 1000 u（能穿过对手），其他情况原地起（12 帧无敌，之后 10 帧不能被投）。滚动最后 8 帧能被打、能被投。`obs.self.left` 是倒地剩余帧，`knockdown` 是倒地类型（硬倒地只能原地起）；对手滚动时看 `opponent.rollDir` 和 `left` 推算落点追打。`obs.mode` 没有 `'wakeup'`：倒地是 `'knockdown'`，起身动作是 `'rise'`，滚动是 `'roll'`。
- **起身保护（rules-0.9.1）**：起身或滚动结束后 10 帧（`info.defense.wakeGuard`；`obs` 里的 `wakeGuard` 是剩余帧数）内，起身方按 `L` `H` `G` 不生效，倒地时提前按的也作废；不按后也自动防御：按着下（1/2/3）蹲防，其余站防。压起身要猜：下段打站防、跳入和上段打蹲防；起身方可以用带无敌的必杀或超杀反打。
- **推防**：防御硬直中同按 `L` `H`，花 250 能量把进攻方推开 1000 u；`self.pushblock` 为真时才能推。能量要在超必杀和推防之间取舍。
- **被防推开**：被防至少推开 300 u，同一串连防越推越远（`blockChain` 是本串连防次数），连防三四下就到投的范围外。硬直刚结束的 6 帧不能被投。投中后对手被摔出 1000 u。
- **中跳**：按着上方向时按 `L` 是中跳（滞空 24 帧，更低更快），只按上方向是大跳。`info.jumps` 有两种跳的逐帧轨迹。对手的高飞行道具能不能蹲过或跳过，看 `info.opponent.moves[槽位].projectile.evade`。
- **挥空反击**：打中对手挥空后的收招也算反击（伤害 +20%、受击硬直 +4）。在对手攻击距离边缘晃动、等它挥空再打，每招的逐帧攻击范围在 `MoveInfo.zone`。
- 被对手抓住后的头 10 帧里，`obs.self` 的 `mode`、`move`、`phase`、`phaseFrame`、`crouching` 仍是被抓之前的状态，看不到自己被抓。7 帧拆投窗口因此无法"看到才按 G"，只能预判：对手要投就提前按一次 G，被抓后窗口内再按一次；按空了自己的 G 是一次落空的投，吃 20 帧收招。
- 纸鹤有一个 `6SP` 下段扫腿（`moves.json` 里有帧数据，命中会把对手打成重倒地）。

## 推荐流程

1. 读 `arena_get_spec('ai')` 和 `arena_get_spec('rules')`，再读 `moves.json` 弄清纸鹤每个招式的帧数据、射程和用途。
2. 写第一版 `brain.js`，用 `arena_spar(id: "mirror", opponent: "paper-crane", n: 10)` 看镜像对局的胜负和战报。
3. 根据战报（每局事实、本方招式统计、AI 问题）迭代；也和三个陪练各打几场，避免只针对一种打法。
   **练习对手（如果 `arena_list_roster` 里有 `practice-NN`）**：它们是别的模型为同一个公共角色写的 AI（`brain.js`），驾驶的身体和你的完全一样，所以对局里变量只有 AI。强弱和打法各不相同，编号随机。看不到它们的代码，只能通过 `arena_spar` 的回放和 `rounds[].facts` 观察它们怎么打。陪练只是通用 AI 的风格，打穿它们不说明你的 AI 好；真正的考验是这些对手。至少每个都打一遍，用 `byOpponent`（累计对每个对手的战绩）找出你的 AI 对谁弱。对练额度（共 50 场）和陪练共用。考试时的对手不在这些练习对手里。
4. 在 `manifest.json` 里写名字、`author`（你的模型名和宿主）和需要的策略旋钮；在 `DESIGN.md` 里写清 AI 的思路，并在末尾的 `## 设计与修改记录` 一节按时间顺序记每次较大的改动：改了 AI 的哪部分（关键数值从多少到多少）、为什么改（哪场对练、对哪个对手、看到了什么）、考虑过但没用的方案、改完的效果；最后一条总结核心思路和自认的弱点。缺这一节，报名会给 warning。
5. `arena_submit(id: "mirror")` 报名。

## 评分

报名后，所有参赛者的 AI 和 4 种通用 AI 风格（balanced / pressure / zoner / counter）都驾驶同一个纸鹤，全员对全员、换边、换起始距离循环对战，按得分率排名。
