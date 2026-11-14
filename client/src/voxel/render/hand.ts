/** First-person arm / held item with swing, equip-dip, eating and walk-bob animation. */
import * as T from 'three';
import { buildModel, itemGeometry, skinTexture } from './models';
import type { Renderer } from './renderer';

const M = new T.Matrix4(), A = new T.Matrix4();
const DEG = Math.PI / 180;
export class Hand {
  root = new T.Group();
  private swimmingHands = false;
  private swimArms: T.Group[] = [];
  private arm: T.Group; private armMat: T.ShaderMaterial; private item: T.Mesh; private itemMat: T.ShaderMaterial;
  private offItem:T.Mesh;private offMat:T.ShaderMaterial;private offId:string|null=null;
  private shownId: string | null | undefined = undefined; private flat = false;
  /** 0 = lowered, 1 = fully raised. */
  equip = 1;
  /** Use pose: trident wind-up, crossbow being drawn, or a loaded crossbow held aimed; `poseT` = ticks held. */
  pose: '' | 'trident' | 'crossbow' | 'aim' = ''; poseT = 0;
  constructor(r: Renderer) {
    this.armMat = r.makeEntityMaterial(skinTexture); this.armMat.uniforms.uNoFog.value = 1;
    this.arm = buildModel('arm', this.armMat).group; this.arm.matrixAutoUpdate = false;
    this.arm.traverse((o) => o.layers.set(0));
    this.itemMat = r.makeObjectMaterial();
    this.item = new T.Mesh(new T.BufferGeometry(), this.itemMat); this.item.matrixAutoUpdate = false; this.item.frustumCulled = false;
    this.offMat=r.makeObjectMaterial();this.offItem=new T.Mesh(new T.BufferGeometry(),this.offMat);this.offItem.visible=false;this.offItem.matrixAutoUpdate=false;
    for (let i = 0; i < 2; i++) {
      const arm = buildModel('arm', this.armMat).group;
      arm.matrixAutoUpdate = false; arm.visible = false;
      this.swimArms.push(arm); this.root.add(arm);
    }
    this.root.add(this.arm, this.item,this.offItem); r.handScene.add(this.root);
  }
  equipment(id:string|null,blocking:boolean,mainShield:boolean,sky:number,block:number):void{
    if(id!==this.offId){this.offId=id;if(id)this.offItem.geometry=itemGeometry(id).geo;}this.offItem.visible=!!id && !this.swimmingHands;
    this.offMat.uniforms.uLightOv.value.set(sky,block,0);
    if(id){
      const shield=id==='shield',raised=shield&&blocking&&!mainShield,scale=shield?.54:.45;
      const m=this.offItem.matrix;
      m.makeTranslation(shield?(raised?-.47:-.62):-.58,shield?(raised?-.38:-.62):-.47,shield?(raised?-.85:-.95):-.73);
      m.multiply(A.makeRotationY(raised?-.18:.3)).multiply(A.makeScale(scale,scale,scale));
    }
    // Keep both shield poses below/outside the crosshair, regardless of hand.
    if(mainShield){this.item.matrix.makeTranslation(blocking?.47:.62,blocking?-.38:-.62,blocking?-.85:-.95).multiply(A.makeRotationY(blocking?.18:-.3)).multiply(A.makeScale(.54,.54,.54));}
  }
  /** Enchantment glint on the held items: `main` hand, `off` hand. */
  glint(main: boolean, off: boolean): void { this.itemMat.uniforms.uGlint.value = main ? 1 : 0; this.offMat.uniforms.uGlint.value = off ? 1 : 0; }
  /** Call each tick with the held item id: switching dips the hand, swaps, then raises it. */
  tick(id: string | null, mining: boolean): void {
    if (this.shownId === undefined) { this.swap(id); return; }
    // Crossbow draw stages swap in place, without the equip dip.
    if (id !== this.shownId && id?.startsWith('crossbow') && this.shownId?.startsWith('crossbow')) this.swap(id);
    if (id !== this.shownId) { this.equip = Math.max(0, this.equip - 0.4); if (this.equip === 0) this.swap(id); }
    else this.equip = Math.min(1, this.equip + (mining ? 1 : 0.4));
  }
  private swap(id: string | null): void {
    this.shownId = id;
    if (id) { const g = itemGeometry(id); this.item.geometry = g.geo; this.flat = g.flat; }
    this.item.visible = !!id; this.arm.visible = !id;
  }
  /**
   * @param swing 0..1 attack/mine swing progress (0 = idle)
   * @param eat   0..1 eating progress (0 = not eating)
   */
  update(cam: T.Camera, swing: number, eat: number, bobX: number, bobY: number, lagYaw: number, lagPitch: number, sky: number, block: number, t: number, swim = 0, phase = 0, acting = false, heldId: string | null = this.shownId ?? null): void {
    this.root.position.copy(cam.position); this.root.quaternion.copy(cam.quaternion);
    // Action takes priority on its first frame, including swing progress zero.
    this.swimmingHands = swim >= 0.05 && !acting;
    if (acting && heldId !== this.shownId) this.swap(heldId);
    if (acting) this.equip = 1;
    this.item.visible = !!this.shownId && !this.swimmingHands;
    this.arm.visible = !this.shownId && !this.swimmingHands;
    this.swimArms.forEach((arm, i) => {
      arm.visible = this.swimmingHands;
      const side = i === 0 ? 1 : -1, stroke = phase + i * Math.PI;
      arm.matrix.makeTranslation(side * (0.48 + 0.2 * Math.sin(stroke)), -0.6 - (1 - swim) * 0.5 + 0.16 * Math.cos(stroke), -0.88 - 0.32 * Math.cos(stroke));
      arm.matrix.multiply(A.makeRotationZ(side * (0.18 + 0.3 * Math.sin(stroke))))
        .multiply(A.makeRotationX(-Math.PI * 0.43 + 0.55 * Math.sin(stroke)))
        .multiply(A.makeScale(side, 1, 1)).multiply(A.makeTranslation(0, 0.1, 0)).multiply(A.makeRotationX(Math.PI));
    });
    this.itemMat.uniforms.uLightOv.value.set(sky, block, 0); this.armMat.uniforms.uLightOv.value.set(sky, block);
    const sq = Math.sin(Math.sqrt(swing) * Math.PI), s2 = Math.sin(swing * swing * Math.PI), sp = Math.sin(swing * Math.PI), drop = (1 - this.equip) * -0.6;
    M.makeRotationX(lagPitch * 0.1).multiply(A.makeRotationY(lagYaw * 0.1)).multiply(A.makeTranslation(bobX, bobY, 0));
    if (!this.shownId) {
      M.multiply(A.makeTranslation(0.74 - 0.3 * sq, -0.74 + 0.4 * Math.sin(Math.sqrt(swing) * Math.PI * 2) + drop, -0.98 - 0.4 * sp));
      M.multiply(A.makeRotationY(-sq * 70 * DEG * 0.6)).multiply(A.makeRotationZ(-s2 * 20 * DEG));
      M.multiply(A.makeRotationY(-24 * DEG)).multiply(A.makeRotationZ(-14 * DEG)).multiply(A.makeRotationX(-(78 + sq * 30) * DEG));
      M.multiply(A.makeScale(1.05, 1.05, 1.05)).multiply(A.makeTranslation(0, 0.1, 0)).multiply(A.makeRotationX(Math.PI));
      this.arm.matrix.copy(M);
      return;
    }
    if (eat > 0) {
      // Bring the food to the mouth and chew.
      const e = Math.min(1, eat * 5), chew = eat > 0.2 ? Math.abs(Math.cos(t * 16)) * 0.06 : 0;
      M.multiply(A.makeTranslation(0.56 - 0.5 * e, -0.52 + 0.14 * e + chew + drop, -0.72 + 0.1 * e));
      M.multiply(A.makeRotationY(-e * 60 * DEG)).multiply(A.makeRotationX(e * 12 * DEG)).multiply(A.makeRotationZ(e * 20 * DEG));
    } else {
      M.multiply(A.makeTranslation(0.56 - 0.4 * sq, -0.52 + 0.2 * Math.sin(Math.sqrt(swing) * Math.PI * 2) + drop, -0.72 - 0.2 * sp));
      M.multiply(A.makeRotationY((45 - s2 * 20) * DEG)).multiply(A.makeRotationZ(-sq * 20 * DEG)).multiply(A.makeRotationX(-sq * 80 * DEG)).multiply(A.makeRotationY(-45 * DEG));
    }
    // Java's first-person use poses (ItemInHandRenderer): `poseT` is the draw fraction (0..1).
    if (this.pose === 'crossbow' && eat <= 0) {
      const f = Math.min(1, this.poseT), ticks = t * 20;
      M.multiply(A.makeTranslation(-0.4785682, 0.05, 0.05731531)).multiply(A.makeRotationX(-11.935 * DEG)).multiply(A.makeRotationY(65.3 * DEG)).multiply(A.makeRotationZ(-9.785 * DEG));
      if (f > 0.1) M.multiply(A.makeTranslation(0, Math.sin((ticks - 0.1) * 1.3) * (f - 0.1) * 0.004, 0));
      M.multiply(A.makeTranslation(0, 0, f * 0.04)).multiply(A.makeScale(1, 1, 1 + f * 0.2)).multiply(A.makeRotationY(-45 * DEG));
    } else if (this.pose === 'aim' && eat <= 0 && swing < 0.001) {
      M.multiply(A.makeTranslation(-0.641864, 0.17, 0)).multiply(A.makeRotationY(10 * DEG));
    } else if (this.pose === 'trident' && eat <= 0) {
      const f = Math.min(1, this.poseT), ticks = t * 20;
      M.multiply(A.makeTranslation(-0.32, 0.22, -0.3)).multiply(A.makeRotationX(-55 * DEG)).multiply(A.makeRotationY(35.3 * DEG)).multiply(A.makeRotationZ(-9.785 * DEG));
      if (f > 0.1) M.multiply(A.makeTranslation(0, Math.sin((ticks - 0.1) * 1.3) * (f - 0.1) * 0.004, 0));
      M.multiply(A.makeTranslation(0, 0, f * 0.2)).multiply(A.makeScale(1, 1, 1 + f * 0.2)).multiply(A.makeRotationY(-45 * DEG));
    }
    if (this.shownId?.startsWith('crossbow')) {
      // The crossbow model's own first-person display: rotation (-90, 0, -60), translation (2, 0.1, -3)/16, scale 0.9.
      M.multiply(A.makeTranslation(2 / 16, 0.1 / 16, -3 / 16)).multiply(A.makeRotationX(-90 * DEG)).multiply(A.makeRotationZ(-60 * DEG)).multiply(A.makeScale(0.74, 0.74, 0.74));
      this.item.matrix.copy(M); return;
    }
    if (this.flat) {
      M.multiply(A.makeTranslation(0.1, 0.12, 0.02)).multiply(A.makeRotationY(-90 * DEG)).multiply(A.makeRotationZ(25 * DEG)).multiply(A.makeScale(0.56, 0.56, 0.56));
    } else M.multiply(A.makeRotationY(45 * DEG)).multiply(A.makeScale(0.4, 0.4, 0.4));
    this.item.matrix.copy(M);
  }
}
