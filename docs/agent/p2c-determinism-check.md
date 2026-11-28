# P2c 构建确定性复核（2026-11-28）

修复：Blender 4.5 导出 glTF 时，球体、胶囊、挤出体部件的**三角形排列顺序**每次不同（三角形集合、顶点、动画数据完全相同；固定 `PYTHONHASHSEED` 不能消除，是 C 层的遍历顺序）。`packages/bake/src/canonical.ts` 在构建后原地规范化 GLB 的索引（每个三角形轮换到最小顶点打头、保持绕向，再按字典序排序），其余字节不动。Blender 子进程同时固定 `PYTHONHASHSEED=0`。

报名哈希改为版本 2（源文件 + 完整 `frames.json`，其中 `glbHash` 覆盖 GLB 字节）；旧记录没有 `hashVersion`，按版本 1（`frames.json` 去掉 `glbHash`）复核。

## 已有报名作品

方法：对报名目录按记录的口径复算哈希；再把源文件拷到两个干净目录（不含 `out/`）各重建一次，比较三份产物的字节，并用版本 2 算新哈希；最后比较重建的帧表（去掉 `glbHash`）与原报名目录里的是否一致。

| 验收 | 作品 | 原哈希（v1） | v1 复算 | 两次重建逐字节一致（glb / frames / anim） | v2 哈希 | 帧表与原报名一致 |
|---|---|---|---|---|---|---|
| P2a | 空蝉 utsusemi | `c455393b…f4696` | ✓ 一致 | ✓ / ✓ / ✓ | `9bdaaf54…478889` | ✓ |
| P2b | 空钩 lure-hook | `31c129d5…6184` | ✓ 一致 | ✓ / ✓ / ✓ | `b8e9e9ae…40ac7` | ✓ |

结论：两份旧报名在新代码下仍能按 v1 复核；重建产物逐字节确定；修复没有改变任何帧表（对战结果不受影响）。

附注：重建 `lure-hook` 时读取 GLB 的库提示"Missing optional extension KHR_materials_emissive_strength"（作品用了自发光材质）。这也说明规范化选择"原地改写索引字节"而不是"用 gltf-transform 读入再整体写出"是对的——整体重写会丢掉这类扩展。
