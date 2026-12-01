import LegalPageLayout from "@/app/components/LegalPageLayout";
import { resolveLang, staticPageMetadata } from "@/app/lib/seo";

const PLACEHOLDER =
  "El texto de esta política está en revisión por el equipo legal. El contenido definitivo se publicará aquí en cuanto esté disponible.";

const sections = [
  {
    title: "Texto en revisión",
    body: PLACEHOLDER,
  },
];

export async function generateMetadata({ params }) {
  return staticPageMetadata(
    "cancelaciones",
    "/legal/cancelaciones",
    await resolveLang(params),
  );
}

export default function CancelacionesPage() {
  return (
    <LegalPageLayout
      title="Política de cancelaciones, reembolsos e incidencias"
      sections={sections}
    />
  );
}
