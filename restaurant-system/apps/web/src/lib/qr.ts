/**
 * QR codes as SVG, for table cards (e.g. https://studiocafe.com/menu?table=04).
 *
 * A small, dependency-free encoder following ISO/IEC 18004: byte mode, error correction level M
 * (~15% damage tolerance), versions 1-10 (up to 213 bytes, plenty for any table URL), automatic mask.
 * Written in-house because the "qrcode" npm package could not be installed (registry unreachable);
 * the public API (qrSvg / qrMatrix) is tiny, so it can be swapped for that package later.
 */

/** Per version (index = version): [total codewords, EC codewords per block, [blocks, data codewords]...] for level M. */
const VERSIONS_M: [number, number, [number, number][]][] = [
  [0, 0, []],
  [26, 10, [[1, 16]]],
  [44, 16, [[1, 28]]],
  [70, 26, [[1, 44]]],
  [100, 18, [[2, 32]]],
  [134, 24, [[2, 43]]],
  [172, 16, [[4, 27]]],
  [196, 18, [[4, 31]]],
  [242, 22, [[2, 38], [2, 39]]],
  [292, 22, [[3, 36], [2, 37]]],
  [346, 26, [[4, 43], [1, 44]]],
];
const ALIGNMENT: number[][] = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MAX_VERSION = 10;

// ---- Galois field GF(256), polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

/** Reed-Solomon generator polynomial of the given degree (coefficients, highest first, leading 1 omitted). */
export function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree - 1).fill(0).concat(1);
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

/** Error-correction codewords for a block of data codewords. */
export function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ (result.shift() as number);
    result.push(0);
    divisor.forEach((coef, i) => (result[i] ^= gfMultiply(coef, factor)));
  }
  return result;
}

