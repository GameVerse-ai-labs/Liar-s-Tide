"""Render one isometric preview that shows every exported model."""

from __future__ import annotations

import bpy
from mathutils import Vector

from common import MODEL_DIR, PREVIEW_DIR, add_lights, link, render_preview, reset_scene

MODELS = [
    ("grass-tile.glb", 1.0),
    ("grass-tile-b.glb", 1.0),
    ("sand-tile-a.glb", 1.0),
    ("sand-tile-b.glb", 1.0),
    ("stone-tile-a.glb", 1.0),
    ("stone-tile-b.glb", 1.0),
    ("grass-tile-cracked.glb", 1.0),
    ("sand-tile-cracked.glb", 1.0),
    ("stone-tile-cracked.glb", 1.0),
    ("hooded-figure.glb", 1.15),
    ("glass-bottle.glb", 2.4),
    ("paper-scroll.glb", 2.6),
    ("grass-tuft.glb", 3.4),
    ("pebbles.glb", 3.6),
    ("driftwood.glb", 2.4),
    ("broken-signpost.glb", 3.2),
]


def import_model(filename):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(MODEL_DIR / filename))
    imported = [obj for obj in bpy.data.objects if obj not in before]
    for obj in list(imported):
        if obj.name.startswith("Icosphere"):
            bpy.data.objects.remove(obj, do_unlink=True)
    return [obj for obj in bpy.data.objects if obj not in before]


def add_ground():
    bpy.ops.mesh.primitive_plane_add(size=9.5, location=(0, -0.4, -0.42))
    ground = bpy.context.active_object
    ground.name = "PreviewGround"
    material = bpy.data.materials.new("PreviewGround")
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.03, 0.05, 0.08, 1)
    bsdf.inputs["Roughness"].default_value = 1.0
    ground.data.materials.append(material)
    return ground


def main():
    reset_scene()
    scene = bpy.context.scene
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 860
    scene.cycles.samples = 24
    add_ground()

    columns = 4
    spacing_x = 1.55
    spacing_y = 1.5
    for index, (filename, preview_scale) in enumerate(MODELS):
        imported = import_model(filename)
        col = index % columns
        row = index // columns
        offset = Vector(((col - 1.5) * spacing_x, (1.2 - row) * spacing_y, 0))
        roots = [obj for obj in imported if obj.parent is None]
        for obj in roots:
            obj.scale *= preview_scale
            obj.location = obj.location * preview_scale + offset

    camera_data = bpy.data.cameras.new("AllModelsCamera")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 7.4
    camera = bpy.data.objects.new("AllModelsCamera", camera_data)
    link(camera)
    camera.location = (5.4, -6.3, 5.6)
    direction = Vector((0.0, -0.35, 0.05)) - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera
    add_lights()
    scene.frame_set(1)
    render_preview(PREVIEW_DIR / "all-models.png")
    print(PREVIEW_DIR / "all-models.png")


if __name__ == "__main__":
    main()
