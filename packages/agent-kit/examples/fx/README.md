# 光效范例（fx.json）与材质命名约定

四套 v0.9 模板默认角色在 `build.py` 中使用以下材质命名（可用任意合法材质名，只需与 `fx.json` 一致，烘焙后会自动检查是否存在于 `fighter.glb`）：

| 材质名 | 用途 |
|---|---|
| `core_energy` | 武器核心、胸口能量纹或法器发光件（通常开启高自发光） |
| `trim_gold` | 金属镶边或亮色装饰线（常用 `glow: 0` 避免柔和光晕把边缘糊掉） |
| `eye` | 眼部发光件 |

> 说明：
> 1. `glow: 0` 在 `classic` / `toon` 风格下完全不进入 `GlowLayer`；在 `pbr` 风格下全屏 Bloom 仍会对超过亮度阈值的像素生效，想「只发亮不晕」需把 Blender 里的 `emissive_strength` 压低（例如 `≤ 1.2`）。
> 2. 克制系放在最前作为默认参考——好的特效在于重点突出，而不是每个动作都铺满粒子和光源。

## 文件清单

- `restrained.fx.json`：**克制系**——只用 `glow` 与 `materials` 分材质光晕，保持画面干净易读。
- `flame.fx.json`：**火焰系**——`flame` + `smoke` 组合、橙色 `fire` 点光源、拳头/核心 `ramp` 自发光、火球尾烟与光源。
- `electric.fx.json`：**雷电系**——`electric` 粒子、手臂折线电弧、命中向对手放电（`to: "opponent"`）、蓝白 `burst` 命中光源与雷球电火花。
- `machine.fx.json`：**机巧系**——青白 `electric` / 铜色 `spark`、稳态指示灯与直线推进拖尾。
- `wind.fx.json`：**拳风系**——米白 `spark`、窄月牙拖尾与克制的命中碎光，不使用动态光源。

## 离线生成与预览

从角色已有的 `moves.json` 生成模板，命令会过滤不存在的招式并为投射物招式生成对应的 `projectile` 光效：

```sh
pnpm agent fx-template thunder --moves path/to/moves.json --out path/to/fx.json
```

支持 `thunder`、`flame`、`machine`、`wind`。生成后的文件可直接放进角色目录，使用现有的 `pnpm agent preview <id> --move <slot>` 连拍预览。需要程序化集成时，使用 `createFxTemplate` 和 `planFxTemplatePreview`，它们位于 `packages/agent-kit/src/fx-templates.ts`，预览清单复用同一套 `arena_render_preview` 规划器。

默认模板不引用角色材质，也不会生成 `emissive`，因此没有 `core_energy`、`eye` 或 `trim_gold` 的角色可以直接使用。确认材质存在后再显式传入：

```sh
pnpm agent fx-template thunder --moves path/to/moves.json --materials core_energy,eye,trim_gold --out path/to/fx.json
```

如果目标文件已经有 `fx.json`，生成器会先校验文件，再按招式合并；已有手工招式和材质优先保留，坏文件会拒绝覆盖。
