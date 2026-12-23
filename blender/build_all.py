"""Regenerate the grass tile and hooded figure."""

import runpy
from pathlib import Path

HERE = Path(__file__).resolve().parent


def run(script):
    runpy.run_path(str(HERE / script), run_name="__main__")


if __name__ == "__main__":
    run("build_grass_tile.py")
    run("build_hooded_figure.py")
