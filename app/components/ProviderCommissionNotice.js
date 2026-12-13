"use client";

import {
  COMMISSION_BY_VERTICAL,
  getProviderCommissionRate,
  getProviderPayoutFactor,
  normalizeCommissionVertical,
} from "@/app/lib/comisiones-vertical";
import { providerSinComisionPromoApplies } from "@/app/lib/sin-comision-visibility";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";

const EXAMPLE_BASE_EUR = 100;

const VERTICAL_ORDER = ["alojamiento", "mascotas", "ninos"];

/**
 * Resumen informativo de comisión de proveedor (sin casilla).
 * Lee tasas de comisiones-vertical.js.
 * @param {{ verticales?: string[] }} props
 */
export default function ProviderCommissionNotice({ verticales = [] }) {
  const { lang } = useLang();
  const t = useTranslation(lang);
  const tc = t?.providerCommissionNotice || {};

  const selected = [
    ...new Set(
      (Array.isArray(verticales) ? verticales : [])
        .map((v) => normalizeCommissionVertical(v))
        .filter(Boolean),
    ),
  ].sort(
    (a, b) => VERTICAL_ORDER.indexOf(a) - VERTICAL_ORDER.indexOf(b),
  );

  const rows =
    selected.length > 0
      ? selected
      : Object.keys(COMMISSION_BY_VERTICAL);

  function verticalLabel(key) {
    if (key === "alojamiento") return tc.verticalAlojamiento || "Alojamiento";
    if (key === "mascotas") return tc.verticalMascotas || "Mascotas";
    return tc.verticalNinos || "Niñeras";
  }

  function pctLabel(rate) {
    const pct = Math.round(Number(rate) * 1000) / 10;
    return Number.isInteger(pct) ? `${pct} %` : `${pct} %`;
  }

  function examplePayout(vertical) {
    const net =
      Math.round(EXAMPLE_BASE_EUR * getProviderPayoutFactor(vertical) * 100) /
      100;
    return net;
  }

  return (
    <div
      className="rounded-xl border px-4 py-3"
      style={{ borderColor: "#e8e4de", backgroundColor: "#fafaf9" }}
      role="note"
    >
      <p className="m-0 text-[14px] font-semibold text-[#1a1a1a]">
        {tc.titulo || "Comisión de Home & Heart"}
      </p>
      <p className="mt-1 text-[13px] font-normal not-italic leading-relaxed text-[#4a4a4a]">
        {tc.intro ||
          "Antes de publicar, esto es lo que retenemos sobre el precio base de tu servicio:"}
      </p>
      <ul className="mt-3 list-none space-y-2 p-0">
        {rows.map((vertical) => {
          const rate = getProviderCommissionRate(vertical);
          const payout = examplePayout(vertical);
          return (
            <li
              key={vertical}
              className="text-[13px] font-normal not-italic leading-relaxed text-[#4a4a4a]"
            >
              <span className="font-medium text-[#1a1a1a]">
                {verticalLabel(vertical)}
              </span>
              {": "}
              {pctLabel(rate)}
              {". "}
              {(
                tc.ejemplo ||
                "Si tu servicio cuesta {base} €, recibirás {neto} €."
              )
                .replace("{base}", String(EXAMPLE_BASE_EUR))
                .replace("{neto}", String(payout))}
            </li>
          );
        })}
      </ul>
      {providerSinComisionPromoApplies(rows) && (
        <p className="mt-3 text-[13px] font-normal not-italic leading-relaxed text-[#4a4a4a]">
          {tc.sinComision ||
            "En alojamiento y mascotas, tus primeras reservas sin comisión no pagan comisión de proveedor mientras te queden cupos."}
        </p>
      )}
    </div>
  );
}
