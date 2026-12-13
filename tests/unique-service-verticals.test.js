import { describe, expect, it } from "vitest";
import { uniqueServiceVerticalIds } from "@/app/lib/provider-verticals";

describe("uniqueServiceVerticalIds", () => {
  it("deduplica verticales cuando hay varios anuncios de la misma", () => {
    expect(
      uniqueServiceVerticalIds([
        { id: "1", vertical: "alojamiento" },
        { id: "2", vertical: "alojamiento" },
        { id: "3", vertical: "mascotas" },
      ]),
    ).toEqual(["alojamiento", "mascotas"]);
  });

  it("mantiene el orden canónico alojamiento → ninos → mascotas", () => {
    expect(
      uniqueServiceVerticalIds([
        { vertical: "mascotas" },
        { vertical: "ninos" },
        { vertical: "alojamiento" },
        { vertical: "ninos" },
      ]),
    ).toEqual(["alojamiento", "ninos", "mascotas"]);
  });

  it("ignora vacíos e ids desconocidos", () => {
    expect(
      uniqueServiceVerticalIds([
        { vertical: null },
        { vertical: "otro" },
        {},
        { vertical: "ninos" },
      ]),
    ).toEqual(["ninos"]);
    expect(uniqueServiceVerticalIds([])).toEqual([]);
    expect(uniqueServiceVerticalIds(null)).toEqual([]);
  });
});
