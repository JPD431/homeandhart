import { describe, expect, it } from "vitest";
import {
  formatFechaDisplay,
  formatFechaDisplayLang,
  formatFechasRangoLang,
  formatFechasYHorasDisplay,
} from "@/app/lib/format-fecha-display";

const tEs = {
  reservar: {
    mesesCortos: [
      "ene",
      "feb",
      "mar",
      "abr",
      "may",
      "jun",
      "jul",
      "ago",
      "sep",
      "oct",
      "nov",
      "dic",
    ],
  },
};

const tEn = {
  reservar: {
    mesesCortos: [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ],
  },
};

describe("formatFechaDisplay", () => {
  it("formatea según idioma", () => {
    expect(formatFechaDisplay("2026-12-14", tEs)).toBe("14 dic 2026");
    expect(formatFechaDisplay("2026-12-14", tEn)).toBe("14 Dec 2026");
  });
});

describe("formatFechasYHorasDisplay", () => {
  it("rango sin hora, sin punto medio suelto", () => {
    expect(
      formatFechasYHorasDisplay("2026-12-14", "2026-12-17", {}, tEs),
    ).toBe("14 dic 2026 → 17 dic 2026");
    expect(
      formatFechasYHorasDisplay("2026-12-14", "2026-12-17", {}, tEs),
    ).not.toMatch(/·/);
  });

  it("misma fecha con hora de inicio", () => {
    expect(
      formatFechasYHorasDisplay(
        "2026-12-14",
        "2026-12-14",
        { horaInicio: "10:00" },
        tEs,
      ),
    ).toBe("14 dic 2026, 10:00");
  });

  it("rango con hora solo al inicio", () => {
    expect(
      formatFechasYHorasDisplay(
        "2026-12-14",
        "2026-12-17",
        { horaInicio: "10:00" },
        tEs,
      ),
    ).toBe("14 dic 2026, 10:00 → 17 dic 2026");
  });

  it("rango con horas en ambos extremos", () => {
    expect(
      formatFechasYHorasDisplay(
        "2026-12-14",
        "2026-12-17",
        { horaInicio: "10:00", horaFin: "12:00" },
        tEs,
      ),
    ).toBe("14 dic 2026, 10:00 → 17 dic 2026, 12:00");
  });

  it("vacío si no hay inicio", () => {
    expect(formatFechasYHorasDisplay("", "2026-12-17", {}, tEs)).toBe("");
  });
});

describe("formatFechaDisplayLang / formatFechasRangoLang (correo/servidor)", () => {
  it("usa español por defecto e inglés si lang=en", () => {
    expect(formatFechaDisplayLang("2026-12-14")).toBe("14 dic 2026");
    expect(formatFechaDisplayLang("2026-12-14", "es")).toBe("14 dic 2026");
    expect(formatFechaDisplayLang("2026-12-14", "en")).toBe("14 Dec 2026");
  });

  it("rango con dos fechas distintas", () => {
    expect(formatFechasRangoLang("2026-12-14", "2026-12-17")).toBe(
      "14 dic 2026 – 17 dic 2026",
    );
    expect(formatFechasRangoLang("2026-12-14", "2026-12-17", "en", " — ")).toBe(
      "14 Dec 2026 — 17 Dec 2026",
    );
  });

  it("fecha_fin vacía o igual a fecha_inicio muestra solo el inicio", () => {
    expect(formatFechasRangoLang("2026-12-14", null)).toBe("14 dic 2026");
    expect(formatFechasRangoLang("2026-12-14", "")).toBe("14 dic 2026");
    expect(formatFechasRangoLang("2026-12-14", "2026-12-14")).toBe(
      "14 dic 2026",
    );
  });

  it("sin fecha_inicio devuelve guion", () => {
    expect(formatFechasRangoLang(null, "2026-12-17")).toBe("—");
    expect(formatFechasRangoLang("", "2026-12-17")).toBe("—");
  });
});
