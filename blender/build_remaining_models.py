"""Build the remaining Liar's Tide models: tiles, cracked tiles, bottle, scroll, and props."""

from __future__ import annotations

import math
import random

import bpy
import bmesh
from mathutils import Vector

from common import (
    MODEL_DIR,
    TEXTURE_DIR,
    apply_transforms,
    attach_bake_target,
    bake,
    export_glb,
    link,
    multiply_ao,
    new_image,
    principled,
    reset_scene,
    save_image,
    triangle_count,
    unwrap,
    use_baked_maps,
)

TILE_THICKNESS = 0.22
PROP_HEIGHT_LIMIT = 0.16
BAKE_SIZE = 512


def clear_objects():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)


def mesh_object(name):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    link(obj)
    return obj


def finish_mesh(obj, bm):
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def wave(x, y, seed):
    return (
        math.sin(x * 8.4 + seed) * 0.012
        + math.cos(y * 6.8 - seed * 0.6) * 0.01
        + math.sin((x - y) * 11.5 + seed) * 0.006
    )


def paint(material, dark, light, scale, roughness=0.9):
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    tex = nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = scale
    tex.inputs["Detail"].default_value = 6.0
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.28
    ramp.color_ramp.elements[0].color = (*dark, 1)
    ramp.color_ramp.elements[1].position = 0.76
    ramp.color_ramp.elements[1].color = (*light, 1)
    links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])


def bake_material(obj, prefix, ao_strength=0.4):
    unwrap(obj)
    material = obj.data.materials[0]
    color_image = new_image(f"{prefix}Color", BAKE_SIZE)
    ao_image = new_image(f"{prefix}AO", BAKE_SIZE)
    attach_bake_target(material, color_image)
    bake(obj, "DIFFUSE", {"COLOR"})
    attach_bake_target(material, ao_image)
    bake(obj, "AO")
    save_image(ao_image, TEXTURE_DIR / f"{prefix}-ao.png")
    multiply_ao(color_image, ao_image, strength=ao_strength)
    save_image(color_image, TEXTURE_DIR / f"{prefix}-color.png")
    use_baked_maps(material, color_image)


def set_tile_origin(obj):
    """Put the origin at the center of the playable top, with the top at z=0."""
    mesh = obj.data
    top = max(vertex.co.z for vertex in mesh.vertices)
    top_verts = [vertex for vertex in mesh.vertices if vertex.co.z > top - 0.05]
    min_x = min(vertex.co.x for vertex in top_verts)
    max_x = max(vertex.co.x for vertex in top_verts)
    min_y = min(vertex.co.y for vertex in top_verts)
    max_y = max(vertex.co.y for vertex in top_verts)
    center_x = (min_x + max_x) * 0.5
    center_y = (min_y + max_y) * 0.5
    for vertex in mesh.vertices:
        vertex.co.x -= center_x
        vertex.co.y -= center_y
        vertex.co.z -= top
    mesh.update()
    obj.location = (0, 0, 0)
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)


def add_rock(bm, location, scale, seed):
    rock = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    for vert in rock["verts"]:
        jag = 0.75 + abs(wave(vert.co.x, vert.co.y, seed)) * 8.0
        vert.co.x = vert.co.x * scale[0] * jag + location[0]
        vert.co.y = vert.co.y * scale[1] * jag + location[1]
        vert.co.z = vert.co.z * scale[2] * jag + location[2]


