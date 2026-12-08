# S3 第 4 步：AI 学会新防守选项（实施计划）

**状态：** 已实现（2026-12-08），结果见[回测第六轮](../../balance/2026-12-05-s3-backtest.md#第六轮ai-学会新防守选项2026-12-08)。`roll` 默认动画在 S3 滚动输入分支里已经做了（`arena_kit/pose.py`）。

**目标：** 赛季计划 §5 第 4 步。AI 能看到 rules-0.6 的起身、滚动、推防，内置通用 AI 会用起身选项、推防、中跳和蹲躲，另做一个探针与冻结锚点对照。

**依据：** [R1 设计 §4b、§4c](../../specs/2026-12-05-s3-spacing-defense-design.md)、[跳跃与控制距离设计 §6、§7](../../specs/2026-12-08-s3-jump-spacing-design.md)、[S3 赛季计划 §5](../../specs/2026-12-07-s3-season-plan.md)。

## 约束

- 锚点和练习池保持冻结，不改（2026-12-08 用户决定）。新打法用 `eval/probes/` 下的探针对照，不进循环赛得分。
- `generic.js` 的新行为只在 `info.rulesVersion === 'rules-0.6'` 时生效。rules-0.5 下随机数消耗顺序和输出逐帧不变。
- 观测新字段在 rules-0.5 下也存在，取默认值（0、null、空数组）。
- 参赛模型看到的说明（SKILL、`arena_get_spec`）留到提示词冻结时改，这里只改代码和类型注释。

## Task 1：观测与 GameInfo（`packages/ai-runtime`）

- `FighterObs` 新增：
  - `left`：计时状态（硬直、倒地、起身、滚动等）的剩余帧数，其他状态为 0。
  - `knockdown`：倒地时为 `'soft' | 'hard'`，其他为 null。
  - `rollDir`：滚动的屏幕方向。
  - `blockChain`：当前连防次数。
  - `pushblock`：此刻按 L+H 能否推防，只看能量、本段是否已用、是否挡的是近身攻击。
- `Observation.events`：推防事件 `{ type: 'pushblock', by: 'self' | 'opponent' }`。自己的按当前帧给出，对手的按延迟快照给出。
- `GameInfo.defense`：rules-0.6 下给出倒地、起身、滚动、推防的数值和输入缓冲帧数，rules-0.5 为 null。
- 测试：
  - 滚动、起身、连防、推防各自的观测值。
  - 对手事件延迟。
  - rules-0.5 的 `defense` 为 null。

## Task 2：遥测（`packages/harness`）

- `StyleStats` 新增四项计数：
  - `pushblocks`：推防次数。
  - `rollsBack` / `rollsFwd`：后滚、前滚次数。
  - `rollPunished`：滚动可被打的最后 8 帧里被打中的次数。
- `probe-brain.ts` 自动带出这些字段。
- 测试：构造推防、滚动并在破绽帧被打的局面，计数正确。

## Task 3：通用 AI（`packages/ai-runtime/brains/generic.js`）

只在 rules-0.6 下生效：

1. **起身**：软倒地剩余不超过 3 帧时决定起身方式：
   - 背后靠墙、对手贴近时前滚；
   - 对手贴近、背后有空间时后滚；
   - 否则原地起。
   - 概率由 `block` 和 `aggression` 推出，不新增旋钮。
2. **推防**：防御硬直中 `self.pushblock` 为真时按概率按 L+H，每多被防一下重新决定一次：
   - 靠墙或连防不少于 2 次时，概率为 0.25 + 0.5 × `block`；
   - 其余情况为 0.1；
   - 满能量时概率减半，多半留给超必杀。
   - 起初的写法是"满能量不推"，结果 400 场只推了 14 次，后来放宽成现在这样。
3. **追打滚动**：按观测延迟推算对手滚动的真实帧和落点：
   - 能在最后 8 帧打到就出招；
   - 否则向落点走。
4. **中跳和躲飞行道具**：
   - 1,100–1,700 u 按 `jump` 旋钮的概率中跳接近；原有大跳仍在 1,600–2,600 u。
   - 来弹按 `evade` 判断：能蹲躲就蹲；能跳过且时机合适就跳，躲法同 `silk-fox-hop` 探针的 `clearShot`。
- 测试：
  - rules-0.5 下与改动前逐帧一致（同种子、同对手，比较输入序列）。实际做法：用临时脚本比对 80 场回放，结果记在回测第六轮，没有留成常驻测试。
  - rules-0.6 下单元局面：倒地时按方向 + L、硬直中按 L+H、对手滚动时追打、高飞行道具时蹲下。
  - 整场无超时、无异常。

## Task 4：探针与对照

- `eval/probes/silk-fox-s3/brain.js`：在 `silk-fox-hop` 上加起身、推防、追打滚动。
- 用 `probe-brain.ts` 对 5 个锚点对照原大脑。
- 用 generic 新旧两版对锚点各打一遍，记录得分率和新计数。
- 结果写进[回测记录](../../balance/2026-12-05-s3-backtest.md)和项目记忆。
