# Documentos legales (versiones archivadas)

Esta carpeta guarda el **texto fuente** de cada versión publicada de los documentos legales. El script `scripts/register-legal-version.mjs` calcula el SHA-256, inserta la fila en `public.legal_document_versions` y cierra la versión anterior del mismo documento e idioma (`vigente_hasta = now()`).

## Estructura

```
content/legal/<version>/<documento>.<idioma>.md
```

- **version**: p. ej. `2026-08` (debe coincidir con `LEGAL_DOCS_VERSION` al publicar).
- **documento**: `terminos` | `privacidad` | `cancelaciones` | `cookies` | `aviso_legal`
- **idioma**: `es` | `en`

Ejemplo: `content/legal/2026-08/terminos.es.md`

## Uso

```bash
node scripts/register-legal-version.mjs 2026-08 terminos es
node scripts/register-legal-version.mjs 2026-08 terminos en
```

Requiere `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (p. ej. en `.env.local`).

## Importante

- **No inventes textos finales aquí.** Los textos definitivos los carga el equipo legal en otro PR.
- Las carpetas o ficheros marcados como `_ejemplo-no-publicable` **no** deben registrarse en producción.
- La tabla `legal_document_versions` solo es accesible con service role (RLS sin políticas para anon/authenticated).