def build_tile_mesh(name, seed, kind, top_amp, rock):
    obj = mesh_object(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    top_faces = [face for face in bm.faces if face.normal.z > 0.9]
    bottom_faces = [face for face in bm.faces if face.normal.z < -0.9]
    top_edges = {edge for face in top_faces for edge in face.edges}
    bottom_edges = {edge for face in bottom_faces for edge in face.edges}
    bmesh.ops.subdivide_edges(bm, edges=list(top_edges), cuts=3, use_grid_fill=True)
    bmesh.ops.subdivide_edges(bm, edges=list(bottom_edges), cuts=2, use_grid_fill=True)
    for vert in bm.verts:
        vert.co.z = vert.co.z * TILE_THICKNESS - TILE_THICKNESS
        if vert.co.z > -0.05:
            lift = wave(vert.co.x, vert.co.y, seed) * top_amp
            if kind == "sand":
                lift += math.sin(vert.co.x * 14.0 + seed) * 0.008 * top_amp
            if kind == "stone":
                lift += abs(wave(vert.co.x * 1.6, vert.co.y * 1.4, seed + 2.0)) * 0.45 * top_amp
            vert.co.z += lift
            vert.co.x = max(-0.5, min(0.5, vert.co.x))
            vert.co.y = max(-0.5, min(0.5, vert.co.y))
        elif vert.co.z < -TILE_THICKNESS + 0.04:
            jag = wave(vert.co.x + 1.7, vert.co.y - 0.4, seed + 3.0) * rock
            vert.co.x += jag * 0.35
            vert.co.y -= jag * 0.25
            vert.co.z -= 0.02 + abs(jag) * 0.9
    rng = random.Random(seed)
    rim = [
        (-0.34, -0.34),
        (0.34, -0.32),
        (-0.32, 0.34),
        (0.33, 0.31),
        (0.0, -0.36),
        (-0.36, 0.02),
        (0.36, 0.04),
        (0.02, 0.0),
    ]
    for index, (x, y) in enumerate(rim):
        add_rock(
            bm,
            (
                x + rng.uniform(-0.03, 0.03),
                y + rng.uniform(-0.03, 0.03),
                -0.33 - rng.uniform(0.04, 0.08),
            ),
            (rng.uniform(0.09, 0.14), rng.uniform(0.08, 0.13), rng.uniform(0.06, 0.09)),
            seed + index,
        )
    bevel = 0.026 if kind == "stone" else 0.032
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES")
    finish_mesh(obj, bm)
    apply_transforms(obj)
    set_tile_origin(obj)
    return obj


def paint_tile(obj, prefix, dark, light, scale):
    material = principled(prefix, light, 0.9)
    obj.data.materials.clear()
    obj.data.materials.append(material)
    paint(material, dark, light, scale)
    bake_material(obj, prefix)


def export_tile(obj, filename):
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    print(
        f"{filename} triangles: {triangle_count(obj)} "
        f"top_z={max(zs):.3f} bottom_z={min(zs):.3f} "
        f"span={max(xs) - min(xs):.3f}x{max(ys) - min(ys):.3f}"
    )
    export_glb(MODEL_DIR / filename)


def shrink_polygon(poly, amount):
    cx = sum(point[0] for point in poly) / len(poly)
    cy = sum(point[1] for point in poly) / len(poly)
    shrunk = []
    for x, y in poly:
        dx, dy = x - cx, y - cy
        length = math.hypot(dx, dy) or 1.0
        shrunk.append((x - dx / length * amount, y - dy / length * amount))
    return shrunk


def crack_cells(seed):
    rng = random.Random(seed)
    xs = [-0.5, rng.uniform(-0.12, 0.12), 0.5]
    ys = [-0.5, rng.uniform(-0.14, 0.04), rng.uniform(0.1, 0.32), 0.5]
    points = {}
    for iy, y in enumerate(ys):
        for ix, x in enumerate(xs):
            px, py = x, y
            if 0 < ix < len(xs) - 1:
                px += rng.uniform(-0.06, 0.06)
            if 0 < iy < len(ys) - 1:
                py += rng.uniform(-0.06, 0.06)
            points[(ix, iy)] = (px, py)
    cells = []
    for iy in range(3):
        for ix in range(2):
            cells.append(
                [
                    points[(ix, iy)],
                    points[(ix + 1, iy)],
                    points[(ix + 1, iy + 1)],
                    points[(ix, iy + 1)],
                ]
            )
    return [shrink_polygon(cell, 0.014) for cell in cells]


def build_shard(name, polygon, seed, kind, top_amp, rock):
    obj = mesh_object(name)
    bm = bmesh.new()
    top_verts = []
    bot_verts = []
    for x, y in polygon:
        lift = wave(x, y, seed) * top_amp
        if kind == "sand":
            lift += math.sin(x * 14.0 + seed) * 0.006
        top_verts.append(bm.verts.new((x, y, lift)))
        jag = wave(x + 1.4, y - 0.3, seed + 2.0) * rock
        bot_verts.append(
            bm.verts.new((x + jag * 0.2, y - jag * 0.15, -TILE_THICKNESS - 0.015 - abs(jag) * 0.5))
        )
    bm.faces.new(top_verts)
    bm.faces.new(list(reversed(bot_verts)))
    count = len(polygon)
    for index in range(count):
        nxt = (index + 1) % count
        bm.faces.new((top_verts[index], top_verts[nxt], bot_verts[nxt], bot_verts[index]))
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=1, use_grid_fill=True)
    cx = sum(point[0] for point in polygon) / len(polygon)
    cy = sum(point[1] for point in polygon) / len(polygon)
    add_rock(bm, (cx, cy, -TILE_THICKNESS - 0.07), (0.08, 0.07, 0.055), seed)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.008, segments=1, affect="EDGES")
    finish_mesh(obj, bm)
    apply_transforms(obj)
    return obj


