/**
 * Natura e IV impostati con Plat Trainer Editor (kkvzn/Plat-Trainer-Editor) per i Pokémon degli allenatori di Platino (US).
 *
 * L'editor non può scrivere questi valori nei file degli allenatori (non hanno spazio per Natura e IV per statistica):
 * li mette in una tabella nell'overlay sintetico di DSPRE (weather_sys.narc, membro 9, caricato a 0x023C8000) e aggancia
 * 8 punti di TrainerData_BuildParty nell'ARM9. Questo modulo riconosce quel codice e rilegge le tabelle, così i set del
 * calcolatore mostrano i valori che il gioco userà davvero.
 */
import type { ProjectState } from "./projectStore";
import { NARC } from "../nds/narc";
import type { NintendoDSRom } from "../nds/rom";

const SYN_LOAD = 0x023c8000;
const SYN_MEMBER = 9;
/** Nelle ROM con più allenatori dell'originale (928) i record aggiuntivi N0+id sono copie dell'allenatore id. */
const ORIGINAL_TRAINER_COUNT = 928;

type Site = { off: number; addr: number; orig: number[] };
const NAT_SITES: Site[] = [
  { off: 0x79492, addr: 0x02079492, orig: [0x0e, 0x18, 0x39, 0x88] },
  { off: 0x7955e, addr: 0x0207955e, orig: [0x0e, 0x18, 0x10, 0x98] },
  { off: 0x79648, addr: 0x02079648, orig: [0x0e, 0x18, 0x39, 0x88] },
  { off: 0x79726, addr: 0x02079726, orig: [0x0e, 0x18, 0x13, 0x98] },
];
const IV_SITES: Site[] = [
  { off: 0x794d0, addr: 0x020794d0, orig: [0xfb, 0xf7, 0x2e, 0xfb] },
  { off: 0x795ba, addr: 0x020795ba, orig: [0xfb, 0xf7, 0xb9, 0xfa] },
  { off: 0x79690, addr: 0x02079690, orig: [0xfb, 0xf7, 0x4e, 0xfa] },
  { off: 0x7978c, addr: 0x0207978c, orig: [0xfb, 0xf7, 0xd0, 0xf9] },
];
const hex = (s: string): Uint8Array => Uint8Array.from(s.match(/../g)!, (h) => parseInt(h, 16));
const NAT_CODE = hex("0e181799f44600f018f8398860470e180799f44600f011f8109860470e180899f44600f00af8398860470e180999f44600f003f81398604700bf23486843000c800000198069c00040182049204b0a889a4237d0824201d00431f8e74988320e10235a43101c3202120e0b235a4380183204120e06235a4380183206120e8018144b021c5a43120c19235a43801a192800d31938091a00d51931152041430e4b0a1c5a43120c19235a43891a192900d3193909027018b04203d219221202521ab01a061c704700bfed04000000883c02ffff00003d0a00003d0a0000");
const IV_CODE = hex("f8b51d9b00f011f8f8bdf8b50d9b00f00cf8f8bdf8b50e9b00f007f8f8bdf8b50f9b00f002f8f8bd00bf774606460093124b984712486843000c800000198069c000009940180f4a0f4b1188994214d0814201d00832f8e7556846241f2028400090301c211c6a46084b98476d0901344c2cf3d3301c064b98473847314b0702ed04000000843c02ffff0000314b07028d410702");
const NAT_PTR = 204, NAT_STUB = 14;
const IV_PTR = 132, IV_STUB = 10;

export type PlatTrainerOverrides = {
  /** chiave = id allenatore * 8 + slot → indice della Natura (0..24, stesso ordine del PID % 25) */
  natures: Map<number, number>;
  /** chiave = id allenatore * 8 + slot → [PS, Att, Dif, Vel, AttSp, DifSp], 0..31 */
  ivs: Map<number, number[]>;
};

const u16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number): number => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function blDest(b: Uint8Array, o: number, src: number): number | null {
  const hi = u16(b, o), lo = u16(b, o + 2);
  if ((hi & 0xf800) !== 0xf000 || (lo & 0xf800) !== 0xf800) return null;
  let off = ((hi & 0x7ff) << 11) | (lo & 0x7ff);
  if (off & 0x200000) off -= 0x400000;
  return src + 4 + off * 2;
}

function sameBytes(a: Uint8Array, o: number, expected: ArrayLike<number>, skipFrom = -1, skipTo = -1): boolean {
  for (let i = 0; i < expected.length; i++) {
    if (i >= skipFrom && i < skipTo) continue;
    if (a[o + i] !== expected[i]) return false;
  }
  return true;
}

