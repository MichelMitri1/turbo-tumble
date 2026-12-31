/** One visit to a location: the people, the player and everything that follows from what happens to them. */
import { Vector3 } from 'three';
import type { FpsAudio } from '../fps/audio';
import { KNOCK, SHOT, type Sound, STEP } from './audio';
import { Bleed } from './bleed';
import { Player } from './player';
import { Fx } from './render/fx';
import { Gibs, Spray } from './render/gore';
import { newSH } from './render/surface';
import type { Gfx } from './render/gfx';
import { Marks } from './render/marks';
import { Trails } from './render/trail';
import { CAST, person, type PersonId, PersonView } from './render/person';
import { Place } from './render/place';
import { send } from './render/tex';
import type { Actor } from './sim/actor';
import { ACTOR } from './sim/ballistics';
import { P } from './sim/body';
import type { MotionLib } from './sim/motion';
import { ownerOf } from './sim/ragdoll';
import { MAX_PEOPLE, type Out, Sim } from './sim/sim';

export type Mode = 'free' | 'night';
export type PlaceId = 'hall' | 'yard';
const DOWN = new Vector3(0, -1, 0);

export class Session {
  readonly sim: Sim;
  readonly player: Player;
  readonly marks: Marks;
  readonly trails: Trails;
  readonly fx: Fx;
  readonly bleed: Bleed;
  readonly spray: Spray;
  readonly gibs: Gibs;
  readonly views = new Map<Actor, PersonView>();
  readonly names = new Map<Actor, string>();
  limit = MAX_PEOPLE;
  /** Night shift. */
  wave = 0;
  toCome = 0;
  stopped = 0;
  over = false;
  private rest = 0;
  private nextIn = 0;
  private cast = 0;
  private bitten = 0;
  private counted = new WeakSet<Actor>();
  private quiet = 1;
  private fuses: { body: ReturnType<Sim['level']['addProp']>; t: number }[] = [];
  onMessage: (s: string) => void = () => undefined;

  private constructor(readonly id: PlaceId, readonly mode: Mode, readonly place: Place, sim: Sim, readonly gfx: Gfx, readonly snd: Sound, readonly gun: FpsAudio) {
    this.sim = sim;
    const m = place.data.marks;
    this.player = new Player(sim.level, new Vector3(...m.start![0]!), new Vector3(...m.look![0]!));
    let foot = false;
    this.player.onStep = (s, v): void => {
      this.bleed.step(null, _a.copy(this.player.pos).addScaledVector(_f.set(Math.cos(this.player.yaw), 0, -Math.sin(this.player.yaw)), (foot = !foot) ? 0.1 : -0.1), this.player.yaw + Math.PI, foot);
      void snd.play(STEP[s], null, v > 4 ? 0.5 : v > 2 ? 0.34 : 0.16, { key: 'me' });
    };
    this.player.onLand = (s, v) => void snd.play(STEP[s], null, Math.min(0.9, v * 0.14), { rate: 0.82, key: 'me' });
    this.marks = new Marks(sim.level, place.scene);
    this.trails = new Trails(place.scene);
    this.fx = new Fx(place.scene);
    this.fx.light = place.data.rig.dark ? 0.12 : place.data.rig.indoor ? 0.6 : 1.1;
    this.spray = new Spray(sim.level, place.scene);
    this.gibs = new Gibs(sim.level, place.scene);
    this.spray.light.value.setScalar(0.35 + 0.65 * this.fx.light);
    this.bleed = new Bleed(sim.level, this.marks, this.trails, this.spray, this.gibs, this.views, (a, o, d, m) => sim.cast(a, o, d, m));
    this.bleed.onSound = (k, at, v): void => {
      if (k === 'spurt') snd.play('squirt', at, v, { gap: 0.22, rate: 1.05 });
      else if (k === 'pour') snd.play('pour', at, v, { gap: 1.1 });
      else snd.play(k, at, v, { gap: 0.05, rate: 1.1 });
    };
    snd.level = sim.level;
  }
  static async open(id: PlaceId, mode: Mode, o: { gfx: Gfx; snd: Sound; gun: FpsAudio; lib: MotionLib; seed?: number; dark?: boolean }, onStep: (k: number) => void): Promise<Session> {
    const { place, kinds } = await Place.load(id, o.gfx, onStep, o.dark || mode === 'night');
    return new Session(id, mode, place, new Sim(place.data, kinds, o.lib, o.seed ?? Math.floor(Math.random() * 1e6)), o.gfx, o.snd, o.gun);
  }