def cracked_tile(kind, seed, tile_kind, dark, light, scale, top_amp, rock):
    pieces = []
    for index, cell in enumerate(crack_cells(seed + 20)):
        piece = build_shard(f"{kind}Crack{index + 1}", cell, seed + index, tile_kind, top_amp, rock)
        pieces.append(piece)
    top = max(vertex.co.z for piece in pieces for vertex in piece.data.vertices)
    for piece in pieces:
        for vertex in piece.data.vertices:
            vertex.co.z -= top
        piece.data.update()
        paint_tile(piece, f"{kind}-crack-{piece.name[-1]}", dark, light, scale)
        print(f"{piece.name} triangles: {triangle_count(piece)}")
    if not 5 <= len(pieces) <= 7:
        raise SystemExit(f"{kind} cracked tile has {len(pieces)} pieces.")
    export_glb(MODEL_DIR / f"{kind}-tile-cracked.glb")
    return pieces


def sit_on_ground(obj):
    min_z = min(vertex.co.z for vertex in obj.data.vertices)
    for vertex in obj.data.vertices:
        vertex.co.z -= min_z
    obj.data.update()


def prop_height(obj):
    return max(vertex.co.z for vertex in obj.data.vertices)


def assert_prop_safe(obj, label):
    height = prop_height(obj)
    span_x = max(v.co.x for v in obj.data.vertices) - min(v.co.x for v in obj.data.vertices)
    span_y = max(v.co.y for v in obj.data.vertices) - min(v.co.y for v in obj.data.vertices)
    print(f"{label} height: {height:.3f} span: {span_x:.3f}x{span_y:.3f}")
    if height > PROP_HEIGHT_LIMIT:
        raise SystemExit(f"{label} is tall enough to hide a player or tile label.")
    if span_x > 0.34 or span_y > 0.34:
        raise SystemExit(f"{label} is wide enough to cover a tile label.")


def add_bottle():
    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.068, depth=0.15, location=(0, 0, 0.075))
    body = bpy.context.active_object
    body.name = "BottleBody"
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.026, depth=0.065, location=(0, 0, 0.175))
    neck = bpy.context.active_object
    neck.name = "BottleNeck"
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.033, depth=0.022, location=(0, 0, 0.216))
    lip = bpy.context.active_object
    lip.name = "BottleLip"
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.022, depth=0.028, location=(0, 0, 0.236))
    cork = bpy.context.active_object
    cork.name = "BottleCork"

    glass = principled("Glass", (0.7, 0.84, 0.86), 0.08)
    bsdf = glass.node_tree.nodes.get("Principled BSDF")
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = 0.92
    elif "Transmission" in bsdf.inputs:
        bsdf.inputs["Transmission"].default_value = 0.92
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = 1.45
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = 0.55
    cork_mat = principled("Cork", (0.62, 0.46, 0.28), 0.86)
    paint(cork_mat, (0.45, 0.32, 0.18), (0.7, 0.52, 0.32), 8.0)
    for obj in (body, neck, lip):
        obj.data.materials.append(glass)
        apply_transforms(obj)
    cork.data.materials.append(cork_mat)
    apply_transforms(cork)
    unwrap(cork)
    cork_color = new_image("CorkColor", BAKE_SIZE)
    cork_ao = new_image("CorkAO", BAKE_SIZE)
    attach_bake_target(cork_mat, cork_color)
    bake(cork, "DIFFUSE", {"COLOR"})
    attach_bake_target(cork_mat, cork_ao)
    bake(cork, "AO")
    save_image(cork_ao, TEXTURE_DIR / "cork-ao.png")
    multiply_ao(cork_color, cork_ao, 0.3)
    save_image(cork_color, TEXTURE_DIR / "cork-color.png")
    use_baked_maps(cork_mat, cork_color)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in (body, neck, lip, cork):
        obj.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    bottle = bpy.context.active_object
    bottle.name = "GlassBottle"
    bottle.data.name = "GlassBottle"
    sit_on_ground(bottle)
    print(f"glass-bottle triangles: {triangle_count(bottle)}")
    export_glb(MODEL_DIR / "glass-bottle.glb")


