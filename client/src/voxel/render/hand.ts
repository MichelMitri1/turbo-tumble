/** First-person arm / held item with swing, equip-dip, eating and walk-bob animation. */
import * as T from 'three';
import { buildModel, itemGeometry, skinTexture } from './models';
import type { Renderer } from './renderer';

const M = new T.Matrix4(), A = new T.Matrix4();
const DEG = Math.PI / 180;
export class Hand {
  root = new T.Group();
  private arm: T.Group; private armMat: T.ShaderMaterial; private item: T.Mesh; private itemMat: T.ShaderMaterial;
  private offItem:T.Mesh;private offMat:T.ShaderMaterial;private offId:string|null=null;
  private shownId: string | null | undefined = undefined; private flat = false;
  /** 0 = lowered, 1 = fully raised. */
  equip = 1;
  constructor(r: Renderer) {
    this.armMat = r.makeEntityMaterial(skinTexture); this.armMat.uniforms.uNoFog.value = 1;
    this.arm = buildModel('arm', this.armMat).group; this.arm.matrixAutoUpdate = false;
    this.arm.traverse((o) => o.layers.set(0));
    this.itemMat = r.makeObjectMaterial();
    this.item = new T.Mesh(new T.BufferGeometry(), this.itemMat); this.item.matrixAutoUpdate = false; this.item.frustumCulled = false;
    this.offMat=r.makeObjectMaterial();this.offItem=new T.Mesh(new T.BufferGeometry(),this.offMat);this.offItem.visible=false;this.offItem.matrixAutoUpdate=false;
    this.root.add(this.arm, this.item,this.offItem); r.handScene.add(this.root);
  }
  equipment(id:string|null,blocking:boolean,mainShield:boolean,sky:number,block:number):void{
    if(id!==this.offId){this.offId=id;if(id)this.offItem.geometry=itemGeometry(id).geo;}this.offItem.visible=!!id;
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
  /** Call each tick with the held item id: switching dips the hand, swaps, then raises it. */
  tick(id: string | null, mining: boolean): void {
    if (this.shownId === undefined) { this.swap(id); return; }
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
  update(cam: T.Camera, swing: number, eat: number, bobX: number, bobY: number, lagYaw: number, lagPitch: number, sky: number, block: number, t: number): void {
    this.root.position.copy(cam.position); this.root.quaternion.copy(cam.quaternion);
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
    if (this.flat) {
      M.multiply(A.makeTranslation(0.1, 0.12, 0.02)).multiply(A.makeRotationY(-90 * DEG)).multiply(A.makeRotationZ(25 * DEG)).multiply(A.makeScale(0.56, 0.56, 0.56));
    } else M.multiply(A.makeRotationY(45 * DEG)).multiply(A.makeScale(0.4, 0.4, 0.4));
    this.item.matrix.copy(M);
  }
}
