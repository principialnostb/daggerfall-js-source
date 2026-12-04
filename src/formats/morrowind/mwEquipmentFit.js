import { bodyVertexMorph, deformPlayerBodyGeometry, isMorphedBodySlot, measureBodyFrame, weldMorphedNormals } from '../../characters/bodyShape.js';
import { boundsOf } from '../../render/bounds.js';
import { rebuildNormals } from './mwCloakPhysics.js';
import { equipmentBoneSide, fitGarmentToSurfaces, garmentFitSurfaces } from './mwSkinTransfer.js';

const ARM_SLOTS = new Set(['clavicle', 'upperarm', 'forearm', 'wrist', 'hand']);
const PLATE_MORPH_SLOTS = new Set(['chest', 'groin', 'upperleg', 'knee', 'ankle', 'foot', ...ARM_SLOTS]);

// Departure from DFU PaperDoll.Refresh: equipment fits the wearer's posed 3D surface.
// Body sections remain available to the fit even when a garment covers them.
export function configureEquipmentFit(pieces, part, sources) {
  for (const piece of pieces) {
    piece.morphSlot = part.morphSlot;
    if (part.fitTo === 'chest' && part.skinFrom?.length && part.partName === 'cuirass') {
      // The jerkin is bound from chest to knees. Its leather hem overlaps
      // the hips even when the underlying groin remains visible below it.
      piece.prepareClearance = 'jerkin';
      piece.morphFrameSources = sources;
      piece.bodyClearance = { sources: sources.filter(source => source.fitSlot === 'groin'),
        clearance: 1.3, maxDistance: 5, maxPush: 3.5 };
      continue;
    }
    if (part.fitMode === 'posedClearance' && ARM_SLOTS.has(part.morphSlot)) piece.prepareClearance = 'armGuard';
    // Fit shells around the same joint axes as the skin. A thigh's bounding
    // sphere measures mostly its length, even when its cross-section doubles.
    if (part.fitMode === 'rigid' && PLATE_MORPH_SLOTS.has(part.morphSlot)) {
      piece.prepareClearance = ARM_SLOTS.has(part.morphSlot) ? 'armGuard' : 'armour';
      piece.morphFrameSources = sources;
      continue;
    }
    if (!sources.length || !piece.indices?.length) continue;
    const side = part.fitBothSides ? null : equipmentBoneSide(piece.bone);
    if (part.fitMode === 'rigid') {
      const donors = sources.filter((source) => {
        const donorSide = equipmentBoneSide(source.fitBone);
        return !side || !donorSide || side === donorSide;
      });
      if (donors.length) piece.rigidBodySources = donors;
    } else if (part.fitMode === 'wholeTrousers') {
      piece.bodyClearance = { sources, clearance: 0.35, maxClearance: 2.2, maxDistance: 6, maxPush: 1.6, trouserTop: true };
    } else {
      piece.bodyClearance = {
        sources, side, clearance: 0.24,
        maxDistance: part.fitMode === 'drape' ? 2.5 : 6,
        ...((part.morphSlot === 'groin' || part.morphSlot === 'upperleg') && part.trouserEase != null
          ? { maxClearance: 0.75 } : {}),
      };
      if (part.fitMode === 'shirt' && (part.fitBothSides || part.partName === 'cuirass')) {
        piece.prepareClearance = part.fitBothSides ? 'wholeShirt' : 'shirtPanel';
      }
      if (part.partName === 'outfit') piece.bodyClearance.outfitChest = true;
    }
  }
}

export function poseEquipmentMorph(pieces, morph, ctx) {
  const skin = pieces.filter((p) => isMorphedBodySlot(p.slot) && p.positions?.length && !ctx.fittedSources?.has(p));
  const worn = pieces.filter((p) => (p.morphSlot || p.rigidBodySources || p.bodyClearance) &&
    p.positions?.length && !ctx.fittedSources?.has(p));
  const donors = new Map();
  for (const piece of worn) {
    for (const batch of piece.morphFrameSources ?? piece.rigidBodySources ?? piece.bodyClearance?.sources ?? []) {
      if (!donors.has(batch)) donors.set(batch, poseDonor(batch, ctx));
    }
  }
  const bare = [...skin, ...[...donors.values()].filter((p) => isMorphedBodySlot(p.slot))];
  const shape = bodyVertexMorph(morph);
  const frame = measureBodyFrame(bare.length ? bare : worn, ctx.skeleton, ctx.mats, !!shape);
  if (!frame) return;
  for (const p of skin) deformPlayerBodyGeometry(p, morph, frame, ctx.skeleton, shape);
  for (const p of worn) {
    if (!p.rigidBodySources && p.morphSlot && !ctx.preMorphed?.has(p)) deformPlayerBodyGeometry(p, morph, frame, ctx.skeleton, shape);
  }
  weldMorphedNormals(skin, frame);
  fitMorphedEquipment(worn, morph, frame, ctx, donors, shape);
}

