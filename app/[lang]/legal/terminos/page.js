import LegalPageLayout from "@/app/components/LegalPageLayout";
import { getLegalPageContent } from "@/app/lib/legal-markdown";
import { resolveLang, staticPageMetadata } from "@/app/lib/seo";

export async function generateMetadata({ params }) {
  return staticPageMetadata("terminos", "/legal/terminos", await resolveLang(params), {
    translated: false,
  });
}

export default async function TerminosPage({ params }) {
  const lang = await resolveLang(params);
  const content = getLegalPageContent("terminos");
  return (
    <LegalPageLayout
      title={content.title || "Condiciones generales de uso"}
      updatedAt={content.updatedLabel}
      html={content.html}
      spanishOnlyNote={lang !== "es"}
    />
  );
}
