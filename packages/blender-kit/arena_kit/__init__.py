"""arena_kit：Agent 格斗台的 Blender 角色制作辅助库（Blender 4.5 LTS）。"""
from .state import STATE
from .skeleton import SKELETON, BONE_NAMES, reset, new_fighter, armature, set_weapon_tip
from .parts import SHAPES, material, add_part, make_part
from .cloth import add_sleeve, add_skirt
from .modifiers import MODIFIER_TYPES, apply_modifiers
from .texture import TEXTURE_SIZES, TEXTURE_LAYERS, texture, normal_texture
from .pose import (local_rotation, apply_pose, make_action, pose_from, prev, mirror_pose,
                   anticipation, weight_shift, torso_twist, foot_pivot, follow_through,
                   recover_pose, check_action, assert_action, inspect_action_motion,
                   assert_action_motion, check_mirror_pose)
from .legs import legs
from .locomotion import (stance_profile, takeoff_crouch, toe_push, air_tuck,
                         landing_absorb, landing_keys, jump_keys, idle_keys, walk_keys,
                         walk_lock_spans, walk_root_delta, block_keys)
from .defaults import COMMON, DEFAULT_ACTIONS, STANCE, CROUCH, pose_with, use_default_body
from .export import finalize, export
from .body import body_from_dir, rig_from_dir, scale_skeleton
from .decor import add_decor_chain, decor_bones
from .decor_physics import bake_decor_physics
from .pmx_import import import_pmx
from .chain import power_chain, PUNCH_CHAIN_R, PUNCH_CHAIN_L, KICK_CHAIN_R, KICK_CHAIN_L
