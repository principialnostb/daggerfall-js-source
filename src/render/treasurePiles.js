import { buildTreasureModel, hasTreasureModel, TreasurePaintBank, treasurePixelProfile, TREASURE_ART } from '../world/treasureModel.js';
import { buildGardenTree, isGardenTree } from '../world/gardenTrees.js';
import { buildGardenFlower, isGardenFlower } from '../world/gardenFlowers.js';
import { buildApprovedGardenProp, isApprovedGardenProp } from '../world/approvedGardenProps.js';
import { buildOutdoorStoneProp, isOutdoorStoneProp } from '../world/outdoorStoneProps.js';
import { buildGroundShovel, GROUND_SHOVEL } from '../world/groundShovel.js';
import { buildOutdoorStorageProp, isOutdoorStorageProp } from '../world/outdoorStorageProps.js';
import { buildOutdoorFishOrPipe, isOutdoorFishOrPipe } from '../world/outdoorFishAndPipes.js';
import { buildOutdoorYardTool, isOutdoorYardTool } from '../world/outdoorYardTools.js';
import { buildOutdoorMarketProp, isOutdoorMarketProp } from '../world/outdoorMarketProps.js';
import { buildDungeonChain, dungeonChainKind, isDungeonChainKind } from '../world/dungeonChainModel.js';
import { buildWaterRack, isFittedPondProp } from '../world/waterRack.js';
import { buildPlacedWaterSource, isPlacedWaterSource } from '../world/placedWaterSources.js';
import { buildTownSign, isTownSign } from '../world/townSignModels.js';
import { buildTownYardProp, isTownYardProp } from '../world/townYardProps.js';
import { buildTownMarketProp, isTownMarketProp } from '../world/townMarketProps.js';
import { buildDungeonColumn, dungeonColumnKind, isDungeonColumnKind } from '../world/dungeonColumnModel.js';
import { buildBrokenDungeonCage } from '../world/dungeonCageModel.js';
import { buildDungeonSarcophagus, CLOSED_SARCOPHAGUS_SHELL, isVioletSarcophagusShell, VIOLET_SARCOPHAGUS_REMAINS } from '../world/dungeonSarcophagus.js';
import { buildDungeonWorkshop, workshopKind } from '../world/dungeonWorkshop.js';
import { dungeonPropMesh } from '../scenes/dungeonPropProfiles.js';
import { pixelWorldDraw } from './worldPixelLayer.js';
import { buildDungeonFurnishing, dungeonFurnishingKind, isDungeonFurnishing } from '../world/dungeonFurnishings.js';
import { buildDungeonCaveProp, isDungeonCaveProp } from '../world/dungeonCaveProps.js';
import { buildDungeonRemains, currentDungeonRemainsParts, dungeonRemainsKind, dungeonRemainsVariant, fittedDungeonRemains } from '../world/dungeonRemainsModel.js';
import { multiply, trs } from '../world/mat4.js';
import { sphereInPlanes, spherePlanes } from './bounds.js';
import { localAabb } from './frustum.js';
import { meshPixelFootprint } from './meshPixelFootprint.js';

import { RANDOM_TREASURE_ARCHIVE } from '../systems/loot/lootDataTables.js';
import { furnishingMorrowind, releaseFurnishingMorrowind, markPlacedFurnishing } from './furnishingMorrowind.js';
import { dungeonDecorEnabled, morrowindWorldVisualEnabled } from '../systems/dungeonDecor.js';
import { dungeonFurnishingDonor } from '../world/dungeonFurnishingDonors.js';
import { dungeonRdbAppearance, hasDungeonRdbProp, hasFixedDungeonLootModel } from '../world/dungeonRdbArt.js';

const entries = new WeakMap();
const caches = new WeakMap();

