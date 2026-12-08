"""显式应用导出器会跳过的修改器。"""
import bpy

MODIFIER_TYPES = ('SUBSURF', 'BEVEL', 'SOLIDIFY', 'MIRROR')


def _triangle_count(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def apply_modifiers(obj):
    """依次应用细分（视图和渲染级数均 ≤ 2）、倒角、加厚、镜像，返回三角面数。
    保留 Armature 修改器，在静止姿态下应用几何修改器。全角色上限 20000 个三角面。"""
    if not isinstance(obj, bpy.types.Object) or obj.type != 'MESH':
        raise ValueError('kit.apply_modifiers：需要一个网格物体')
    todo = []
    rigs = {}
    if obj.parent and obj.parent.type == 'ARMATURE':
        data = obj.parent.data
        rigs[data] = data.pose_position
    for modifier in obj.modifiers:
        if modifier.type == 'ARMATURE':
            target = modifier.object
            if target and target.type == 'ARMATURE':
                rigs[target.data] = target.data.pose_position
            continue
        if modifier.type not in MODIFIER_TYPES:
            raise ValueError('kit.apply_modifiers：%s 的修改器 %s（%s）不在允许范围：%s'
                             % (obj.name, modifier.name, modifier.type, ', '.join(MODIFIER_TYPES)))
        if modifier.type == 'SUBSURF' and max(modifier.levels, modifier.render_levels) > 2:
            raise ValueError('kit.apply_modifiers：%s 的细分 %s 级数超过 2' % (obj.name, modifier.name))
        todo.append(modifier.name)

    if todo:
        try:
            for rig in rigs:
                rig.pose_position = 'REST'
            bpy.context.view_layer.update()
            with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj]):
                for name in todo:
                    try:
                        result = bpy.ops.object.modifier_apply(modifier=name, single_user=True)
                    except RuntimeError as exc:
                        raise ValueError('kit.apply_modifiers：%s 无法应用修改器 %s（%s）'
                                         % (obj.name, name, exc)) from exc
                    if 'FINISHED' not in result:
                        raise ValueError('kit.apply_modifiers：%s 无法应用修改器 %s' % (obj.name, name))
        finally:
            for rig, saved in rigs.items():
                rig.pose_position = saved
            bpy.context.view_layer.update()
    return _triangle_count(obj)