  /** Bring someone in. Without a place: a free spawn point, out of the way of others. */
  async spawn(o: { who?: PersonId; at?: Vector3; yaw?: number; infected?: boolean; far?: boolean } = {}): Promise<Actor | null> {
    if (this.sim.people.length >= this.limit) return null;
    const c = o.who ? CAST.find((x) => x.id === o.who)! : CAST[this.cast++ % CAST.length]!;
    const look = await person(c.id);
    await send(Object.values(look.tex), this.gfx.renderer);
    const at = o.at ?? this.spot(o.far);
    if (!at || this.sim.people.length >= this.limit || this.gone) return null;
    const p = this.player.pos, a = this.sim.spawn(look, at, o.yaw ?? Math.atan2(p.x - at.x, p.z - at.z) + (this.sim.rng.next() - 0.5) * 1.6);
    a.infected = !!o.infected;
    if (a.infected) {
      a.mood = 'hunt';
      a.rush = Math.min(1, (0.2 + 0.14 * (this.wave - 1)) * (0.6 + 0.9 * this.sim.rng.next()));
    }
    this.views.set(a, new PersonView(a, look, this.place));
    this.names.set(a, c.name);
    return a;
  }
  private spot(far = false): Vector3 | null {
    const m = this.place.data.marks, all = [...(this.sim.people.length || far ? [] : m.first ?? []), ...(m.spawn ?? [])].map((q) => new Vector3(...q));
    const ok = all.filter((q) => this.sim.people.every((p) => p.rag.p[0]!.distanceTo(q) > 1.5) && q.distanceTo(this.player.pos) > (far ? 6 : 1.4));
    if (!ok.length) return null;
    return far ? ok[Math.floor(this.sim.rng.next() * ok.length)]! : ok[0]!;
  }
  remove(a: Actor): void {
    this.views.get(a)?.dispose();
    this.views.delete(a);
    this.names.delete(a);
    this.bleed.forget(a);
    this.sim.remove(a);
  }
  /** Marks, stains and holes away; people stay as they are. */
  clean(): void {
    this.marks.clear();
    this.trails.clear();
    this.fx.clear();
    this.bleed.forget();
    for (const v of this.views.values()) v.clean();
  }
  /** Everything back to how it was at the start. */
  async reset(count: number): Promise<void> {
    for (const a of [...this.sim.people]) this.remove(a);
    this.clean();
    for (const p of [...this.sim.level.props]) this.sim.level.removeProp(p);
    for (const p of this.place.data.props) this.sim.level.addProp(p.kind, new Vector3(...p.at), p.yaw);
    this.cast = 0;
    for (let i = 0; i < count; i++) await this.spawn();
  }

  /** Whom the player looks at (within reach of a glance). */
  aimed(max = 14): Actor | null {
    const e = this.player.eye, h = this.sim.level.ray(e, this.player.forward(_f), max, 0xffff_fffb);
    const o = h ? ownerOf(h.handle) : undefined;
    return o ? (ACTOR.get(o.rag) ?? null) : null;
  }

  throwGrenade(from: Vector3, dir: Vector3): boolean {
    if (this.fuses.length >= 3) return false;
    const p = this.sim.level.addProp('grenade', from, 0);
    if (!p) return false;
    p.body.setLinvel(dir.clone().multiplyScalar(11).add(new Vector3(0, 2.2, 0)), true);
    p.body.setAngvel({ x: 7, y: 2, z: -5 }, true);
    this.fuses.push({ body: p, t: 2.4 });
    return true;
  }

