export default async ({page,step,kit}) => {
  await page.keyboard.press('Enter');
  await step(2);
  await page.evaluate(async () => {
    const { createWeapon, armorOfMaterial } = await import('/src/combat/enemyEquipment.js');
    const { equipItem, unequipSlot, rebuildEquipState } = await import('/src/systems/equip.js');
    const { addItem } = await import('/src/systems/inventory.js');
    const { setPref } = await import('/src/systems/uiPrefs.js');
    const { buildArmsFor } = await import('/src/combat/weapon/weaponRig.js');
    const {setModGroupEnabled} = await import('/src/systems/enhancedModResources.js');
    const {setModSetting} = await import('/src/systems/modSettings.js');
    setModGroupEnabled('bodies', true);
    setModSetting('morrowind-textures', 'BetterBodiesSource', 2);
    setPref('mwBodyMotion', false);
    setPref('morrowindThirdPersonOnly', false);
    setPref('enhancedBattleaxes', true);
    setPref('modelCustomization', true);
    const e = window.__playerEntity, axe = createWeapon(128, 0x100);
    unequipSlot(e, 13);
    rebuildEquipState(e);
    for (const i of [102,104,105,106,107,108]) { const p = armorOfMaterial(i, 0x201, 0); addItem(e.items,p); equipItem(e,p); } addItem(e.items, axe);
    equipItem(e, axe);
    window.__stockAxeBuild = null;
    buildArmsFor(e).then(res => { window.__stockAxeBuild = { ok: res?.ok, error: res?.error }; });
    const {fpArm} = await import('/src/combat/fpArm.js');
    window.__mwPoseAssemblyProbe = a => {
      if (fpArm.thirdMesh()?.ranges?.some(r => a.pieces.includes(r.piece))) window.__stockAxeAssembly = a;

    };
  });
  let result;
  for (let i = 0; i < 1200; i++) {
    await step(8);
    result = await page.evaluate(async () => {
      const {fpArm} = await import('/src/combat/fpArm.js');
      const s = fpArm.status();
      return { build: window.__stockAxeBuild, ready: fpArm.ready() && fpArm.canThirdPerson(),
        type: s.third?.weapon?.type, model: s.third?.weapon?.model, settled: fpArm.handSettled() };
    });
    if (i === 160 && !result.ready) await page.evaluate(async () => {const {buildArmsFor}=await import('/src/combat/weapon/weaponRig.js'); buildArmsFor(window.__playerEntity).then(x=>window.__stockAxeBuild={ok:x?.ok,error:x?.error});}); if (result.ready && result.model?.startsWith('enhanced_axe_') && result.settled) break;
  }
  if (!result?.ready || !result.model?.startsWith('enhanced_axe_') || !result.settled) throw new Error('Rig build: ' + JSON.stringify(result));
  await step(200);
  if ((await kit('state')).sheathed) {
    await page.keyboard.down('KeyZ'); await step(1); await page.keyboard.up('KeyZ');
    await step(150);
  }
  await page.evaluate(async () => (await import('/src/combat/fpArm.js')).fpArm.setSheathed(false)); await step(130); await kit('third');
  await kit('orbit', Math.PI * 0.83, -0.12);
  await step(35);
  for(let i=0; i<5 && (await kit('state')).sheathed;i++){
    await page.keyboard.down('KeyZ'); await step(2); await page.keyboard.up('KeyZ'); await step(120);
    if ((await kit('state')).sheathed) {await page.keyboard.press('Enter');await step(4);}
  }
  if((await kit('state')).sheathed)throw Error('weapon is stowed');
 }
