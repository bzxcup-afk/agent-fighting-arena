# 视频制作与角色音色长期约定

2026-12-03 · 适用于 AI 格斗竞技场系列短视频（开场 AI 拟人短剧 + 工作台实机战斗剪辑）。

## 核心决策

### 1. 角色视觉设定来源（统一标准）
- **决策**：AI 拟人角色统一采用开源设定集 [`lmy414/ai-chan-sheets`](https://github.com/lmy414/ai-chan-sheets/tree/main) 的官方规范设定。
- **用法**：上传给 Google Flow 做多图参考（素材生视频）时，**优先使用单人纯净白底全身立绘**（如 `原图_立绘_鲸鱼女仆.png`、`A01_三视图_正面_原设定修正.png`），不要直接把带“正面/左侧/背面”中文文字网格的三视图拼板当主参考图，以免干扰画面构图。
- **原因**：社区公认辨识度高（如 DeepSeek 娘的鲸鱼鳍耳、环状呆毛、女仆装与蓝鲸尾；Grok 娘的金发双马尾、新月尖冠、蝙蝠翼飘带、酒红立领与 `Ø` 徽记黑金裙），且各角色画风完全统一，不易出戏。

### 2. Google Flow 模型与点数策略
- **模型选择**：**统一使用 `Omni 1.2 Flash`**（`16:9` 横屏、`输出数量 x1`）。
- **排错经验**：
  - **现象**：使用 `Veo 3.1 - Fast` 挂载双角色参考图并附带中文对话提示词时，任务报错 `音频生成失败，请尝试使用其他提示或发送反馈`（20 点自动退回）；同时 Flow 界面标注 `Veo 3.1 - Fast / Quality` 与 `Omni 1.1 Flash` 将于 2026-12-05 停用。
  - **根因**：旧版 Veo 3.1 在多图参考 + 中文语音同步生成路径上不稳定且即将下线。
  - **修复与验证**：切换至 `Omni 1.2 Flash` 后一次性成功生成 8 秒 16:9 视频（基础消耗 24 点），角色外观几乎 100% 还原，可直接在 Flow 中一键点击「1080p 已高清重塑」无额外失败风险下载 1080p MP4（见 [shot01_arguing_1080p.mp4](../../videos/ep01-deepseek-vs-grok/clips/shot01_arguing_1080p.mp4)）。
  - **跨镜头无缝续写技巧**：Flow 当前编辑页无直接 Extend 按钮时，把前一个镜头拖到最后一帧（如 `0:08`）点击 **「保存快照」**，再切到 **「视频 → 帧」** 模式将该快照设为 **「开始」帧**，用 `Omni 1.2 Flash` 即可 100% 接住上一镜头的场景和角色位置无缝续拍（已验证于 [shot02_hands_pickup_1080p.mp4](../../videos/ep01-deepseek-vs-grok/clips/shot02_hands_pickup_1080p.mp4)）。
- **浏览器操作注意点**：Antigravity 内置浏览器对 `flow.google.com` 的自动 `<input type="file">` 上传受安全策略拦截，需由用户手动拖拽/上传参考图进项目素材库一次；入库后同一项目内所有后续镜头均可由代理直接勾选复用。

### 3. 长期声音设定与 Breeze TTS 2 统一配音
- **决策**：所有 AI 拟人角色与男声创作者旁白的长期音色配置，统一保存在 [videos/voice-profiles.json](../../videos/voice-profiles.json)，由本机 **Breeze TTS 2** 统一合成配音，保证跨镜头、跨期数音色稳定不漂移。
- **本机环境**：
  - WSL 发行版：`BreezeTTS`
  - 推理源码：`D:\tools\breeze-tts`（WSL 路径 `/mnt/d/tools/breeze-tts`）
  - 模型权重：`D:\models\breeze-tts-2`（WSL 路径 `/mnt/d/models/breeze-tts-2`）
  - 手动启动：`D:\tools\breeze-tts\Start-BreezeTTS.ps1` 或 WSL 内 `/mnt/d/tools/breeze-tts/start-local.sh`
  - 本地 HTTP API：`http://127.0.0.1:7860`（`/health`、`/v1/audio/speech`、`/v1/audio/speech/batch`）
  - 音视频合成：本机已安装 `ffmpeg` / `ffprobe`（PATH 可直接调用）
- **音色锁定机制（Anchor Voice）**：
  - 每个角色（`narrator_male`、`deepseek`、`grok` 及后续扩展角色）在 `videos/voice-profiles.json` 中固定保存 `instruction`、`seed`、`cfg_scale`、`speed_ratio` 与专属锚点路径 `videos/voice-anchors/<id>.wav` + `anchor_text`。
  - 首次通过 Breeze TTS 2 试听定稿 3~6 秒的锚点语音并落盘后，以后所有期数调用 Breeze TTS 2 时均成对传入 `ref_audio` + `ref_text` + `instruction`，确保长期保持完全一致的音色。
- **与 Flow 音频的配合**：
  - 创作者旁白镜头（如“下场来较量一番！”+“我设计了一个 AI 格斗竞技场”）统一走 Breeze TTS 2 的 `narrator_male`，Flow 端只负责动画和环境/动作音效（或开启无声模式），避免 Flow 随机变声。
  - 角色对白镜头：若 Flow 原声满意可直接保留；若需要跨期严格统一声线，后期用 `ffmpeg` 静音/压低 Flow 人声轨并替换为 Breeze TTS 2 对应角色配音。
- **排错经验（WSL2 启动 OOM）**：
  - **现象**：启动 `Start-BreezeTTS.ps1` 时在 `model.to(device)` 报 `torch.OutOfMemoryError: CUDA out of memory ... GPU 0 has 12.00 GiB of which 5.24 GiB is free`，但 `nvidia-smi` 显示显存充足。
  - **根因**：`C:\Users\37060\.wslconfig` 设了 `memory=4GB`、`swap=2GB`（共 6 GB），与 `docker-desktop` 共用同一 WSL2 虚拟机；且 Windows 16 GB 主机内存余量不足 1 GB 时，WDDM 显存提交会触发 OOM。
  - **修复**：启动 Breeze TTS 2 前先退出 `Docker Desktop` 并释放约 2–3 GB 系统内存（或按需调大 `.wslconfig` 的 `memory`/`swap` 后 `wsl --shutdown`），再运行 `D:\tools\breeze-tts\Start-BreezeTTS.ps1`。
- **许可提醒**：本机 Breeze TTS 2 模型权重受原模型单独许可约束（研究与非商业用途，详见 `E:\video_pipeline\docs\BREEZE_TTS_2_INTEGRATION.md`），公开商用前需注意核对。

### 4. 网页实机录屏与原声战斗音效合成
- **现象**：Playwright `recordVideo` 只采集画面，不会录制浏览器 `WebAudio` 输出的游戏打击/格挡/超必杀/KO 音效；且直接从网页对战页开打使用默认起手距离，战局走势可能与历史赛事 JSON（如 `own/3.json`）不同。
- **规范做法**：
  1. 用 [record_arena_ep01.mjs](../../videos/scripts/record_arena_ep01.mjs) / [record_arena_ep02.mjs](../../videos/scripts/record_arena_ep02.mjs) 录制角色转台/三视图/招式与实战录像后，**先抽帧核对实际每局胜负与 KO 时间点**，再写解说词与时间轴（正式赛季对局优先用官方回放 URL `?mode=replay&campaign=<season>&v=2&match=<id>&hidenav=1`）。
  2. 用 [render_fight_sfx.mjs](../../videos/scripts/render_fight_sfx.mjs)（或已集成的 `record_arena_ep02.mjs`）调用网页内真实 `soundCues(w)` 与 `OfflineAudioContext` 离线渲染逐帧对齐的 48kHz 原版打击音效 WAV，并在合成脚本里按第 1 局起始时间偏移后配合 `sidechaincompress` 侧链闪避混入解说音轨。

### 5. FFmpeg 多段合成音画同步规范（防声音提前漂移）
- **现象**：第二期初版成片在后半段（角色对比、实战音效/解说、Claude 彩蛋）出现整段音轨比画面提前约 `3.8s`，但单独播放对应分段文件时音画却完全对齐。
- **根因**：
  1. `seg03_falcon.mp4` 与 `seg04_warden.mp4` 使用 `-loop 1` 叠加静态立绘 `overlay` 且未设置 `-t` 与 `overlay=...:shortest=1`，仅依赖外层 `-shortest` 截断，导致这两段视频流比音频流分别多出 `1.87s` 和 `1.97s`。
  2. 最终合并使用 `ffmpeg -f concat`（concat demuxer），按各段音视频流各自长度顺接，前两段累计的 `-3.84s` 音画差值全部传导至后续所有分段，导致后半段声音提前。
- **修复与规范**：
  1. 所有带 `-loop 1` 静态图叠层的分段必须给图片输入指定 `-t <dur>`、在 `overlay` 上加 `shortest=1`，并对视频流做显式 `trim=0:<dur>,setpts=PTS-STARTPTS`。
  2. 最终多段拼接**一律改用 `filter_complex` 的 `concat=n=<N>:v=1:a=1` 滤镜**（而非 `-f concat` demuxer），强制每段交界处视音频 PTS 同步归零对齐。
  3. 合成完毕后必须用 `ffprobe` 检查每一段与成片的 `dur(A) - dur(V)`，并**从最终成片本身**抽查中后段转场点音画同步，不能只抽查未拼接的中间分段。
