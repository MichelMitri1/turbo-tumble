// PORT=5200 SCRIPT=bh-scn-shadows.mjs node tools/bh-shots.mjs 'r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('shadow-stability', 'creative'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const result = await page.evaluate(async () => {
    const h = window.__bh, r = h.r, cam = r.camera;
    const U = r.terrainMat.uniforms;
    h.menus.hide(); h.ents.clear(); h.setTime(6000); h.setRain(false);
    const settings = { ...r.settings }, original = cam.position.clone(), rotation = cam.rotation.clone();
    const checks = [];
    const maxDiff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    for (const resolution of [1024, 2048, 4096]) for (const day of [.2, .75]) {
      r.apply({ ...settings, shaders: true, shadows: resolution });
      r.setEnvironment(day, 0, 0, 0, null, 0, 0); r.render();
      const texel = 112 / resolution;
      // Start in the middle of a shadow texel, not on a rounding boundary.
      const base = original.clone().applyMatrix4(r.rotI).divideScalar(texel).round().multiplyScalar(texel).applyMatrix4(r.rotM);
      cam.position.copy(base); r.render();
      const baseline = U.uShadowMat.value.elements.slice();
      for (const axis of ['x', 'y', 'z']) for (const sign of [-1, 1]) {
        const offset = original.clone().set(0, 0, 0); offset[axis] = texel * .2 * sign; offset.applyMatrix4(r.rotM);
        cam.position.copy(base).add(offset); r.render();
        checks.push({ resolution, day, axis, sign, error: maxDiff(baseline, U.uShadowMat.value.elements) });
      }
      // Rotating the view without moving cannot move the shadow grid.
      cam.position.copy(base); cam.rotation.y += .3; r.render();
      if (maxDiff(baseline, U.uShadowMat.value.elements) > 1e-12) throw new Error('View rotation moved shadow projection');
      cam.rotation.copy(rotation);
      const offset = original.clone().set(texel, 0, 0).applyMatrix4(r.rotM);
      cam.position.copy(base).add(offset); r.render();
      const moved = U.uShadowMat.value.elements;
      if (Math.abs(Math.abs(moved[12] - baseline[12]) - 2 / resolution) > 1e-12) throw new Error(`Shadow grid tracking: ${JSON.stringify({resolution, day, shift: moved[12] - baseline[12], expected: 2 / resolution, baseline, moved, checks})}`);
      if (U.uShadowOn.value !== 1) throw new Error('Shadow pass disabled');
    }
    if (checks.some(c => c.error > 1e-12)) throw new Error(`Sub-texel shadow drift: ${JSON.stringify(checks)}`);
    r.apply(settings); cam.position.copy(original); cam.rotation.copy(rotation);
    r.setEnvironment(.2, 0, 0, 0, null, 0, 0); r.render();
    return { probes: checks.length, maxMatrixDrift: Math.max(...checks.map(c => c.error)), resolutions: [1024, 2048, 4096], daylightAndMoonlight: true, rotationStable: true, wholeTexelTracking: true };
  });
  console.log('Shadow stability passed:', result);
  await sleep(200); await shot('shadow-stability');
};
