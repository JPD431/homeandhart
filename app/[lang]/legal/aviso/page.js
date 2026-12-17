import LegalPageLayout from "@/app/components/LegalPageLayout";
import { getLegalPageContent } from "@/app/lib/legal-markdown";
import { resolveLang, staticPageMetadata } from "@/app/lib/seo";

export async function generateMetadata({ params }) {
  return staticPageMetadata("aviso", "/legal/aviso", await resolveLang(params), {
    translated: false,
  });
}

export default async function AvisoPage({ params }) {
  const lang = await resolveLang(params);
  const content = getLegalPageContent("aviso");
  return (
    <LegalPageLayout
      title={content.title || "Aviso legal"}
      updatedAt={content.updatedLabel}
      html={content.html}
      spanishOnlyNote={lang !== "es"}
    />
  );
}
