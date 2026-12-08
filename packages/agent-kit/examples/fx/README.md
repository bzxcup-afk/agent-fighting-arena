# 光效范例（fx.json）与材质命名约定

三套范例默认角色在 `build.py` 中使用以下材质命名（可用任意合法材质名，只需与 `fx.json` 一致，烘焙后会自动检查是否存在于 `fighter.glb`）：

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
