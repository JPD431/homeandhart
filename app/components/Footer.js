"use client";

import Link from "@/app/components/LocaleLink";
import { openCookiePreferences } from "@/app/lib/cookie-notice";
import { useLang } from "@/app/lib/LangContext";
import { useTranslation } from "@/app/lib/i18n";
import { BRAND, SERIF } from "./brand";

function FooterColumn({ title, links }) {
  return (
    <div>
      <p className="text-xs font-bold text-[#111]">{title}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {links.map((link) => (
          <li key={link.label}>
            <Link
              href={link.href}
              className="text-xs text-[#6b6b6b] transition-colors hover:text-[#1d4f91]"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Footer() {
  const { lang } = useLang();
  const t = useTranslation(lang);

  const serviciosLinks = [
    { label: t.footer.alojamiento, href: "/buscar?vertical=alojamiento" },
    { label: t.footer.ninos, href: "/buscar?vertical=ninos" },
    { label: t.footer.mascotas, href: "/buscar?vertical=mascotas" },
  ];

  const ciudadesLinks = [
    { label: t.footer.ninerasMadrid, href: "/madrid/nineras" },
    { label: t.footer.alojamientoMadrid, href: "/madrid/alojamiento" },
    { label: t.footer.mascotasMadrid, href: "/madrid/mascotas" },
  ];

  const empresaLinks = [
    { label: t.footer.nosotros, href: "/nuestra-historia" },
    { label: t.footer.comoFunciona, href: "/#como-funciona" },
    { label: t.footer.garantia, href: "/garantia" },
    { label: t.footer.contacto, href: "/ayuda" },
  ];

  const legalLinks = [
    { label: t.footer.terminos, href: "/legal/terminos" },
    { label: t.footer.privacidad, href: "/legal/privacidad" },
    { label: t.footer.cancelaciones, href: "/legal/cancelaciones" },
    { label: t.footer.cookies, href: "/legal/cookies" },
    { label: t.footer.aviso, href: "/legal/aviso" },
  ];

  return (
    <footer
      aria-label="Home&Heart"
      className="bg-white"
      style={{
        borderTop: `0.5px solid ${BRAND.border}`,
        padding: "44px 40px 28px",
      }}
    >
      <div
        className="mx-auto grid gap-8 sm:grid-cols-2 lg:grid-cols-5"
        style={{ maxWidth: "960px", gap: "32px" }}
      >
        <div>
          <p className="text-[18px] text-[#111]" style={{ fontFamily: SERIF }}>
            Home<span className="italic text-[#1d4f91]">&</span>Heart
          </p>
          <p
            className="mt-2 text-[11px] italic text-[#6b6b6b]"
            style={{ fontFamily: SERIF }}
          >
            {t.footer.slogan}
          </p>
          <p className="mt-3 text-xs leading-relaxed text-[#6b6b6b]">
            {t.ecosystem.subtitulo}
          </p>
        </div>

        <FooterColumn title={t.footer.servicios} links={serviciosLinks} />
        <FooterColumn title={t.footer.ciudades} links={ciudadesLinks} />
        <FooterColumn title={t.footer.empresa} links={empresaLinks} />
        <div>
          <p className="text-xs font-bold text-[#111]">{t.footer.legal}</p>
          <ul className="mt-3 flex flex-col gap-2">
            {legalLinks.map((link) => (
              <li key={link.label}>
                <Link
                  href={link.href}
                  className="text-xs text-[#6b6b6b] transition-colors hover:text-[#1d4f91]"
                >
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={openCookiePreferences}
                className="border-0 bg-transparent p-0 text-left text-xs text-[#6b6b6b] transition-colors hover:text-[#1d4f91]"
                style={{ cursor: "pointer" }}
              >
                {t.footer.configurarCookies || t.cookieBanner.configurarCookies}
              </button>
            </li>
          </ul>
        </div>
      </div>

      <div
        className="mx-auto mt-8 flex flex-wrap items-center justify-between gap-2"
        style={{
          maxWidth: "960px",
          borderTop: `0.5px solid ${BRAND.border}`,
          paddingTop: "18px",
        }}
      >
        <p className="text-[11px] text-[#6b6b6b]">
          © {new Date().getFullYear()} Home&Heart · {t.footer.derechos}
        </p>
        <p className="text-[11px] text-[#6b6b6b]">
          {t.footer.jurisdiccion}
        </p>
      </div>
    </footer>
  );
}
