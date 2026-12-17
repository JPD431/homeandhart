import LegalPageLayout from "@/app/components/LegalPageLayout";
import { getLegalPageContent } from "@/app/lib/legal-markdown";
import { resolveLang, staticPageMetadata } from "@/app/lib/seo";

export async function generateMetadata({ params }) {
  return staticPageMetadata("cookies", "/legal/cookies", await resolveLang(params), {
    translated: false,
  });
}

export default async function CookiesPage({ params }) {
  const lang = await resolveLang(params);
  const content = getLegalPageContent("cookies");
  return (
    <LegalPageLayout
      title={content.title || "Política de cookies"}
      updatedAt={content.updatedLabel}
      html={content.html}
      spanishOnlyNote={lang !== "es"}
    />
  );
}
