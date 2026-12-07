# Web 端部署指南：Cloudflare Pages + Cloudflare R2（方案 A）

本文档说明如何将 `apps/arena` 静态网页部署到 **Cloudflare Pages**，并将体积庞大的战役产物（`campaigns/`）拆分到 **Cloudflare R2**，实现免费、免运维的公网可玩站点。

## 架构概览

| 内容 | 托管位置 | 典型体积 | 说明 |
|---|---|---|---|
| 前端代码 + WASM + 舞台 GLB + `fighters/` + `bgm/` + `custom/` | Cloudflare Pages | ~25 MB（几十个文件） | 由 `vite build` 输出到 `apps/arena/dist/`；设置 `VITE_DATA_BASE` 时自动跳过 `public/campaigns/` |
| 战役产物 `campaigns/`（榜单、参赛作品 GLB、回放 JSON） | Cloudflare R2 | ~103 MB（仅 S1/S2 最新版） | 通过 `VITE_DATA_BASE` 环境变量指向 R2 公网域名，前端在 `load.ts` 自动重写 `/campaigns/*` |

> 本地开发 `pnpm arena` 不设置 `VITE_DATA_BASE` 时，行为与之前完全一致，继续直接读取 `apps/arena/public/campaigns/`。

---

## 第一步：配置 Cloudflare R2（存放战役产物）

1. 在 Cloudflare 控制台进入 **R2 Object Storage**，创建 Bucket，例如：`agent-fighting-arena-data`。
2. 开启公网访问（二选一）：
   - **推荐（自定义域名）**：在 Bucket 的 `Settings → Public access → Custom Domains` 绑定子域名，例如 `https://data.your-domain.com`。
   - **无域名快速上线**：开启 `R2.dev subdomain`，得到类似 `https://pub-xxxxxxxx.r2.dev` 的地址（注意 `r2.dev` 有速率限制，正式分享建议绑自定义域名）。
3. 在 Bucket 的 `Settings → CORS Policy` 添加以下规则（允许浏览器跨域加载 `json` 和 Babylon `fighter.glb`）：

```json
[
  {
    "AllowedOrigins": [
      "https://your-site.pages.dev",
      "https://your-domain.com",
      "http://127.0.0.1:5190"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 86400
  }
]
```

4. 在 R2 概览页右上角 **Manage R2 API Tokens** 创建一个带 **Object Read & Write** 权限的 Token，记下：
   - `Access Key ID`
   - `Secret Access Key`
   - `S3 API Endpoint`（形如 `https://<account-id>.r2.cloudflarestorage.com`）

---

## 第二步：同步战役产物到 R2

`sync-r2` 已内置零依赖 Node 原生 S3 SigV4 并发上传器（**无需安装 AWS CLI**；如需改用 `aws s3 sync` 可加 `--aws-cli`）。先在终端配置 R2 凭证，再用 `--dry-run` 预检体积：

```powershell
$env:AWS_ACCESS_KEY_ID     = "<你的 R2 Access Key ID>"
$env:AWS_SECRET_ACCESS_KEY = "<你的 R2 Secret Access Key>"
$env:AWS_DEFAULT_REGION    = "auto"
$env:R2_BUCKET             = "agent-fighting-arena-data"
$env:R2_ENDPOINT           = "https://<account-id>.r2.cloudflarestorage.com"

# 1. 预检：只同步正式赛季 S2 / S1 的最新版本（约 103 MB，3264 个文件）
pnpm --filter @arena/app sync-r2 -- --campaigns "s2-champion,s1-champion" --latest-only --dry-run

# 2. 正式上传（版本化目录自动设置 1 年不可变缓存，index/versions/art 设置 60 秒短缓存）
pnpm --filter @arena/app sync-r2 -- --campaigns "s2-champion,s1-champion" --latest-only
```

> - 去掉 `--latest-only` 可同步全部历史版本；加上 `--include-blind` 可一并同步盲评目录。
> - 后续发布新版本（如 S3 或 S2 v16）后，重跑上面的 `sync-r2` 命令即可增量同步，无需重传未变化的文件。

---

## 第三步：构建前端并部署到 Cloudflare Pages

> 推荐使用 **本机构建 + `wrangler pages deploy` 直传**：因为 `fighters/` 与 `custom/` 产物需要本机 Blender 烘焙后经 `pnpm arena:prepare` 准备，而 Cloudflare Pages 构建容器里没有 Blender。

```powershell
# 1. 确保本机公共角色与定制角色产物是最新的
pnpm arena:prepare

# 2. 指定 R2 公网基址，构建前端（自动排除 public/campaigns/）
$env:VITE_DATA_BASE = "https://data.your-domain.com"
pnpm --filter @arena/app build

# 3. 首次使用前登录 Cloudflare
npx wrangler login

# 4. 推送到 Cloudflare Pages（首次会自动创建项目）
npx wrangler pages deploy apps/arena/dist --project-name agent-fighting-arena
```

部署完成后，Cloudflare 会返回一个 `https://agent-fighting-arena.pages.dev` 地址（也可绑定自己的主域名）。记得把最终线上域名填回第一步 R2 的 `CORS Policy -> AllowedOrigins`。

---

## 本地模拟方案 A 端到端验证（可选）

上云前可在本机用两个端口模拟「Pages 主站 + R2 跨域存储」：

1. 将筛选后的战役产物导出到本地临时目录：
   ```powershell
   pnpm --filter @arena/app sync-r2 -- --campaigns "s2-champion,s1-champion" --latest-only --stage-dir E:/tmp-r2
   ```
2. 用带 CORS 头的静态服务在 `http://127.0.0.1:5199` 托管 `E:/tmp-r2`（例如 `npx http-server E:/tmp-r2 -p 5199 --cors`）。
3. 设 `$env:VITE_DATA_BASE = "http://127.0.0.1:5199"` 后运行：
   ```powershell
   pnpm --filter @arena/app build
   pnpm --filter @arena/app exec vite preview
   ```
4. 浏览器打开 `http://127.0.0.1:5190`，依次检查：
   - 角色页（公共角色、定制角色、S2 参赛角色 3D 预览）
   - 对战页（本地双人、人机对战——验证 QuickJS `.wasm` 在生产构建中正常运行）
   - 赛事页（S2 总评榜、单局回放、BGM 播放）
