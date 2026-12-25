# 翻唱服务

把一首歌的主唱换成指定的声音。伴奏、和声、速度和结构都来自原曲，只有主唱变了。

MofuBot 用它让人设唱歌。它也可以单独使用：只认一首歌和一段参考的声音，不知道人设、网站和歌单。

## 运行

```bash
docker build -t mofubot-cover cover
```

```bash
docker run -d --name mofubot-cover --restart always --memory 5g \
  -p 127.0.0.1:8790:8790 -v mofubot_cover:/weights mofubot-cover
```

第一次启动会从 Hugging Face 下载约 2.6 GB 模型文件，存在 `/weights`，中断后接着下。连不上时用 `HF_ENDPOINT` 换成镜像站，文件都按校验值核对。

然后在 MofuBot 后台“模型 → 添加来源”里选“翻唱服务”，地址填 `http://<主机>:8790/v1`。

不用显卡。一次只做一首，其余排队：

| | 4 核处理器 |
| --- | --- |
| 内存 | 最高约 3.5 GB，建议限制在 5 GB |
| 副歌（20–45 秒） | 4–8 分钟 |
| 整首（3–4 分钟） | 约 25 分钟 |

构建时加上 `--build-arg TORCH_INDEX=https://pypi.org/simple`，会装上能用 NVIDIA 显卡的 PyTorch，换声就在显卡上算。这种组合还没有实测过。

| 环境变量 | 说明 |
| --- | --- |
| `COVER_API_KEY` | 设置后，请求要带 `Authorization: Bearer <密钥>`。端口对外开放时必须设置 |
| `HF_ENDPOINT` | 下载模型文件的站点，默认 `https://huggingface.co` |
| `COVER_PORT`、`COVER_WEIGHTS` | 端口和模型文件的目录，默认 `8790` 和 `/weights` |

## 接口

`GET /v1/models` 列出可以用的引擎，`GET /health` 用于健康检查。

`POST /v1/covers` 做一首翻唱，表单字段：

| 字段 | 说明 |
| --- | --- |
| `song` | 原曲，MP3、WAV、FLAC 或 OGG，最长 15 分钟 |
| `voice` | 参考的声音，干净的说话或唱歌都行，至少 3 秒，12 秒以上最好 |
| `model` | 引擎，不填时用第一个 |
| `start`、`seconds` | 取用的范围，单位是秒。只给 `seconds` 时自动挑副歌，都不给时做整首；一次最多 8 分钟 |

返回的每一行是一个 JSON 对象。前面是进度，`stage` 依次是 `queue`、`download`、`separate`、`convert`、`mix`，不需要的阶段会跳过：

```json
{"stage": "convert", "progress": 0.4}
```

最后一行是结果或失败的原因。`audio` 是 Base64 编码的 MP3，`shift` 是为了适应目标声音而移动的半音数，只会是整八度：

```json
{"start": 31.8, "seconds": 20.5, "shift": 0, "audio": "SUQz…"}
{"error": {"message": "没有听到足够的人声，换一首或换一段"}}
```

断开连接就停止制作。服务不保存歌曲、声音和成品。

## 做法

1. **分离**：从整首歌里取出人声，再把主唱和和声分开。
2. **挑副歌**：词和旋律都会原样再来一遍的地方最像副歌，在两句之间的停顿处下刀。
3. **换声**：按句子分段交给引擎，只改变音色，旋律和咬字跟着原唱。原唱和目标声音差得太远时移动整八度，因此仍与伴奏同调。
4. **抹平抖动**：长音的各个频段会忽强忽弱，听起来像颤音，这里只压平这部分。
5. **混音**：用原曲减去原来的主唱，再加上新的，响度跟随原唱。

## 增加引擎

在这个目录里写一个模块并登记到 `engines.py`，提供 `NAME`、`WEIGHTS`、`LONGEST`、`STEPS` 和 `Engine`，写法见 `seedvc.py`。它会出现在 `/v1/models` 里，MofuBot 就能选它，或把它排在后面作备用。

## 许可

本目录的代码按 [MIT](../LICENSE) 发布。镜像里带有按 GPL-3.0 发布的 Seed-VC，因此**镜像整体按 GPL-3.0 分发**，它的源码和许可证在镜像的 `/opt/seed-vc`。

| 组成部分 | 许可 |
| --- | --- |
| [Seed-VC](https://github.com/Plachtaa/seed-vc) 的代码与模型 | GPL-3.0 |
| [BigVGAN v2](https://huggingface.co/nvidia/bigvgan_v2_44khz_128band_512x) | MIT |
| [Whisper small](https://huggingface.co/openai/whisper-small) | Apache-2.0 |
| [RMVPE](https://huggingface.co/lj1995/VoiceConversionWebUI) | MIT |
| [CAMPPlus](https://github.com/modelscope/3D-Speaker) | Apache-2.0 |
| [UVR 的分离模型](https://huggingface.co/Politrees/UVR_resources) Kim_Vocal_2、UVR_MDXNET_KARA_2 | 仓库标注为 MIT |

歌曲和声音的权利不在此列。请只使用你有权使用的歌曲，并且只换成你有权使用的声音。
