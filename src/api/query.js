import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

export const PAGE_SIZE = 1000

export const ORDER_COLUMNS = `
  id, week_id, announcement_id, registration_id, registration_product_id,
  supplier_id, channel, pemesan, jumlah, harga_satuan, catatan, bayar,
  status, method, created_by, last_edited_by, created_at, updated_at, is_deleted,
  registration_products (
    id, nama_produk, ukuran, satuan, hjk, hpp
  )
`

export const PRODUCT_COLUMNS = 'id, owner_id, nama_produk, jenis_produk, keterangan, satuan, ukuran, hjk, hpp, image_url, aktif, is_deleted, created_at, updated_at'

export function sanitizeIlike(value) {
  return String(value || '')
    .trim()
    .replace(/[%_,()]/g, ' ')
    .replace(/\s+/g, ' ')
}

export async function fetchAllRows(makeQuery, pageSize = PAGE_SIZE) {
  const rows = []
  let from = 0
  for (;;) {
    const { data, error } = await makeQuery().range(from, from + pageSize - 1)
    if (error) throw error
    const chunk = data || []
    rows.push(...chunk)
    if (chunk.length < pageSize) break
    from += pageSize
  }
  return rows
}

export function useDebouncedValue(value, delay = 350) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

async function matchingRegistrationProductIds(search) {
  const q = sanitizeIlike(search)
  if (!q) return []
  const { data, error } = await supabase
    .from('registration_products')
    .select('id')
    .ilike('nama_produk', `%${q}%`)
    .limit(300)
  if (error) throw error
  return (data || []).map(row => row.id)
}

export async function fetchOrdersList({
  weekId,
  weekIds,
  channel,
  search,
  pemesan,
  statuses,
  methods,
  page = 1,
  perPage = 10,
  paginate = false
} = {}) {
  const q = sanitizeIlike(search)
  const productIds = q ? await matchingRegistrationProductIds(q) : []

  const applyFilters = () => {
    let query = supabase
      .from('orders')
      .select(ORDER_COLUMNS, paginate ? { count: 'exact' } : undefined)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })

    if (weekId) query = query.eq('week_id', weekId)
    if (weekIds?.length) query = query.in('week_id', weekIds)
    if (channel) query = query.eq('channel', channel)
    if (pemesan?.length) query = query.in('pemesan', pemesan)
    if (methods?.length) query = query.in('method', methods)

    if (statuses?.length) {
      const wantsOpenBill = statuses.includes('open_bill')
      const explicit = statuses.filter(s => s && s !== 'open_bill')
      if (wantsOpenBill && explicit.length) {
        query = query.or(`status.is.null,status.eq.open_bill,status.in.(${explicit.join(',')})`)
      } else if (wantsOpenBill) {
        query = query.or('status.is.null,status.eq.open_bill')
      } else {
        query = query.in('status', explicit)
      }
    }

    if (q) {
      const parts = [`pemesan.ilike.%${q}%`, `catatan.ilike.%${q}%`]
      if (productIds.length) parts.push(`registration_product_id.in.(${productIds.join(',')})`)
      query = query.or(parts.join(','))
    }

    return query
  }

  if (!paginate) {
    return { data: await fetchAllRows(applyFilters), count: null }
  }

  const from = (page - 1) * perPage
  const to = from + perPage - 1
  const { data, error, count } = await applyFilters().range(from, to)
  if (error) throw error
  return { data: data || [], count: count || 0 }
}

export async function fetchPemesanOptions({ channel, weekId } = {}) {
  const { data, error } = await supabase.rpc('distinct_order_pemesan', {
    p_channel: channel || null,
    p_week_id: weekId || null
  })
  if (error) throw error
  return (data || []).map(row => row.pemesan).filter(Boolean)
}

export async function fetchProductsPage({
  ownerId,
  search,
  jenis,
  aktif,
  page = 1,
  perPage = 10
} = {}) {
  let query = supabase
    .from('products')
    .select(PRODUCT_COLUMNS, { count: 'exact' })
    .eq('is_deleted', false)
    .order('nama_produk')

  if (ownerId) query = query.eq('owner_id', ownerId)
  if (typeof aktif === 'boolean') query = query.eq('aktif', aktif)
  if (jenis) query = query.eq('jenis_produk', jenis)

  const q = sanitizeIlike(search)
  if (q) {
    query = query.or(
      `nama_produk.ilike.%${q}%,jenis_produk.ilike.%${q}%,keterangan.ilike.%${q}%,ukuran.ilike.%${q}%,satuan.ilike.%${q}%`
    )
  }

  const from = (page - 1) * perPage
  const to = from + perPage - 1
  const { data, error, count } = await query.range(from, to)
  if (error) throw error
  return { data: data || [], count: count || 0 }
}

export async function fetchProductJenisOptions() {
  const { data, error } = await supabase.rpc('product_filter_options')
  if (error) throw error
  return (data?.jenis || []).map(jenis => ({ label: jenis, value: jenis }))
}

export async function fetchOfflineSoldQty(announcementId) {
  const map = new Map()
  if (!announcementId) return map
  const { data, error } = await supabase.rpc('offline_sold_qty', {
    p_announcement_id: announcementId
  })
  if (error) throw error
  ;(data || []).forEach(row => {
    map.set(row.registration_product_id, Number(row.qty || 0))
  })
  return map
}

export async function fetchChartMetrics({ weekId, topN } = {}) {
  const { data, error } = await supabase.rpc('order_chart_metrics', {
    p_week_id: weekId || null,
    p_top_n: topN || 10
  })
  if (error) throw error
  return data || {}
}

export async function fetchLogsPage(table, { page = 1, perPage = 25 } = {}) {
  const from = (page - 1) * perPage
  const to = from + perPage - 1
  const { data, error, count } = await supabase
    .from(table)
    .select('id, timestamp, user_name, action, target, target_id, description', { count: 'exact' })
    .order('timestamp', { ascending: false })
    .range(from, to)
  if (error) throw error
  return { data: data || [], count: count || 0 }
}

export async function fetchLogSnapshot(table, id) {
  const { data, error } = await supabase
    .from(table)
    .select('data_before, data_after')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data || {}
}
