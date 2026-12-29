import { Transaction } from "./types"

export interface SlipGroup {
  id: string
  date: string
  items: Transaction[]
  incomeTotal: number
  deductionTotal: number
  netTotal: number
  incomeCount: number
  expenseCount: number
}

export function formatLocalDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export function clampDateToMonth(year: number, monthIndex0: number, day: number): string {
  const maxDay = new Date(year, monthIndex0 + 1, 0).getDate()
  const clamped = Math.min(Math.max(1, day), maxDay)
  return `${year}-${String(monthIndex0 + 1).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`
}

function isLegacySlipItem(tx: Transaction): boolean {
  return (
    tx.category === "salary" ||
    tx.category === "ot" ||
    tx.category === "slip_deduction" ||
    Boolean(tx.note?.startsWith("imported from slip"))
  )
}

function buildSlipGroup(id: string, date: string, items: Transaction[]): SlipGroup {
  let incomeTotal = 0
  let deductionTotal = 0
  let incomeCount = 0
  let expenseCount = 0
  for (const item of items) {
    if (item.type === "income") {
      incomeTotal += item.amount
      incomeCount += 1
    } else {
      deductionTotal += item.amount
      expenseCount += 1
    }
  }
  return {
    id,
    date,
    items,
    incomeTotal,
    deductionTotal,
    netTotal: incomeTotal - deductionTotal,
    incomeCount,
    expenseCount,
  }
}

export function groupTransactionsWithSlips(txs: Transaction[]): {
  slipGroups: SlipGroup[]
  regularTxs: Transaction[]
} {
  const bySlipId = new Map<string, Transaction[]>()
  const legacyByDate = new Map<string, Transaction[]>()
  const regularTxs: Transaction[] = []

  for (const tx of txs) {
    if (tx.slipId) {
      const list = bySlipId.get(tx.slipId)
      if (list) list.push(tx)
      else bySlipId.set(tx.slipId, [tx])
    } else if (isLegacySlipItem(tx)) {
      const list = legacyByDate.get(tx.date)
      if (list) list.push(tx)
      else legacyByDate.set(tx.date, [tx])
    } else {
      regularTxs.push(tx)
    }
  }

  const slipGroups: SlipGroup[] = []

  for (const [slipId, items] of bySlipId.entries()) {
    slipGroups.push(buildSlipGroup(`slip:${slipId}`, items[0].date, items))
  }

  for (const [date, dateItems] of legacyByDate.entries()) {
    const buckets: Transaction[][] = []
    let currentBucket: Transaction[] = []
    let seenKeys = new Set<string>()
    let hasSalary = false

    for (const tx of dateItems) {
      const key = `${tx.type}|${tx.label}`
      if (currentBucket.length > 0 && (seenKeys.has(key) || (tx.category === "salary" && hasSalary))) {
        buckets.push(currentBucket)
        currentBucket = []
        seenKeys = new Set<string>()
        hasSalary = false
      }
      currentBucket.push(tx)
      seenKeys.add(key)
      if (tx.category === "salary") hasSalary = true
    }
    if (currentBucket.length > 0) buckets.push(currentBucket)

    buckets.forEach((bucket, idx) => {
      if (bucket.length >= 2) {
        slipGroups.push(buildSlipGroup(`legacy:${date}:${idx}`, date, bucket))
      } else {
        regularTxs.push(bucket[0])
      }
    })
  }

  slipGroups.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
  regularTxs.sort((a, b) => b.date.localeCompare(a.date))

  return { slipGroups, regularTxs }
}
