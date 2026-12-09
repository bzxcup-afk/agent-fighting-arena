# 人类手操回放

社区玩家提交的人机对局原件（F6 导出），用于复核、对照脚本提炼和以后的高强度 AI 参考。

| 文件 | 来源 | 规则 | 说明 |
| --- | --- | --- | --- |
| `issue-2/human-vs-iron-tide-1496292055.json` | [Issue #2](https://github.com/bzxcup-afk/agent-fighting-arena/issues/2)（dudu1537） | rules-0.5 / bal-2 / D=10 | 人类（s2-champion deepseek-v4.1-flash 作品）2:1 战胜 claude-opus-5-5-xhigh 铁潮 |

- 文件 SHA-256：`5eba4b823e2a363bd4535e330072dccc65f3fcb33c1661010d90b56eb3b66a21`。issue 里两个附件内容完全相同，只保留一份。
- P2 `packHash` 为 `667a51fd…`，与 issue 所述 `eval/results/s2-champion.json` v15 一致。
- 这是 rules-0.5 的对局。用 rules-0.6 重放输入流不会得到同样的结果，复核时必须按文件里的 `rules` 和 `balance` 重演。
- 输入流是针对铁潮的反应。换对手后不能直接按帧回放，要用时先提炼成脚本。
- 作为陪练或提示词材料使用前，注意 S3 提示词已冻结，见 [S3 赛季计划](../../../docs/specs/2026-12-07-s3-season-plan.md)。
