-- Adds distinct product names to product_filter_options() so the master
-- supplier edit form can offer name suggestions without downloading all products.

CREATE OR REPLACE FUNCTION public.product_filter_options()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'jenis', COALESCE(
      (
        SELECT jsonb_agg(jenis ORDER BY jenis)
        FROM (
          SELECT DISTINCT jenis_produk AS jenis
          FROM public.products
          WHERE COALESCE(is_deleted, false) = false
            AND COALESCE(aktif, false) = true
            AND jenis_produk IS NOT NULL
            AND TRIM(jenis_produk) <> ''
        ) d
      ),
      '[]'::jsonb
    ),
    'nama', COALESCE(
      (
        SELECT jsonb_agg(nama ORDER BY nama)
        FROM (
          SELECT DISTINCT nama_produk AS nama
          FROM public.products
          WHERE COALESCE(is_deleted, false) = false
            AND COALESCE(aktif, false) = true
            AND nama_produk IS NOT NULL
            AND TRIM(nama_produk) <> ''
        ) d
      ),
      '[]'::jsonb
    )
  );
$$;

GRANT EXECUTE ON FUNCTION public.product_filter_options() TO anon, authenticated;
