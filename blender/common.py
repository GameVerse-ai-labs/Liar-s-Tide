"""Shared helpers for the Liar's Tide Blender stage 1 scripts."""

from __future__ import annotations

import math
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT / "public" / "models"
PREVIEW_DIR = ROOT / "blender" / "previews"
TEXTURE_DIR = ROOT / "blender" / "textures"


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    world = bpy.data.worlds.new("Night")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (0.015, 0.03, 0.055, 1)
    background.inputs["Strength"].default_value = 0.35
    return scene


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def apply_transforms(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def set_origin_to_top_center(obj):
    """Move mesh data so the origin sits at the center of the top surface."""
    mesh = obj.data
    top = max(vertex.co.z for vertex in mesh.vertices)
    center_x = sum(vertex.co.x for vertex in mesh.vertices) / len(mesh.vertices)
    center_y = sum(vertex.co.y for vertex in mesh.vertices) / len(mesh.vertices)
    for vertex in mesh.vertices:
        vertex.co.x -= center_x
        vertex.co.y -= center_y
        vertex.co.z -= top
    mesh.update()
    obj.location = (0, 0, 0)
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)


def triangle_count(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    return len(mesh.loop_triangles)


def principled(name, color, roughness=0.86):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.2
    return material


def unwrap(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")


def new_image(name, size=1024):
    image = bpy.data.images.new(name, width=size, height=size, alpha=False)
    image.generated_color = (0.5, 0.5, 0.5, 1)
    return image


def attach_bake_target(material, image):
    nodes = material.node_tree.nodes
    node = nodes.new("ShaderNodeTexImage")
    node.image = image
    node.select = True
    nodes.active = node
    return node


def bake(obj, bake_type, pass_filter=None):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    kwargs = {"type": bake_type, "margin": 4, "use_clear": True}
    if pass_filter:
        kwargs["pass_filter"] = pass_filter
    bpy.ops.object.bake(**kwargs)


def multiply_ao(color_image, ao_image, strength=0.42):
    color_pixels = list(color_image.pixels)
    ao_pixels = list(ao_image.pixels)
    for index in range(0, len(color_pixels), 4):
        shade = (1.0 - strength) + strength * ao_pixels[index]
        color_pixels[index] *= shade
        color_pixels[index + 1] *= shade
        color_pixels[index + 2] *= shade
    color_image.pixels = color_pixels


def use_baked_maps(material, color_image, emission=None):
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    nodes.clear()
    output = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    color = nodes.new("ShaderNodeTexImage")
    color.image = color_image
    links.new(color.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.88
    bsdf.inputs["Metallic"].default_value = 0
    if emission and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1)
        bsdf.inputs["Emission Strength"].default_value = 1.1
    links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])
    output.location = (280, 0)
    bsdf.location = (20, 0)
    color.location = (-260, 0)


def save_image(image, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.filepath_raw = str(path)
    image.file_format = "PNG"
    image.save()


def add_camera():
    data = bpy.data.cameras.new("IsoCamera")
    data.type = "ORTHO"
    data.ortho_scale = 2.4
    camera = bpy.data.objects.new("IsoCamera", data)
    link(camera)
    camera.location = (2.6, -2.6, 2.15)
    direction = Vector((0, 0, -0.15)) - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = camera
    return camera


def add_lights():
    key_data = bpy.data.lights.new("Key", "AREA")
    key_data.energy = 140
    key_data.size = 2.4
    key_data.color = (1.0, 0.86, 0.68)
    key = bpy.data.objects.new("Key", key_data)
    link(key)
    key.location = (1.8, -1.4, 2.6)

    fill_data = bpy.data.lights.new("Fill", "AREA")
    fill_data.energy = 28
    fill_data.size = 3
    fill_data.color = (0.45, 0.62, 0.85)
    fill = bpy.data.objects.new("Fill", fill_data)
    link(fill)
    fill.location = (-2.0, 1.2, 1.6)


def render_preview(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def export_glb(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_apply=False,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_yup=True,
    )
