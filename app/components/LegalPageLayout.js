import Navbar from "@/app/components/Navbar";
import { BRAND, SERIF } from "@/app/components/brand";
import { legalUpdatedLabel } from "@/app/lib/legal-versions";

/**
 * Layout sobrio para páginas legales.
 * - `html`: cuerpo Markdown ya renderizado (fuente oficial).
 * - `sections`: legado (array { title, body }); no usar con textos finales.
 */
export default function LegalPageLayout({
  title,
  updatedAt = legalUpdatedLabel(),
  html = null,
  sections = null,
  spanishOnlyNote = false,
}) {
  return (
    <main id="contenido" className="min-h-screen bg-white text-[#1a1a1a]">
      <Navbar />
      <article
        className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8"
        style={{ maxWidth: "720px" }}
      >
        {spanishOnlyNote ? (
          <p
            className="mb-6 rounded-md border px-3 py-2 text-sm text-[#555]"
            style={{ borderColor: BRAND.border, backgroundColor: "#faf9f7" }}
            lang="en"
          >
            This document is available in Spanish only.
          </p>
        ) : null}

        <header className="border-b pb-8" style={{ borderColor: BRAND.border }}>
          <h1
            className="text-3xl font-semibold tracking-tight sm:text-4xl"
            style={{ fontFamily: SERIF, color: BRAND.primary }}
          >
            {title}
          </h1>
          {updatedAt ? (
            <p className="mt-3 text-sm text-[#6b6b6b]">{updatedAt}</p>
          ) : null}
        </header>

        {html ? (
          <div
            className="legal-md mt-10 text-base leading-relaxed text-[#5c5c5c]"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <div className="mt-10 flex flex-col gap-10">
            {(sections || []).map((section) => (
              <section key={section.title}>
                <h2
                  className="text-xl font-semibold text-[#1a1a1a] sm:text-[1.35rem]"
                  style={{ fontFamily: SERIF }}
                >
                  {section.title}
                </h2>
                {typeof section.body === "string" ? (
                  <p className="mt-3 text-base leading-relaxed text-[#5c5c5c]">
                    {section.body}
                  </p>
                ) : (
                  <div className="mt-3 text-base leading-relaxed text-[#5c5c5c]">
                    {section.body}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </article>

      <style>{`
        .legal-md > *:first-child { margin-top: 0; }
        .legal-md h2 {
          margin: 2.25rem 0 0.75rem;
          font-family: ${SERIF};
          font-size: 1.25rem;
          font-weight: 600;
          color: #1a1a1a;
          line-height: 1.35;
        }
        .legal-md h3 {
          margin: 1.5rem 0 0.5rem;
          font-family: ${SERIF};
          font-size: 1.05rem;
          font-weight: 600;
          color: #1a1a1a;
          line-height: 1.4;
        }
        .legal-md p {
          margin: 0.75rem 0;
        }
        .legal-md ul, .legal-md ol {
          margin: 0.75rem 0;
          padding-left: 1.25rem;
        }
        .legal-md li {
          margin: 0.35rem 0;
        }
        .legal-md a {
          color: ${BRAND.primary};
          text-decoration: underline;
          text-underline-offset: 2px;
        }
        .legal-md strong {
          color: #2a2a2a;
          font-weight: 600;
        }
        .legal-md .table-wrap {
          max-width: 100%;
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          margin: 1rem 0;
        }
        .legal-md table {
          width: 100%;
          min-width: 28rem;
          border-collapse: collapse;
          font-size: 0.9375rem;
        }
        .legal-md th, .legal-md td {
          border: 1px solid ${BRAND.border};
          padding: 0.55rem 0.75rem;
          text-align: left;
          vertical-align: top;
        }
        .legal-md th {
          background: #faf9f7;
          color: #1a1a1a;
          font-weight: 600;
        }
        .legal-md hr {
          margin: 1.75rem 0;
          border: 0;
          border-top: 1px solid ${BRAND.border};
        }
      `}</style>
    </main>
  );
}
