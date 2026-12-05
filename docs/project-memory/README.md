# AI 格斗项目记忆

这里按主题保存跨会话需要复用的项目知识。新增主题文档后，在本页添加链接，并说明什么时候需要阅读。

## 项目入口

- 制作 AI 格斗系列短视频、调用 Google Flow（`Omni 1.2 Flash`）或用本机 Breeze TTS 2 统一配音时，查阅[视频制作与角色音色长期约定](video-production.md)与机读配置 [voice-profiles.json](../../videos/voice-profiles.json)。

- 新增战斗背景、替换擂台或设计场景题时，查阅[模块化战斗场景设计](../specs/2026-12-03-modular-stages.md)。场景离线导出 GLB，宿主统一控制相机与角色光照，便于同一回放换景和跨作品比较。

- 规划角色生成工具、动作预览或骨架扩展时，查阅[生成角色的战斗表现力评估](../eval/2026-12-03-fighter-expressiveness.md)，其中记录了现有限制和下一批对照试验建议。

- 跑付费战役（尤其 grok）之前，查阅[跑付费战役前的检查](campaign-runs.md)：改了 `packages/` 必须重建构建镜像，以及省额度的做法。
- 准备开源、上线网站或设计让外部玩家报名参赛时，查阅[开源与公开报名](open-source.md)。
- 修改格斗规则、角色包格式或平衡约束前，查阅 [v0.3 设计规格](../specs/2026-11-25-agent-fighting-arena-design-v0.3.md)。
- 追溯 P0a 核心模拟器与角色包校验的实现范围、测试目标时，查阅 [P0a 实施计划](../plans/2026-11-25-p0a-core-sim-spec.md)。
- 审查 Blender 导出、动作采样或角色构建失败时，查阅 [P0b 烘焙验证记录](P0B_BAKE.md)。
- 导入已有报名包做网页回放时，把角色放进 `fighters/`。[`arena:prepare` 会清空并重建网页角色目录](../../apps/arena/scripts/prepare.ts)。校验旧回放时使用与记录哈希相符的 `moves.json` 和 `frames.json`，回放入口见[竞技场说明](../../apps/arena/README.md)。
- 修改竞技场网页样式、新增页面或面板时，查阅[竞技场网页视觉风格](arena-ui-style.md)：统一的设计变量、双色语义和回放页底部布局。
