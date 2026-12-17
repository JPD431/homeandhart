import LegalPageLayout from "@/app/components/LegalPageLayout";
import { getLegalPageContent } from "@/app/lib/legal-markdown";
import { resolveLang, staticPageMetadata } from "@/app/lib/seo";

export async function generateMetadata({ params }) {
  return staticPageMetadata(
    "privacidad",
    "/legal/privacidad",
    await resolveLang(params),
    { translated: false },
  );
}

export default async function PrivacidadPage({ params }) {
  const lang = await resolveLang(params);
  const content = getLegalPageContent("privacidad");
  return (
    <LegalPageLayout
      title={content.title || "Política de privacidad"}
      updatedAt={content.updatedLabel}
      html={content.html}
      spanishOnlyNote={lang !== "es"}
    />
  );
}