  update(rdt: number, gdt: number): void {
    const { sim, player, snd } = this;
    sim.threat = this.quiet > 0 ? player.eye : null;
    // Shoulder contact: whoever is walked into has to take a step, no more.
    if (player.bumped) {
      const o = ownerOf(player.bumped.handle);
      if (o && player.bumped.speed > 0.4) {
        const dir = _f.copy(o.rag.p[P.pelvis]!).sub(player.pos).setY(0).normalize(), j = Math.min(9, 4 * player.bumped.speed) * gdt * 9;
        o.rag.push(P.chest, dir.clone().multiplyScalar(j * 0.55), o.rag.p[P.chest]!.clone());
        o.rag.push(P.pelvis, dir.clone().multiplyScalar(j * 0.45), o.rag.p[P.pelvis]!.clone());
      }
    }
    for (let i = this.fuses.length - 1; i >= 0; i--) {
      const f = this.fuses[i]!;
      if ((f.t -= gdt) > 0) continue;
      this.fuses.splice(i, 1);
      const t = f.body!.body.translation(), at = new Vector3(t.x, t.y + 0.05, t.z);
      sim.level.removeProp(f.body!);
      sim.blast(at, 1);
      const d = at.distanceTo(player.eye);
      if (d < 5 && sim.level.free(at, _f.copy(player.eye).sub(at).normalize(), d) > d - 0.2) this.harm(60 / (0.6 + d * d * 0.5));
    }
    if (gdt > 0) sim.update(gdt);
    for (const e of sim.drain()) this.handle(e);
    if (gdt > 0) this.bleed.update(gdt, sim.people);
    this.marks.update(gdt);
    this.trails.update(gdt);
    this.fx.update(gdt);
    this.place.update(sim, gdt);
    for (const v of this.views.values()) v.update(gdt, this.gfx.camera.position, this.gfx.preset.lod);
    snd.listen(player.eye, player.forward(_f));
    snd.update(rdt);
    if (this.mode === 'night') this.night(gdt);
  }