function modelFootprint(data, pixelKind) {
  let bounds = data.aabb;
  if (!bounds) {
    const box = localAabb(data.positions);
    bounds = {
      center: box.slice(0, 3).map((lo, i) => (lo + box[i + 3]) / 2),
      extent: box.slice(0, 3).map((lo, i) => (box[i + 3] - lo) / 2),
    };
  }
  return pixelKind === 'landscape' ? { bounds, area: .06, maxScale: 1.35 }
    : { bounds, area: .035, maxScale: 1.55 };
}

/** Only scene-authored dungeon treasure opts in. The batch still owns pickup and visibility. */
export function markTreasurePile(batch, base, fittedYaw, isFixed = false) {
  const fixedArt = isFixed && hasFixedDungeonLootModel(batch.record);
  if (batch.archive === RANDOM_TREASURE_ARCHIVE && (fixedArt || hasTreasureModel(batch.record))) {
    const yaw = fittedYaw ?? ((Math.round(base[0] * 17) ^ Math.round(base[2] * 31)) & 15) * 22.5;
    entries.set(batch, { base: [...base], yaw, mesh: null, record: batch.record, artId: fixedArt ? batch.archive + ':' + batch.record : null });
  }
  return batch;
}

export function markDungeonProp(batch, centers, previewVariant = null) {
  const id = batch.archive + ':' + batch.record;
  if (hasDungeonRdbProp(id)) {
    entries.set(batch, {
      centers, artId: id, mesh: null, fitHeight: batch.archive >= 500 || id === '211:46' || id === '100:13',
    });
    return batch;
  }
  const record = dungeonChainKind(batch.archive, batch.record) ?? dungeonColumnKind(batch.archive, batch.record)
    ?? dungeonRemainsKind(batch.archive, batch.record) ?? dungeonFurnishingKind(batch.archive, batch.record)
    ?? (isDungeonCaveProp(id) ? id : null);
  if (record) {
    entries.set(batch, {
      centers, mesh: null, record, variants: new Map(), previewVariant,
      fittedRemains: fittedDungeonRemains(batch.archive, batch.record),
    });
  } else {
    const donor = dungeonFurnishingDonor(id);
    if (donor) markPlacedFurnishing(batch, centers, null, donor);
  }
  return batch;
}

export function markDungeonBurials(batch, burials) {
  entries.set(batch, { burials, record: 'burial-0', mesh: null });
  return batch;
}

export function markClassicDungeonPreview(batch, mesh, pose) {
  entries.set(batch, { classic: { mesh, pose } });
  return batch;
}

