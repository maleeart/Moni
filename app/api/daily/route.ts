import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/auth"
import { getUserData, updateUserData } from "@/lib/github"
import { DailyLog, Transaction } from "@/lib/types"

function computeMonthBalance(txs: Transaction[], ym: string): { balance: number; hasData: boolean } {
  const monthTxs = txs.filter(t => t.date.startsWith(ym))
  if (monthTxs.length === 0) return { balance: 0, hasData: false }
  const income = monthTxs.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0)
  const expense = monthTxs.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0)
  return { balance: income - expense, hasData: true }
}

function getPrevMonthKey(ym: string): string {
  const [y, m] = ym.split("-").map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const month = searchParams.get("month") || ""
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "invalid month" }, { status: 400 })
  }

  const { data } = await getUserData(session.email)
  const allLogs = data.dailyLogs ?? {}
  const logs: Record<string, DailyLog> = {}
  const prefix = `${month}-`
  for (const [k, v] of Object.entries(allLogs)) {
    if (k.startsWith(prefix)) logs[k] = v
  }

  const prevMonth = getPrevMonthKey(month)
  const prev = computeMonthBalance(data.transactions, prevMonth)
  const curr = computeMonthBalance(data.transactions, month)

  return NextResponse.json({
    month,
    logs,
    prevMonth,
    prevBalance: prev.balance,
    prevHasData: prev.hasData,
    currBalance: curr.balance,
    currHasData: curr.hasData,
  })
}

export async function PUT(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = await req.json()
  const { date, amount, note, delete: shouldDelete } = body

  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "invalid date" }, { status: 400 })
  }

  let savedLog: DailyLog | null = null
  try {
    await updateUserData(session.email, (data) => {
      if (shouldDelete || amount === null || amount === undefined || amount === "") {
        delete data.dailyLogs![date]
        savedLog = null
        return
      }
      const num = Number(amount)
      if (!Number.isFinite(num) || num < 0) {
        throw new Error("INVALID_AMOUNT")
      }
      const entry: DailyLog = {
        amount: num,
        ...(typeof note === "string" && note.trim() ? { note: note.trim() } : {}),
      }
      data.dailyLogs![date] = entry
      savedLog = entry
    })
  } catch (err: any) {
    if (err?.message === "INVALID_AMOUNT") {
      return NextResponse.json({ error: "invalid amount" }, { status: 400 })
    }
    throw err
  }

  return NextResponse.json({ ok: true, date, log: savedLog })
}
