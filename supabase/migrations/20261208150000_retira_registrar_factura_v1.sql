-- La app ya usa registrar_factura con los datos confirmados (4 argumentos).
-- Se retira la versión anterior, que permitía guardar una factura sin datos.
drop function if exists public.registrar_factura(uuid, text, jsonb);
