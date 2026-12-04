import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { ARMOR_MATERIAL } from '../../../src/systems/armorMaterials.js';
import { SHIELD_LOOKS } from '../../../src/characters/ownModels/shieldLooks.js';

const types = [[109, 'Баклер'], [110, 'Круглый'], [111, 'Каплевидный'], [112, 'Башенный']];
const catalog = [
  ...SHIELD_LOOKS.map(({ value, ...look }) => ({ ...look, id: value, style: value, group: 'Skyrim' })),
  ...types.flatMap(([templateIndex, group]) => Object.entries(ARMOR_MATERIAL)
    .filter(([name]) => name !== 'None')
    .map(([label, material]) => ({ id: `classic-${templateIndex}-${material}`, label, group, templateIndex, material, style: 'classic' }))),
];
const views = { back: 0, side: Math.PI / 2, opposite: -Math.PI / 2, quarter: Math.PI / 4 };
const triple = (v, max) => {
  if (!Array.isArray(v) || v.length !== 3 || v.some(n => !Number.isFinite(n) || Math.abs(n) > max)) throw Error('Координаты вне диапазона');
  return v.map(n => Math.round(n * 100) / 100);
};
const neutral = { move: [0, 0, 0], rot: [0, 0, 0] };

export function createShieldStudio({ out, page, step, kit, body, begin, currentRun, still }) {
  const file = join(out, 'shield-user-poses.json');
  let owner, current, mount;
  const mounts = new Map();
  const load = () => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { format: 1, shields: {} };
  return async (action, args) => {
    if (action === 'catalog') return { catalog, saved: load().shields };
    if (action === 'select' || action === 'mesh') {
      const spec = catalog.find(s => s.id === args.id);
      if (!spec) throw Error('Щит отсутствует в каталоге');
      if (owner !== currentRun() || !owner) {
        await begin({ version: 1, name: 'shield-studio', loadout: 'fists-cloak', drawn: false, steps: [{ frames: 1 }] });
        owner = currentRun();
      }
      await body('tweak', []);
      const saved = load().shields[spec.id];
      const legacy = args.workshopBaseline === true && !!saved && saved.baseline !== 'fitted';
      await body('equipStudioShield', spec, legacy);
      mount = null;
      for (let frames = 0; frames < 1200 && !mount; frames += 12) {
        await step(12);
        mount = await body('studioShield');
      }
      if (!mount) throw Error('Игра не вывела убранный щит');
      if (spec.model && mount.model && spec.model !== mount.model) throw Error(`Загрузилась другая модель: ${mount.model}`);
      current = spec;
      mounts.set(spec.id, { ...mount, baseline: legacy ? 'legacy' : 'fitted' });
      if (action === 'mesh') await still();
      return { mount, pose: saved ?? neutral,
        ...(action === 'mesh' ? { rig: await body('studioShieldMesh') } : {}) };
    }
    const pose = { move: triple(args.move, 45), rot: triple(args.rot, 180) };
    if (action === 'save') {
      const spec = catalog.find(item => item.id === args.id);
      const target = mounts.get(args.id);
      if (!spec || !target) throw Error('Сначала выбери щит');
      const doc = load();
      doc.shields[spec.id] = { ...pose, label: spec.label, templateIndex: spec.templateIndex,
        material: spec.material, style: spec.style, model: target.model, slot: target.slot,
        about: 'Bip01 AttachShield', baseline: target.baseline };
      writeFileSync(file + '.tmp', JSON.stringify(doc, null, 2) + '\n');
      renameSync(file + '.tmp', file);
      return doc.shields[spec.id];
    }
    if (!current || !mount || owner !== currentRun() || args.id !== current.id) throw Error('Сначала выбери щит');
    if (action !== 'preview' || !Object.hasOwn(views, args.view)) throw Error('Неизвестная команда студии щитов');
    await body('tweak', [{ name: 'Щит на спине', pieces: { [mount.slot]: { ...pose, about: 'Bip01 AttachShield' } } }]);
    await kit('orbit', views[args.view], -0.08);
    await still();
    await still();
    const png = await page.screenshot({ type: 'png', clip: { x: 380, y: 405, width: 520, height: 450 } });
    return png.toString('base64');
  };
}