  private handle(e: Out): void {
    const { snd, fx, marks } = this;
    switch (e.t) {
      case 'step': {
        this.bleed.step(e.who, e.at, e.who.mp.yaw, e.who.rag.p[P.footL]!.distanceTo(e.at) < e.who.rag.p[P.footR]!.distanceTo(e.at));
        const h = this.sim.level.ray(_a.copy(e.at).setY(e.at.y + 0.25), DOWN, 0.6);
        const s = h?.surface ?? 'concrete', v = Math.min(0.5, 0.1 + e.speed * 0.11);
        if (e.scuff) snd.play('scuff', e.at, v * 1.1, { key: `f${e.who.id}`, gap: 0.12 });
        else snd.play(STEP[s], e.at, v, { key: `f${e.who.id}`, gap: 0.12 });
        break;
      }
      case 'drag': {
        this.bleed.palm(e.who, e.at, e.yaw, e.hand);
        snd.play('scuff', e.at, 0.2, { key: `f${e.who.id}`, gap: 0.2, rate: 0.82 });
        snd.play('cloth', e.who.rag.p[0]!, 0.3, { key: `c${e.who.id}`, gap: 0.3, rate: 0.85 });
        break;
      }
      case 'thud': {
        const big = e.part <= P.head || e.speed > 3.2, v = Math.min(1, 0.12 + e.speed * 0.2);
        if (e.speed < 0.45) break;
        snd.play(big ? 'body' : 'limb', e.at, v * (big ? 1.5 : 0.55), { key: `b${e.who.id}`, gap: big ? 0.14 : 0.09, rate: big ? 0.96 : 1.04 });
        if (e.speed > 1) snd.play('cloth', e.at, v * 0.6, { key: `c${e.who.id}`, gap: 0.2 });
        if (big && e.speed > 1.6) fx.scuff(_a.copy(e.at).setY(e.who.rag.ground + 0.04), Math.min(1.4, e.speed * 0.35));
        break;
      }
      case 'voice': {
        const g = this.views.get(e.who)?.look.id[0] === 'f' ? 'f' : 'm', at = e.who.rag.p[P.head]!;
        const o = { key: `v${e.who.id}`, gap: 0.7, voice: true, rate: 0.96 + 0.08 * e.who.nerve };
        if (e.kind === 'growl') snd.play('growl', at, 0.3 + 0.5 * e.k, o);
        else if (e.kind === 'scream') snd.play(`${g}_scream`, at, 0.95, { ...o, gap: 1.6 });
        else if (e.kind === 'groan') snd.play(`${g}_groan`, at, 0.4 + 0.5 * e.k, { ...o, gap: 1.2 });
        else if (e.kind === 'gurgle') snd.play('gurgle', at, 0.7, { ...o, gap: 1.8 });
        else if (e.kind === 'breath') snd.play(`${g}_breath`, at, 0.4 + 0.5 * e.k, o);
        else if (e.kind === 'startle') snd.play(`${g}_gasp`, at, 0.4 + 0.3 * e.k, o);
        else if (e.kind === 'winded') snd.play(`${g}_winded`, at, 0.5 + 0.4 * e.k, o);
        else snd.play(`${g}_hit`, at, e.kind === 'effort' ? 0.35 : 0.5 + 0.45 * e.k, o);
        break;
      }
      case 'prop': {
        const v = Math.min(1, e.speed * 0.17) * Math.min(1, 0.5 + e.prop.mass / 30);
        snd.play(KNOCK[e.prop.kind] ?? 'prop_wood', e.at, v, { key: `p${e.prop.body.handle}`, gap: 0.13, rate: 1.06 - Math.min(0.14, e.prop.mass / 200) });
        break;
      }
      case 'world': {
        fx.impact(e.point, e.normal, e.dir, e.surface, e.energy);
        marks.add('hole', e.point, e.normal, 0.02, e.surface, { prop: e.prop });
        snd.play(SHOT[e.surface], e.point, 0.75, { gap: 0.02 });
        if ((e.surface === 'metal' || e.surface === 'concrete') && Math.random() < 0.14 && Math.abs(e.normal.dot(e.dir)) < 0.5) snd.play('ricochet', e.point, 0.5, { gap: 0.4 });
        break;
      }
      case 'person': {
        const v = this.views.get(e.who);
        if (!v) break;
        if (e.hit.kind === 'blunt') {
          snd.play('limb', e.hit.point, 0.7, { gap: 0.05 });
          break;
        }
        fx.hit(e.skin.point, e.hit.dir, e.skin.normal, this.bleed.amount * (0.5 + 0.5 * e.hit.severity), e.hit.region === 'head', e.hit.jolt, e.skin.exit && e.hit.out > 0 ? e.skin.exit.point : null);
        this.bleed.hit(v, e.who, e.skin, e.hit);
        this.place.sample(e.skin.point, this.near);
        this.gibs.lit(this.near);
        snd.play('shot_person', e.hit.point, 0.75, { gap: 0.02 });
        if (this.bleed.amount > 0) {
          snd.play('squish', e.hit.point, 0.35 + 0.6 * e.hit.jolt, { gap: 0.03 });
          if (e.hit.jolt > 0.3 && (e.hit.through.includes('longbone') || e.hit.through.includes('skull') || e.hit.through.includes('ribs'))) snd.play('bone', e.hit.point, 0.5 + 0.4 * e.hit.jolt, { gap: 0.08 });
        }
        break;
      }
      case 'spatter':
        this.bleed.against(e.point, e.normal, e.surface, e.prop, e.dir, e.amount);
        break;
      case 'cut': {
        const burst = e.cut.falls < 0;
        this.place.sample(e.at, this.near);
        this.gibs.lit(this.near);
        this.bleed.cut(e.who, e.cut, e.dir, 0.5 + 0.5 * e.power);
        if (this.bleed.amount > 0) fx.burst(e.at, e.dir, burst ? 1 : 0.4);
        snd.play('splat', e.at, 1, { gap: 0.03, rate: burst ? 0.85 : 1 });
        snd.play('bone', e.at, 0.95, { gap: 0.03, rate: 0.9 });
        snd.play('rip', e.at, burst ? 0.5 : 0.8, { gap: 0.05, rate: 1.15 });
        break;
      }
      case 'blast': {
        fx.blast(e.at);
        this.gun.explosion(e.at.distanceTo(this.player.eye), 0);
        break;
      }
      default:
    }
  }
  harm(n: number): void {
    if (this.over || this.mode !== 'night') {
      this.player.hurt = Math.min(1, this.player.hurt + n / 80);
      return;
    }
    this.player.hp -= n;
    this.player.hurt = Math.min(1, this.player.hurt + 0.35);
    if (this.player.hp <= 0) {
      this.player.hp = 0;
      this.over = true;
    }
  }

