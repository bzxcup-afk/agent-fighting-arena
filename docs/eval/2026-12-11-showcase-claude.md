# Claude showcase 验收

验收于 2026-12-12 在本地 Windows 环境完成。Claude 使用自己的 AI，雷牙使用通用压制 AI。规则为 `rules-0.8`，种子为 `42`。雷牙以 2–1 获胜，8,258 帧的 138 个回放检查点全部一致。双自带 AI 另跑过一场，同种子 0–0，双方几乎没有接触，因此用通用压制一侧采集动作画面。

## 构建与登记

- 原始 PMX 有 75,474 个顶点、103,317 个三角面、849 根骨。拟合比例为 `1.024784`。保留 23 条链、64 根装饰骨，包括头发的 `hair_root`、`houfa_root` 和裙摆的 `qunhua_r1`、`qunhua_l1`，另有 25 条次要链跟随标准变形骨。最终 GLB 含 103,541 个三角面及 23 张图像，最长边为 2048 像素。保留底色、法线、ORM 和眼部自发光。
- 首次构建的 PMX 网格沿对战轴宽 861 mm，标准受击区对应上限为 840 mm。样本网格在该轴收窄 3.5%。雷牙原 `5SP` 在 bal-5 下超出前摇、弹速和总预算约束。样本保留全部招式及原动作姿势，将 `5SP` 调为 25 帧前摇、3 帧生效、44 帧收招，速度 64、半径 100、寿命 75，最终预算 994 / 1000。
- `pnpm docker:image` 下载 pnpm 时遇到 `ENOTFOUND registry.npmjs.org`。逐字节核对依赖锁文件与原镜像一致后，使用已有 `arena-build:4.5.10` 的 Blender 和 Linux 依赖层，覆盖当前仓库源码并记录新指纹。正式构建全程断网。两次构建的 `fighter.glb`、`frames.json` 和 `anim.json` 逐字节一致。GLB SHA-256 为 `2dd413353bcf0010eccd1ac1e5698632384df93af6458fb1ff9a32dd33cb2472`。
- `pnpm arena:prepare` 会先清空网页标准角色目录，再按工具链时间戳触发 Blender 重建。本机没有 Windows Blender，执行时在 `brass-ram` 处中断。以已有的六个标准角色产物恢复网页索引，调用同一个 `prepareCustom` 登记三名定制角色，并通过 HTTP 和网页选人复核 `claude-showcase` 可用。
- 旧角色 `spar-counter`、`iron-tide` 用同一 Blender 版本分别挂载 `802084e` 和当前 kit 重建。每个角色的 `fighter.glb` 与 `frames.json` 逐字节一致。全量 TypeScript 测试 1,536 项、Blender 4.5.10 测试 149 项通过，包含真实 PMX 解析与拟合。另通过 `pnpm typecheck`。

## 浏览器表现

Chrome 在现有 Vite 服务 `127.0.0.1:5191` 上运行，使用 RTX 3060（ANGLE D3D11）和 1440×900 视口。对战用默认 `pbr`，另用 `toon` 模式补拍。下面的截图和回放保存在被 Git 忽略的本机角色目录。

| 项目 | 现象 | 判断 | 下一步 |
|---|---|---|---|
| 体积与加载 | Claude 的 GLB 为 64,125,848 字节（61.2 MiB），Chrome 记录首次请求耗时 1.66 秒，HTTP 200。雷牙为 1.38 MB、0.060 秒。 | 同机加载可用，贴图包是主要下载成本。 | 评估低分辨率贴图副本，复测冷加载。 |
| 双人同屏 | `requestAnimationFrame` 在回放播放中采到 478 帧 / 5.01 秒，平均 95.4 FPS。 | 本次硬件和默认画质下流畅。 | 用同样方法补测集显和移动端。 |
| 姿势与变形 | `5L` 的刺拳和 `5H` 的回旋踢可辨。站姿和刺拳里的肩、腋下连续，手指保持模型原来的张开形状。高踢和倒地时，大腿与裙片有穿插，倒地时裙边压到地面。 | 标准骨架可复用动作，高抬腿及近地姿势仍需修饰衣物权重。 | 先修裙片近髋的权重，再逐帧复拍高踢与倒地。 |
| 惯性与循环 | 受击后前发束向前甩出，倒地时后发随动作横摆，跳跃时裙摆滞后。真实样本步行接缝一度有约 38° 角差。预热后将残差平滑分摊至循环末段，GLB 中 `idle`、`walk_f`、`walk_b` 的 64 条装饰骨旋转轨道首尾一致。耳饰少数帧摆幅仍偏大。 | 循环接缝通过，独立短链仍需调参。 | 单独调小耳饰摆幅，以同样的首尾和极值采样复核。 |
| 描边与 PBR | `toon` 下 11 个 PMX 材质网格均启用 0.008 宽描边，发束和服装边界可分辨。默认 PBR 下腰链与金属饰件有高光，白裙褶纹保留。眼部贴图自发光没有在对战画面形成显眼光晕。 | 两种灯光模式均可用。 | 用同机位对比关闭眼部自发光的版本，确认高光强度。 |
| Alpha | GLB 中有实际透明像素的身体材质为 `MASK`，脸部、前发和长发贴图本身全不透明。对战距离未见明显透明排序错误。 | 该样本只能实测身体材质的裁剪。自动化用带透明贴图的合成 PMX 额外验证了 `MASK`。 | 用带透明睫毛和发梢的另一份模型复测近景边缘。 |

动作截图为[站姿 75 帧](../../custom/claude-showcase/evidence/stand.png)、[刺拳 5L 351 帧](../../custom/claude-showcase/evidence/5L.png)、[回旋踢 5H 1859 帧](../../custom/claude-showcase/evidence/5H.png)、[实时跳跃](../../custom/claude-showcase/evidence/jump.png)、[受击 1269 帧](../../custom/claude-showcase/evidence/hit.png)和[倒地 1715 帧](../../custom/claude-showcase/evidence/down.png)。另有 [PBR 近景](../../custom/claude-showcase/evidence/pbr-close.png)、[描边](../../custom/claude-showcase/evidence/toon.png)、[测量数据](../../custom/claude-showcase/evidence/browser.json)和[回放](../../custom/claude-showcase/evidence/replay.json)。

模型由 SheepyLord 提供（CC BY-NC 4.0），原创角色设计为 ZipZipPipe（CC BY-NC-SA 4.0）。资源和本机截图仅用于非商业展示，样本不进入 Git 或 CrazyGames 的独立资源目录。普通 Vite 构建会复制本机 `public/custom/`，公开部署前需剔除该样本。
