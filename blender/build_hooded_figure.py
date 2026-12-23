"""Build the hooded figure, bake maps, export animations, and render a preview."""

from __future__ import annotations

import math

import bpy
import bmesh
from mathutils import Vector

from common import (
    MODEL_DIR,
    PREVIEW_DIR,
    TEXTURE_DIR,
    add_camera,
    add_lights,
    apply_transforms,
    attach_bake_target,
    bake,
    export_glb,
    link,
    new_image,
    principled,
    render_preview,
    reset_scene,
    multiply_ao,
    save_image,
    triangle_count,
    unwrap,
    use_baked_maps,
)


def add_mesh(name, builder):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    link(obj)
    bm = bmesh.new()
    builder(bm)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    return obj


def cloak_mesh(bm):
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=10,
        radius1=0.16,
        radius2=0.09,
        depth=0.34,
    )
    for vert in bm.verts:
        vert.co.z += 0.17
        wobble = 0.008 * math.sin(vert.co.x * 28 + vert.co.y * 17)
        vert.co.x += wobble
        vert.co.y -= wobble * 0.6


def hood_mesh(bm):
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=0.11)
    for vert in bm.verts:
        vert.co.z = vert.co.z * 0.92 + 0.38
        vert.co.y -= 0.01
        if vert.co.z < 0.34:
            vert.co.x *= 1.08
            vert.co.y *= 1.08


def face_mesh(bm):
    bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=0.055)
    for vert in bm.verts:
        vert.co.z += 0.355
        vert.co.y -= 0.035


def lantern_mesh(bm):
    bmesh.ops.create_cube(bm, size=1.0)
    for vert in bm.verts:
        vert.co.x = vert.co.x * 0.08 + 0.15
        vert.co.y = vert.co.y * 0.08 - 0.02
        vert.co.z = vert.co.z * 0.1 + 0.2