/** Legge una tabella (voci da `entry` byte, chiave u16, fino a 0xFFFF) se i salti puntano al codice dell'editor. */
function readTable(arm9: Uint8Array, overlay: Uint8Array, sites: Site[], code: Uint8Array, ptr: number, stub: number, entry: number): Array<[number, number]> | undefined {
  const dests = sites.map((s) => {
    const at = s.off;
    if (at + 4 > arm9.length) return null;
    if (sameBytes(arm9, at, s.orig)) return null;
    return blDest(arm9, at, s.addr);
  });
  if (dests.every((d) => d === null)) return undefined;
  const d0 = dests[0];
  if (d0 === null || d0 < SYN_LOAD || (d0 & 3) !== 0 || dests.some((d, i) => d !== d0 + stub * i)) return undefined;
  const off = d0 - SYN_LOAD, n = code.length;
  if (off + n + entry > overlay.length) return undefined;
  if (!sameBytes(overlay, off, code, ptr, ptr + 4)) return undefined;
  if (u32(overlay, off + ptr) !== d0 + n) return undefined;
  const out: Array<[number, number]> = [];
  let p = off + n;
  while (p + entry <= overlay.length) {
    const key = u16(overlay, p);
    if (key === 0xffff) return out;
    out.push([key, entry === 4 ? u16(overlay, p + 2) : u32(overlay, p + 4)]);
    p += entry;
  }
  return undefined;
}

/** Funzione pura (testabile): ARM9 e membro 9 di weather_sys.narc → valori impostati con l'editor. */
export function readPlatTrainerOverrides(arm9: Uint8Array, overlay: Uint8Array): PlatTrainerOverrides | undefined {
  const nat = readTable(arm9, overlay, NAT_SITES, NAT_CODE, NAT_PTR, NAT_STUB, 4);
  const iv = readTable(arm9, overlay, IV_SITES, IV_CODE, IV_PTR, IV_STUB, 8);
  if (!nat?.length && !iv?.length) return undefined;
  const natures = new Map<number, number>();
  for (const [key, value] of nat ?? []) if (value < 25) natures.set(key, value);
  const ivs = new Map<number, number[]>();
  for (const [key, packed] of iv ?? []) ivs.set(key, [0, 1, 2, 3, 4, 5].map((i) => (packed >>> (5 * i)) & 31));
  return { natures, ivs };
}

/** Forma salvabile nel progetto (JSON): sopravvive a copie del progetto e a salvataggi/ricaricamenti. */
export type SerializedPlatTrainerOverrides = { natures: Array<[number, number]>; ivs: Array<[number, number[]]> };

const toMaps = (data: SerializedPlatTrainerOverrides | undefined): PlatTrainerOverrides | undefined =>
  data && { natures: new Map(data.natures), ivs: new Map(data.ivs) };
const cache = new WeakMap<object, PlatTrainerOverrides | undefined>();
const sourceOf = (project: ProjectState): PlatTrainerOverrides | undefined => {
  const data = project.platTrainerOverrides;
  if (!data) return undefined;
  if (!cache.has(data)) cache.set(data, toMaps(data));
  return cache.get(data);
};

/** Da chiamare quando si carica la ROM (come gli altri hydrate*): estrae le tabelle e le tiene in memoria. */
export function hydratePlatTrainerOverrides(project: ProjectState, rom: NintendoDSRom): void {
  delete project.platTrainerOverrides;
  if (project.session.baseRom !== "Pt") return;
  try {
    const id = rom.filenames.idOf("data/weather_sys.narc") ?? rom.filenames.idOf("weather_sys.narc");
    if (id === undefined || !rom.files[id]) return;
    const narc = new NARC(rom.files[id]);
    const overlay = narc.files[SYN_MEMBER];
    if (!overlay) return;
    const found = readPlatTrainerOverrides(project.arm9, overlay);
    if (found) project.platTrainerOverrides = { natures: [...found.natures], ivs: [...found.ivs] };
  } catch {
    /* ROM senza overlay sintetico o con un NARC diverso: nessun valore dell'editor. */
  }
}

function normalizedTrainerId(trainerId: number): number {
  return trainerId >= ORIGINAL_TRAINER_COUNT ? trainerId - ORIGINAL_TRAINER_COUNT : trainerId;
}

export function getPlatNatureOverride(project: ProjectState, trainerId: number, slot: number): number | undefined {
  const o = sourceOf(project);
  if (!o) return undefined;
  return o.natures.get(trainerId * 8 + slot) ?? o.natures.get(normalizedTrainerId(trainerId) * 8 + slot);
}

export function getPlatIvOverride(project: ProjectState, trainerId: number, slot: number): number[] | undefined {
  const o = sourceOf(project);
  if (!o) return undefined;
  return o.ivs.get(trainerId * 8 + slot) ?? o.ivs.get(normalizedTrainerId(trainerId) * 8 + slot);
}
