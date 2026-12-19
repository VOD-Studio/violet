# Parallax Card Asset Bundle & WebGL2 Shader Specification

## 1. Asset Bundle Schema

```ts
export interface ParallaxCardAsset {
  /** 唯一标识与展示名称（如「DeepSeek 娘」） */
  id: string;
  label: string;
  /** 角色人设副标题（用于背面收藏档案展示） */
  archetype: string;
  /** 角色档案短句/彩蛋语录 */
  lore: string;
  /** 正面主图（600x900 2:3 WebP/JPG，或 MP4/WebM 动态卡面） */
  url: string;
  /** 可选：RGB 三通道深度分区图（R=前景掩码, G=中景羽化/高光, B=远景深度场） */
  zonesUrl?: string;
  /** 可选：抠除前景并补全空洞的背景层（与 zonesUrl 成对启用真分层视差） */
  distantUrl?: string;
  /** 可选：翻转 180° 后背面播放的动态循环视频（MP4/WebM） */
  backVideoUrl?: string;
  /** 可选：背面定制静态图（无 backVideoUrl 时展示） */
  backImageUrl?: string;
}
```

## 2. RGB `zones.png` 通道编码约定

| 通道 | 含义 | 取值说明 |
| :--- | :--- | :--- |
| **R** (`zones.r`) | 前景主体掩码 | `1.0` = 前景主角（随视角同向微浮），`0.0` = 非前景；边缘保留 4~8px 高斯羽化防锯齿。 |
| **G** (`zones.g`) | 中景/边缘过渡带 | 标识中景光环、特效或角色外缘泛光区，用于加强全息珐琅高光与过渡混合。 |
| **B** (`zones.b`) | 远景纵深场 | 顶部远空偏 `0.0`（位移最大、最深），底部近地偏 `0.65`（深度渐变自然衔接）。 |

## 3. WebGL2 Shader 分层合成逻辑

当 `uHasLayers > 0.5`（同时加载 `uTex`、`uZones`、`uDistant`）时，片元着色器采用真实双层遮挡视差：

1. **远景层采样**：`uvFar = baseUv - viewDir * farShift`，从 `uDistant` 采样补洞后的纯净背景；
2. **前景层采样**：`uvFg = baseUv + viewDir * fgShift`，同时采样 `uTex` 与 `uZones.r`（前景 alpha）；
3. **遮挡混合**：`color = mix(farColor, fgColor, smoothstep(0.08, 0.88, fgMask))`；
   - 倾斜时前景主角与远景背景产生真实的相对剪裁位移，人物身后空隙透出完整的 `uDistant` 背景像素，彻底消除单图 POM 常见的边缘橡皮泥拉扯感！
4. **光学镀膜层**：叠加微米级全息珐琅亮片（`holoEnamel`）、动态飘升粒子（`liveParticles`）与边缘镜面反光。

当用户后台仅上传单张图片（无 `zonesUrl` / `distantUrl`）时，`uHasLayers = 0.0`，自动退回 6 步 POM 伪深度视差，保证单图也能开箱即用。

## 4. 视频与音频资产规范

- **动态卡面 / 背面循环视频**：
  - 分辨率 `540×810`（2:3），帧率 24~30fps，时长 3~6 秒；
  - H.264 (`yuv420p`, `-movflags +faststart`) 或 VP9 WebM，单文件建议 ≤ 1.5MB；
  - HTML `<video>` 必须携带 `playsInline muted loop preload="metadata"`，翻转至背面时触发 `play()`，翻回正面时 `pause()` 节省算力。
- **抽卡 BGM 与音效**：
  - BGM：MP3/OGG，`-16 LUFS`，默认随页面「音效」按钮联动静音/播放，且仅在用户首次点击交互后启动播放（遵守浏览器 Autoplay 政策）。
