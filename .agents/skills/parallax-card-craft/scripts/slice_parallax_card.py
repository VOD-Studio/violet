#!/usr/bin/env python3
"""
将任意高清 2:3 竖版原画自动切分为 WebGL2 真分层 3D 视差资产包：
  1. <slug>.webp         — 600x900 满幅高清主图 (art)
  2. <slug>.zones.png    — RGB 三通道深度分区图 (R=前景主角掩码, G=边缘/中景晕染, B=纵深梯度)
  3. <slug>.distant.webp — 去除前景主角并经 OpenCV Telea Inpainting 补全的背景层 (distant)

用法：
  python3 slice_parallax_card.py --input raw.jpg --output-dir public/assets/lucky-draw --slug ai-deepseek
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


TARGET_W = 600
TARGET_H = 900


def crop_and_resize(img_bgr: np.ndarray, width: int = TARGET_W, height: int = TARGET_H) -> np.ndarray:
    """按 2:3 居中满幅裁剪并高质量缩放。"""
    h, w = img_bgr.shape[:2]
    target_ratio = width / height
    cur_ratio = w / h
    if cur_ratio > target_ratio:
        new_w = int(round(h * target_ratio))
        x0 = (w - new_w) // 2
        cropped = img_bgr[:, x0 : x0 + new_w]
    else:
        new_h = int(round(w / target_ratio))
        y0 = (h - new_h) // 2
        cropped = img_bgr[y0 : y0 + new_h, :]
    return cv2.resize(cropped, (width, height), interpolation=cv2.INTER_AREA)


def extract_foreground_mask(img_bgr: np.ndarray) -> np.ndarray:
    """用 GrabCut + 形态学清理与羽化自动提取前景人物掩码（float32 [0, 1]）。"""
    h, w = img_bgr.shape[:2]
    # 在 1/2 分辨率下运行 GrabCut 提速 4 倍并保持轮廓顺滑
    small_w, small_h = w // 2, h // 2
    small = cv2.resize(img_bgr, (small_w, small_h), interpolation=cv2.INTER_AREA)

    mask = np.zeros((small_h, small_w), np.uint8)
    # 典型 2:3 角色卡构图：四周边缘（尤其是上缘天空与最左右边）偏背景，中下部为核心人物
    rect = (
        int(small_w * 0.08),
        int(small_h * 0.08),
        int(small_w * 0.84),
        int(small_h * 0.90),
    )
    bgd_model = np.zeros((1, 65), np.float64)
    fgd_model = np.zeros((1, 65), np.float64)

    cv2.grabCut(small, mask, rect, bgd_model, fgd_model, 5, cv2.GC_INIT_WITH_RECT)
    fg_bin = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)

    # 若 GrabCut 掩码面积过小或过大（极少见全图低对比场景），回落到平滑椭圆主体权重
    ratio = float(np.count_nonzero(fg_bin)) / (small_w * small_h)
    if ratio < 0.12 or ratio > 0.88:
        yy, xx = np.mgrid[0:small_h, 0:small_w]
        nx = (xx - small_w * 0.5) / (small_w * 0.36)
        ny = (yy - small_h * 0.56) / (small_h * 0.44)
        dist = np.sqrt(nx * nx + ny * ny)
        fallback = np.clip((1.0 - dist) * 2.2, 0.0, 1.0)
        return cv2.resize(fallback.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)

    # 去除孤立噪点并保留最大连通主体区域（避免零碎背景杂斑）
    kernel_close = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    kernel_open = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    cleaned = cv2.morphologyEx(fg_bin, cv2.MORPH_CLOSE, kernel_close)
    cleaned = cv2.morphologyEx(cleaned, cv2.MORPH_OPEN, kernel_open)

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(cleaned, connectivity=8)
    if num_labels > 1:
        # 保留所有面积 >= 最大连通块 15% 的主体块（如角色 + 宠物搭档）
        areas = stats[1:, cv2.CC_STAT_AREA]
        max_area = int(areas.max())
        keep = np.zeros_like(cleaned)
        for label_id in range(1, num_labels):
            if stats[label_id, cv2.CC_STAT_AREA] >= max_area * 0.15:
                keep[labels == label_id] = 255
        cleaned = keep

    # 放回原分辨率并做轻柔边缘羽化（防视差边缘生硬锯齿）
    full_mask = cv2.resize(cleaned, (w, h), interpolation=cv2.INTER_LINEAR)
    feathered = cv2.GaussianBlur(full_mask, (9, 9), 2.4)
    return (feathered.astype(np.float32) / 255.0).clip(0.0, 1.0)


def build_zones_and_distant(img_bgr: np.ndarray, fg_mask: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """生成 RGB zones 深度分区图与补洞远景图。"""
    h, w = img_bgr.shape[:2]

    # 1) 膨胀前景掩码用于背景补洞，确保人物边缘往外多补 12px，大角度视差绝不露边残影
    hole_bin = (fg_mask > 0.25).astype(np.uint8) * 255
    dilate_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (23, 23))
    inpaint_mask = cv2.dilate(hole_bin, dilate_kernel, iterations=1)

    # 在 1/2 分辨率执行 Telea Inpainting，既快速又自然平滑，再放大并轻模糊背景
    half_img = cv2.resize(img_bgr, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
    half_mask = cv2.resize(inpaint_mask, (w // 2, h // 2), interpolation=cv2.INTER_NEAREST)
    inpainted_half = cv2.inpaint(half_img, half_mask, inpaintRadius=11, flags=cv2.INPAINT_TELEA)
    distant_bgr = cv2.resize(inpainted_half, (w, h), interpolation=cv2.INTER_CUBIC)
    # 仅对补洞区域做轻微柔化，保持真实未遮挡背景锐利
    soft_distant = cv2.GaussianBlur(distant_bgr, (7, 7), 1.8)
    blend_alpha = cv2.GaussianBlur(inpaint_mask.astype(np.float32) / 255.0, (15, 15), 4.0)[..., None]
    distant_final = np.clip(
        distant_bgr.astype(np.float32) * (1.0 - blend_alpha * 0.55)
        + soft_distant.astype(np.float32) * (blend_alpha * 0.55),
        0,
        255,
    ).astype(np.uint8)

    # 2) 构建 RGB 三通道 zones 图：
    #    R = 前景主体掩码 [0..255]
    #    G = 角色外围光晕/中景过渡带（外扩减去内缩，供 Shader 渲染主体轮廓辉光与中景层次）
    #    B = 远景纵深梯度（顶部天空=0 最远，底部近地=185）
    r_ch = np.clip(fg_mask * 255.0, 0, 255).astype(np.uint8)
    dilated_mid = cv2.GaussianBlur(
        cv2.dilate((fg_mask > 0.4).astype(np.uint8) * 255, dilate_kernel, iterations=1),
        (21, 21),
        6.0,
    )
    g_ch = np.clip(dilated_mid.astype(np.int16) - (r_ch.astype(np.int16) // 2), 0, 255).astype(np.uint8)
    y_grad = np.linspace(15, 195, h, dtype=np.float32)[:, None]
    b_ch = np.broadcast_to(y_grad, (h, w)).astype(np.uint8)

    zones_rgb = np.stack([r_ch, g_ch, b_ch], axis=-1)
    return zones_rgb, distant_final


def save_webp(img_bgr: np.ndarray, out_path: Path, quality: int = 86) -> None:
    """保存为高质量 WebP（优先调用 cwebp，缺省时用 Pillow）。"""
    rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
    pil_img = Image.fromarray(rgb)
    cwebp_bin = shutil.which("cwebp")
    if cwebp_bin:
        tmp_png = out_path.with_suffix(".tmp.png")
        pil_img.save(tmp_png, format="PNG")
        try:
            subprocess.run(
                [cwebp_bin, "-quiet", "-q", str(quality), str(tmp_png), "-o", str(out_path)],
                check=True,
            )
        finally:
            tmp_png.unlink(missing_ok=True)
    else:
        pil_img.save(out_path, format="WEBP", quality=quality)


def process_card(input_path: Path, output_dir: Path, slug: str, quality: int = 86) -> None:
    raw = cv2.imread(str(input_path), cv2.IMREAD_COLOR)
    if raw is None:
        raise SystemExit(f"无法读取图像: {input_path}")

    output_dir.mkdir(parents=True, exist_ok=True)
    art = crop_and_resize(raw, TARGET_W, TARGET_H)
    fg_mask = extract_foreground_mask(art)
    zones_rgb, distant_bgr = build_zones_and_distant(art, fg_mask)

    art_out = output_dir / f"{slug}.webp"
    zones_out = output_dir / f"{slug}.zones.png"
    distant_out = output_dir / f"{slug}.distant.webp"

    save_webp(art, art_out, quality=quality)
    Image.fromarray(zones_rgb, mode="RGB").save(zones_out, format="PNG", optimize=True)
    save_webp(distant_bgr, distant_out, quality=max(76, quality - 8))

    print(f"[OK] {slug}: {art_out.name}, {zones_out.name}, {distant_out.name}")


def main() -> int:
    parser = argparse.ArgumentParser(description="将原画自动切分为 WebGL2 分层视差收藏卡资产包")
    parser.add_argument("--input", required=True, help="原始高清图片路径")
    parser.add_argument("--output-dir", required=True, help="输出目录")
    parser.add_argument("--slug", required=True, help="输出文件前缀名（如 ai-deepseek）")
    parser.add_argument("--quality", type=int, default=86, help="WebP 压缩质量（默认 86）")
    args = parser.parse_args()
    process_card(Path(args.input), Path(args.output_dir), args.slug, args.quality)
    return 0


if __name__ == "__main__":
    sys.exit(main())