def add_scroll():
    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.034, depth=0.22, location=(0, 0, 0.034))
    roll = bpy.context.active_object
    roll.rotation_euler = (0, math.radians(90), math.radians(16))
    apply_transforms(roll)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.02, 0.09, 0.006))
    sheet = bpy.context.active_object
    sheet.scale = (0.17, 0.12, 0.005)
    sheet.rotation_euler = (0, 0, math.radians(10))
    apply_transforms(sheet)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.013, depth=0.046, location=(0.0, 0.0, 0.034))
    band = bpy.context.active_object
    band.rotation_euler = (0, math.radians(90), math.radians(16))
    apply_transforms(band)

    paper = principled("Paper", (0.86, 0.78, 0.58), 0.92)
    paint(paper, (0.72, 0.64, 0.44), (0.9, 0.84, 0.66), 9.0)
    for obj in (roll, sheet, band):
        obj.data.materials.append(paper)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in (roll, sheet, band):
        obj.select_set(True)
    bpy.context.view_layer.objects.active = roll
    bpy.ops.object.join()
    scroll = bpy.context.active_object
    scroll.name = "PaperScroll"
    scroll.data.name = "PaperScroll"
    sit_on_ground(scroll)
    bake_material(scroll, "scroll", ao_strength=0.3)
    print(f"paper-scroll triangles: {triangle_count(scroll)}")
    export_glb(MODEL_DIR / "paper-scroll.glb")


def join_named(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    joined.data.name = name
    return joined


def prop_grass():
    blades = []
    specs = (
        (-0.03, 0.0, 0.09, 8, -6),
        (0.02, 0.015, 0.11, -4, 5),
        (0.0, -0.025, 0.08, 6, 3),
        (0.035, -0.01, 0.07, -7, -2),
        (-0.015, 0.028, 0.085, 5, 8),
    )
    for x, y, height, tilt_x, tilt_y in specs:
        bpy.ops.mesh.primitive_cone_add(
            vertices=5, radius1=0.013, radius2=0.002, depth=height, location=(x, y, height * 0.5)
        )
        blade = bpy.context.active_object
        blade.rotation_euler = (math.radians(tilt_x), math.radians(tilt_y), 0)
        apply_transforms(blade)
        blades.append(blade)
    material = principled("GrassTuft", (0.28, 0.48, 0.34), 0.9)
    paint(material, (0.18, 0.34, 0.26), (0.4, 0.58, 0.4), 11.0)
    for blade in blades:
        blade.data.materials.append(material)
    tuft = join_named(blades, "GrassTuft")
    sit_on_ground(tuft)
    bake_material(tuft, "grass-tuft", ao_strength=0.28)
    assert_prop_safe(tuft, "grass-tuft")
    export_glb(MODEL_DIR / "grass-tuft.glb")


def prop_pebbles():
    pebbles = []
    specs = ((-0.03, 0.01, 0.028), (0.025, -0.015, 0.022), (0.005, 0.03, 0.018), (-0.01, -0.028, 0.016))
    for x, y, scale in specs:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=scale, location=(x, y, scale * 0.55))
        pebble = bpy.context.active_object
        pebble.scale = (1.15, 0.9, 0.62)
        apply_transforms(pebble)
        pebbles.append(pebble)
    material = principled("Pebble", (0.46, 0.44, 0.4), 0.88)
    paint(material, (0.32, 0.31, 0.28), (0.56, 0.53, 0.48), 8.0)
    for pebble in pebbles:
        pebble.data.materials.append(material)
    group = join_named(pebbles, "Pebbles")
    sit_on_ground(group)
    bake_material(group, "pebbles", ao_strength=0.32)
    assert_prop_safe(group, "pebbles")
    export_glb(MODEL_DIR / "pebbles.glb")


