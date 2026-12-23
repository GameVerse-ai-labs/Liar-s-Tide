"""Regenerate the remaining Blender models and the overview preview.

The stage 1 grass tile and hooded figure stay as they are.
"""

import runpy
from pathlib import Path

HERE = Path(__file__).resolve().parent


def run(script):
    runpy.run_path(str(HERE / script), run_name="__main__")


if __name__ == "__main__":
    run("build_remaining_models.py")
    run("render_all_preview.py")
