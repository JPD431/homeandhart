# Documentos legales (versiones archivadas)

Esta carpeta guarda el **texto fuente** de cada versión publicada de los documentos legales. El script `scripts/register-legal-version.mjs` calcula el SHA-256, inserta la fila en `public.legal_document_versions` y cierra la versión anterior del mismo documento e idioma (`vigente_hasta = now()`).

Las páginas públicas en `/legal/*` leen estos mismos ficheros Markdown (única fuente).

## Estructura

```
content/legal/<version>/<documento>.<idioma>.md
```

- **version**: p. ej. `2026-12` (debe coincidir con `LEGAL_DOCS_VERSION` al publicar).
- **documento**: `terminos` | `privacidad` | `cancelaciones` | `cookies` | `aviso_legal`
- **idioma**: `es` | `en`

Notas:

- La página pública es `/legal/aviso`; el fichero y el `document_type` en BD son `aviso_legal` (`aviso_legal.es.md`).
- No registres carpetas de ejemplo ni borradores marcados como no publicables.

Ejemplo: `content/legal/2026-12/terminos.es.md`

## Registrar la versión 2026-12 (producción)

Requiere `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (p. ej. en `.env.local` de producción). **No ejecutar en local de desarrollo salvo que apunte a producción a propósito.**

```bash
node scripts/register-legal-version.mjs 2026-12 terminos es
node scripts/register-legal-version.mjs 2026-12 privacidad es
node scripts/register-legal-version.mjs 2026-12 cancelaciones es
node scripts/register-legal-version.mjs 2026-12 cookies es
node scripts/register-legal-version.mjs 2026-12 aviso_legal es
```

## Importante

- **No inventes ni “mejores” los textos finales.** Son el texto oficial entregado por el equipo legal.
- La tabla `legal_document_versions` solo es accesible con service role (RLS sin políticas para anon/authenticated).
