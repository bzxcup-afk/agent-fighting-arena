# 离线构建镜像（`arena-build:4.5.10`）

## 镜像内容

- 基础镜像：`node:24-bookworm-slim`
- Blender：`4.5.10` Linux x64（安装至 `/opt/blender`，`ARENA_BLENDER=/opt/blender/blender`，`PYTHONHASHSEED=0`，SHA-256：`198a4248b38899af661aa9241cebd746394eaddbfafbeb53152440de80b118f7`）
- 仓库依赖：`pnpm install --frozen-lockfile --filter @arena/bake... --filter @arena/agent-kit...`
- 运行用户：非 root 用户 `node`

## 构建与校验

```bash
pnpm docker:image
```

构建脚本 [scripts/docker-image.mjs](../scripts/docker-image.mjs) 会：
1. 从 `https://download.blender.org/release/Blender4.5/blender-4.5.10.sha256` 下载官方校验文件；
2. 下载 `blender-4.5.10-linux-x64.tar.xz` 至 `docker/cache/`（已忽略，不进 git）并校验 SHA-256；
3. 使用 `docker/build/Dockerfile` 构建镜像 `arena-build:4.5.10`。

## 为什么运行时断网

`arena_build`、`arena_submit` 与 `blender_exec` 会执行角色包中的任意 `build.py` 代码。容器运行时强制使用 `--network none`、只读挂载源码（构建模式）或仅挂载工作区（会话模式），防止角色代码访问外网或宿主文件系统。
