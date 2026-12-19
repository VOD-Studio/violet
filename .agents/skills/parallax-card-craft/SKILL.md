---
name: parallax-card-craft
description: Design and produce layered 3D parallax trading cards (with RGB zone depth masks, inpainted distant backgrounds, animated sprite sheets, flip-side looping videos, and BGM/SFX) for Violet's lucky-draw booster pack renderer. Use whenever creating new card themes, anime/AI persona packs, video-backed flip cards, or slicing raw artwork into WebGL2 parallax asset bundles.
---

# Parallax Card Craft — 3D 分层视差与动态收藏卡制作指南

本技能沉淀生产级 3D 视差全息收藏卡（对标 `parallax-cards-jade` 与实感拆卡包）的完整素材生产、分层切片、动态视频、音效/BGM 装配与渲染接入规范。

## 何时使用

- 新增一整套主题卡包（如「大模型 AI 娘」「节日限定」「项目纪念卡」）；
- 把单张原画加工为 **真分层视差资产包**（`art` + `zones` RGB 深度分区图 + `distant` 补洞远景层）；
- 为卡片接入 **动态元素**（透明序列帧精灵表 `sprite`、正面动态循环视频、翻转背面播放的视频 `backVideo` 或卡包 BGM/SFX）；
- 扩展或排查 `web/src/features/lucky-draw/` 中的 WebGL2 视差与双面翻转渲染。

## 标准资产包结构（Card Asset Bundle）

每张高阶收藏卡支持从「单张原画」平滑升级到「全动态多资产包」，所有路径放入 `web/public/assets/lucky-draw/` 或经后台 `/admin/draw` 上传至媒体库：

| 资产字段 | 格式与建议规格 | 作用与必选性 |
| :--- | :--- | :--- |
| `art`（主图） | WebP / JPG，`600×900`（2:3），≤ 180KB | **必选**。正面完整高清原画（构图要求见下文）。 |
| `zones`（深度分区图） | PNG（无损 RGB），`600×900` | **推荐**。`R` = 前景主角掩码，`G` = 中景轮廓/羽化，`B` = 远景纵深场；Shader 据此做无撕裂遮挡视差。 |
| `distant`（补洞背景层） | WebP，`600×900` | **推荐**（与 `zones` 成对）。去除前景主角并经 Inpainting 补全后的背景层；倾斜时从角色边缘缝隙露出真实背景。 |
| `middle`（独立中景层） | 透明 PNG / WebP，`600×900` | 可选。浮空建筑、机甲、光环等中景元素独立层。 |
| `sprite`（透明动画精灵表） | 透明 WebP，`4×3` 或 `4×4` 网格 | 可选。飞鸟、火星、雷电、漂浮符文等 12~16 帧循环透明贴图。 |
| `frontVideo` / `backVideo` | MP4 (H.264) 或 WebM (VP9)，`540×810`，3~6s 无缝循环，≤ 1.5MB | 可选。正面直接做动态活卡；背面翻转 180° 时自动播放高清动态彩蛋视频（默认静音，支持按键/按钮开声）。 |
| `bgm` / `sfx` | MP3 / OGG / WAV，响度 `-16 LUFS`（BGM） | 可选。拆卡剧场循环氛围音乐或单卡专属出场音效。 |

详细协议与 Shader uniform 约定见 [references/asset-bundle-spec.md](references/asset-bundle-spec.md)。

## 端到端制作流程

### 1. 角色考据与统一画风（严禁凭空臆造公认二创形象）

绘制知名 IP 或社区拟人角色（如大模型 AI 娘）前，**必须先对齐社区权威档案与视觉参考图**（例如中文 AI 娘标准档案 `https://github.com/shuaizenge/ai-girls` 中 ZipZipPipe 原设），明确每名角色的标志性视觉锚点（发色、瞳色、兽耳/龙角/龙翼/鲸尾、服装剪裁、专属武器/书本/折扇），优先传入官方参考图进行图生图重绘，并在同一卡包内锁定统一的美术基底提示词：

- **AI 娘核心视觉锚点速查（以 `shuaizenge/ai-girls` 为准）**：
  - **DeepSeek 娘**：蓝发、鲸鳍头饰、蓝白维多利亚女仆装、鲸尾；
  - **ChatGPT 娘**：银白长发、白龙双角、白龙翼、白龙长尾、纯白长裙、悬浮蓝灵珠；
  - **Claude 娘**：橙色长发、花饰、米白橙黑长裙、怀抱皮革书本；
  - **Gemini 娘**：紫蓝渐变长发、猫耳猫尾、金紫异色瞳、悬浮四角星标；
  - **Grok 娘**：金色双马尾、小蝙蝠翼发饰、黑红哥特长裙、金色巨型 X 战斧；
  - **Kimi 娘**：银白长发、蕾丝发带、深蓝星夜斗篷长裙、K 吊坠与月夜背景；
  - **智谱 GLM 娘**：黑色直长发、黑白狐耳与蓬松尾、黑白哥特裙、Z 标识书本；
  - **千问 Qwen 娘**：蓝紫长发侧麻花辫、蓝色小贝雷帽、青蓝中式长裙、蓝白折扇与花纹锦囊。