function poseDonor(batch, { skeleton, pose, mats, skinBatch }) {
  const positions = new Float32Array(batch.positions.length);
  skinBatch(batch, skeleton, pose, mats, positions, null);
  return { slot: batch.fitSlot, batch, positions };
}

const surfaceHistory = new WeakMap();

export function fitMorphedEquipment(pieces, morph, frame, ctx, donors = new Map(), shape = bodyVertexMorph(morph)) {
  const surfacesByBatch = new Map();
  const deformed = new Map();
  function getDonor(batch) {
    if (!donors.has(batch)) donors.set(batch, poseDonor(batch, ctx));
    if (!deformed.has(batch)) {
      const donor = donors.get(batch);
      const morphed = { ...donor, positions: donor.positions.slice() };
      deformPlayerBodyGeometry(morphed, morph, frame, ctx.skeleton, shape);
      deformed.set(batch, morphed);
    }
    return deformed.get(batch);
  }
  for (const piece of pieces) {
    if (piece.rigidBodySources) {
      fitRigidPiece(piece, donors, getDonor, ctx.morphRender?.fits.get(piece));
      continue;
    }
    const fit = piece.bodyClearance;
    if (!fit) continue;
    const surfaces = fit.sources.flatMap((batch) => {
      if (!surfacesByBatch.has(batch)) {
        surfacesByBatch.set(batch, garmentFitSurfaces([batch], (_, positions) => positions.set(getDonor(batch).positions), surfaceHistory));
      }
      return surfacesByBatch.get(batch);
    });
    const fitted = fitGarmentToSurfaces(piece, surfaces, fit.trouserTop ? {
      ...fit, vertexWeight: trouserTopWeight(frame),
    } : fit);
    if (fitted === piece) continue;
    piece.positions.set(fitted.positions);
    if (piece.normals) rebuildNormals(piece.positions, piece.indices, piece.normals, piece.normals.slice(), piece.mirrored ? -1 : 1);
  }
}

function trouserTopWeight(frame) {
  const knee = Math.max(frame.legs[1].knee[2], frame.legs[-1].knee[2]);
  const thigh = Math.max(1, frame.z.pelvis - knee);
  // Fade above the knee seam so greaves and boots keep their own clearance.
  return ([, , z]) => Math.max(0, Math.min(1, ((z - knee) / thigh - 0.25) / 0.35));
}

function fitRigidPiece(piece, donors, getDonor, paletteFit) {
  const sources = piece.rigidBodySources;
  const length = sources.reduce((sum, batch) => sum + (batch.fitVertices ? batch.fitVertices.length * 3 : batch.positions.length), 0);
  const body = new Float32Array(length);
  for (const batch of sources) getDonor(batch);
  function donorBounds(posed) {
    let offset = 0;
    for (const batch of sources) {
      const { positions } = posed(batch);
      if (batch.fitVertices) {
        for (const vertex of batch.fitVertices) {
          body.set(positions.subarray(vertex * 3, vertex * 3 + 3), offset);
          offset += 3;
        }
      } else {
        body.set(positions, offset);
        offset += positions.length;
      }
    }
    return boundsOf(body);
  }
  const before = donorBounds(batch => donors.get(batch));
  const after = donorBounds(getDonor);
  // A uniform scale and translation keep the plate's silhouette and normals.
  const scale = before[3] > 1e-5 ? Math.max(1, after[3] / before[3]) : 1;
  if (paletteFit) {
    paletteFit.scale = scale;
    for (let axis = 0; axis < 3; axis++) paletteFit.shift[axis] = after[axis] - before[axis] * scale;
  }
  for (let i = 0; i < piece.positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      piece.positions[i + axis] = after[axis] + (piece.positions[i + axis] - before[axis]) * scale;
    }
  }
}