/** 15-bit format information for level M and a mask (BCH(15,5), XOR 0x5412). */
export function formatBits(mask: number): number {
  const data = (0b00 << 3) | mask; // level M = 00
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** 18-bit version information (versions 7+), BCH(18,6). */
export function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

const bit = (x: number, i: number) => ((x >>> i) & 1) !== 0;

/** Data + EC codewords, interleaved, for the text at the smallest version that fits. */
function encode(text: string): { version: number; codewords: number[] } {
  const bytes = Array.from(new TextEncoder().encode(text));
  for (let version = 1; version <= MAX_VERSION; version++) {
    const [, ecPerBlock, groups] = VERSIONS_M[version];
    const dataCapacity = groups.reduce((n, [blocks, size]) => n + blocks * size, 0);
    const countBits = version < 10 ? 8 : 16;
    if (4 + countBits + bytes.length * 8 > dataCapacity * 8) continue;

    // Bit stream: mode (0100 = byte), length, data, terminator, padding.
    const bits: number[] = [];
    const push = (value: number, length: number) => {
      for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
    };
    push(0b0100, 4);
    push(bytes.length, countBits);
    bytes.forEach((b) => push(b, 8));
    push(0, Math.min(4, dataCapacity * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data: number[] = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let pad = 0xec; data.length < dataCapacity; pad ^= 0xec ^ 0x11) data.push(pad);

    // Split into blocks, add EC codewords, interleave.
    const divisor = rsDivisor(ecPerBlock);
    const blocks: { data: number[]; ec: number[] }[] = [];
    let offset = 0;
    for (const [count, size] of groups) {
      for (let b = 0; b < count; b++) {
        const chunk = data.slice(offset, offset + size);
        offset += size;
        blocks.push({ data: chunk, ec: rsRemainder(chunk, divisor) });
      }
    }
    const codewords: number[] = [];
    const maxData = Math.max(...blocks.map((b) => b.data.length));
    for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.data.length) codewords.push(b.data[i]);
    for (let i = 0; i < ecPerBlock; i++) for (const b of blocks) codewords.push(b.ec[i]);
    return { version, codewords };
  }
  throw new RangeError(`Text too long for a QR code (max ~213 bytes at version ${MAX_VERSION}): ${bytes.length} bytes`);
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Standard penalty score (rules N1-N4) used to choose the mask. */
function penalty(m: boolean[][]): number {
  const size = m.length;
  let score = 0;
  const lines = (get: (a: number, b: number) => boolean) => {
    for (let a = 0; a < size; a++) {
      let run = 1;
      for (let b = 1; b <= size; b++) {
        if (b < size && get(a, b) === get(a, b - 1)) run++;
        else {
          if (run >= 5) score += run - 2; // N1
          run = 1;
        }
      }
      for (let b = 0; b + 10 < size + 1; b++) {
        const seq = Array.from({ length: 11 }, (_, k) => (b + k < size ? get(a, b + k) : false));
        const s = seq.map((v) => (v ? '1' : '0')).join('');
        if (s === '10111010000' || s === '00001011101') score += 40; // N3
      }
    }
  };
  lines((y, x) => m[y][x]);
  lines((x, y) => m[y][x]);
  for (let y = 0; y < size - 1; y++)
    for (let x = 0; x < size - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3; // N2
  const dark = m.flat().filter(Boolean).length;
  score += Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10; // N4
  return score;
}

/** The module matrix (true = dark), row by row, without the quiet zone. */
export function qrMatrix(text: string): boolean[][] {
  const { version, codewords } = encode(text);
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunction = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => {
    modules[y][x] = dark;
    isFunction[y][x] = true;
  };

  // Timing patterns, finder patterns (with separators), alignment patterns.
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ]) {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, dist !== 2 && dist !== 4);
      }
  }
  const align = ALIGNMENT[version];
  align.forEach((ay, i) =>
    align.forEach((ax, j) => {
      const last = align.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );

  const drawFormat = (mask: number) => {
    const f = formatBits(mask);
    for (let i = 0; i <= 5; i++) set(8, i, bit(f, i));
    set(8, 7, bit(f, 6));
    set(8, 8, bit(f, 7));
    set(7, 8, bit(f, 8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(f, i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(f, i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(f, i));
    set(8, size - 8, true); // the dark module
  };
  drawFormat(0); // reserve the format areas
  if (version >= 7) {
    const v = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, bit(v, i));
      set(b, a, bit(v, i));
    }
  }

  // Data: zig-zag in 2-module columns from the bottom right, skipping the vertical timing column.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunction[y][x] && i < codewords.length * 8) {
          modules[y][x] = bit(codewords[i >>> 3], 7 - (i & 7));
          i++;
        }
      }
    }
  }

  // Try each mask, keep the one with the lowest penalty.
  let best: boolean[][] = modules;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row, y) => row.map((dark, x) => (isFunction[y][x] ? dark : dark !== MASKS[mask](x, y))));
    const f = formatBits(mask);
    const put = (x: number, y: number, dark: boolean) => (candidate[y][x] = dark);
    for (let k = 0; k <= 5; k++) put(8, k, bit(f, k));
    put(8, 7, bit(f, 6));
    put(8, 8, bit(f, 7));
    put(7, 8, bit(f, 8));
    for (let k = 9; k < 15; k++) put(14 - k, 8, bit(f, k));
    for (let k = 0; k < 8; k++) put(size - 1 - k, 8, bit(f, k));
    for (let k = 8; k < 15; k++) put(8, size - 15 + k, bit(f, k));
    const score = penalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/**
 * QR code as an SVG string (crisp at any size). One path, 4-module quiet zone.
 * Example: qrSvg('https://studiocafe.com/menu?table=04', { title: 'Table 04' })
 */
export function qrSvg(text: string, { margin = 4, dark = '#141414', light = '#FFFFFF', title }: { margin?: number; dark?: string; light?: string; title?: string } = {}): string {
  const m = qrMatrix(text);
  const size = m.length + margin * 2;
  let d = '';
  m.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x + margin} ${y + margin}h1v1h-1z`)));
  const label = title ? `<title>${title.replace(/[<&>]/g, '')}</title>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img"${title ? ` aria-label="${title.replace(/"/g, '')}"` : ''}>${label}<rect width="${size}" height="${size}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

/** The URL a table's QR code points to: {origin}/menu?table=04 (zero-padded). */
export function tableUrl(origin: string, table: number): string {
  return `${origin.replace(/\/+$/, '')}/menu?table=${String(table).padStart(2, '0')}`;
}
