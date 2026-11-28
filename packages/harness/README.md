# @arena/harness —— 无画面对战

## 命令

- 单场：`pnpm fight match fighters/paper-crane fighters/brass-ram --brain1 generic:zoner --brain2 generic:pressure --seed 7 --out runs/one.json`
- 循环赛：`pnpm fight batch fighters/paper-crane fighters/brass-ram --styles balanced,pressure,zoner,counter --repeats 9 --startX 1500,2500 --workers 4 --out runs/batch`
- 复现：`pnpm fight verify runs/one.json [--fighter-dir <目录>]...`（或 `runs/batch/matches/<k>.json`）

`--brain` 的写法：不写 = 角色自带的 `brain.js`（没有就用通用 AI 均衡风格）；`generic` / `generic:<balanced|pressure|zoner|counter>`；或者一个 `.js` 文件路径。

## AI 接口（摘要，完整见 spec §6）

    export function init(info) {}              // 可选；info = { side, delay, self, opponent, rules }
    export function decide(obs, memory, strategy, rng) {
      return { dir: 6, buttons: ['L'] };       // dir 是相对方向：6 前进、4 后退/立防、1 蹲防
    }

- `obs.self` 是当前帧；`obs.opponent` 和 `obs.projectiles` 是 `obs.delay`（默认 10）帧之前的。
- 每帧预算 20 个中断计数（约几万次简单操作），超出这一帧按中立处理；内存 16 MB。
- 没有 `Date`、网络、文件；`Math.random` 与 `rng.next()` 是同一条带种子的序列。
- sim 只认按键"按下"的那一帧：想连续出同一招，中间要松开一帧。

## 千局验收记录

- 日期：2026-11-26
- 命令：`pnpm fight batch fighters/paper-crane fighters/brass-ram --styles balanced,pressure,zoner,counter --repeats 9 --startX 1500,2500 --workers 4 --seed 1 --out runs/p1a-1k`
- 场数：1008 场（8 个参赛者 × 7 个对手 × 2 种起始距离 × 9 次重复）
- 用时与吞吐量：251.6 秒（4.0 场/秒，4 workers）
- 出错与 AI 统计：出错场次 0；AI 超时 0、异常 0、非法输出 0
- 回放抽查：`pnpm fight verify runs/p1a-1k/matches/517.json` 通过（184 个检查点，10982 帧）

## 标准陪练（P1b）

`fighters/spar-pressure`（铁犀，压制型）、`fighters/spar-zoner`（灯笼术士，控距型）、`fighters/spar-counter`（竹影，防反型）。
它们没有 `brain.js`，由通用 AI 驱动，风格写在各自 `manifest.json` 的策略旋钮里（AI 名显示为 `generic:manifest`）。

## P1b 批量验收记录

- 日期：2026-11-26
- 命令：`pnpm fight batch fighters/paper-crane fighters/brass-ram fighters/spar-pressure fighters/spar-zoner fighters/spar-counter --repeats 6 --startX 1500,2500 --workers 4 --seed 1 --out runs/p1b`
- 场数：240 场（5 个角色 × 4 个对手 × 2 种起始距离 × 6 次重复）
- 用时与吞吐量：85.9 秒（2.8 场/秒，4 workers）
- 出错与 AI 统计：出错场次 0；AI 超时 0、异常 0、非法输出 0
- 排名（胜率 = `(胜 + 平/2) / 场次`）：
  1. `spar-zoner`：81.3%（胜 78 平 0 负 18）
  2. `spar-counter`：60.9%（胜 58 平 1 负 37）
  3. `spar-pressure`：42.2%（胜 40 平 1 负 55）
  4. `paper-crane`：41.7%（胜 40 平 0 负 56）
  5. `brass-ram`：24.0%（胜 23 平 0 负 73）
- 回放抽查：`pnpm fight verify runs/p1b/matches/120.json` 通过（245 个检查点，14682 帧）

## 平衡（P1d）

- 赛季 0 基线：平衡版本 `bal-0`，反应延迟 D = 10（用户裁定，见 `docs/balance/p1d3-report.md`）。`bal-1` 未发布（P1d 的参数存档在 `docs/balance/bal-1-rejected.json`）；两个"飞行道具 + 控距"离群候选是已知问题。
- 工具：探测 `pnpm balance probe --bal bal-0 [--mode single|per-pair]`（发布门槛是"离群候选"为 0：同一份 AI 对全部陪练平均胜率 > 85%）；反应延迟研究 `pnpm balance reaction`；校准 `pnpm balance calibrate [--criterion outlier|dominant]`（缺省只调成本、3 轮）。流程见 `docs/balance/PROCESS.md`。
