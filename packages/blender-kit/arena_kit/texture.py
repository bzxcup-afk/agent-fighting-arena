"""按参数和种子逐像素生成程序化贴图。"""
from collections.abc import Iterable, Mapping
from numbers import Real

import bpy
import numpy as np

TEXTURE_SIZES = (64, 128, 256, 512, 1024, 2048)
TEXTURE_LAYERS = ('solid', 'stripes', 'checker', 'gradient', 'noise', 'stitch', 'weave')


def _hash(ix, iy, seed):
    """整数格点哈希 → [0, 1)。全部用 uint32 环绕运算，跨平台一致。"""
    with np.errstate(over='ignore'):
        h = (ix.astype(np.uint32) * np.uint32(374761393)
             + iy.astype(np.uint32) * np.uint32(668265263)
             + np.uint32(seed & 0xFFFFFFFF) * np.uint32(2246822519))
        h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177)
        h = h ^ (h >> np.uint32(16))
    return h.astype(np.float64) / 4294967296.0


def _value_noise(u, v, scale, octaves, seed):
    total, amp, norm = np.zeros((v.size, u.size)), 1.0, 0.0
    for o in range(octaves):
        f = scale * (2 ** o)
        x, y = u * f, v * f
        x0, y0 = np.floor(x), np.floor(y)
        tx, ty = x - x0, y - y0
        tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
        # 对 f 取模，让噪声在 UV 边界无缝
        xi0, yi0 = np.mod(x0, f).astype(np.int64), np.mod(y0, f).astype(np.int64)
        xi1, yi1 = np.mod(x0 + 1, f).astype(np.int64), np.mod(y0 + 1, f).astype(np.int64)
        s = seed + o * 7919
        a, b = _hash(xi0, yi0, s), _hash(xi1, yi0, s)
        c, d = _hash(xi0, yi1, s), _hash(xi1, yi1, s)
        total += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty)
        norm += amp
        amp *= 0.5
    return total / norm


def _num(layer, key, default, lo, hi, integer=False):
    v = layer.get(key, default)
    if ((integer and type(v) is not int) or isinstance(v, bool)
            or not isinstance(v, Real) or not lo <= v <= hi):
        raise ValueError('kit.texture：%s 层的 %s 要在 %s–%s 之间%s' % (layer['type'], key, lo, hi, '的整数' if integer else ''))
    return v


def _color(layer, key):
    c = layer.get(key)
    if (not isinstance(c, (list, tuple)) or len(c) != 3
            or any(isinstance(x, bool) or not isinstance(x, Real) or not 0 <= x <= 1 for x in c)):
        raise ValueError('kit.texture：%s 层的 %s 要是 0–1 的 (r, g, b)' % (layer['type'], key))
    return np.array(c, dtype=np.float64)


def _axis(axis, u, v):
    if axis == 'u':
        return u
    if axis == 'v':
        return v
    if axis == 'diag':
        return (u + v) / 2
    raise ValueError("kit.texture：axis 只能是 'u'、'v' 或 'diag'")


