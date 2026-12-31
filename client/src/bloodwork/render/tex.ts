/** Pictures: decoded off the main thread, and handed to the graphics card one per frame so nothing stutters. */
import * as THREE from 'three';

/** Halve every picture loaded from now on (the Light setting). */
export const pictures = { half: false };

export async function picture(url: string, srgb: boolean, flip = false): Promise<THREE.Texture> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const how: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: flip ? 'flipY' : 'none' };
  let b = await createImageBitmap(await r.blob(), how);
  if (pictures.half && b.width > 512) {
    const s = await createImageBitmap(b, { premultiplyAlpha: 'none', resizeWidth: b.width >> 1, resizeHeight: b.height >> 1, resizeQuality: 'high' });
    b.close();
    b = s;
  }
  const t = new THREE.Texture(b);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

const sent = new WeakSet<THREE.Texture>();
const tick = (): Promise<void> => new Promise((r) => (document.hidden ? setTimeout(r, 16) : requestAnimationFrame(() => r())));
/** Put textures on the card ahead of the frame that needs them. */
export async function send(list: Iterable<THREE.Texture>, renderer: THREE.WebGLRenderer): Promise<void> {
  for (const t of list) {
    if (sent.has(t)) continue;
    sent.add(t);
    renderer.initTexture(t);
    await tick();
  }
}
