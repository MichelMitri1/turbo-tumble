// GPU regression: even a deliberately oversized internal surface may draw only through skin openings.
// Run with Playwright's page.evaluate, after Bloodwork has loaded.
export default async function checkContainment() {
  const B = window.__bw, T = B.THREE, renderer = B.renderer;
  const { XRay } = await import('/src/bloodwork/xray.ts');
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const results = [];
  for (const outfit of ['casual', 'woman']) {
    B.settings.outfit = outfit;
    B.settings.crowd = 1;
    await B.startGame();
    B.setPaused(false);
    document.querySelector('.bw-menu').classList.add('hidden');
    await new Promise((resolve) => setTimeout(resolve, 800));
    B.setPaused(true);
    const s = B.G.subjects[0], body = s.body, group = body.group, parent = group.parent;
    const envelope = group.getObjectByName('skin-envelope-mask');
    const intact = group.getObjectByName('intact-skin-mask');
    const skin = group.getObjectByName('skin-surface');
    const children = [...group.children], visibility = children.map((m) => m.visible);
    const scene = new T.Scene();
    scene.add(new T.HemisphereLight('#ffffff', '#555555', 2));
    scene.add(group);
    const camera = new T.PerspectiveCamera(45, 1, .01, 30);
    const local = body.shape.surf(2, Math.PI / 2, .5);
    const normal = body.shape.normal(2, Math.PI / 2, .5);
    const target = s.rag.toWorld(2, local);
    const outward = normal.clone().applyQuaternion(s.rag.rot(2));
    camera.position.copy(target).addScaledVector(outward, 2);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    const targetBuffer = new T.WebGLRenderTarget(384, 384, { stencilBuffer: true });
    const probeMaterial = new T.MeshBasicMaterial({ color: '#ff0000', depthTest: false, depthWrite: false, toneMapped: false,
      stencilWrite: true, stencilWriteMask: 0, stencilRef: 1, stencilFunc: T.EqualStencilFunc });
    const probe = new T.Mesh(new T.PlaneGeometry(20, 20), probeMaterial);
    probe.name = 'oversized-internal-test-surface';
    probe.position.copy(target);
    probe.quaternion.copy(camera.quaternion);
    probe.renderOrder = 3;
    group.add(probe);
    const oldTarget = renderer.getRenderTarget(), oldClear = renderer.getClearColor(new T.Color()), oldAlpha = renderer.getClearAlpha();
    const oldShadows = renderer.shadowMap.enabled;
    const capture = () => {
      renderer.setRenderTarget(targetBuffer);
      renderer.setClearColor('#000000', 1);
      renderer.clear();
      renderer.render(scene, camera);
      const pixels = new Uint8Array(384 * 384 * 4);
      renderer.readRenderTargetPixels(targetBuffer, 0, 0, 384, 384, pixels);
      return pixels;
    };
    const countRed = (image, silhouette) => {
      let visible = 0, outside = 0;
      for (let i = 0; i < image.length; i += 4) if (image[i] > 240 && image[i + 1] < 10 && image[i + 2] < 10) {
        visible++;
        if (silhouette[i] < 128) outside++;
      }
      return { visible, outside };
    };
    try {
      renderer.shadowMap.enabled = false;
      // Capture the actual animated skin silhouette with the same skinning and expression shader.
      for (const m of group.children) m.visible = false;
      envelope.visible = true;
      envelope.material.colorWrite = true;
      const silhouette = capture();
      envelope.material.colorWrite = false;
      // Force internals on even for a healthy body: the GPU mask, rather than visibility alone,
      // must reject every pixel of a giant internal plane extending far outside the skin.
      skin.visible = envelope.visible = intact.visible = probe.visible = true;
      const healthy = countRed(capture(), silhouette);
      assert(healthy.visible === 0, `${outfit}: ${healthy.visible} internal pixels visible through intact skin`);
      body.gouge(2, local, normal, .065, .10);
      const wounded = countRed(capture(), silhouette);
      assert(wounded.visible > 10, `${outfit}: wound no longer reveals internal surfaces`);
      assert(wounded.outside === 0, `${outfit}: ${wounded.outside} internal pixels outside the body`);
      body.clearWounds();
      const healed = countRed(capture(), silhouette);
      assert(healed.visible === 0, `${outfit}: healed skin still reveals internals`);
      probe.visible = false;
      const baseline = capture();
      const xray = new XRay(scene);
      let changed = 0, outside = 0;
      try {
        xray.update(s, true);
        const image = capture();
        for (let i = 0; i < image.length; i += 4) {
          if (Math.max(...[0, 1, 2].map((c) => Math.abs(image[i + c] - baseline[i + c]))) <= 3) continue;
          changed++;
          if (silhouette[i] < 128) outside++;
        }
        assert(changed > 100, `${outfit}: X-ray no longer renders anatomy`);
        assert(outside === 0, `${outfit}: ${outside} X-ray pixels outside the skin`);
      } finally {
        for (const m of xray.group.children) {
          if (m.name !== 'xray-skin-envelope') m.geometry.dispose();
          m.material.dispose();
        }
        scene.remove(xray.group);
      }
      results.push({ outfit, healthy, wounded, healed, xray: { changed, outside } });
    } finally {
      envelope.material.colorWrite = false;
      group.remove(probe);
      probe.geometry.dispose(); probeMaterial.dispose(); targetBuffer.dispose();
      parent.add(group);
      children.forEach((m, i) => { m.visible = visibility[i]; });
      renderer.setRenderTarget(oldTarget);
      renderer.setClearColor(oldClear, oldAlpha);
      renderer.shadowMap.enabled = oldShadows;
      B.setPaused(false);
    }
  }
  return results;
}