def prop_driftwood():
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.026, depth=0.24, location=(0, 0, 0.022))
    wood = bpy.context.active_object
    wood.rotation_euler = (math.radians(90), math.radians(6), math.radians(22))
    apply_transforms(wood)
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.012, depth=0.07, location=(0.02, 0.01, 0.028))
    stub = bpy.context.active_object
    stub.rotation_euler = (math.radians(55), math.radians(10), math.radians(70))
    apply_transforms(stub)
    material = principled("Driftwood", (0.48, 0.36, 0.24), 0.9)
    paint(material, (0.34, 0.25, 0.16), (0.58, 0.44, 0.3), 7.0)
    wood.data.materials.append(material)
    stub.data.materials.append(material)
    log = join_named([wood, stub], "Driftwood")
    sit_on_ground(log)
    bake_material(log, "driftwood", ao_strength=0.34)
    assert_prop_safe(log, "driftwood")
    export_glb(MODEL_DIR / "driftwood.glb")


def prop_signpost():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.05))
    post = bpy.context.active_object
    post.scale = (0.024, 0.024, 0.1)
    apply_transforms(post)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.048, 0.0, 0.078))
    board = bpy.context.active_object
    board.scale = (0.085, 0.012, 0.028)
    board.rotation_euler = (math.radians(18), math.radians(-12), math.radians(-16))
    apply_transforms(board)
    wood = principled("SignWood", (0.46, 0.32, 0.2), 0.9)
    paint(wood, (0.32, 0.22, 0.14), (0.56, 0.4, 0.26), 6.5)
    post.data.materials.append(wood)
    board.data.materials.append(wood)
    sign = join_named([post, board], "BrokenSignpost")
    sit_on_ground(sign)
    bake_material(sign, "broken-signpost", ao_strength=0.34)
    assert_prop_safe(sign, "broken-signpost")
    export_glb(MODEL_DIR / "broken-signpost.glb")


def build_one_tile(filename, prefix, seed, kind, dark, light, scale, top_amp, rock):
    clear_objects()
    tile = build_tile_mesh(prefix, seed, kind, top_amp, rock)
    paint_tile(tile, prefix, dark, light, scale)
    export_tile(tile, filename)


def main():
    reset_scene()
    tiles = [
        ("grass-tile-b.glb", "GrassB", 2.4, "grass", (0.15, 0.3, 0.24), (0.38, 0.52, 0.36), 9.2, 1.35, 0.85),
        ("sand-tile-a.glb", "SandA", 4.1, "sand", (0.52, 0.42, 0.26), (0.78, 0.66, 0.42), 5.2, 0.75, 0.9),
        ("sand-tile-b.glb", "SandB", 5.6, "sand", (0.42, 0.32, 0.2), (0.66, 0.52, 0.32), 10.5, 1.45, 1.15),
        ("stone-tile-a.glb", "StoneA", 6.8, "stone", (0.3, 0.34, 0.36), (0.54, 0.56, 0.58), 4.4, 0.7, 1.15),
        ("stone-tile-b.glb", "StoneB", 8.3, "stone", (0.24, 0.28, 0.3), (0.46, 0.48, 0.5), 6.8, 1.15, 1.35),
    ]
    for spec in tiles:
        build_one_tile(*spec)

    cracked = [
        ("grass", 11, "grass", (0.16, 0.32, 0.28), (0.32, 0.48, 0.4), 8.0, 1.1, 0.8),
        ("sand", 13, "sand", (0.52, 0.44, 0.3), (0.72, 0.62, 0.42), 6.0, 0.85, 0.95),
        ("stone", 17, "stone", (0.3, 0.34, 0.36), (0.5, 0.52, 0.54), 5.0, 0.9, 1.2),
    ]
    for kind, seed, tile_kind, dark, light, scale, top_amp, rock in cracked:
        clear_objects()
        cracked_tile(kind, seed, tile_kind, dark, light, scale, top_amp, rock)

    clear_objects()
    add_bottle()
    clear_objects()
    add_scroll()
    clear_objects()
    prop_grass()
    clear_objects()
    prop_pebbles()
    clear_objects()
    prop_driftwood()
    clear_objects()
    prop_signpost()


if __name__ == "__main__":
    main()
