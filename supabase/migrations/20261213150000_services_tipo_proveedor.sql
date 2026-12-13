-- tipo_proveedor por servicio (un proveedor puede mezclar Particular y Profesional).
-- No recrea vistas: services se lee directo; profiles_public ya expone tipo_proveedor del perfil.

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS tipo_proveedor text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'services_tipo_proveedor_check'
  ) THEN
    ALTER TABLE public.services
      ADD CONSTRAINT services_tipo_proveedor_check
      CHECK (
        tipo_proveedor IS NULL
        OR tipo_proveedor IN ('particular', 'profesional')
      );
  END IF;
END $$;

COMMENT ON COLUMN public.services.tipo_proveedor IS
  'particular | profesional para este anuncio. Nullable: si falta, el front usa el tipo del perfil.';

-- Backfill desde el perfil del proveedor.
UPDATE public.services AS s
SET tipo_proveedor = p.tipo_proveedor
FROM public.profiles AS p
WHERE s.proveedor_id = p.id
  AND s.tipo_proveedor IS NULL
  AND p.tipo_proveedor IN ('particular', 'profesional');
