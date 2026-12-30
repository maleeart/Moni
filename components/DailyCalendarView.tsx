"use client"
import { useEffect, useState } from "react"
import { DailyLog } from "@/lib/types"
import { formatLocalDate } from "@/lib/slip-group"

const C = {
  bg: "#EFF6FF", card: "#FFFFFF", border: "#93C5FD",
  text: "#1E293B", sub: "#334155", accent: "#1D6EBF",
  accentLight: "#DBEAFE", green: "#059669", red: "#DC2626", yellow: "#D97706",
}

const MONTHS_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]
const WEEKDAYS_TH = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"]

interface DailyMeta {
  prevMonth: string
  prevBalance: number
  prevHasData: boolean
  currBalance: number
  currHasData: boolean
}

function fmt(n: number) {
  return n.toLocaleString("th-TH", { maximumFractionDigits: 0 })
}

function fmtCompact(n: number): string {
  if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`
  return String(Math.round(n))
}

function formatThaiMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number)
  if (!y || !m) return ym
  return `${MONTHS_TH[m - 1]} ${y + 543}`
}

export default function DailyCalendarView({
  month,
}: {
  month: string
  onJumpMonth?: (ym: string) => void
}) {
  const [logs, setLogs] = useState<Record<string, DailyLog>>({})
  const [meta, setMeta] = useState<DailyMeta | null>(null)
  const [loading, setLoading] = useState(true)
  const [budgetMode, setBudgetMode] = useState<"prev" | "curr" | "custom">("prev")
  const [customDailyInput, setCustomDailyInput] = useState("")
  const [selectedDate, setSelectedDate] = useState(() => {
    const todayStr = formatLocalDate(new Date())
    return todayStr.slice(0, 7) === month ? todayStr : `${month}-01`
  })
  const [amountInput, setAmountInput] = useState("")
  const [noteInput, setNoteInput] = useState("")
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState("")
  const [saveFeedback, setSaveFeedback] = useState("")
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false)

  useEffect(() => {
    const todayStr = formatLocalDate(new Date())
    setSelectedDate(todayStr.slice(0, 7) === month ? todayStr : `${month}-01`)
    setMobileSheetOpen(false)
  }, [month])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetch(`/api/daily?month=${month}`)
      .then(r => r.json())
      .then(d => {
        if (cancelled) return
        setLogs(d.logs ?? {})
        const m: DailyMeta = {
          prevMonth: d.prevMonth,
          prevBalance: d.prevBalance ?? 0,
          prevHasData: !!d.prevHasData,
          currBalance: d.currBalance ?? 0,
          currHasData: !!d.currHasData,
        }
        setMeta(m)
        setBudgetMode(prev => {
          if (prev === "custom") return "custom"
          if (!m.prevHasData && m.currHasData) return "curr"
          return "prev"
        })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [month])

  useEffect(() => {
    const existing = logs[selectedDate]
    setAmountInput(existing !== undefined ? String(existing.amount) : "")
    setNoteInput(existing?.note ?? "")
    setSaveError("")
  }, [selectedDate, logs])

  const [year, m] = month.split("-").map(Number)
  const daysInMonth = new Date(year, m, 0).getDate()
  const firstDayOfWeek = new Date(year, m - 1, 1).getDay()
  const todayStr = formatLocalDate(new Date())

  const activeMonthlyBudget =
    budgetMode === "prev"
      ? Math.max(0, meta?.prevBalance ?? 0)
      : budgetMode === "curr"
      ? Math.max(0, meta?.currBalance ?? 0)
      : (parseFloat(customDailyInput) || 0) * daysInMonth

  const dailyBudget =
    budgetMode === "custom"
      ? Math.max(0, parseFloat(customDailyInput) || 0)
      : activeMonthlyBudget > 0
      ? Math.floor(activeMonthlyBudget / daysInMonth)
      : 0

  const entries = Object.entries(logs)
  const loggedDays = entries.length
  const totalSpent = entries.reduce((s, [, l]) => s + l.amount, 0)
  const remainingBudget = activeMonthlyBudget - totalSpent
  const avgDailySpent = loggedDays > 0 ? Math.round(totalSpent / loggedDays) : 0
  const plannedSoFar = dailyBudget * loggedDays
  const paceDiff = plannedSoFar - totalSpent
  const unloggedDays = Math.max(1, daysInMonth - loggedDays)
  const dynamicDailyLeft = remainingBudget > 0 ? Math.floor(remainingBudget / unloggedDays) : 0

  let okDays = 0
  let overDays = 0
  for (const [, l] of entries) {
    if (dailyBudget > 0 && l.amount > dailyBudget) overDays += 1
    else okDays += 1
  }

  const budgetPct = activeMonthlyBudget > 0 ? Math.min(100, (totalSpent / activeMonthlyBudget) * 100) : 0

  function stepSelectedDay(delta: number) {
    const dayNum = parseInt(selectedDate.split("-")[2] || "1", 10)
    const next = Math.min(daysInMonth, Math.max(1, dayNum + delta))
    setSelectedDate(`${month}-${String(next).padStart(2, "0")}`)
  }

  async function handleSaveDay() {
    if (amountInput === "") {
      setSaveError("กรุณากรอกจำนวนเงิน (หรือกด ฿0)")
      return
    }
    const num = Number(amountInput)
    if (!Number.isFinite(num) || num < 0) {
      setSaveError("จำนวนเงินไม่ถูกต้อง")
      return
    }
    setSaving(true)
    setSaveError("")
    try {
      const r = await fetch("/api/daily", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: selectedDate, amount: num, note: noteInput }),
      })
      if (!r.ok) {
        setSaveError("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง")
        return
      }
      const d = await r.json()
      setLogs(prev => ({ ...prev, [selectedDate]: d.log }))
      setSaveFeedback("บันทึกแล้ว ✓")
      setTimeout(() => setSaveFeedback(""), 2000)
      setMobileSheetOpen(false)
    } catch {
      setSaveError("เชื่อมต่อไม่สำเร็จ")
    } finally {
      setSaving(false)
    }
  }

  async function handleClearDay() {
    setSaving(true)
    setSaveError("")
    try {
      const r = await fetch("/api/daily", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: selectedDate, delete: true }),
      })
      if (r.ok) {
        setLogs(prev => {
          const next = { ...prev }
          delete next[selectedDate]
          return next
        })
        setAmountInput("")
        setNoteInput("")
        setMobileSheetOpen(false)
      }
    } finally {
      setSaving(false)
    }
  }

  function quickAdd(delta: number) {
    if (delta === 0) {
      setAmountInput("0")
      return
    }
    const cur = parseFloat(amountInput) || 0
    setAmountInput(String(cur + delta))
  }

  const selectedDayNum = parseInt(selectedDate.split("-")[2] || "1", 10)
  const selectedThaiFull = new Date(selectedDate + "T12:00:00").toLocaleDateString("th-TH", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  })

  const currentVal = parseFloat(amountInput)
  const hasPreviewVal = amountInput !== "" && Number.isFinite(currentVal)
  const previewDiff = hasPreviewVal && dailyBudget > 0 ? dailyBudget - currentVal : null

  const sourceLabel =
    budgetMode === "prev"
      ? `จากยอดเหลือ ${meta ? formatThaiMonth(meta.prevMonth) : "เดือนก่อน"} ฿${fmt(activeMonthlyBudget)}`
      : budgetMode === "curr"
      ? `จากยอดเหลือ ${formatThaiMonth(month)} ฿${fmt(activeMonthlyBudget)}`
      : `กำหนดงบเอง ฿${fmt(dailyBudget)}/วัน`

  const topSpendDays = [...entries]
    .sort((a, b) => b[1].amount - a[1].amount)
    .slice(0, 5)

  function renderEditorContent(isMobile: boolean) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={() => stepSelectedDay(-1)}
            disabled={selectedDayNum <= 1}
            className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold disabled:opacity-30"
            style={{ background: C.accentLight, color: C.accent }}
            aria-label="วันก่อนหน้า"
          >‹</button>
          <div className="text-center min-w-0">
            <p className="text-sm font-semibold truncate" style={{ color: C.text }}>{selectedThaiFull}</p>
            {logs[selectedDate] && (
              <p className="text-[11px]" style={{ color: C.accent }}>บันทึกไว้แล้ว: ฿{fmt(logs[selectedDate].amount)}</p>
            )}
          </div>
          <button
            onClick={() => stepSelectedDay(1)}
            disabled={selectedDayNum >= daysInMonth}
            className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold disabled:opacity-30"
            style={{ background: C.accentLight, color: C.accent }}
            aria-label="วันถัดไป"
          >›</button>
        </div>

        <div>
          <label className="text-xs font-medium block mb-1" style={{ color: C.sub }}>รายจ่ายรวมวันนี้ (บาท)</label>
          <input
            type="number"
            inputMode="decimal"
            autoFocus={isMobile}
            placeholder="0"
            value={amountInput}
            onChange={e => setAmountInput(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") handleSaveDay() }}
            className="w-full rounded-xl px-4 py-3 text-xl font-bold outline-none"
            style={{ background: C.bg, border: `1.5px solid ${C.border}`, color: C.text }}
          />
        </div>

        {/* Quick add chips */}
        <div className="flex flex-wrap gap-1.5">
          {[50, 100, 200, 500].map(v => (
            <button
              key={v}
              type="button"
              onClick={() => quickAdd(v)}
              className="px-2.5 py-1 rounded-full text-xs font-medium"
              style={{ background: C.accentLight, color: C.accent }}
            >
              +{v}
            </button>
          ))}
          <button
            type="button"
            onClick={() => quickAdd(0)}
            className="px-2.5 py-1 rounded-full text-xs font-medium"
            style={{ background: "#D1FAE5", color: C.green }}
          >
            ฿0 (ไม่ใช้)
          </button>
        </div>

        {previewDiff !== null && (
          <div
            className="rounded-xl px-3 py-2 text-xs font-medium flex justify-between items-center"
            style={{
              background: previewDiff >= 0 ? "#D1FAE5" : "#FEE2E2",
              color: previewDiff >= 0 ? "#065F46" : C.red,
            }}
          >
            <span>เทียบงบเฉลี่ย (฿{fmt(dailyBudget)}/วัน)</span>
            <span>{previewDiff >= 0 ? `ประหยัด +฿${fmt(previewDiff)}` : `เกินงบ −฿${fmt(Math.abs(previewDiff))}`}</span>
          </div>
        )}

        <div>
          <label className="text-xs font-medium block mb-1" style={{ color: C.sub }}>โน้ตสั้นๆ (ไม่บังคับ)</label>
          <input
            type="text"
            placeholder="เช่น ค่าข้าว, กาแฟ, เดินทาง"
            value={noteInput}
            onChange={e => setNoteInput(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") handleSaveDay() }}
            className="w-full rounded-xl px-3 py-2.5 text-sm outline-none"
            style={{ background: C.bg, border: `1px solid ${C.border}`, color: C.text }}
          />
        </div>

        {saveError && <p className="text-xs text-center" style={{ color: C.red }}>{saveError}</p>}
        {saveFeedback && <p className="text-xs text-center font-medium" style={{ color: C.green }}>{saveFeedback}</p>}

        <div className="flex gap-2 pt-1">
          {logs[selectedDate] && (
            <button
              type="button"
              onClick={handleClearDay}
              disabled={saving}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-40"
              style={{ background: "#FEE2E2", color: C.red }}
            >
              ล้างวันนี้
            </button>
          )}
          <button
            type="button"
            onClick={handleSaveDay}
            disabled={saving}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-40"
            style={{ background: C.accent }}
          >
            {saving ? "กำลังบันทึก..." : "บันทึกรายจ่ายวันนี้"}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="px-4 space-y-4 mt-1">
      {/* Top Summary Strip */}
      <div className="rounded-2xl p-4 shadow-sm space-y-3" style={{ background: C.card, border: `1px solid ${C.border}` }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-base">📅</span>
            <p className="text-sm font-semibold" style={{ color: C.text }}>งบรายวัน {formatThaiMonth(month)}</p>
          </div>
          {/* Budget Source Switcher */}
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: "prev", label: `เหลือ ${meta ? formatThaiMonth(meta.prevMonth) : "เดือนก่อน"}` },
              { id: "curr", label: `เหลือ ${formatThaiMonth(month)}` },
              { id: "custom", label: "กำหนดเอง" },
            ] as const).map(opt => {
              const active = budgetMode === opt.id
              return (
                <button
                  key={opt.id}
                  onClick={() => setBudgetMode(opt.id)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors"
                  style={{
                    background: active ? C.accent : C.bg,
                    color: active ? "#fff" : C.sub,
                    border: `1px solid ${active ? C.accent : C.border}`,
                  }}
                >
                  {opt.label}
                </button>
              )
            })}
            {budgetMode === "custom" && (
              <input
                type="number"
                inputMode="decimal"
                placeholder="บาท/วัน"
                value={customDailyInput}
                onChange={e => setCustomDailyInput(e.target.value)}
                className="w-24 rounded-full px-2.5 py-1 text-xs outline-none"
                style={{ background: C.bg, border: `1px solid ${C.accent}`, color: C.text }}
              />
            )}
          </div>
        </div>

        {/* 4 Metric Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <div className="rounded-xl p-2.5" style={{ background: C.bg, border: `1px solid ${C.border}55` }}>
            <p className="text-[11px]" style={{ color: C.sub }}>งบเฉลี่ยวันละ</p>
            <p className="text-base font-bold mt-0.5" style={{ color: C.accent }}>฿{fmt(dailyBudget)}</p>
            <p className="text-[10px] mt-0.5 truncate" style={{ color: C.sub }}>{sourceLabel}</p>
          </div>

          <div className="rounded-xl p-2.5" style={{ background: C.bg, border: `1px solid ${C.border}55` }}>
            <p className="text-[11px]" style={{ color: C.sub }}>ใช้ไปแล้ว</p>
            <p className="text-base font-bold mt-0.5" style={{ color: C.text }}>฿{fmt(totalSpent)}</p>
            <p className="text-[10px] mt-0.5" style={{ color: C.sub }}>บันทึกแล้ว {loggedDays}/{daysInMonth} วัน</p>
          </div>

          <div className="rounded-xl p-2.5" style={{ background: C.bg, border: `1px solid ${C.border}55` }}>
            <p className="text-[11px]" style={{ color: C.sub }}>งบคงเหลือ</p>
            <p className="text-base font-bold mt-0.5" style={{ color: remainingBudget >= 0 ? C.green : C.red }}>
              {remainingBudget < 0 ? "−" : ""}฿{fmt(Math.abs(remainingBudget))}
            </p>
            <p className="text-[10px] mt-0.5" style={{ color: C.sub }}>เหลือเฉลี่ย ฿{fmt(dynamicDailyLeft)}/วัน</p>
          </div>

          <div className="rounded-xl p-2.5" style={{ background: C.bg, border: `1px solid ${C.border}55` }}>
            <p className="text-[11px]" style={{ color: C.sub }}>เทียบกับแผน</p>
            <p className="text-base font-bold mt-0.5" style={{ color: paceDiff >= 0 ? C.green : C.red }}>
              {paceDiff >= 0 ? `+฿${fmt(paceDiff)}` : `−฿${fmt(Math.abs(paceDiff))}`}
            </p>
            <p className="text-[10px] mt-0.5" style={{ color: C.sub }}>เฉลี่ยจริง ฿{fmt(avgDailySpent)}/วัน</p>
          </div>
        </div>

        {/* Budget Progress Bar */}
        {activeMonthlyBudget > 0 && (
          <div>
            <div className="flex justify-between text-[11px] mb-1" style={{ color: C.sub }}>
              <span>ความคืบหน้าการใช้งบเดือนนี้</span>
              <span>{Math.round((totalSpent / activeMonthlyBudget) * 100)}%</span>
            </div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: C.accentLight }}>
              <div
                className="h-2 rounded-full transition-all"
                style={{
                  width: `${budgetPct}%`,
                  background: budgetPct > 100 ? C.red : budgetPct > 85 ? C.yellow : C.green,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Main Responsive Grid: Calendar (left) + PC Editor Panel (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4 items-start">
        {/* Calendar Grid Card */}
        <div className="rounded-2xl p-3 sm:p-4 shadow-sm" style={{ background: C.card, border: `1px solid ${C.border}` }}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 text-[11px]" style={{ color: C.sub }}>
              <span>🟢 ไม่เกินงบ</span>
              <span>🟡 ใกล้เต็ม</span>
              <span>🔴 เกินงบ</span>
            </div>
            <span className="text-[11px] font-medium" style={{ color: C.sub }}>
              ✅ {okDays} วัน · ⚠️ {overDays} วัน
            </span>
          </div>

          {loading ? (
            <div className="py-16 text-center text-sm" style={{ color: C.sub }}>กำลังโหลดปฏิทิน...</div>
          ) : (
            <>
              {/* Weekday Header */}
              <div className="grid grid-cols-7 gap-1.5 sm:gap-2 mb-1.5">
                {WEEKDAYS_TH.map((w, idx) => (
                  <div
                    key={w}
                    className="text-center text-xs font-semibold py-1"
                    style={{ color: idx === 0 || idx === 6 ? C.accent : C.sub }}
                  >
                    {w}
                  </div>
                ))}
              </div>

              {/* Day Cells */}
              <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                  <div key={`empty-${i}`} className="min-h-[60px] sm:min-h-[78px] rounded-xl" />
                ))}

                {Array.from({ length: daysInMonth }, (_, idx) => {
                  const day = idx + 1
                  const dateKey = `${month}-${String(day).padStart(2, "0")}`
                  const log = logs[dateKey]
                  const isToday = dateKey === todayStr
                  const isSelected = dateKey === selectedDate

                  let cellBg = C.bg
                  let cellBorder = `${C.border}55`
                  let amtColor = C.text
                  let diffText = ""
                  let ratio = 0

                  if (log) {
                    if (dailyBudget > 0) {
                      ratio = log.amount / dailyBudget
                      const diff = dailyBudget - log.amount
                      diffText = diff >= 0 ? `+${fmtCompact(diff)}` : `−${fmtCompact(Math.abs(diff))}`
                      if (log.amount === 0 || ratio <= 0.85) {
                        cellBg = "#ECFDF5"
                        cellBorder = "#6EE7B7"
                        amtColor = C.green
                      } else if (ratio <= 1) {
                        cellBg = "#FFFBEB"
                        cellBorder = "#FCD34D"
                        amtColor = C.yellow
                      } else {
                        cellBg = "#FEF2F2"
                        cellBorder = "#FCA5A5"
                        amtColor = C.red
                      }
                    } else {
                      cellBg = C.accentLight + "66"
                      cellBorder = C.border
                      amtColor = C.accent
                    }
                  }

                  return (
                    <button
                      key={dateKey}
                      type="button"
                      onClick={() => {
                        setSelectedDate(dateKey)
                        setMobileSheetOpen(true)
                      }}
                      className="group min-h-[60px] sm:min-h-[78px] rounded-xl p-1.5 sm:p-2 flex flex-col justify-between text-left transition-all relative overflow-hidden"
                      style={{
                        background: cellBg,
                        border: isSelected ? `2px solid ${C.accent}` : `1px ${log ? "solid" : "dashed"} ${cellBorder}`,
                        boxShadow: isSelected ? `0 0 0 2px ${C.accentLight}` : "none",
                      }}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span
                          className="text-[11px] sm:text-xs font-semibold leading-none"
                          style={{ color: isToday ? C.accent : C.text }}
                        >
                          {day}
                        </span>
                        {isToday && (
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: C.accent }} title="วันนี้" />
                        )}
                      </div>

                      {log ? (
                        <div className="w-full mt-1">
                          <p className="text-[11px] sm:text-xs font-bold leading-tight truncate sm:hidden" style={{ color: amtColor }}>
                            ฿{fmtCompact(log.amount)}
                          </p>
                          <p className="hidden sm:block text-xs font-bold leading-tight truncate" style={{ color: amtColor }}>
                            ฿{fmt(log.amount)}
                          </p>
                          {diffText && (
                            <p className="hidden md:block text-[10px] leading-tight mt-0.5 truncate" style={{ color: amtColor }}>
                              {diffText}
                            </p>
                          )}
                          {log.note && (
                            <p className="hidden md:block text-[10px] leading-tight truncate mt-0.5" style={{ color: C.sub }}>
                              {log.note}
                            </p>
                          )}
                          {dailyBudget > 0 && (
                            <div className="hidden md:block h-1 rounded-full mt-1 overflow-hidden" style={{ background: "rgba(0,0,0,0.08)" }}>
                              <div
                                className="h-1 rounded-full"
                                style={{
                                  width: `${Math.min(100, ratio * 100)}%`,
                                  background: amtColor,
                                }}
                              />
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs opacity-0 group-hover:opacity-60 self-center my-auto transition-opacity hidden sm:inline" style={{ color: C.accent }}>
                          +
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>

        {/* PC Right Column: Always-visible Day Editor + Top Spend Days */}
        <div className="hidden lg:flex flex-col gap-4 sticky top-4">
          <div className="rounded-2xl p-4 shadow-sm" style={{ background: C.card, border: `1px solid ${C.border}` }}>
            {renderEditorContent(false)}
          </div>

          {topSpendDays.length > 0 && (
            <div className="rounded-2xl p-4 shadow-sm" style={{ background: C.card, border: `1px solid ${C.border}` }}>
              <p className="text-xs font-semibold mb-2.5" style={{ color: C.text }}>วันที่ใช้จ่ายสูงสุดในเดือน</p>
              <div className="space-y-1.5">
                {topSpendDays.map(([dKey, l]) => {
                  const dShort = new Date(dKey + "T12:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short" })
                  const isOver = dailyBudget > 0 && l.amount > dailyBudget
                  return (
                    <button
                      key={dKey}
                      onClick={() => setSelectedDate(dKey)}
                      className="w-full flex items-center justify-between text-xs px-2.5 py-1.5 rounded-xl text-left transition-colors"
                      style={{ background: dKey === selectedDate ? C.accentLight : C.bg }}
                    >
                      <span className="truncate pr-2" style={{ color: C.text }}>
                        {dShort}{l.note ? ` · ${l.note}` : ""}
                      </span>
                      <span className="font-semibold shrink-0" style={{ color: isOver ? C.red : C.green }}>
                        ฿{fmt(l.amount)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Inline Selected Day Bar */}
      <div
        className="lg:hidden rounded-2xl p-3.5 shadow-sm flex items-center justify-between gap-3"
        style={{ background: C.card, border: `1px solid ${C.border}` }}
      >
        <div className="min-w-0">
          <p className="text-xs font-semibold truncate" style={{ color: C.text }}>{selectedThaiFull}</p>
          <p className="text-xs mt-0.5 truncate" style={{ color: C.sub }}>
            {logs[selectedDate]
              ? `ใช้ไป ฿${fmt(logs[selectedDate].amount)}${logs[selectedDate].note ? ` · ${logs[selectedDate].note}` : ""}`
              : "ยังไม่ได้บันทึกรายจ่ายวันนี้"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMobileSheetOpen(true)}
          className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white shrink-0"
          style={{ background: C.accent }}
        >
          {logs[selectedDate] ? "แก้ไข" : "+ บันทึก"}
        </button>
      </div>

      {/* Mobile Bottom Sheet Editor */}
      {mobileSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end justify-center"
          style={{ background: "rgba(0,0,0,0.45)" }}
          onClick={() => setMobileSheetOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl p-6 pb-10 shadow-xl"
            style={{ background: C.card }}
            onClick={e => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full mx-auto mb-4" style={{ background: C.border }} />
            {renderEditorContent(true)}
          </div>
        </div>
      )}
    </div>
  )
}