export function acquireTreasureModel(renderer, record, remains = null, authored = null) {
  let cache = caches.get(renderer);
  if (!cache) {
    cache = { meshes: new Map(), users: 0, materials: new Set(), paints: new TreasurePaintBank() };
    caches.set(renderer, cache);
  }
  let entry = cache.meshes.get(record);
  if (!entry) {
    const data = authored ?? (record.rackId ? buildWaterRack(TREASURE_ART, record.rackId, record.feet)
      : workshopKind(record) ? buildDungeonWorkshop(TREASURE_ART, record)
      : isDungeonChainKind(record) ? buildDungeonChain(TREASURE_ART, record)
      : isDungeonColumnKind(record) ? buildDungeonColumn(TREASURE_ART, record)
      : record === 'broken-cage' ? buildBrokenDungeonCage(TREASURE_ART)
      : isVioletSarcophagusShell(record) ? buildDungeonSarcophagus(TREASURE_ART, record)
      : record === 'coffin-shell' ? buildDungeonSarcophagus(TREASURE_ART)
      : isFittedPondProp(record) ? buildWaterRack(TREASURE_ART, record)
      : isPlacedWaterSource(record) ? buildPlacedWaterSource(TREASURE_ART, record)
      : isTownSign(record) ? buildTownSign(TREASURE_ART, record)
      : isTownYardProp(record) ? buildTownYardProp(TREASURE_ART, record)
      : isTownMarketProp(record) ? buildTownMarketProp(TREASURE_ART, record)
      : isGardenTree(record) ? buildGardenTree(TREASURE_ART, record)
      : isGardenFlower(record) ? buildGardenFlower(TREASURE_ART, record)
      : isApprovedGardenProp(record) ? buildApprovedGardenProp(TREASURE_ART, record)
      : isOutdoorStoneProp(record) ? buildOutdoorStoneProp(TREASURE_ART, record)
      : record === GROUND_SHOVEL ? buildGroundShovel(TREASURE_ART)
      : isOutdoorStorageProp(record) ? buildOutdoorStorageProp(TREASURE_ART, record)
      : isOutdoorFishOrPipe(record) ? buildOutdoorFishOrPipe(TREASURE_ART, record)
      : isOutdoorYardTool(record) ? buildOutdoorYardTool(TREASURE_ART, record)
      : isOutdoorMarketProp(record) ? buildOutdoorMarketProp(TREASURE_ART, record)
      : isDungeonFurnishing(record) ? buildDungeonFurnishing(TREASURE_ART, record)
      : isDungeonCaveProp(record) ? buildDungeonCaveProp(TREASURE_ART, record)
      : typeof record === 'string' ? buildDungeonRemains(TREASURE_ART, record, remains.parts) : buildTreasureModel(record));
    const prepared = prepareTreasureMesh(renderer, cache, data, remains);
    const mesh = dungeonPropMesh(record, prepared.mesh);
    const vegetation = isGardenTree(record) || isGardenFlower(record);
    mesh.pixelKind = authored?.pixelKind ?? (vegetation ? 'landscape' : 'objects');
    if (authored?.pixelBlockScale != null) mesh.pixelBlockScale = authored.pixelBlockScale;
    if (remains) mesh.remainsBounds = data.aabb;
    if (typeof record === 'number' && !workshopKind(record)) mesh.pixelFootprint = { bounds: data.aabb, ...treasurePixelProfile(record) };
    // Stone burial shells keep the selected object grid as the camera approaches.
    if (record === 'coffin-shell') mesh.pixelFootprint = { bounds: data.aabb, area: .028, maxScale: 1.9 };
    if (isVioletSarcophagusShell(record) || record === VIOLET_SARCOPHAGUS_REMAINS) mesh.pixelBlockScale = 1.5;
    if (isFittedPondProp(record.rackId ?? record) || record === '212:0') {
      mesh.pixelFootprint = meshPixelFootprint(data.positions, { area: .025 });
    }
    // Crop cells carry an explicit grid for the whole batch. Single props use their own projected bounds.
    if (!mesh.pixelFootprint && authored?.pixelBlockScale == null) {
      mesh.pixelFootprint = modelFootprint(data, mesh.pixelKind);
    }
    if (data.glassRange) {
      // Share the body's grid and buffers while keeping glass in its own translucent draw.
      const [solid, glass] = mesh.subMeshes ?? data.subMeshes;
      mesh.glass = { ...mesh, subMeshes: [glass], pixelTranslucent: true };
      mesh.subMeshes = [solid];
      mesh.glassOpacity = data.glassOpacity;
    }
    entry = { mesh, users: 0, missing: prepared.missing, ownedPaints: data.ownedPaints };
    cache.meshes.set(record, entry);
  } else if (entry.missing && remains) {
    for (const slot of entry.missing) {
      if (!cache.materials.has(slot)) {
        const paint = remains.paints.get(slot);
        if (!paint) continue;
        renderer.uploadTexture(TREASURE_ART, slot, paint);
        cache.materials.add(slot);
      }
      entry.missing.delete(slot);
    }
    if (!entry.missing.size) entry.missing = null;
  }
  entry.users++;
  cache.users++;
  return entry.mesh;
}

