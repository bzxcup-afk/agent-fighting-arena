# S3 画面风格对照

2026-12-07 在 S2 v15 的盲评集中，对同一批 17 件作品以 640 × 640、待机第 0 帧、3/4 英雄机位分别拍摄 Classic、PBR 和 Toon。另用「玄汐 · 潮闸守卫」和「铁潮 Iron Tide」核对角色近景和对战，并打开盲评和预览入口。S2 v10 第 411 场回放用同一组画面复核曝光和检查点。[美化方案](../specs/2026-12-07-visual-appearance-upgrade-options.md)

## 画面

| 风格 | 观察 |
| --- | --- |
| Classic | 沿用原有灯光和画面对比。亮暗分界较直接，深色装甲的反光和表面层次比较克制。 |
| PBR | 玄汐的头盔、前臂和腿甲反射更易辨认，铁潮的衣物仍能保留明暗层次。浅色发光件带有轻微光晕，背景较亮。主光位置、双侧轮廓光沿用原布局，环境反射由运行时生成。 |
| Toon | 全景剪影更容易读，浅色衣物和手套边缘区分明显。角色近景仍能看到部分拼接线，初版过重的描边已从 0.012 缩到 0.008。 |

代表样本为玄汐（金属外壳）、铁潮（布裤及半透明材质）、离子先锋（发光饰件）和沉钟·砚九（金属与哑光混用）。以下路径为本机产物。

- 英雄机位总览 `E:/fg-scratch/look/comparison-hero.png`
- 角色近景与大招帧 `E:/fg-scratch/look/comparison-scenes.png`
- 原图 `E:/fg-scratch/look/<classic|pbr|toon>/campaigns/s2-champion/blind/<别名>/shot.png`

| 样本 | 别名 |
| --- | --- |
| 玄汐 · 潮闸守卫 | `baf22f96a9f8` |
| 铁潮 Iron Tide | `dabac06a48a0` |
| 离子先锋 | `64eb900560c1` |
| 沉钟·砚九 | `900464b5cf6e` |

## 截图一致性

17 张 Classic 截图与实施前同机位样本对比，其中 16 张像素完全相同。另一张在 8 位 RGB 上的全图平均绝对差小于 0.001。PBR 再拍 17 张，尺寸、机位和姿态一致。两次拍摄的 SSAO 微小采样差异使全图平均绝对像素差为 0.041 至 0.071（0–255）。同风格补拍用 `--only-missing` 时，17 张已有图全部跳过。

## 浏览器与帧率

Windows、Chrome、WebGL2（ANGLE D3D11）、RTX 3060、100 Hz 显示环境。在 1280 × 720 的练习台实战页面，使用同一组角色，在场景稳定后采样 5 秒实际渲染帧。PBR 的少数帧仍超过 20 ms。

| 风格 | 平均 fps | 帧间隔 P95 | 最长帧间隔 |
| --- | ---: | ---: | ---: |
| Classic | 96.6 | 14.0 ms | 27.1 ms |
| PBR | 94.5 | 15.1 ms | 41.5 ms |
| Toon | 92.8 | 15.0 ms | 27.1 ms |

PBR 在这组样本的平均 fps 和 P95 均达到 60 fps 目标，保留 SSAO 的 0.5 采样比例和 16 个样本。WebGL2 上使用浮点 HDR 中间缓冲，避免 SSAO 提前截掉 Bloom 所需的高光。无对应能力的环境按能力跳过环境贴图或 SSAO。

同一 S2 回放中，大招暗屏第 851 帧和命中闪白第 874 帧在三种风格下均生效。PBR 的曝光从基准 1.10 降到 0.65、再升到 1.70，效果结束后回到 1.10。Classic 与 Toon 的对应数值是 1.00、0.55、1.60。三种风格的回放均通过检查点校验。无效的 `?look=constructor` 与显式 Classic 的预览截图像素一致。Chrome 只报告已有的 `/favicon.ico` 404，渲染和回放未报告 WebGL 错误。

## 复审补充（2026-12-07）

**环境贴图缺失时的回退。** 设备不支持浮点纹理线性过滤（部分移动 GPU、软件渲染）时，`createStudioEnvironment` 不建环境贴图。原先 PBR 仍不压金属度，纯金属会只剩高光、发黑。现在由 `effectiveMetalCap`（`packages/render/src/look.ts`）判断：风格要用环境反射但场景没有环境贴图时，金属度上限退回 classic 的 0.75。

**参赛模型用的预览截图（`arena_render_preview`）。** 用 brass-ram 在无头 Chrome 里拍一整组（三视图 + 6 个招式，共 9 张）：

| 环境 | 风格 | 9 张合计 | 单张平均 | 单张最长 |
| --- | --- | ---: | ---: | ---: |
| 无头，GPU（RTX 3060，ANGLE D3D11） | PBR | 8.7 s | 0.89 s | 1.8 s |
| 无头，GPU | Classic | 8.1 s | 0.83 s | 1.5 s |
| 无头，`--disable-gpu`（SwiftShader） | PBR | 32.2 s | 3.48 s | 3.7 s |
| 无头，`--disable-gpu` | Classic | 13.2 s | 1.38 s | 1.6 s |

两种环境都支持浮点线性过滤，环境贴图正常建立；软件渲染下的 PBR 画面与 GPU 一致，金属没有发黑。软件渲染下 PBR 慢约 2.4 倍，单张最长 3.7 s，远低于 30 s 的超时。结论：预览不单独指定风格，参赛模型看到的画面与评委一致。脚本在仓库外 `E:/fg-scratch/look-probe/probe.mts`。

## 复现

启动竞技场 Vite 服务，然后对每个风格分别执行 `pnpm eval blind-shots eval/campaigns/s2-champion.json --url http://127.0.0.1:5193 --look <风格> --out E:/fg-scratch/look/<风格>`。没有本地盲评索引的输出目录会读取正在运行的站点的索引。`--only-missing` 会检查已有图的机位、尺寸和风格是否相同。

2026-12-07 用户选定 PBR 为默认风格。S2 本地盲评目录的 17 张截图已统一重拍为 PBR，旧图存放在 `E:/fg-scratch/look/s2-shots-before-pbr-default`。既有投票继续按投票时所看到的画面记录，换图前后已核对投票和索引文件的哈希。
