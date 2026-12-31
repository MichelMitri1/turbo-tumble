/** Contact sheet: node tools/zh-sheet.mjs <out.jpg> <cols> <cellWidth> <img...> */
import sharp from 'sharp';
import { basename } from 'node:path';
const [out, cols, cw, ...files] = process.argv.slice(2);
const W = +cw, H = Math.round((W * 9) / 16), C = +cols;
const cells = await Promise.all(files.map(async (f, i) => {
  const label = Buffer.from(`<svg width="${W}" height="${H}"><text x="8" y="${H - 8}" font-size="${Math.round(W / 26)}" font-family="Helvetica" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${basename(f, '.jpg')}</text></svg>`);
  return { input: await sharp(f).resize(W, H, { fit: 'cover' }).composite([{ input: label }]).toBuffer(), left: (i % C) * W, top: Math.floor(i / C) * H };
}));
await sharp({ create: { width: W * C, height: H * Math.ceil(files.length / C), channels: 3, background: '#111' } }).composite(cells).jpeg({ quality: 84 }).toFile(out);