function prepareTreasureMesh(renderer, cache, data, remains) {
  const uploaded = [];
  let missing = null;
  try {
    // Fountains remap several geometry slots to one picture. Authored furniture may also use other archives.
    for (const { textureArchive, textureRecord } of data.subMeshes) {
      if (textureArchive !== TREASURE_ART || cache.materials.has(textureRecord)) continue;
      const paint = data.ownedPaints?.get(textureRecord) ?? data.sharedPaints?.get(textureRecord) ?? remains?.paints.get(textureRecord) ?? cache.paints.get(textureRecord);
      if (!paint) {
        (missing ??= new Set()).add(textureRecord);
        continue;
      }
      renderer.uploadTexture(TREASURE_ART, textureRecord, paint, paint.cutout ? { cutout: true } : undefined);
      cache.materials.add(textureRecord);
      uploaded.push(textureRecord);
    }
    return { mesh: renderer.createMesh(data), missing };
  } catch (error) {
    for (const slot of uploaded) {
      renderer.releaseTexture(TREASURE_ART, slot);
      cache.materials.delete(slot);
    }
    if (!cache.users) caches.delete(renderer);
    throw error;
  }
}

export function releaseTreasurePile(renderer, batch) {
  const entry = entries.get(batch);
  entries.delete(batch);
  if (!entry) return;
  releaseFurnishingMorrowind(entry);
  if (entry.mesh) releaseTreasureModel(renderer, entry.appearance ?? entry.record);
  for (const record of entry.variants?.keys() ?? []) releaseTreasureModel(renderer, record);
}

export function releaseTreasureModel(renderer, record) {
  const cache = caches.get(renderer);
  const model = cache.meshes.get(record);
  if (--model.users === 0) {
    renderer.destroyMesh(model.mesh);
    cache.meshes.delete(record);
    for (const slot of model.ownedPaints?.keys() ?? []) {
      renderer.releaseTexture(TREASURE_ART, slot);
      cache.materials.delete(slot);
    }
  }
  if (--cache.users === 0) {
    caches.delete(renderer);
    for (const slot of cache.materials) renderer.releaseTexture(TREASURE_ART, slot);
  }
}