- **构图铁律（决定 3D 视差好坏的 80%）**：
  - 竖版 2:3 全出血（`full-bleed edge to edge, no text, no borders, no watermark`）；
  - 明确要求 **前 / 中 / 远三层景深分离** 与 **角色轮廓明暗反差**（例如黑发/暗衣角色配明亮暖光远景，白发/白衣角色配深色星夜远景，便于精确抠像）；
  - 主角占画面中下部 55%~75%，顶部留出环境天空/建筑空间，方便视差偏移与角标排布。

### 1.5 3D 交互物理红线（排查卡顿、粘滞与冲击感）

- **完整指针取消闭环**：所有可拖拽 3D 组件（撕包条、卡堆翻切、双面翻转卡）必须同时监听 `pointerup`、`pointercancel`、`lostpointercapture` 与拖拽期全局 `window` `pointerup/pointercancel/blur`，并在 `pointermove` 入口校验 `event.pointerType === "mouse" && event.buttons === 0`，彻底杜绝拖到窗口外松手后指针粘滞。
- **严禁 Z 轴冲击镜头**：卡堆翻切与松手回弹时，顶卡 Z 轴微抬克制在 `≤ +20px` 以内，松手后沿当前速度平滑荡出侧方弧线再绕向卡堆后方沉降，绝不可像某些 demo 那样松手瞬间向相机突进造成冲击屏幕的违和感。

### 2. 自动分层切片：一键生成 `art` + `zones` + `distant`

直接运行本技能附带的 OpenCV 分层脚本（无需额外下载重型模型，使用 `cv2.grabCut` + `cv2.inpaint` + `cwebp`）：

```bash
python3 /Users/sun/Developer/violet/.agents/skills/parallax-card-craft/scripts/slice_parallax_card.py \
  --input /path/to/raw-character.jpg \
  --output-dir /Users/sun/Developer/violet/web/public/assets/lucky-draw \
  --slug ai-deepseek
```

输出文件：
- `ai-deepseek.webp` — 裁剪缩放后的 600×900 高清主图
- `ai-deepseek.zones.png` — 三通道 RGB 深度分区图（检查 R 通道是否完整包裹角色，边缘有柔和羽化）
- `ai-deepseek.distant.webp` — 剔除前景角色并补全背景空洞的远景图

> **进阶高质量分层**（若有本地 GPU / Colab / SAM2 / Depth-Anything / LaMa）：按同样文件命名规范替换 `.zones.png` 与 `.distant.webp` 即可零改代码升级到电影级精度。

### 3. 动态精灵图与翻转视频制作

- **背面 / 动态循环视频（`backVideo` / `frontVideo`）**：
  - 用图生视频工具（Veo / Kling / Runway 等）以主图为首帧生成 4~5 秒微动循环（衣袂飘动、光粒上升、眨眼或眼神流转）；
  - 用 FFmpeg 转码为 Web 轻量流式 MP4（`+faststart`）：
    ```bash
    ffmpeg -y -i raw.mp4 -vf "scale=540:810:force_original_aspect_ratio=increase,crop=540:810,fps=30" \
      -c:v libx264 -pix_fmt yuv420p -crf 24 -movflags +faststart -an card-back.mp4
    ```
- **透明动画精灵表（`sprite`）**：
  - 导出 12 帧（4 列 × 3 行）透明底序列图拼合为单张 WebP（如 `1024×768`），在 Shader 中按 `floor(mod(uTime * 10.0, 12.0))` 采样。
- **卡包 BGM / 音效**：
  - 背景音乐标准化到 `-16 LUFS`、裁为 15~30s 无缝循环 MP3（≤ 400KB），支持后台 `/admin/draw` 上传或在抽签页顶栏一键静音。

### 4. 接入抽签应用与实机验收

1. **内置图包注册**：在 `web/src/features/lucky-draw/lib/card-scenes.ts` 的 `BUILTIN_ARTWORK_PACKS` 中登记条目（含 `url`、`zonesUrl`、`distantUrl`、角色 `personaTitle` / `lore` 与可选 `backVideoUrl`）。
2. **后台自定义上传**：无需改代码，在 `/admin/draw` 直接上传图片、MP4/WebM 视频或 BGM 音频，实时同步至 `/draw`。
3. **必检清单（QA）**：
   - 在真实 Chrome（WebGL2 开启）中打开 `/draw`，左右大幅度倾斜卡片：确认前景主体与远景明显独立错位、人物边缘无撕裂黑边；
   - 点击/拖拽翻转 180°：确认背面无定位偏移、无中间厚度层遮挡，背面档案信息或循环视频正常展示；
   - 运行 `pnpm check:colors`、`pnpm typecheck` 与 `vitest run src/features/lucky-draw` 全部通过。