def bevel(obj, offset=0.008):
    modifier = obj.modifiers.new("Bevel", "BEVEL")
    modifier.width = offset
    modifier.segments = 2
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def join_objects(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    joined.data.name = name
    return joined


def make_armature():
    data = bpy.data.armatures.new("FigureRig")
    arm = bpy.data.objects.new("FigureRig", data)
    link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    root = data.edit_bones.new("Root")
    root.head = (0, 0, 0)
    root.tail = (0, 0, 0.18)
    lantern = data.edit_bones.new("Lantern")
    lantern.head = (0.13, -0.02, 0.24)
    lantern.tail = (0.13, -0.02, 0.16)
    lantern.parent = root
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def bind(mesh_obj, arm, bone_name):
    mesh_obj.parent = arm
    mesh_obj.parent_type = "BONE"
    mesh_obj.parent_bone = bone_name
    # Bone parenting offsets from the bone tail; put the mesh back in place.
    mesh_obj.matrix_parent_inverse = (
        arm.matrix_world @ arm.pose.bones[bone_name].matrix @ bpy.types.Bone.convert_local_to_pose  # type: ignore[attr-defined]
        if False
        else mesh_obj.matrix_parent_inverse
    )


def parent_to_bone(mesh_obj, arm, bone_name):
    bpy.context.view_layer.update()
    world = mesh_obj.matrix_world.copy()
    mesh_obj.parent = arm
    mesh_obj.parent_type = "BONE"
    mesh_obj.parent_bone = bone_name
    mesh_obj.matrix_world = world


def key_action(arm, name, frames):
    action = bpy.data.actions.new(name)
    arm.animation_data_create()
    arm.animation_data.action = action
    for frame, pose in frames:
        bpy.context.scene.frame_set(frame)
        for bone_name, location, rotation in pose:
            bone = arm.pose.bones[bone_name]
            bone.location = location
            bone.rotation_mode = "XYZ"
            bone.rotation_euler = rotation
            bone.keyframe_insert("location", frame=frame)
            bone.keyframe_insert("rotation_euler", frame=frame)
    action.use_fake_user = True
    return action


def bake_object(obj, prefix, emission=None):
    unwrap(obj)
    material = obj.data.materials[0]
    color_image = new_image(f"{prefix}Color", 1024)
    ao_image = new_image(f"{prefix}AO", 1024)
    attach_bake_target(material, color_image)
    bake(obj, "DIFFUSE", {"COLOR"})
    attach_bake_target(material, ao_image)
    bake(obj, "AO")
    save_image(ao_image, TEXTURE_DIR / f"{prefix.lower()}-ao.png")
    multiply_ao(color_image, ao_image, strength=0.35)
    save_image(color_image, TEXTURE_DIR / f"{prefix.lower()}-color.png")
    use_baked_maps(material, color_image, emission=emission)


def main():
    reset_scene()
    cloak = add_mesh("Cloak", cloak_mesh)
    hood = add_mesh("Hood", hood_mesh)
    face = add_mesh("Face", face_mesh)
    lantern = add_mesh("Lantern", lantern_mesh)

    cloak_mat = principled("Cloak", (0.05, 0.07, 0.12), 0.92)
    hood_mat = principled("Hood", (0.035, 0.045, 0.08), 0.9)
    face_mat = principled("Face", (0.05, 0.06, 0.08), 0.95)
    lantern_mat = principled("Lantern", (0.94, 0.68, 0.28), 0.45)
    lantern_bsdf = lantern_mat.node_tree.nodes.get("Principled BSDF")
    if "Emission Color" in lantern_bsdf.inputs:
        lantern_bsdf.inputs["Emission Color"].default_value = (1.0, 0.72, 0.32, 1)
        lantern_bsdf.inputs["Emission Strength"].default_value = 2.4
    cloak.data.materials.append(cloak_mat)
    hood.data.materials.append(hood_mat)
    face.data.materials.append(face_mat)
    lantern.data.materials.append(lantern_mat)

    for obj, width in ((cloak, 0.01), (hood, 0.008), (face, 0.004), (lantern, 0.006)):
        bevel(obj, width)
        apply_transforms(obj)

    bake_object(cloak, "Cloak")
    bake_object(hood, "Hood")
    bake_object(face, "Face")
    bake_object(lantern, "Lantern", emission=(1.0, 0.7, 0.28))

    body = join_objects([cloak, hood, face], "HoodedFigure")
    apply_transforms(body)
    apply_transforms(lantern)

    # Stand the figure on the tile: feet at z=0, lantern in the right hand.
    min_z = min((body.matrix_world @ Vector(corner)).z for corner in body.bound_box)
    body.location.z -= min_z
    apply_transforms(body)
    lantern.location.z -= min_z
    apply_transforms(lantern)

    arm = make_armature()
    parent_to_bone(body, arm, "Root")
    parent_to_bone(lantern, arm, "Lantern")

    key_action(
        arm,
        "idle",
        [
            (1, [("Root", (0, 0, 0), (0, 0, 0)), ("Lantern", (0, 0, 0), (0, 0, 0))]),
            (16, [("Root", (0, 0, 0.012), (0.02, 0, 0.03)), ("Lantern", (0, 0, 0.01), (0.08, 0, 0.05))]),
            (32, [("Root", (0, 0, 0), (0, 0, 0)), ("Lantern", (0, 0, 0), (0, 0, 0))]),
        ],
    )
    key_action(
        arm,
        "hop",
        [
            (1, [("Root", (0, 0, 0), (0, 0, 0)), ("Lantern", (0, 0, 0), (0, 0, 0))]),
            (8, [("Root", (0, 0, 0.16), (0, 0, 0)), ("Lantern", (0, 0, 0.02), (0.1, 0, 0))]),
            (16, [("Root", (0, 0, 0), (0, 0, 0)), ("Lantern", (0, 0, 0), (0, 0, 0))]),
        ],
    )
    key_action(
        arm,
        "sink",
        [
            (1, [("Root", (0, 0, 0), (0, 0, 0)), ("Lantern", (0, 0, 0), (0, 0, 0))]),
            (20, [("Root", (0, 0, -0.28), (0.18, 0.05, 0.12)), ("Lantern", (0, 0, -0.04), (0.2, 0, 0))]),
            (32, [("Root", (0, 0, -0.55), (0.32, 0.08, 0.2)), ("Lantern", (0, 0, -0.08), (0.35, 0, 0))]),
        ],
    )

    tris = triangle_count(body) + triangle_count(lantern)
    print(f"hooded figure triangles: {tris}")
    if tris >= 3000:
        raise SystemExit(f"Figure is over the 3000 triangle budget: {tris}")

    camera = add_camera()
    camera.data.ortho_scale = 1.5
    camera.location = (1.5, -1.5, 1.25)
    direction = Vector((0, 0, 0.22)) - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    add_lights()
    bpy.context.scene.frame_set(1)
    export_glb(MODEL_DIR / "hooded-figure.glb")
    render_preview(PREVIEW_DIR / "hooded-figure.png")


if __name__ == "__main__":
    main()
