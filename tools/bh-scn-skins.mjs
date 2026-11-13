// Run with the existing browser harness: SCRIPT=bh-scn-skins.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page }) => {
  await page.waitForFunction(() => window.__bh);
  const checks = await page.evaluate(async () => {
    const skins = await import('/src/voxel/render/models.ts');
    const kinds = Object.keys(skins.MODELS), material = window.__bh.r.makeEntityMaterial(skins.skinTexture);
    const models = kinds.map(kind => skins.buildModel(kind, material));
    const before = skins.skinAtlasStats(), uploadVersion = skins.skinTexture.version;
    for (let i = 0; i < 600; i++) skins.buildModel(kinds[i % kinds.length], material);
    const after = skins.skinAtlasStats(), canvas = skins.skinTexture.image, ctx = canvas.getContext('2d');
    let validFaces = true;
    for (const model of models) for (const part of Object.values(model.parts)) {
      const uv = part.geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i), v = uv.getY(i);
        if (u < 0 || u > 1 || v < 0 || v > 1 || ctx.getImageData(Math.floor(u * canvas.width), Math.floor((1 - v) * canvas.height), 1, 1).data[3] !== 255) validFaces = false;
      }
    }
    const a = skins.buildModel('pig', material), b = skins.buildModel('pig', material);
    a.parts.head.rotation.y = 1;
    const result = {
      fixedAtlas: JSON.stringify(before) === JSON.stringify(after),
      noRepeatedUploads: uploadVersion === skins.skinTexture.version,
      validFaces,
      sharedGeometry: a.parts.head.geometry === b.parts.head.geometry,
      independentAnimation: b.parts.head.rotation.y === 0,
      withinCapacity: after.usedRows <= after.size,
    };
    material.dispose();
    return result;
  });
  for (const [name, ok] of Object.entries(checks)) if (!ok) throw new Error(`Creature skin regression: ${name}`);
  console.log('Creature skin checks passed:', checks);
};
