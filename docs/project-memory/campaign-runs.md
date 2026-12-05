# 跑付费战役前的检查（构建镜像、额度）

## 改了工具就要重建构建镜像

战役里模型调用的 `arena_build` / `arena_render_preview`，Blender 跑在 Docker 镜像 `arena-build:4.5.10` 里。镜像打包时把 `packages/` 整个拷进去（见 `docker/build/Dockerfile`），之后不会自动更新。

- **只要改了 `packages/`（blender-kit、bake、agent-kit 等），开跑战役前必须运行 `pnpm docker:image` 重建。** Blender 安装包缓存在 `docker/cache/`，重建不用联网，约 1 分钟。
- Docker Desktop 装在 `E:/Docker`，平时不开；用前先启动 `E:/Docker/Docker Desktop.exe`。
- 战役开跑时会核对镜像标签里的 `packages/` 指纹，和当前代码不一致就拒绝开跑（2026-12-04 加入）。

**为什么：** 2026-12-03 的 ab2 战役用的是 12-02 打的旧镜像，而表现力第一、二批已合入 main。模型拿到的说明文档是新的（提示里有 `kit.legs`、`lock=`、`smooth`），实际构建环境却是旧的，grok 连续报 `has no attribute 'legs'` / `'pose_from'`、`unexpected keyword argument 'smooth'`，只好自己写降级代码。这批 6 次 fighter 尝试（约 $16）因此不能当“新工具”对照组。

## 战役跑在会变动的目录上

战役每次尝试都读启动目录的现行代码。跑的过程中往该目录合并代码，后面的尝试就会拿到不同的工具（ab2 的 deepseek 就跨了第一批的两次合并）。对照实验应在固定提交的独立工作树里跑；跑的期间不要往启动目录合并。

## 省 grok 额度

grok 用量按尝试计（`attempt.json` 的 `usage`）。参考：fighter 题每次约 90–115 轮、$2.2–2.9；mirror 题约 30 轮、$0.7–1.1。花费主要随轮数涨（每轮重读整个上下文）。

- 开跑前先用便宜模型（deepseek）跑 1 次确认环境（镜像、公共角色构建产物、练习池），再跑 grok。ab1 的 grok 6 次（约 $7）全部没提交、ab2 首轮 12 次因 402 失败，都是环境问题。
- 只跑实验需要的组：表现力实验不需要 mirror 题，也不需要“带练习池”组。
- 已有的同版本数据直接复用（如 r05-fighter 当旧工具对照），不重跑。
- 不测 AI 时把 `spar` 上限调低（如 50 → 15）；陪练次数多，轮数就多。
