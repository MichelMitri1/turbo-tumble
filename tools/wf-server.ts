/**
 * The real server, with a side door for tests: put people and things where a check needs them. Only on this computer.
 *   PORT=2590 FASTLANE_PORT=2591 npx tsx tools/wf-server.ts      side door: http://127.0.0.1:2592  { room, idx, set, quiet, hurt, tell }
 */
import { createServer } from 'node:http';
import { WindfallRoom } from '../server/src/rooms/WindfallRoom';
import type { Game } from '../client/src/windfall/sim/game';
const rooms: Array<{ roomId: string; game: Game | null }> = [], made = WindfallRoom.prototype.onCreate;
WindfallRoom.prototype.onCreate = function (this: WindfallRoom, ...a: Parameters<typeof made>) { rooms.push(this as unknown as { roomId: string; game: Game | null }); return made.apply(this, a); };
createServer((q, r) => {
  let body = '';
  q.on('data', (c) => (body += c));
  q.on('end', () => {
    const o = JSON.parse(body || '{}') as { room?: string; idx?: number; set?: object; quiet?: number[]; tell?: boolean; hold?: number; hurt?: [number, number, number] }, g = (rooms.find((r) => r.roomId === o.room) ?? rooms.at(-1))?.game;
    if (!g) { r.writeHead(404).end('{}'); return; }
    if (o.quiet) for (const p of g.players) if (!o.quiet.includes(p.idx)) { p.bot = null; if (p.idx === 99) Object.assign(p, { mode: 'ground', x: -700, z: 300, y: g.world.support(-700, 300, 200), vx: 0, vy: 0, vz: 0 }); else p.mode = 'out'; }
    const p = o.idx === undefined ? null : g.players[o.idx]!;
    if (p && o.set) Object.assign(p, { vx: 0, vy: 0, vz: 0 }, o.set);
    if (o.hurt) { const [v, n, by] = o.hurt, q = g.players[v]!; g.damage(q, n, by, 'drover', [q.x, q.y + 1, q.z]); }
    r.writeHead(200).end(JSON.stringify(o.tell && p ? { x: p.x, y: p.y, z: p.z, mode: p.mode, down: p.down, team: p.team, aid: p.aid, helps: p.helps, hp: p.hp, shield: p.shield, ride: p.ride, seat: p.seat, kit: p.kit, lag: p.lag, emote: p.emote, ride_: g.world.rides[p.ride] ?? null } : { ok: 1 }));
  });
}).listen(Number(process.env.DOOR ?? 2592), '127.0.0.1');
void import('../server/src/index');
