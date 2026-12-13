// Out of Context: fetch the photo deck (public-domain / CC0 photos from Openverse), resize to
// 720px WebP into client/public/ooc/photos/, and write credits.json. Re-run to fill gaps.
//   node tools/ooc-photos.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const sharp = createRequire(path.join(ROOT, 'package.json'))('sharp');
const OUT = path.join(ROOT, 'client/public/ooc/photos');
fs.mkdirSync(OUT, { recursive: true });
const credFile = path.join(OUT, 'credits.json');
const credits = fs.existsSync(credFile) ? JSON.parse(fs.readFileSync(credFile, 'utf8')) : {};

// id → search words (ids are what client/src/ooc/photos.ts refers to)
export const SUBJECTS = {
  goat: 'goat farm', llama: 'llama', cat: 'cat in cardboard box', pug: 'pug dog', hamster: 'hamster', pigeon: 'pigeon city',
  duck: 'rubber duck', gnome: 'garden gnome', flamingo: 'flamingo', cake: 'wedding cake', candles: 'birthday cake candles',
  buffet: 'buffet', hotdog: 'hotdog', spaghetti: 'spaghetti plate', toast: 'toast', cubicle: 'office',
  meeting: 'conference room', traffic: 'traffic', bus: 'bus stop', laundromat: 'laundromat', bedroom: 'bedroom',
  bathtub: 'bathtub', pool: 'swimming pool', beach: 'crowded beach', tent: 'camping tent', fireworks: 'fireworks',
  bowling: 'bowling alley', microphone: 'karaoke microphone', treadmill: 'gym treadmill', dentist: 'dentist',
  statue: 'marble statue museum', mannequin: 'mannequin', trophy: 'trophy', armor: 'knight armor', dinosaur: 'dinosaur skeleton',
  snowman: 'snowman', scarecrow: 'scarecrow', lighthouse: 'lighthouse', cruise: 'cruise ship', minivan: 'minivan',
  tractor: 'tractor', cart: 'shopping cart', vending: 'vending machine', couch: 'abandoned sofa', sandals: 'sandals feet',
  horse: 'horse', cow: 'cow', sheep: 'sheep', parrot: 'parrot', raccoon: 'raccoon', squirrel: 'squirrel',
  hottub: 'hot tub', clown: 'clown costume', limo: 'limousine', ferris: 'ferris wheel', fridge: 'refrigerator',
};

const PEOPLE = /\b(person|people|man|men|woman|women|girl|boy|child|kid|portrait|face|selfie|crowd|team|player|bride|groom|meme)\b/i;
/** Word that must appear in a result's title/tags (default: the query's last word). */
const MUST = { cat: 'cat', armor: 'armor', candles: 'candle', clown: 'clown', gnome: 'gnome', meeting: 'room', sheep: 'sheep', sandals: 'sandal' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { 'User-Agent': 'party-game-asset-fetch/1.0' };

async function search(q) {
  const u = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license=cc0,pdm&category=photograph&mature=false&page_size=12`;
  const r = await fetch(u, { headers: UA });
  if (!r.ok) throw new Error(`search ${r.status}`);
  return (await r.json()).results ?? [];
}

const only = process.argv.slice(2);
for (const [id, q] of Object.entries(SUBJECTS)) {
  if (only.length && !only.includes(id)) continue;
  if (!only.length && fs.existsSync(path.join(OUT, `${id}.webp`))) continue;
  try {
    // The subject's first word must be in the title, and no people (privacy, and they make bad props).
    const must = (MUST[id] ?? q.split(' ').pop()).toLowerCase();
    const res = (await search(q)).filter((r) => (r.width ?? 0) >= 500 && (r.width ?? 0) >= (r.height ?? 0) * 0.9
      && `${r.title ?? ''} ${(r.tags ?? []).map((t) => t.name).join(' ')}`.toLowerCase().includes(must)
      && !(r.tags ?? []).some((t) => PEOPLE.test(t.name)) && !PEOPLE.test(r.title ?? ''));
    let done = false;
    for (const r of res.slice(0, 4)) {
      try {
        const img = await fetch(`https://api.openverse.org/v1/images/${r.id}/thumb/`, { headers: UA, signal: AbortSignal.timeout(90_000) });
        if (!img.ok) continue;
        const buf = Buffer.from(await img.arrayBuffer());
        const meta = await sharp(buf).metadata();
        if ((meta.width ?? 0) < 300) continue;
        await sharp(buf).resize(720, 540, { fit: 'cover', position: 'attention' }).webp({ quality: 74 }).toFile(path.join(OUT, `${id}.webp`));
        credits[id] = { title: r.title, creator: r.creator ?? null, license: r.license, source: r.foreign_landing_url ?? r.url };
        fs.writeFileSync(credFile, JSON.stringify(credits, null, 1));
        console.log('ok', id, '←', r.title?.slice(0, 50), `(${r.license})`);
        done = true;
        break;
      } catch (e) { console.log('  retry', id, e.message); }
    }
    if (!done) console.log('MISSING', id);
  } catch (e) {
    console.log('FAIL', id, e.message);
    if (/429/.test(e.message)) await sleep(60_000);
  }
  await sleep(3200); // stay under the anonymous rate limit
}
console.log('photos:', fs.readdirSync(OUT).filter((f) => f.endsWith('.webp')).length);
