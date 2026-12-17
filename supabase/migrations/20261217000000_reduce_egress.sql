-- Run this in the Supabase SQL editor if you are not applying migrations from the CLI.
-- Aggregates charts in Postgres so the app does not download every order row.
-- Also adds indexes used by week-scoped and filtered list queries.

CREATE INDEX IF NOT EXISTS orders_not_deleted_week_idx
  ON public.orders (week_id, channel, created_at DESC)
  WHERE COALESCE(is_deleted, false) = false;

CREATE INDEX IF NOT EXISTS orders_not_deleted_announcement_idx
  ON public.orders (announcement_id, channel)
  WHERE COALESCE(is_deleted, false) = false;

CREATE INDEX IF NOT EXISTS orders_registration_product_idx
  ON public.orders (registration_product_id)
  WHERE COALESCE(is_deleted, false) = false;

CREATE INDEX IF NOT EXISTS products_not_deleted_owner_idx
  ON public.products (owner_id, created_at DESC)
  WHERE COALESCE(is_deleted, false) = false;

CREATE INDEX IF NOT EXISTS products_not_deleted_aktif_idx
  ON public.products (aktif, jenis_produk)
  WHERE COALESCE(is_deleted, false) = false;

CREATE INDEX IF NOT EXISTS registrations_not_deleted_announcement_idx
  ON public.registrations (announcement_id, status)
  WHERE COALESCE(is_deleted, false) = false;

CREATE INDEX IF NOT EXISTS registration_products_registration_idx
  ON public.registration_products (registration_id)
  WHERE COALESCE(is_deleted, false) = false;

CREATE OR REPLACE FUNCTION public.order_chart_metrics(
  p_week_id uuid DEFAULT NULL,
  p_top_n integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH base AS (
    SELECT
      COALESCE(NULLIF(TRIM(o.pemesan), ''), 'Unknown') AS pemesan,
      COALESCE(o.jumlah, 0)::numeric AS qty,
      COALESCE(
        NULLIF(TRIM(u.nama_supplier), ''),
        NULLIF(TRIM(u.name), ''),
        'Unknown'
      ) AS supplier,
      COALESCE(
        NULLIF(TRIM(CONCAT_WS(' ', rp.nama_produk, rp.ukuran, rp.satuan)), ''),
        'Unknown'
      ) AS product_label,
      CASE
        WHEN COALESCE(rp.hjk, 0) <= 0 THEN 0
        WHEN rp.hjk < 1000 THEN rp.hjk * 1000
        ELSE rp.hjk
      END::numeric AS unit_selling,
      CASE
        WHEN COALESCE(rp.hpp, 0) <= 0 THEN 0
        WHEN rp.hpp < 1000 THEN rp.hpp * 1000
        ELSE rp.hpp
      END::numeric AS unit_cost
    FROM public.orders o
    LEFT JOIN public.registration_products rp ON rp.id = o.registration_product_id
    LEFT JOIN public.users u ON u.id = o.supplier_id
    WHERE COALESCE(o.is_deleted, false) = false
      AND (p_week_id IS NULL OR o.week_id = p_week_id)
  ),
  priced AS (
    SELECT
      pemesan,
      supplier,
      product_label,
      qty,
      unit_selling * qty AS revenue,
      (unit_selling - unit_cost) * qty AS profit
    FROM base
  ),
  items AS (
    SELECT product_label AS label, SUM(qty) AS qty, SUM(revenue) AS revenue, SUM(profit) AS profit
    FROM priced
    GROUP BY 1
  ),
  customers AS (
    SELECT pemesan AS label, SUM(qty) AS qty, SUM(revenue) AS spend
    FROM priced
    GROUP BY 1
  ),
  suppliers AS (
    SELECT supplier AS label, SUM(qty) AS qty, SUM(revenue) AS revenue, SUM(profit) AS profit
    FROM priced
    GROUP BY 1
  )
  SELECT jsonb_build_object(
    'topItemsByQty', (
      SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
      FROM (
        SELECT label, qty, revenue, profit
        FROM items
        ORDER BY qty DESC, label
        LIMIT GREATEST(COALESCE(p_top_n, 10), 1)
      ) t
    ),
    'topItemsByRevenue', (
      SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
      FROM (
        SELECT label, qty, revenue, profit
        FROM items
        ORDER BY revenue DESC, label
        LIMIT GREATEST(COALESCE(p_top_n, 10), 1)
      ) t
    ),
    'topItemsByProfit', (
      SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
      FROM (
        SELECT label, qty, revenue, profit
        FROM items
        ORDER BY profit DESC, label
        LIMIT GREATEST(COALESCE(p_top_n, 10), 1)
      ) t
    ),
    'topCustomersByQty', (
      SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
      FROM (
        SELECT label, qty, spend
        FROM customers
        ORDER BY qty DESC, label
        LIMIT GREATEST(COALESCE(p_top_n, 10), 1)
      ) t
    ),
    'topCustomersBySpend', (
      SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
      FROM (
        SELECT label, qty, spend
        FROM customers
        ORDER BY spend DESC, label
        LIMIT GREATEST(COALESCE(p_top_n, 10), 1)
      ) t
    ),
    'topSuppliersByQty', (
      SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
      FROM (
        SELECT label, qty, revenue, profit
        FROM suppliers
        ORDER BY qty DESC, label
        LIMIT GREATEST(COALESCE(p_top_n, 10), 1)
      ) t
    ),
    'topSuppliersByRevenue', (
      SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
      FROM (
        SELECT label, qty, revenue, profit
        FROM suppliers
        ORDER BY revenue DESC, label
        LIMIT GREATEST(COALESCE(p_top_n, 10), 1)
      ) t
    ),
    'topSuppliersByProfit', (
      SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb), '[]'::jsonb)
      FROM (
        SELECT label, qty, revenue, profit
        FROM suppliers
        ORDER BY profit DESC, label
        LIMIT GREATEST(COALESCE(p_top_n, 10), 1)
      ) t
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.offline_sold_qty(p_announcement_id uuid)
RETURNS TABLE(registration_product_id uuid, qty numeric)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT o.registration_product_id, SUM(COALESCE(o.jumlah, 0))::numeric AS qty
  FROM public.orders o
  WHERE COALESCE(o.is_deleted, false) = false
    AND o.channel = 'offline'
    AND o.announcement_id = p_announcement_id
    AND o.registration_product_id IS NOT NULL
  GROUP BY o.registration_product_id;
$$;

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
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.distinct_order_pemesan(
  p_channel text DEFAULT NULL,
  p_week_id uuid DEFAULT NULL
)
RETURNS TABLE(pemesan text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT DISTINCT TRIM(o.pemesan) AS pemesan
  FROM public.orders o
  WHERE COALESCE(o.is_deleted, false) = false
    AND o.pemesan IS NOT NULL
    AND TRIM(o.pemesan) <> ''
    AND (p_channel IS NULL OR o.channel = p_channel)
    AND (p_week_id IS NULL OR o.week_id = p_week_id)
  ORDER BY 1;
$$;

GRANT EXECUTE ON FUNCTION public.order_chart_metrics(uuid, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.offline_sold_qty(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.product_filter_options() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.distinct_order_pemesan(text, uuid) TO anon, authenticated;
