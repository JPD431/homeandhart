import LegalPageLayout from "@/app/components/LegalPageLayout";
import { getLegalPageContent } from "@/app/lib/legal-markdown";
import { resolveLang, staticPageMetadata } from "@/app/lib/seo";

export async function generateMetadata({ params }) {
  return staticPageMetadata(
    "cancelaciones",
    "/legal/cancelaciones",
    await resolveLang(params),
    { translated: false },
  );
}

export default async function CancelacionesPage({ params }) {
  const lang = await resolveLang(params);
  const content = getLegalPageContent("cancelaciones");
  return (
    <LegalPageLayout
      title={content.title || "Política de cancelaciones, reembolsos e incidencias"}
      updatedAt={content.updatedLabel}
      html={content.html}
      spanishOnlyNote={lang !== "es"}
    />
  );
}
