import { describe, expect, it } from "vitest";
import { readPlatTrainerOverrides } from "../pokeweb/platTrainerOverrides";
import fixture from "./platTrainerOverrides.fixture.json";

// Fixture: ARM9 (solo gli 8 punti di aggancio) e overlay sintetico prodotti da Plat Trainer Editor con
// Natura Decisa + IV 25/30/27/27/31/20 per allenatore 267 slot 3, Natura Seria per allenatore 5 slot 1.
function build() {
  const arm9 = new Uint8Array(0x80000);
  for (const [off, bytes] of Object.entries(fixture.sites)) arm9.set(bytes, Number(off));
  const overlay = new Uint8Array(fixture.overlayLength);
  overlay.set(fixture.overlayBytes, fixture.overlayOffset);
  return { arm9, overlay };
}

describe("Natura e IV di Plat Trainer Editor", () => {
  it("rilegge Natura e IV dalla ROM patchata", () => {
    const { arm9, overlay } = build();
    const o = readPlatTrainerOverrides(arm9, overlay)!;
    expect(o.natures.get(267 * 8 + 3)).toBe(3);
    expect(o.natures.get(5 * 8 + 1)).toBe(12);
    expect(o.ivs.get(267 * 8 + 3)).toEqual([25, 30, 27, 27, 31, 20]);
    expect(o.ivs.size).toBe(1);
  });

  it("ignora una ROM senza i salti dell'editor", () => {
    const { overlay } = build();
    expect(readPlatTrainerOverrides(new Uint8Array(0x80000), overlay)).toBeUndefined();
  });

  it("ignora un overlay diverso da quello dell'editor", () => {
    const { arm9 } = build();
    expect(readPlatTrainerOverrides(arm9, new Uint8Array(fixture.overlayLength))).toBeUndefined();
  });
});

import { getPlatIvOverride, getPlatNatureOverride } from "../pokeweb/platTrainerOverrides";

describe("copie del progetto", () => {
  it("i valori restano disponibili su una copia {...project} (come con «US ROM for calc names»)", () => {
    const { arm9, overlay } = build();
    const o = readPlatTrainerOverrides(arm9, overlay)!;
    const project = { platTrainerOverrides: { natures: [...o.natures], ivs: [...o.ivs] } } as never;
    const copy = JSON.parse(JSON.stringify({ ...(project as object) })) as never; // copia e salvataggio JSON
    expect(getPlatNatureOverride(copy, 267, 3)).toBe(3);
    expect(getPlatIvOverride(copy, 267 + 928, 3)).toEqual([25, 30, 27, 27, 31, 20]);
  });
});