def _compose(size, layers, seed):
    if type(size) is not int or size not in TEXTURE_SIZES:
        raise ValueError('kit.texture：size 只能是 %s' % ', '.join(map(str, TEXTURE_SIZES)))
    if type(seed) is not int:
        raise ValueError('kit.texture：seed 要是整数')
    if not isinstance(layers, Iterable) or isinstance(layers, (str, bytes, Mapping)):
        raise ValueError('kit.texture：layers 要是一组图层')
    c = (np.arange(size, dtype=np.float64) + 0.5) / size
    u, v = c[None, :], c[:, None]  # Blender 像素顺序的第 0 行是图像底部
    rgb = np.ones((size, size, 3))
    for layer in layers:
        if not isinstance(layer, Mapping):
            raise ValueError('kit.texture：图层要是包含 type 的字典')
        kind = layer.get('type')
        if kind not in TEXTURE_LAYERS:
            raise ValueError('kit.texture：未知图层 %s，可选：%s' % (kind, ', '.join(TEXTURE_LAYERS)))
        opacity = _num(layer, 'opacity', 1.0, 0.0, 1.0)
        if kind == 'weave':
            n = _num(layer, 'count', 32, 1, 512, True)
            amount = _num(layer, 'amount', 0.35, 0.0, 1.0)
            warp, weft = np.abs(np.sin(np.pi * u * n)), np.abs(np.sin(np.pi * v * n))
            over = (np.floor(u * n) + np.floor(v * n)) % 2 == 0
            shade = np.where(over, warp, weft)
            rgb *= (1 - opacity * amount * (1 - shade))[..., None]
            continue
        if kind == 'solid':
            mask, out = 1, _color(layer, 'color')
        elif kind == 'stripes':
            n = _num(layer, 'count', 0, 1, 512, True)  # 缺省 0 会报错：必须给 count
            ratio = _num(layer, 'ratio', 0.5, 0.0, 1.0)
            mask = (_axis(layer.get('axis', 'u'), u, v) * n) % 1 < ratio
            out = _color(layer, 'color')
        elif kind == 'checker':
            n = _num(layer, 'count', 0, 1, 512, True)
            mask = (np.floor(u * n) + np.floor(v * n)) % 2 == 0
            out = _color(layer, 'color')
        elif kind == 'gradient':
            t = _axis(layer.get('axis', 'v'), u, v)[..., None]
            mask = 1
            out = _color(layer, 'color') * (1 - t) + _color(layer, 'color2') * t
        elif kind == 'noise':
            scale = _num(layer, 'scale', 8, 1, 256, True)
            octaves = _num(layer, 'octaves', 3, 1, 6, True)
            t = _value_noise(u, v, scale, octaves, seed)[..., None]
            mask = 1
            out = _color(layer, 'color') * (1 - t) + _color(layer, 'color2') * t
        else:  # stitch
            width = _num(layer, 'width', 0.01, 0.001, 0.2)
            dashes = _num(layer, 'dashes', 24, 1, 512, True)
            axis = layer.get('axis', 'u')
            along = _axis(axis, u, v)
            across = (v - u + 1) / 2 if axis == 'diag' else _axis(axis, v, u)
            at = layer.get('at', (0.5,))
            if not isinstance(at, (list, tuple)) or any(
                    isinstance(p, bool) or not isinstance(p, Real) or not 0 <= p <= 1 for p in at):
                raise ValueError('kit.texture：stitch 的 at 要是一组 0–1 的位置')
            line = np.zeros_like(across, dtype=bool)
            for p in at:
                line |= np.abs(across - p) < width / 2
            mask = line & ((along * dashes) % 1 < 0.5)
            out = _color(layer, 'color')
        a = np.asarray(mask * opacity)[..., None]
        rgb *= 1 - a
        rgb += out * a
    return rgb


def _image(name, rgb, color_space):
    size = rgb.shape[0]
    img = bpy.data.images.new(name, size, size, alpha=False)
    img.colorspace_settings.name = color_space
    rgba = np.ones((size, size, 4), dtype=np.float32)
    # 先量化到 8 位再写入，PNG 编码前后像素一致
    rgba[..., :3] = np.round(np.clip(rgb, 0, 1) * 255) / 255
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    img.file_format = 'PNG'
    img.pack()
    return img


def texture(name, size=512, layers=(), seed=0, color_space='sRGB'):
    """程序化贴图：layers 从下往上叠（solid / stripes / checker / gradient / noise / stitch / weave），
    像素只由参数和种子决定。size 取 64–2048 的 2 的幂。返回 Blender 图像，交给 kit.material(base_color_map=…)。
    全角色最多 4 张贴图；需要更多图案时把它们画进同一张图的不同区域（图集）。"""
    if color_space not in ('sRGB', 'Non-Color'):
        raise ValueError("kit.texture：color_space 只能是 'sRGB' 或 'Non-Color'")
    return _image(name, _compose(size, layers, seed), color_space)


def normal_texture(name, size=512, layers=(), seed=0, strength=1.0):
    """由图层合成的灰度当高度，生成切线空间法线贴图（Non-Color），交给 kit.material(normal_map=…)。
    strength 是起伏强度（0–10）。适合布纹、缝线、甲片刻纹。"""
    if isinstance(strength, bool) or not isinstance(strength, Real) or not 0 <= strength <= 10:
        raise ValueError('kit.normal_texture：strength 要在 0–10 之间')
    h = _compose(size, layers, seed).mean(axis=2)
    # 中心差分，环绕取邻居，贴图边界无缝
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * size / 2
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * size / 2
    k = strength / size * 4
    nx, ny, nz = -dx * k, -dy * k, np.ones_like(h)
    n = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([nx / n, ny / n, nz / n], axis=2) * 0.5 + 0.5
    return _image(name, rgb, 'Non-Color')
