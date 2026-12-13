-- profiles tiene permisos por columna; "Guardar cambios" de editar-perfil escribe
-- nombre_comercial desde el navegador y daba "permission denied for table profiles".
-- tipo_proveedor y nif_cif siguen sin permiso de escritura desde el navegador, a propósito
-- (solo los escribe el servidor con la service role).

GRANT INSERT (nombre_comercial), UPDATE (nombre_comercial)
ON public.profiles TO authenticated;
