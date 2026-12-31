import type { Availability } from '../types'
import { supabase } from './supabase'
import { warsawNow } from './workSchedule'

// One year of responses from five people can exceed a single PostgREST response.
// Read all future answers: confirmed dates and ideas are independent of the work range.
export async function fetchUpcomingAvailability(): Promise<Availability[]> {
  const rows: Availability[] = []
  const from = warsawNow().day
  let total: number | null = null
  const pageSize = 1000
  do {
    const { data, error, count } = await supabase.from('availability')
      .select('*', rows.length ? {} : {count: 'exact'})
      .gte('day', from).order('day').order('id')
      .range(rows.length, rows.length + pageSize - 1)
    if (error) throw error
    if (!data?.length) break
    if (!rows.length) total = count
    rows.push(...data as Availability[])
    if (total === null && data.length < pageSize) break
  } while (total === null || rows.length < total)
  return rows
}
