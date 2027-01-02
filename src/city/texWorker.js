// Unpacks the city's pictures off the main thread: a tall picture -> layers of a texture array, and paints the murals, posters and wall pieces. No three.js in here.
import { sheets } from './sheets.js';
async function stack(url, n, W, H) {
  const b = await (await fetch(url)).blob(), img = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), w = W || img.width, h = H || w, c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }), data = new Uint8Array(w * h * 4 * n);
  for (let i = 0; i < n; i++) { x.drawImage(img, 0, i * h, w, h, 0, 0, w, h); data.set(x.getImageData(0, 0, w, h).data, i * w * h * 4); } img.close(); return { data, w, h, n };
}
/** Rooms, 16 by day (depth in alpha) and 16 by night, upside down as the card wants them; the painted sheets come on top of them (sheets.js). */
async function rooms(u, W, H, all) {
  const N = W * H * 4, data = new Uint8Array(N * all), [d, n, z] = await Promise.all(['rooms_day', 'rooms_night', 'rooms_depth'].map(f => stack(u + f + '.webp', 16, W, H)));
  const flip = (src, i, to, a) => { for (let y = 0; y < H; y++) { const o = to * N + (H - 1 - y) * W * 4, q = i * N + y * W * 4; data.set(src.subarray(q, q + W * 4), o); if (a) for (let k = 0; k < W; k++) data[o + k * 4 + 3] = a[q + k * 4]; } };
  for (let i = 0; i < 16; i++) { flip(d.data, i, i, z.data); flip(n.data, i, 16 + i); } sheets(W, H).forEach((a, i) => flip(a, 0, 32 + i)); return { data, w: W, h: H, n: all };
}
onmessage = async e => { const { id, kind, url, n, W, H } = e.data; try { const r = kind === 'rooms' ? await rooms(url, W, H, n) : await stack(url, n, W, H); postMessage({ id, ...r }, [r.data.buffer]); } catch (err) { postMessage({ id, error: String(err?.message || err) }); } };