export function drawTreasurePiles(renderer, batches, propsEnabled = dungeonDecorEnabled(), treasureEnabled = morrowindWorldVisualEnabled('enhancedTreasurePiles')) {
  let remaining = null, planes = null;
  for (const [i, batch] of batches.entries()) {
    const entry = entries.get(batch);
    if (entry?.classic) {
      remaining ??= batches.slice(0, i);
      if (!batch._dead) renderer.drawMesh(entry.classic.mesh, entry.classic.pose);
      continue;
    }
    if (entry?.burials && propsEnabled) {
      remaining ??= batches.slice(0, i);
      const parts = !batch._dead ? currentDungeonRemainsParts() : null;
      if (!batch._dead) {
        entry.variants ??= new Map();
        planes ??= renderer._proj && renderer._view ? spherePlanes(multiply(renderer._proj, renderer._view)) : null;
        for (const { position, pose, shell, object, local, mesh, bonesPose } of entry.burials) {
          if (!object && planes && !sphereInPlanes(planes, ...position, 2.1)) continue;
          if (mesh) {
            if (!entry.variants.has(shell)) entry.variants.set(shell, acquireTreasureModel(renderer, shell, null, mesh));
            const body = entry.variants.get(shell);
            if (parts && bonesPose && !entry.variants.has(entry.record)) {
              entry.variants.set(entry.record, acquireTreasureModel(renderer, entry.record, parts));
            }
            const draw = () => {
              renderer.drawMesh(body, pose);
              if (parts && bonesPose) renderer.drawMesh(entry.variants.get(entry.record), bonesPose);
            };
            if (!pixelWorldDraw(renderer, 'objects', body, pose, draw)) draw();
            continue;
          }
          if (shell === 'coffin-remains') continue;
          if (!entry.variants.has(shell)) entry.variants.set(shell, acquireTreasureModel(renderer, shell));
          renderer.drawMesh(entry.variants.get(shell), object ? multiply(object.matrix, local) : pose);
          if (parts && !mesh && !workshopKind(shell) && shell !== CLOSED_SARCOPHAGUS_SHELL) {
            const remains = isVioletSarcophagusShell(shell) ? VIOLET_SARCOPHAGUS_REMAINS : entry.record;
            if (!entry.variants.has(remains)) entry.variants.set(remains, acquireTreasureModel(renderer, remains, parts));
            renderer.drawMesh(entry.variants.get(remains), pose);
          }
        }
      }
      continue;
    }
    if (!entry || batch._dead || !batch.vao || batch.castOnly || (entry.centers ? !propsEnabled : !treasureEnabled)) {
      remaining?.push(batch);
      continue;
    }
    const appearance = entry.artId ? dungeonRdbAppearance(entry.artId) : null;
    if (entry.artId && !appearance) {
      remaining?.push(batch);
      continue;
    }
    const meshKey = appearance ?? entry.record;
    const remains = !appearance && typeof entry.record === 'string' && entry.record !== 'broken-cage'
      && !isDungeonChainKind(entry.record) && !isDungeonColumnKind(entry.record)
      && !isDungeonFurnishing(entry.record) && !isDungeonCaveProp(entry.record);
    const parts = remains ? currentDungeonRemainsParts() : null;
    if (remains && !parts) {
      remaining?.push(batch);
      continue;
    }
    remaining ??= batches.slice(0, i);
    const origin = batch.origin ?? [0, 0, 0];
    if (entry.centers) {
      const furnishing = furnishingMorrowind(entry);
      planes ??= !renderer._bbCullOff && renderer._proj && renderer._view
        ? spherePlanes(multiply(renderer._proj, renderer._view)) : null;
      const { w, h } = batch.size;
      for (const [px, py, pz] of entry.centers) {
        const x = px + origin[0], y = py + origin[1], z = pz + origin[2];
        if (planes && !sphereInPlanes(planes, x, y + h / 2, z, Math.hypot(w, h))) continue;
        if (remains) {
          const variant = entry.previewVariant ?? (entry.fittedRemains === 'skull' ? 'skull-0' : dungeonRemainsVariant(entry.record, px, pz));
          if (!entry.variants.has(variant)) entry.variants.set(variant, acquireTreasureModel(renderer, variant, parts));
          const yaw = ((Math.round(px * 17) ^ Math.round(pz * 31)) & 15) * 22.5;
          const mesh = entry.variants.get(variant);
          if (entry.fittedRemains && mesh.remainsBounds) {
            const { center, extent } = mesh.remainsBounds;
            const upright = entry.fittedRemains === 'skeleton-hanging' || entry.fittedRemains === 'stake';
            const scale = upright ? h / (2 * extent[1]) : w / (2 * Math.max(extent[0], extent[2]));
            renderer.drawMesh(mesh, trs(x, y - (center[1] - extent[1]) * scale, z, 0, yaw, 0, scale, scale, scale));
          } else renderer.drawMesh(mesh, trs(x, y, z, 0, yaw, 0));
        } else if (furnishing) {
          furnishing.draw(x, y, z, 0);
        } else {
          entry.appearance = appearance;
          entry.mesh ??= acquireTreasureModel(renderer, meshKey, null, appearance);
          renderer.drawMesh(entry.mesh, trs(x, y, z, 0, 0, 0, w, appearance && !entry.fitHeight ? w : h, w));
        }
      }
      continue;
    }
    const [x, y, z] = entry.base.map((value, axis) => value + origin[axis]);
    const { w, h } = batch.size;
    if (!renderer._bbCullOff && renderer._proj && renderer._view) {
      planes ??= spherePlanes(multiply(renderer._proj, renderer._view));
      if (!sphereInPlanes(planes, x, y + h / 2, z, Math.hypot(w, h))) continue;
    }
    entry.appearance = appearance;
    entry.mesh ??= acquireTreasureModel(renderer, meshKey, null, appearance);
    renderer.drawMesh(entry.mesh, trs(x, y, z, 0, entry.yaw, 0, w, appearance ? w : h, w));
  }
  return remaining ?? batches;
}
