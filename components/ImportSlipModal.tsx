"use client"
import { useEffect, useRef, useState } from "react"
import { CATEGORY_META, getCategoryMeta, Category, Transaction } from "@/lib/types"
import { clampDateToMonth, formatLocalDate } from "@/lib/slip-group"

interface SlipItem {
  label: string; amount: number; type: "income" | "expense"
  category: string; date: string; checked: boolean
}

const C = { bg: "#EFF6FF", card: "#FFFFFF", border: "#93C5FD", text: "#1E293B", sub: "#334155", accent: "#1D6EBF", accentLight: "#DBEAFE" }
const MONTHS_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]

function formatThaiMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number)
  if (!y || !m) return ym
  return `${MONTHS_TH[m - 1]} ${y + 543}`
}

function getInitialSlipDate(defaultMonth: string): string {
  const today = new Date()
  const todayStr = formatLocalDate(today)
  if (defaultMonth === todayStr.slice(0, 7)) return todayStr
  const [y, m] = defaultMonth.split("-").map(Number)
  if (!y || !m) return todayStr
  return clampDateToMonth(y, m - 1, today.getDate())
}

export default function ImportSlipModal({
  onClose,
  onSaved,
  defaultMonth,
}: {
  onClose: () => void
  onSaved: (month?: string) => void
  defaultMonth: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [items, setItems] = useState<SlipItem[]>([])
  const [editIdx, setEditIdx] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [slipDate, setSlipDate] = useState(() => getInitialSlipDate(defaultMonth))
  const [existingSlipWarn, setExistingSlipWarn] = useState<{ monthLabel: string; salaryTotal: number; count: number } | null>(null)

  async function handleFile(file: File) {
    setLoading(true); setError(""); setItems([])
    const form = new FormData()
    form.append("file", file)
    try {
      const r = await fetch("/api/import-slip", { method: "POST", body: form })
      const d = await r.json()
      if (!r.ok) {
        let msg = d.raw ? `${d.error}: ${d.raw}` : (d.error ?? "เกิดข้อผิดพลาด")
        if (d.raw && d.raw.includes("The document has no pages")) {
          msg = "ไฟล์ PDF นี้ติดรหัสผ่านล็อกไว้ กรุณาใช้ไฟล์ PDF ที่ปลดล็อกแล้ว หรืออัปโหลดเป็นรูปภาพสกรีนช็อต (JPG/PNG) แทนครับ"
        }
        setError(msg)
        return
      }
      setItems(d.items.map((i: Omit<SlipItem, "checked">) => ({ ...i, date: slipDate, checked: true })))
    } catch (err: any) {
      setError(err?.message || "เกิดข้อผิดพลาดในการเชื่อมต่อเครือข่าย")
    } finally {
      setLoading(false)
    }
  }

  function applySlipDate(newDate: string) {
    setSlipDate(newDate)
    setItems(prev => prev.map(item => ({ ...item, date: newDate })))
  }

  function shiftSlipMonth(delta: number) {
    const [y, m, d] = slipDate.split("-").map(Number)
    if (!y || !m || !d) return
    const target = new Date(y, m - 1 + delta, 1)
    const currentMonthKey = formatLocalDate(new Date()).slice(0, 7)
    const targetMonthKey = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}`
    if (targetMonthKey > currentMonthKey) return
    applySlipDate(clampDateToMonth(target.getFullYear(), target.getMonth(), d))
  }

  const targetMonth = slipDate.slice(0, 7)
  const currentMonthKey = formatLocalDate(new Date()).slice(0, 7)

  useEffect(() => {
    if (items.length === 0) {
      setExistingSlipWarn(null)
      return
    }
    let cancelled = false
    fetch(`/api/transactions?month=${targetMonth}`)
      .then(r => r.json())
      .then(d => {
        if (cancelled) return
        const txs: Transaction[] = d.transactions ?? []
        const slipLike = txs.filter(t => t.category === "salary" || Boolean(t.slipId) || t.category === "slip_deduction")
        if (slipLike.length > 0) {
          const salarySum = txs.filter(t => t.category === "salary").reduce((s, t) => s + t.amount, 0)
          const fallbackIncome = txs.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0)
          setExistingSlipWarn({
            monthLabel: formatThaiMonth(targetMonth),
            salaryTotal: salarySum > 0 ? salarySum : fallbackIncome,
            count: slipLike.length,
          })
        } else {
          setExistingSlipWarn(null)
        }
      })
      .catch(() => {
        if (!cancelled) setExistingSlipWarn(null)
      })
    return () => { cancelled = true }
  }, [items.length, targetMonth])

  const savingRef = useRef(false)

  async function handleSave() {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    const selected = items.filter(i => i.checked)
    const slipId = typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    try {
      await fetch("/api/transactions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(selected.map(i => ({
          date: i.date,
          type: i.type,
          category: i.category,
          label: i.label,
          amount: i.amount,
          slipId,
        }))),
      })
      onSaved(selected[0]?.date?.slice(0, 7))
      onClose()
    } catch (err) {
      savingRef.current = false
      setSaving(false)
    }
  }

  function fmt(n: number) { return n.toLocaleString("th-TH") }

  function patch(i: number, p: Partial<SlipItem>) {
    setItems(prev => prev.map((x, j) => j === i ? { ...x, ...p } : x))
  }

  const checkedItems = items.filter(i => i.checked)
  const slipIncome = checkedItems.filter(i => i.type === "income").reduce((s, i) => s + i.amount, 0)
  const slipExpense = checkedItems.filter(i => i.type === "expense").reduce((s, i) => s + i.amount, 0)
  const slipNet = slipIncome - slipExpense

  const [sy, sm] = targetMonth.split("-").map(Number)
  const prevMonthDate = sy && sm ? new Date(sy, sm - 2, 1) : new Date()
  const prevMonthLabel = formatThaiMonth(`${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, "0")}`)

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.5)" }} onClick={onClose}>
      <div className="w-full max-w-md rounded-t-3xl flex flex-col shadow-xl"
        style={{ background: C.card, maxHeight: "90vh" }} onClick={e => e.stopPropagation()}>
        <div className="p-6 pb-3">
          <div className="w-10 h-1 rounded-full mx-auto mb-4" style={{ background: C.border }} />
          <h2 className="font-semibold text-lg" style={{ color: C.text }}>นำเข้าสลิปเงินเดือน</h2>
        </div>

        <div className="overflow-y-auto px-6 pb-6 flex flex-col gap-4 flex-1">
          {items.length === 0 && !loading && (
            <button onClick={() => inputRef.current?.click()}
              className="w-full rounded-2xl p-8 flex flex-col items-center gap-3 border-2 border-dashed"
              style={{ borderColor: C.border }}>
              <span className="text-4xl">📄</span>
              <span className="text-sm" style={{ color: C.sub }}>แตะเพื่อเลือกรูปสลิปเงินเดือน</span>
              <span className="text-xs" style={{ color: C.accent }}>JPG, PNG, PDF</span>
            </button>
          )}
          <input ref={inputRef} type="file" accept="image/*,application/pdf" className="hidden"
            onChange={e => { if (e.target.files?.[0]) handleFile(e.target.files[0]) }} />

          {loading && (
            <div className="text-center py-8">
              <p className="text-sm" style={{ color: C.sub }}>กำลังอ่านสลิป...</p>
            </div>
          )}

          {error && <p className="text-sm text-center" style={{ color: "#DC2626" }}>{error}</p>}

          {items.length > 0 && (
            <>
              {/* Batch Date/Month Selector */}
              <div className="rounded-2xl p-3 flex flex-col gap-2" style={{ background: C.bg, border: `1px solid ${C.border}` }}>
                <p className="text-xs font-medium" style={{ color: C.sub }}>📅 เดือน/วันที่ของสลิปนี้ (ปรับทุกรายการ)</p>
                <div className="flex items-center gap-2">
                  <button onClick={() => shiftSlipMonth(-1)}
                    className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-base shrink-0"
                    style={{ background: C.accentLight, color: C.accent }} aria-label="เดือนก่อนหน้า">‹</button>
                  <span className="text-sm font-semibold min-w-[82px] text-center" style={{ color: C.text }}>
                    {formatThaiMonth(targetMonth)}
                  </span>
                  <button onClick={() => shiftSlipMonth(1)} disabled={targetMonth >= currentMonthKey}
                    className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-base shrink-0 disabled:opacity-30"
                    style={{ background: C.accentLight, color: C.accent }} aria-label="เดือนถัดไป">›</button>
                  <input type="date" value={slipDate} max={formatLocalDate(new Date())}
                    onChange={e => e.target.value && applySlipDate(e.target.value)}
                    className="flex-1 min-w-0 rounded-xl px-2.5 py-1.5 text-xs outline-none"
                    style={{ background: C.card, border: `1px solid ${C.border}`, color: C.text }} />
                </div>
              </div>

              {/* Duplicate Month Warning */}
              {existingSlipWarn && (
                <div className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                  style={{ background: "#FEF3C7", border: "1px solid #F59E0B", color: "#92400E" }}>
                  <p className="text-xs leading-snug">
                    ⚠️ เดือน {existingSlipWarn.monthLabel} มีรายการสลิป/เงินเดือนอยู่แล้ว
                    {existingSlipWarn.salaryTotal > 0 ? ` (฿${fmt(existingSlipWarn.salaryTotal)})` : ""}
                  </p>
                  <button onClick={() => shiftSlipMonth(-1)}
                    className="text-xs font-semibold px-2.5 py-1 rounded-full shrink-0"
                    style={{ background: "#F59E0B", color: "#fff" }}>
                    สลับไปลง {prevMonthLabel}
                  </button>
                </div>
              )}

              {/* Live Slip Summary Bar */}
              <div className="grid grid-cols-3 gap-2 rounded-2xl p-2.5 text-center" style={{ background: C.accentLight + "55", border: `1px solid ${C.accentLight}` }}>
                <div>
                  <p className="text-[11px]" style={{ color: C.sub }}>เงินได้</p>
                  <p className="text-xs font-bold" style={{ color: "#059669" }}>+฿{fmt(slipIncome)}</p>
                </div>
                <div>
                  <p className="text-[11px]" style={{ color: C.sub }}>หัก</p>
                  <p className="text-xs font-bold" style={{ color: "#DC2626" }}>−฿{fmt(slipExpense)}</p>
                </div>
                <div>
                  <p className="text-[11px]" style={{ color: C.sub }}>รับสุทธิ</p>
                  <p className="text-xs font-bold" style={{ color: slipNet >= 0 ? C.accent : "#DC2626" }}>฿{fmt(slipNet)}</p>
                </div>
              </div>

              <div className="flex justify-between items-center">
                <p className="text-xs" style={{ color: C.sub }}>พบ {items.length} รายการ — ตรวจ/แก้แล้วเลือกบันทึก</p>
                <button onClick={() => inputRef.current?.click()} className="text-xs" style={{ color: C.accent }}>เปลี่ยนรูป</button>
              </div>
              <div className="space-y-2">
                {items.map((item, i) => {
                  const meta = getCategoryMeta(item.category)
                  const inputStyle = { background: C.card, border: `1px solid ${C.border}`, color: C.text }

                  if (editIdx === i) return (
                    <div key={i} className="rounded-2xl px-4 py-3 flex flex-col gap-2"
                      style={{ background: C.accentLight, border: `1px solid ${C.border}` }}>
                      <input autoFocus className="w-full rounded-xl px-3 py-2 text-sm outline-none" style={inputStyle}
                        placeholder="ชื่อรายการ" value={item.label}
                        onChange={e => patch(i, { label: e.target.value })} />
                      <div className="flex gap-2">
                        <input type="number" inputMode="decimal" className="flex-1 min-w-0 rounded-xl px-3 py-2 text-sm outline-none"
                          style={inputStyle} placeholder="จำนวนเงิน" value={item.amount}
                          onChange={e => patch(i, { amount: parseFloat(e.target.value) || 0 })} />
                        <select className="flex-1 min-w-0 rounded-xl px-3 py-2 text-sm outline-none" style={inputStyle}
                          value={item.category}
                          onChange={e => {
                            const c = e.target.value as Category
                            patch(i, { category: c, type: CATEGORY_META[c].type })
                          }}>
                          {(Object.keys(CATEGORY_META) as Category[]).map(c => (
                            <option key={c} value={c}>{CATEGORY_META[c].emoji} {CATEGORY_META[c].label}</option>
                          ))}
                        </select>
                      </div>
                      <input type="date" className="w-full rounded-xl px-3 py-2 text-sm outline-none" style={inputStyle}
                        value={item.date} onChange={e => patch(i, { date: e.target.value })} />
                      <button onClick={() => setEditIdx(null)} className="self-end text-xs font-semibold px-3 py-1.5 rounded-full"
                        style={{ background: C.accent, color: "#fff" }}>เสร็จ</button>
                    </div>
                  )

                  return (
                    <div key={i} className="w-full flex items-center gap-3 rounded-2xl px-4 py-3 transition-opacity"
                      style={{ background: item.checked ? C.accentLight : C.bg, opacity: item.checked ? 1 : 0.5,
                        border: `1px solid ${item.checked ? C.border : "transparent"}` }}>
                      <button onClick={() => patch(i, { checked: !item.checked })}
                        className="flex items-center gap-3 flex-1 min-w-0" aria-label="เลือกรายการ">
                        <span className="text-lg">{meta.emoji}</span>
                        <div className="flex-1 text-left min-w-0">
                          <p className="text-sm truncate font-medium" style={{ color: C.text }}>{item.label}</p>
                          <p className="text-xs" style={{ color: C.sub }}>{meta.label}</p>
                        </div>
                        <span className="text-sm font-semibold" style={{ color: item.type === "income" ? "#059669" : "#DC2626" }}>
                          {item.type === "income" ? "+" : "−"}฿{fmt(item.amount)}
                        </span>
                        <span className="text-lg" style={{ color: item.checked ? C.accent : C.border }}>
                          {item.checked ? "✓" : "○"}
                        </span>
                      </button>
                      <button onClick={() => setEditIdx(i)} className="text-sm" aria-label="แก้ไขรายการ"
                        style={{ color: C.accent }}>✎</button>
                    </div>
                  )
                })}
              </div>

              <button onClick={handleSave} disabled={saving || checkedItems.length === 0}
                className="w-full py-3 rounded-xl font-semibold text-white disabled:opacity-40"
                style={{ background: C.accent }}>
                {saving ? "กำลังบันทึก..." : `บันทึก ${checkedItems.length} รายการ`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
