@echo off
setlocal
set "PIXAL_LAUNCHER=%~f0"
title Pixal3D - Buildings Balanced + Roof CLI
powershell.exe -NoLogo -NoProfile -Command "$lines=[IO.File]::ReadAllLines($env:PIXAL_LAUNCHER); $i=[Array]::IndexOf($lines,'# POWERSHELL_PAYLOAD'); if($i -lt 0){exit 1}; & ([scriptblock]::Create(($lines[($i+1)..($lines.Length-1)] -join [Environment]::NewLine)))"
set "RC=%ERRORLEVEL%"
echo.
pause
exit /b %RC%
# POWERSHELL_PAYLOAD
$ErrorActionPreference = 'Stop'
$root = 'D:\Pixal3D'
$distro = 'Ubuntu-22.04'
$distance = 3.1192
$fovDegrees = 20
$resolution = 1024
$structureSteps = 16
$shapeSteps = 16
$textureSteps = 12
$seed = 42
# Independent export budgets; adjust here if a specific asset needs more detail.
$decimationTarget = 50000
$textureSize = 2048
$maxNumTokens = 49152
$profile = 'buildings'
$roles = @(
    @{ Name = 'front'; Angle = 0; Aliases = @('front') },
    @{ Name = 'right'; Angle = 90; Aliases = @('right','right_side','right-side','90') },
    @{ Name = 'back'; Angle = 180; Aliases = @('back') },
    @{ Name = 'left'; Angle = 270; Aliases = @('left','left_side','left-side','270') },
    @{ Name = 'roof_up'; Angle = 0; Elevation = 90; Aliases = @('roof_up') }
)
try {
    if (-not (Test-Path -LiteralPath (Join-Path $root 'inference_mv.py') -PathType Leaf)) {
        throw "Cannot find $root\inference_mv.py. Check the Pixal3D installation."
    }
    if (-not (Get-Command wsl.exe -ErrorAction SilentlyContinue)) { throw 'WSL is not installed.' }
    Write-Host 'Pixal3D Buildings Balanced + Roof | Multi-View CLI' -ForegroundColor Cyan
    Write-Host 'Close Pixal3D web generation and other GPU-heavy tasks before starting.'
    Write-Host 'Required names: front, right, back, left (PNG/JPG/JPEG/WEBP).'
    Write-Host 'RIGHT (90 deg, +X): front points left. LEFT (270 deg, -X): front points right.'
    Write-Host 'Optional fifth view: roof_up (directly overhead, entrance side at bottom).'
    Write-Host 'roof_under is ignored. The roof_up camera always uses the overhead preset.'
    Write-Host ''
    while ($true) {
        $raw = Read-Host 'Enter or paste the reference folder path (Enter to cancel)'
        if ([string]::IsNullOrWhiteSpace($raw)) { exit 0 }
        $src = [Environment]::ExpandEnvironmentVariables($raw.Trim().Trim('"'))
        if (-not (Test-Path -LiteralPath $src -PathType Container)) {
            Write-Host 'Folder not found. Enter the full path again.' -ForegroundColor Yellow
            continue
        }
        $src = (Get-Item -LiteralPath $src).FullName
        Write-Host "Folder found: $src" -ForegroundColor Green
        $files = @(Get-ChildItem -LiteralPath $src -File | Where-Object { $_.Extension -in @('.png','.jpg','.jpeg','.webp') })
        $selected = @()
        $valid = $true
        foreach ($role in $roles) {
            $matches = @($files | Where-Object { $_.BaseName -in $role.Aliases })
            if ($matches.Count -eq 0 -and $role.ContainsKey('Elevation')) { continue }
            if ($matches.Count -ne 1) {
                $valid = $false
                if ($matches.Count -eq 0) {
                    Write-Host ("Missing: {0} ({1} deg)" -f $role.Name, $role.Angle) -ForegroundColor Yellow
                } else {
                    Write-Host ("Ambiguous {0}: {1}" -f $role.Name, ($matches.Name -join ', ')) -ForegroundColor Yellow
                }
                continue
            }
            $selected += [pscustomobject]@{ Role = $role.Name; Angle = $role.Angle; Elevation = [double]$role.Elevation; File = $matches[0] }
            Write-Host ("  {0,-14} {1,3} deg  ->  {2}" -f $role.Name, $role.Angle, $matches[0].Name) -ForegroundColor Green
        }
        if (-not $valid) {
            Write-Host 'Rename or remove ambiguous copies in the source folder, then try again.'
            continue
        }
        Write-Host ''
        $cameraFile = Join-Path $src 'transforms.json'
        $cameraData = $null
        if (Test-Path -LiteralPath $cameraFile -PathType Leaf) {
            $cameraData = Get-Content -LiteralPath $cameraFile -Raw -Encoding UTF8 | ConvertFrom-Json
            foreach ($item in $selected) {
                $cameras = @($cameraData.frames | Where-Object {
                    [IO.Path]::GetFileNameWithoutExtension($_.file_path) -eq $item.File.BaseName
                })
                if ($item.Role -eq 'roof_up' -and $cameras.Count -eq 0) { continue }
                if ($cameras.Count -ne 1) { throw "Expected one camera in transforms.json for $($item.File.Name)." }
                $item | Add-Member -NotePropertyName Camera -NotePropertyValue $cameras[0]
            }
            Write-Host 'Using facade poses and available FOV from transforms.json. roof_up uses the overhead preset.'
        } else {
            Write-Host "Using default camera poses, FOV $fovDegrees deg, radius $distance."
        }
        Write-Host "Views selected: $($selected.Count)"
        Write-Host "Resolution: $resolution | Seed: $seed | Low-VRAM: ON"
        Write-Host "Export: $decimationTarget triangles target | $textureSize px atlas | Token cap: $maxNumTokens"
        Write-Host "Structure / shape / texture steps: $structureSteps / $shapeSteps / $textureSteps"
        $answer = Read-Host 'Press Enter to start, or type N to choose a different folder'
        if ($answer -match '^[nN]') { continue }
        if ($answer -ne '' -and $answer -notmatch '^[yY]') { exit 0 }
        break
    }

    # The canonical camera is on -Y; Z is up. Right, up and backward
    # are the columns of the Blender/NeRF camera-to-world matrix.
    $safeName = ((Split-Path -Leaf $src) -replace '[^a-zA-Z0-9_-]', '_').Trim([char[]]'_-')
    if (-not $safeName) { $safeName = 'asset' }
    if ($safeName.Length -gt 40) { $safeName = $safeName.Substring(0,40) }
    $jobName = '{0}_{1}_{2}' -f $safeName, (Get-Date -Format 'yyyyMMdd_HHmmss'), ([guid]::NewGuid().ToString('N').Substring(0,8))
    $jobDir = Join-Path (Join-Path $root 'outputs\buildings-cli') $jobName
    $inputDir = Join-Path $jobDir 'references'
    New-Item -ItemType Directory -Path $inputDir -Force | Out-Null
    $frames = @()
    foreach ($item in $selected) {
        $name = $item.Role + $item.File.Extension.ToLowerInvariant()
        Copy-Item -LiteralPath $item.File.FullName -Destination (Join-Path $inputDir $name)
        $angle = [double]$item.Angle * [Math]::PI / 180.0
        $cos = [Math]::Round([Math]::Cos($angle), 10)
        $sin = [Math]::Round([Math]::Sin($angle), 10)
        $el = $item.Elevation * [Math]::PI / 180
        $se = [Math]::Sin($el)
        $ce = [Math]::Round([Math]::Cos($el), 10)
        $dx = $sin * $ce
        $dy = -$cos * $ce
        $matrix = @(
            @($cos, (-$sin*$se), $dx, ($distance*$dx)),
            @($sin, ($cos*$se), $dy, ($distance*$dy)),
            @(0, $ce, $se, ($distance*$se)),
            @(0, 0, 0, 1)
        )
        $frame = [ordered]@{file_path=$name; name=$item.Role; transform_matrix=$matrix}
        if ($cameraData) {
            if ($item.Role -ne 'roof_up') { $frame.transform_matrix = $item.Camera.transform_matrix }
            if ($null -ne $item.Camera.camera_angle_x) { $frame.camera_angle_x = $item.Camera.camera_angle_x }
        }
        $frames += $frame
    }
    $meta = [ordered]@{mesh_scale=1.0; frames=$frames; camera_angle_x=($fovDegrees * [Math]::PI / 180)}
    if ($cameraData) {
        if ($null -ne $cameraData.camera_angle_x) { $meta.camera_angle_x = $cameraData.camera_angle_x }
        if ($null -ne $cameraData.mesh_scale) { $meta.mesh_scale = $cameraData.mesh_scale }
    } else {
        $meta.camera_angle_x = $fovDegrees * [Math]::PI / 180
    }
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [IO.File]::WriteAllText((Join-Path $inputDir 'transforms.json'), ($meta | ConvertTo-Json -Depth 10), $utf8)
    $settings = [ordered]@{ source_folder = $src; resolution = $resolution; seed = $seed; low_vram = $true; camera_source = $(if ($cameraData) { "transforms.json" } else { "preset" }); cameras = $frames; mesh_scale = $meta.mesh_scale; structure_steps = $structureSteps; shape_steps = $shapeSteps; texture_steps = $textureSteps; decimation_target = $decimationTarget; texture_size = $textureSize; max_num_tokens = $maxNumTokens; profile = $profile; status = 'prepared' }
    [IO.File]::WriteAllText((Join-Path $jobDir 'settings.json'), ($settings | ConvertTo-Json -Depth 4), $utf8)
    $relative = 'outputs/buildings-cli/' + $jobName
    $out = Join-Path $jobDir 'model.glb'
    Write-Host ''
    Write-Host "Output: $out" -ForegroundColor Cyan
    # Per-job wrapper: one inference, one export, no installation changes.
    $wrapper = @'
import argparse
import ast
import gc
import inspect
import io
import json
import os
import struct
import sys
import types
from pathlib import Path
from PIL import Image, ImageChops

p = argparse.ArgumentParser(description="Pixal3D resource-balanced multi-view")
p.add_argument("--views_dir", required=True)
p.add_argument("--output", required=True)
p.add_argument("--resolution", type=int, choices=(1024,1536), default=1024)
p.add_argument("--seed", type=int, default=42)
p.add_argument("--num_views", type=int, choices=(4,5), required=True)
p.add_argument("--low_vram", action="store_true")
p.add_argument("--structure_steps", type=int, default=12)
p.add_argument("--shape_steps", type=int, default=12)
p.add_argument("--texture_steps", type=int, default=12)
p.add_argument("--decimation_target", type=int, required=True)
p.add_argument("--texture_size", type=int, choices=(1024,2048,4096), required=True)
p.add_argument("--max_num_tokens", type=int, default=49152)
p.add_argument("--profile", choices=("mobs","buildings"), required=True)
a = p.parse_args()
if min(a.decimation_target, a.max_num_tokens, a.structure_steps, a.shape_steps, a.texture_steps) < 1:
    p.error("Budgets and sampling steps must be positive")
root = Path.cwd()
views = Path(a.views_dir)
settings_path = Path(a.output).parent / "settings.json"
settings = json.loads(settings_path.read_text(encoding="utf-8-sig"))
meta = json.loads((views / "transforms.json").read_text(encoding="utf-8"))
expected = ["front","right","back","left"] + (["roof_up"] if a.num_views == 5 else [])
frames = meta["frames"]
if len(frames) != a.num_views or [Path(f["file_path"]).stem for f in frames] != expected:
    p.error("Incorrect reference order: expected " + str(expected))
import math
for frame in frames:
    matrix = frame.get("transform_matrix")
    if not isinstance(matrix,list) or len(matrix)!=4 or not all(isinstance(row,list) and len(row)==4 and all(isinstance(x,(int,float)) and math.isfinite(x) for x in row) for row in matrix):
        p.error("Invalid camera matrix for " + frame["file_path"])
    fov = frame.get("camera_angle_x",meta.get("camera_angle_x"))
    if not isinstance(fov,(int,float)) or not 0 < fov < math.pi:
        p.error("Expected camera_angle_x in radians for " + frame["file_path"])
sizes = set()
for f in frames:
    path = views / f["file_path"]
    with Image.open(path) as im:
        w,h = im.size
        sizes.add(im.size)
        if a.profile == "buildings" and w != h:
            p.error(f"Non-square building reference: {path.name}")
        if min(w,h) < 1024:
            print(f"WARNING: {path.name} below 1024px; no automatic upscale", flush=True)
        # Bounded-size diagnostic only; source image is not modified.
        if a.profile == "buildings":
            rgba = im.convert("RGBA")
            rgba.thumbnail((512,512))
            alpha = rgba.getchannel("A")
            if alpha.getextrema()[0] < 255:
                bbox = alpha.point(lambda x: 255 if x > 32 else 0).getbbox()
            else:
                rgb = rgba.convert("RGB")
                diff = ImageChops.difference(rgb, Image.new("RGB",rgb.size,rgb.getpixel((0,0)))).convert("L")
                bbox = diff.point(lambda x: 255 if x > 25 else 0).getbbox()
            if bbox is None:
                p.error(f"Empty reference: {path.name}")
            x0,y0,x1,y1 = bbox
            sw,sh = rgba.size
            if min(x0,y0,sw-x1,sh-y1) < .02*min(sw,sh):
                print(f"WARNING: {path.name} may touch frame edge", flush=True)
            if max((x1-x0)/sw,(y1-y0)/sh) < .60:
                print(f"WARNING: small silhouette in {path.name}", flush=True)
            del rgba, alpha
            if 'rgb' in locals():
                del rgb, diff
        print(f"[Reference] {path.name}: {w}x{h}", flush=True)
if a.profile == "buildings" and len(sizes) != 1:
    p.error("All building views must have identical dimensions")
gc.collect()

kwargs = dict(views_dir=a.views_dir, output_path=a.output, num_views=a.num_views,
              seed=a.seed, low_vram=a.low_vram, resolution=a.resolution,
              ss_sampling_steps=a.structure_steps,
              shape_slat_sampling_steps=a.shape_steps,
              tex_slat_sampling_steps=a.texture_steps,
              ss_guidance_strength=7.5, shape_slat_guidance_strength=7.5,
              tex_slat_guidance_strength=1.0, max_num_tokens=a.max_num_tokens)
source = root / "inference_mv.py"
tree = ast.parse(source.read_text(encoding="utf-8-sig"), filename=str(source))
func = next((n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "run_inference"), None)
if func is None or not set(kwargs).issubset({x.arg for x in func.args.args + func.args.kwonlyargs}):
    p.error("Unsupported local run_inference API; no generation started")
# Patch ONLY the in-memory AST, before imports/model loading. Never edit installation.
calls = [n for n in ast.walk(func) if isinstance(n, ast.Call) and
         isinstance(n.func, ast.Attribute) and n.func.attr == "to_glb"]
if len(calls) != 1:
    p.error("Expected one to_glb export call; no generation started")
export = {k.arg:k for k in calls[0].keywords if k.arg is not None}
if not {"decimation_target","texture_size"}.issubset(export):
    p.error("Local exporter does not expose expected budgets; no generation started")
for key,value in (("decimation_target",a.decimation_target),("texture_size",a.texture_size)):
    export[key].value = ast.copy_location(ast.Constant(value=value),export[key].value)
# Preserve launcher allocator choice if upstream assigns an unconditional value.
# Only change the exact known os.environ assignment, never unrelated settings.
class AllocatorFix(ast.NodeTransformer):
    def visit_Assign(self,node):
        if len(node.targets)==1:
            t=node.targets[0]
            if (isinstance(t,ast.Subscript) and isinstance(t.value,ast.Attribute)
                and isinstance(t.value.value,ast.Name) and t.value.value.id=="os"
                and t.value.attr=="environ" and isinstance(t.slice,ast.Constant)
                and t.slice.value=="PYTORCH_CUDA_ALLOC_CONF" and isinstance(node.value,ast.Constant)):
                return ast.copy_location(ast.Expr(value=ast.Call(func=ast.Attribute(value=t.value,attr="setdefault",ctx=ast.Load()),args=[t.slice,node.value],keywords=[])),node)
        return self.generic_visit(node)
tree=ast.fix_missing_locations(AllocatorFix().visit(tree))
settings.update(decimation_target=a.decimation_target, texture_size=a.texture_size,
                max_num_tokens=a.max_num_tokens, inference_args=kwargs,
                status="running", export_method="in_memory_ast_override")
def save_settings():
    tmp=settings_path.with_suffix(".tmp")
    tmp.write_text(json.dumps(settings,indent=2,ensure_ascii=False),encoding="utf-8")
    tmp.replace(settings_path)
save_settings()
sys.path.insert(0,str(root))
module=types.ModuleType("inference_mv")
module.__file__=str(source)
sys.modules[module.__name__]=module
try:
    exec(compile(tree,str(source),"exec"),module.__dict__)
    inspect.signature(module.run_inference).bind(**kwargs)
    print("[Inference] " + json.dumps(kwargs),flush=True)
    print(f"[Export] target={a.decimation_target:,} triangles | atlas={a.texture_size}px",flush=True)
    module.run_inference(**kwargs)
except BaseException:
    settings["status"]="failed"
    save_settings()
    raise
# Read GLB metadata without loading the complete geometry or all textures into RAM.
def inspect_glb(path):
    with open(path,"rb") as f:
        magic,version,length=struct.unpack("<4sII",f.read(12))
        if magic!=b"glTF" or version!=2 or length!=os.path.getsize(path):
            raise ValueError("Invalid GLB header")
        n,kind=struct.unpack("<I4s",f.read(8))
        if kind!=b"JSON": raise ValueError("Missing GLB JSON")
        doc=json.loads(f.read(n))
        triangles=0
        for mesh in doc.get("meshes",[]):
            for prim in mesh["primitives"]:
                mode=prim.get("mode",4)
                count=doc["accessors"][prim.get("indices",prim["attributes"]["POSITION"])]["count"]
                if mode==4: triangles+=count//3
                elif mode in (5,6): triangles+=max(0,count-2)
        textures=[]
        header=f.read(8)
        if len(header)==8:
            _,kind=struct.unpack("<I4s",header)
            base=f.tell()
            if kind==b"BIN\x00":
                for img in doc.get("images",[]):
                    if "bufferView" not in img: continue
                    bv=doc["bufferViews"][img["bufferView"]]
                    f.seek(base+bv.get("byteOffset",0))
                    with Image.open(io.BytesIO(f.read(bv["byteLength"]))) as pic:
                        textures.append(list(pic.size))
        return dict(triangles=triangles, image_sizes=textures, bytes=length)
try:
    actual=inspect_glb(a.output)
    settings["actual_glb"]=actual
    settings["status"]="complete"
    print("[Actual GLB] "+json.dumps(actual),flush=True)
    if actual["triangles"]>a.decimation_target:
        print("WARNING: exporter exceeded triangle target",flush=True)
    if any(max(s)>a.texture_size for s in actual["image_sizes"]):
        print("WARNING: exporter exceeded texture target",flush=True)
except Exception as exc:
    settings["status"]="exported_unverified"
    settings["inspection_error"]=str(exc)
    print("WARNING: GLB metadata inspection failed: "+str(exc),flush=True)
finally:
    save_settings()
'@
    [IO.File]::WriteAllText((Join-Path $jobDir 'balanced_cli.py'), $wrapper, $utf8)
    $cmd = 'source ~/pixal3d-env/bin/activate && cd /mnt/d/Pixal3D && PYTORCH_CUDA_ALLOC_CONF=backend:cudaMallocAsync OPENCV_IO_ENABLE_OPENEXR=1 HF_HUB_DISABLE_XET=1 HF_HUB_DOWNLOAD_TIMEOUT=120 ATTN_BACKEND=sdpa exec python -u ' + $relative + '/balanced_cli.py --views_dir ' + $relative + '/references --output ' + $relative + '/model.glb --low_vram --resolution ' + $resolution + ' --seed ' + $seed + ' --num_views ' + $selected.Count + ' --structure_steps ' + $structureSteps + ' --shape_steps ' + $shapeSteps + ' --texture_steps ' + $textureSteps + ' --decimation_target ' + $decimationTarget + ' --texture_size ' + $textureSize + ' --max_num_tokens ' + $maxNumTokens + ' --profile ' + $profile
    & wsl.exe -d $distro -- bash -c $cmd
    $rc = $LASTEXITCODE
    if ($rc -ne 0) { throw "Pixal3D exited with code $rc. Inputs preserved in $jobDir" }
    if (-not (Test-Path -LiteralPath $out -PathType Leaf)) { throw "No GLB was produced. Check $jobDir" }
    # Verify the GLB header and declared byte length before reporting success.
    $stream = [IO.File]::OpenRead($out)
    try {
        $head = New-Object byte[] 12
        $read = $stream.Read($head, 0, 12)
        if ($read -ne 12 -or [Text.Encoding]::ASCII.GetString($head,0,4) -ne 'glTF' -or [BitConverter]::ToUInt32($head,4) -ne 2 -or [BitConverter]::ToUInt32($head,8) -ne $stream.Length) {
            throw 'The output file has an invalid or incomplete GLB header.'
        }
    } finally { $stream.Dispose() }
    Write-Host ''
    Write-Host 'DONE. GLB saved successfully:' -ForegroundColor Green
    Write-Host $out
    Start-Process explorer.exe -ArgumentList ('"' + $jobDir + '"')
    exit 0
} catch {
    Write-Host ''
    Write-Host ('ERROR: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