  private night(dt: number): void {
    if (this.over || dt <= 0) return;
    const live = this.sim.people.filter((a) => a.infected && a.cond.awake > 0.2);
    for (const a of this.sim.people)
      if (a.infected && a.cond.awake <= 0.2 && !this.counted.has(a)) this.counted.add(a), this.stopped++;
    this.bitten -= dt;
    for (const a of live) {
      // On their feet they go for the chest; on their bellies, for the ankles.
      const low = a.crawl.on && a.crawl.prone, reach = a.rag.p[low ? P.head : P.chest]!.distanceTo(_a.copy(this.player.pos).setY(this.player.pos.y + (low ? 0.25 : 1.2)));
      if ((a.phase !== 'up' && !low) || reach > (low ? 0.8 : 1.05) || this.bitten > 0) continue;
      this.bitten = 0.85;
      this.harm(low ? 6 : 9);
      this.snd.play('cloth', null, 0.9);
      this.snd.play('growl', a.rag.p[P.head]!, 0.8, { key: `v${a.id}`, gap: 0.6, voice: true });
    }
    if (this.player.hp < 100 && this.bitten < -4) this.player.hp = Math.min(100, this.player.hp + dt * 5);
    if (this.toCome > 0) {
      this.nextIn -= dt;
      if (this.nextIn <= 0 && live.length < Math.min(this.limit - 1, 3 + this.wave)) {
        // The floor is only so big: whoever has been down longest, preferably out of sight, makes room.
        if (this.sim.people.length >= this.limit) {
          const f = this.player.forward(new Vector3()), score = (a: Actor): number => (_a.copy(a.rag.p[0]!).sub(this.player.eye).normalize().dot(f) > 0.4 ? 0 : 1000) + a.t;
          const old = this.sim.people.filter((a) => a.cond.awake <= 0.2).sort((a, b) => score(b) - score(a))[0];
          if (old) this.remove(old);
        }
        this.nextIn = Math.max(0.7, 2.6 - this.wave * 0.2);
        this.toCome--;
        void this.spawn({ infected: true, far: true });
      }
    } else if (!live.length) {
      this.rest -= dt;
      if (this.rest <= 0) {
        this.wave++;
        this.toCome = 2 + this.wave * 2;
        this.nextIn = 1;
        this.rest = 6;
        this.onMessage(`Wave ${this.wave}`);
      }
    }
  }

  private readonly near = newSH();
  private gone = false;
  dispose(): void {
    this.gone = true;
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    this.marks.dispose();
    this.trails.dispose();
    this.fx.dispose();
    this.spray.dispose();
    this.gibs.dispose();
    this.sim.dispose();
    this.place.dispose();
    this.snd.level = null;
  }
}
const _f = new Vector3(), _a = new Vector3();
