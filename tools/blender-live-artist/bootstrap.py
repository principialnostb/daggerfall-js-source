"""Detach the scene from its source before enabling the project tools."""
import os
from pathlib import Path
import runpy
import sys

import bpy

root = Path(os.environ["DFO_ARTIST_WORKSPACE"]).resolve(strict=True)
if not bpy.data.filepath:
    bpy.ops.wm.read_factory_settings(use_empty=True)
work_file = root / "working.blend"
if work_file.exists():
    raise FileExistsError(work_file)
if "FINISHED" not in bpy.ops.wm.save_as_mainfile(filepath=str(work_file), relative_remap=True):
    raise RuntimeError("Could not create the working scene")
sys.path.insert(0, str(Path(__file__).resolve().parent))
import addon
import modeling

modeling.initialize_ids()
# The launcher may explicitly supply a trusted local Blender script. The socket
# protocol never accepts script paths or Python source.
requested_script = os.environ.pop("DFO_ARTIST_SCRIPT", "")
if requested_script:
    script = Path(requested_script).resolve(strict=True)
    if not Path(requested_script).is_absolute() or str(script).startswith(("//", "\\\\")) or script.suffix.lower() != ".py":
        raise ValueError("Choose an absolute local Python script")
    runpy.run_path(str(script), run_name="__main__")
    modeling.editable_session()
addon.register()
