"""Build the grass tile, bake its maps, export a GLB, and render a preview."""

from __future__ import annotations

import math
import random

import bpy
import bmesh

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
    set_origin_to_top_center,
    triangle_count,
    unwrap,
    use_baked_maps,
)


def uneven(x, y, seed):
    return (
        math.sin(x * 9.0 + seed) * 0.012
        + math.cos(y * 7.5 - seed) * 0.01
        + math.sin((x + y) * 13.0) * 0.006
    )


def build_tile():
    mesh = bpy.data.meshes.new("GrassTile")
    obj = bpy.data.objects.new("GrassTile", mesh)
    link(obj)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for vert in bm.verts:
        vert.co.x *= 1.0
        vert.co.y *= 1.0
        vert.co.z = vert.co.z * 0.22 - 0.22
        if vert.co.z > -0.05:
            vert.co.z += uneven(vert.co.x, vert.co.y, 0.7)
            vert.co.x += uneven(vert.co.y, vert.co.x, 1.4) * 0.4
            vert.co.y += uneven(vert.co.x, vert.co.y, 2.1) * 0.4
    bmesh.ops.bevel(
        bm,
        geom=list(bm.edges),
        offset=0.035,
        segments=2,
        affect="EDGES",
    )
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    material = principled("Grass", (0.27, 0.46, 0.42), roughness=0.9)
    obj.data.materials.append(material)
    return obj


def paint_grass(material):
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 7.5
    noise.inputs["Detail"].default_value = 6.0
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.32
    ramp.color_ramp.elements[0].color = (0.18, 0.34, 0.32, 1)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (0.36, 0.52, 0.44, 1)
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])


def main():
    random.seed(7)
    reset_scene()
    tile = build_tile()
    apply_transforms(tile)
    set_origin_to_top_center(tile)
    unwrap(tile)

    material = tile.data.materials[0]
    paint_grass(material)

    color_image = new_image("GrassColor", 1024)
    ao_image = new_image("GrassAO", 1024)
    attach_bake_target(material, color_image)
    bake(tile, "DIFFUSE", {"COLOR"})
    attach_bake_target(material, ao_image)
    bake(tile, "AO")

    save_image(ao_image, TEXTURE_DIR / "grass-ao.png")
    multiply_ao(color_image, ao_image)
    save_image(color_image, TEXTURE_DIR / "grass-color.png")
    use_baked_maps(material, color_image)

    add_camera()
    add_lights()
    count = triangle_count(tile)
    print(f"grass tile triangles: {count}")
    export_glb(MODEL_DIR / "grass-tile.glb")
    render_preview(PREVIEW_DIR / "grass-tile.png")


if __name__ == "__main__":
    main()
