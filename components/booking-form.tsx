"use client"

import { useState, useEffect, useRef } from "react"
import { Button }   from "@/components/ui/button"
import { Input }    from "@/components/ui/input"
import { Label }    from "@/components/ui/label"
import { Calendar } from "@/components/ui/calendar"
import {
  CheckCircle2, ArrowRight, ArrowLeft, Loader2,
  AlertCircle, CreditCard, X, Info, Shield, Banknote,
  Lock, CalendarDays,
} from "lucide-react"

import { getBatchAvailability, type AssignedInstructor } from "@/app/actions/instructors"

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const BOOKING_API = "/api/booking"

// Licence categories — Step 1
const LICENCE_CATEGORIES = [
  {
    id:    "car" as const,
    label: "Car",
    sub:   "Category B — manual or automatic",
  },
  {
    id:    "motorcycle" as const,
    label: "Motorcycle",
    sub:   "Category AM, A1, A2 or A",
  },
]

type LicenceGroup = "car" | "motorcycle"

// Lesson packages — Step 2 (pick within chosen category)
const LESSON_PACKAGES: Record<LicenceGroup, {
  id: string; name: string; hours: number; price: number;
  badge: string | null; sub: string;
}[]> = {
  car: [
    { id: "car-refresher",  name: "Refresher",    hours: 5,  price: 175, badge: null,          sub: "Already drove before? Sharpen up your skills and rebuild confidence." },
    { id: "car-starter",    name: "Starter",       hours: 10, price: 330, badge: null,          sub: "New to the road. Build solid foundations at your own pace." },
    { id: "car-full",       name: "Full Course",   hours: 20, price: 620, badge: "Best value",  sub: "Everything from first moves to test-ready. Our most popular choice." },
    { id: "car-intensive",  name: "Intensive",     hours: 30, price: 870, badge: "Pass faster", sub: "Fast-track to your test. Ideal if you want to pass within weeks." },
  ],
  motorcycle: [
    { id: "moto-intro",      name: "Introduction", hours: 3,  price: 105, badge: null,          sub: "CBT preparation or getting comfortable on two wheels." },
    { id: "moto-refresher",  name: "Refresher",    hours: 5,  price: 165, badge: null,          sub: "Returning rider? Get your confidence back quickly." },
    { id: "moto-full",       name: "Full Course",  hours: 15, price: 465, badge: "Best value",  sub: "Module 1 & 2 prep. Covers everything you need to pass." },
    { id: "moto-intensive",  name: "Intensive",    hours: 20, price: 580, badge: "Pass faster", sub: "Accelerated training to get you test-ready in the shortest time." },
  ],
}

type LessonPackage = { id: string; name: string; hours: number; price: number; badge: string | null; sub: string }

// Airtable category code used for availability checks
const AIRTABLE_CATEGORY: Record<LicenceGroup, string> = {
  car:        "Category B",
  motorcycle: "Category A",
}

const MIN_ADVANCE_DAYS = 2

const PAYMENT_METHODS = [
  {
    id:          "card",
    label:       "Card",
    icon:        CreditCard,
    description: "Pay by debit or credit card",
  },
  {
    id:          "cash",
    label:       "Cash",
    icon:        Banknote,
    description: "Pay in person before your lesson",
  },
]

const STEP_LABELS = ["Agreement", "Category", "Package", "Schedule", "Your details", "Payment"]
const TOTAL_STEPS = STEP_LABELS.length

const WORKING_HOURS = [
  "08:00","09:00","10:00","11:00","12:00",
  "13:00","14:00","15:00","16:00",
]

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function normaliseUKPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "")
  if (digits.startsWith("44") && digits.length === 12) return digits
  if (digits.startsWith("0")  && digits.length === 11) return "44" + digits.slice(1)
  return null
}

function isValidUKPhone(raw: string): boolean { return normaliseUKPhone(raw) !== null }

function formatShortDate(d: Date) {
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" })
}

function addBusinessDay(from: Date): Date {
  const d = new Date(from.getTime() + 86_400_000)
  if (d.getDay() === 0) return new Date(d.getTime() + 86_400_000)
  if (d.getDay() === 6) return new Date(d.getTime() + 2 * 86_400_000)
  return d
}

function minBookableDate(): Date {
  let d = new Date()
  d.setHours(0, 0, 0, 0)
  for (let i = 0; i < MIN_ADVANCE_DAYS; i++) d = addBusinessDay(d)
  return d
}

function generateRef(): string {
  return `DR-${Math.random().toString(36).substring(2, 7).toUpperCase()}`
}

function getBlockedSlots(startTime: string, duration: number): string[] {
  const idx = WORKING_HOURS.indexOf(startTime)
  if (idx === -1) return []
  return WORKING_HOURS.slice(idx, idx + duration)
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type FormData = {
  firstName:          string
  lastName:           string
  email:              string
  phone:              string
  location:           string
  practicalTestDate:  string
  hasPracticalTest:   "yes" | "no" | ""
}

type CardDetails = {
  number:  string
  name:    string
  expiry:  string
  cvc:     string
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function StepBar({ step }: { step: number }) {
  return (
    <div className="flex items-start gap-0 mb-8 lg:mb-12">
      {STEP_LABELS.map((label, i) => {
        const isDone   = i < step
        const isActive = i === step
        return (
          <div key={label} className="flex items-center flex-1">
            <div className="flex flex-col items-center">
              <div
                className={`h-7 w-7 rounded-full flex items-center justify-center text-[10px] font-black border-2 transition-all ${
                  isDone
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : isActive
                    ? "border-indigo-600 bg-white text-indigo-600"
                    : "border-slate-200 bg-white text-slate-400"
                }`}
              >
                {isDone ? <CheckCircle2 className="h-3.5 w-3.5" /> : i + 1}
              </div>
              <p
                className={`text-[9px] font-black uppercase tracking-widest mt-1.5 text-center hidden sm:block ${
                  isActive ? "text-indigo-600" : isDone ? "text-slate-400" : "text-slate-300"
                }`}
              >
                {label}
              </p>
            </div>
            {i < TOTAL_STEPS - 1 && (
              <div
                className={`flex-1 h-[2px] mx-1 mt-[-14px] sm:mt-[-20px] transition-colors ${
                  isDone ? "bg-indigo-600" : "bg-slate-200"
                }`}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

function SectionHeader({ step, title, sub }: { step: number; title: string; sub?: string }) {
  return (
    <div className="space-y-1 mb-6 lg:mb-10">
      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
        Step {step + 1} of {TOTAL_STEPS}
      </p>
      <h2 className="text-2xl font-black uppercase tracking-tight text-slate-900">{title}</h2>
      {sub && <p className="text-sm text-slate-400 font-medium mt-1">{sub}</p>}
    </div>
  )
}

function StatusBanner({
  variant, children,
}: { variant: "error" | "warning" | "neutral" | "success"; children: React.ReactNode }) {
  const styles = {
    error:   "bg-red-50 border-red-100 text-red-700",
    warning: "bg-amber-50 border-amber-100 text-amber-700",
    neutral: "bg-slate-50 border-slate-100 text-slate-500",
    success: "bg-emerald-50 border-emerald-100 text-emerald-700",
  }
  const icons = {
    error:   <AlertCircle className="h-4 w-4 text-red-500 mt-0.5 shrink-0" />,
    warning: <AlertCircle className="h-4 w-4 text-amber-500 mt-0.5 shrink-0" />,
    neutral: <Info className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />,
    success: <CheckCircle2 className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />,
  }
  return (
    <div className={`p-4 lg:p-5 rounded-2xl border flex items-start gap-3 ${styles[variant]}`}>
      {icons[variant]}
      <p className="text-[11px] font-bold uppercase tracking-wide leading-relaxed">{children}</p>
    </div>
  )
}

// ─── Step 0: GDPR / Terms ────────────────────────────────────────────────────

function ConsentStep({ agreed, onAgree }: { agreed: boolean; onAgree: (v: boolean) => void }) {
  return (
    <div className="space-y-6 lg:space-y-8 animate-in fade-in slide-in-from-bottom-4">
      <SectionHeader
        step={0}
        title="Privacy & Terms"
        sub="Please read our GDPR notice and give consent before continuing."
      />

      <div className="max-h-56 overflow-y-auto rounded-2xl bg-slate-50 border border-slate-200 p-5 lg:p-6 text-[12px] text-slate-600 leading-relaxed space-y-3 font-medium">
        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
          GDPR Privacy Notice
        </p>
        <p>
          DriveRight UK collects and processes your personal information — including your name, contact details,
          driving licence category, and booking history — for the purposes of scheduling driving lessons,
          communicating with you about your bookings, and fulfilling our obligations as a DVSA-approved
          driving school.
        </p>
        <p>
          Your information is held securely and will not be shared with third parties except where required
          by law or necessary to provide the services you have booked (e.g. your assigned instructor or a
          DVSA test centre).
        </p>
        <p>
          You have the right under UK GDPR to access, rectify, or request erasure of your personal data
          at any time by contacting us at{" "}
          <span className="text-indigo-600 font-black">info@driverightuk.co.uk</span> or calling{" "}
          <span className="text-indigo-600 font-black">0800 123 4567</span>.
        </p>
        <p>
          Withdrawal of consent may affect your ability to use our services. By proceeding you confirm
          that you have read and understood this notice.
        </p>
      </div>

      <button
        onClick={() => onAgree(!agreed)}
        className={`w-full flex items-start gap-4 p-5 lg:p-6 rounded-2xl border text-left transition-all active:scale-[0.99] ${
          agreed
            ? "border-indigo-600 bg-indigo-50 ring-1 ring-indigo-600"
            : "border-slate-100 bg-slate-50 hover:border-indigo-300 hover:bg-white hover:shadow-md"
        }`}
      >
        <div
          className={`h-5 w-5 rounded flex items-center justify-center border-2 shrink-0 mt-0.5 transition-colors ${
            agreed ? "bg-indigo-600 border-indigo-600" : "border-slate-300 bg-white"
          }`}
        >
          {agreed && <CheckCircle2 className="h-3.5 w-3.5 text-white" />}
        </div>
        <div>
          <p className={`text-sm font-black uppercase tracking-widest ${agreed ? "text-indigo-600" : "text-slate-900"}`}>
            I have read and agree to the GDPR privacy notice
          </p>
          <p className="text-[10px] text-slate-400 font-bold mt-1 uppercase">
            Required to proceed with your booking
          </p>
        </div>
      </button>
    </div>
  )
}

// ─── Step 1: Category selection ──────────────────────────────────────────────

function CategoryStep({
  selected, onSelect,
}: { selected: LicenceGroup | null; onSelect: (g: LicenceGroup) => void }) {
  return (
    <div className="space-y-6 lg:space-y-10 animate-in fade-in slide-in-from-bottom-4">
      <SectionHeader
        step={1}
        title="What are you training for?"
        sub="Choose the type of licence you want to achieve."
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {LICENCE_CATEGORIES.map((cat) => {
          const isSelected = selected === cat.id
          return (
            <button
              key={cat.id}
              onClick={() => onSelect(cat.id)}
              className={`w-full rounded-2xl border text-left p-6 lg:p-8 transition-all active:scale-[0.99] ${
                isSelected
                  ? "border-indigo-600 bg-indigo-50 shadow-md ring-1 ring-indigo-600"
                  : "border-slate-100 bg-slate-50 hover:border-indigo-300 hover:bg-white hover:shadow-md"
              }`}
            >
              <div className={`h-5 w-5 rounded-full border-2 mb-4 flex items-center justify-center transition-colors ${isSelected ? "border-indigo-600 bg-indigo-600" : "border-slate-300 bg-white"}`}>
                {isSelected && <div className="h-2 w-2 rounded-full bg-white" />}
              </div>
              <p className={`text-lg font-black uppercase tracking-widest ${isSelected ? "text-indigo-700" : "text-slate-800"}`}>{cat.label}</p>
              <p className="text-[11px] text-slate-400 font-bold mt-1">{cat.sub}</p>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ─── Step 2: Package selection ────────────────────────────────────────────────

function PackageStep({
  group, selected, onSelect,
}: { group: LicenceGroup; selected: LessonPackage | null; onSelect: (p: LessonPackage) => void }) {
  const packages = LESSON_PACKAGES[group]
  return (
    <div className="space-y-6 lg:space-y-10 animate-in fade-in slide-in-from-bottom-4">
      <SectionHeader
        step={2}
        title="Choose your package"
        sub="All packages include a dedicated instructor. Your hours are spread across multiple sessions."
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {packages.map((pkg) => {
          const isSelected = selected?.id === pkg.id
          const perHour = (pkg.price / pkg.hours).toFixed(0)
          return (
            <button
              key={pkg.id}
              onClick={() => onSelect(pkg)}
              className={`w-full rounded-2xl border text-left overflow-hidden transition-all active:scale-[0.99] ${
                isSelected
                  ? "border-indigo-600 bg-indigo-50 shadow-md ring-1 ring-indigo-600"
                  : "border-slate-100 bg-slate-50 hover:border-indigo-300 hover:bg-white hover:shadow-md"
              }`}
            >
              <div className="p-4 lg:p-5">
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap mb-0.5">
                      <p className={`text-sm font-black uppercase tracking-widest ${isSelected ? "text-indigo-700" : "text-slate-800"}`}>
                        {pkg.name}
                      </p>
                      {pkg.badge && (
                        <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-600 text-[8px] font-black uppercase tracking-widest shrink-0">
                          {pkg.badge}
                        </span>
                      )}
                    </div>
                    <p className={`text-[10px] font-black uppercase tracking-widest ${isSelected ? "text-indigo-400" : "text-slate-400"}`}>
                      {pkg.hours} hours total
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`text-xl font-black ${isSelected ? "text-indigo-600" : "text-slate-800"}`}>
                      £{pkg.price}
                    </p>
                    <p className="text-[9px] text-slate-400 font-bold uppercase">£{perHour}/hr</p>
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 font-bold leading-relaxed">{pkg.sub}</p>
              </div>
            </button>
          )
        })}
      </div>
      {selected && (
        <div className="p-4 lg:p-5 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-between animate-in fade-in slide-in-from-bottom-2">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-indigo-400">Selected</p>
            <p className="text-[11px] font-bold text-indigo-700 mt-0.5 uppercase">
              {selected.name} — {selected.hours}h
            </p>
          </div>
          <p className="text-2xl font-black text-indigo-600">£{selected.price}</p>
        </div>
      )}
    </div>
  )
}

// ─── Step 3: Schedule (date + start time) ────────────────────────────────────

function ScheduleStep({
  pkg,
  selectedDate,
  setSelectedDate,
  selectedTime,
  setSelectedTime,
  busySlots,
  checkingAvail,
  availableOnDay,
  noInstructors,
}: {
  pkg:             LessonPackage
  selectedDate:    Date | undefined
  setSelectedDate: (d: Date | undefined) => void
  selectedTime:    string
  setSelectedTime: (t: string) => void
  busySlots:       string[]
  checkingAvail:   boolean
  availableOnDay:  boolean
  noInstructors:   boolean
}) {
  const earliest = minBookableDate()

  return (
    <div className="space-y-6 lg:space-y-8 animate-in fade-in slide-in-from-bottom-4">
      <SectionHeader
        step={3}
        title="Pick your first session"
        sub={`${pkg.name} — ${pkg.hours}h total. Choose the date and start time for your first lesson.`}
      />

      <div className="flex flex-col lg:flex-row lg:items-start gap-6">
        <div className="relative shrink-0">
          {checkingAvail && (
            <div className="absolute inset-0 z-10 rounded-2xl bg-white/70 flex items-center justify-center gap-2 backdrop-blur-[1px]">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-wide">Checking…</p>
            </div>
          )}
          <div className={`rounded-2xl overflow-hidden border border-slate-200 bg-white transition-opacity ${checkingAvail ? "opacity-40 pointer-events-none" : ""}`}>
            <Calendar
              mode="single"
              selected={selectedDate}
              onSelect={d => { setSelectedDate(d); setSelectedTime("") }}
              disabled={d => {
                const dd = new Date(d); dd.setHours(0,0,0,0)
                return dd < earliest || dd.getDay() === 0 || dd.getDay() === 6
              }}
              className="p-3"
            />
          </div>
        </div>

        <div className="flex-1 space-y-4">
          {!selectedDate ? (
            <p className="text-[11px] font-bold text-slate-300 uppercase tracking-widest">
              <span className="lg:hidden">↑ Select a date to see times</span>
              <span className="hidden lg:inline">← Select a date to see times</span>
            </p>
          ) : noInstructors ? (
            <StatusBanner variant="error">No instructors available for this category on this date.</StatusBanner>
          ) : !availableOnDay ? (
            <StatusBanner variant="warning">No availability on this day — please choose another.</StatusBanner>
          ) : (
            <>
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                Available start times — {formatShortDate(selectedDate)}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {WORKING_HOURS.map((time) => {
                  const blocked = busySlots.includes(time)
                  return (
                    <button
                      key={time}
                      disabled={blocked}
                      onClick={() => setSelectedTime(time)}
                      className={`h-11 rounded-xl border text-[11px] font-black transition-all ${
                        blocked
                          ? "border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed"
                          : selectedTime === time
                            ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                            : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
                      }`}
                    >
                      {blocked ? "—" : time}
                    </button>
                  )
                })}
              </div>
              {selectedDate && selectedTime && (
                <StatusBanner variant="success">
                  First session: {formatShortDate(selectedDate)} at {selectedTime}. Tap Continue.
                </StatusBanner>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Step 3: Personal details ─────────────────────────────────────────────────

function PersonalDetailsStep({
  formData, setFormData, phoneError, onPhoneBlur,
}: {
  formData:    FormData
  setFormData: (d: FormData) => void
  phoneError:  string
  onPhoneBlur: () => void
}) {
  return (
    <div className="space-y-6 lg:space-y-8 animate-in fade-in slide-in-from-bottom-4">
      <SectionHeader step={4} title="Your details" />

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label className="text-[11px] font-black uppercase text-slate-400 tracking-widest ml-1">First name</Label>
          <Input
            placeholder="Jane"
            value={formData.firstName}
            onChange={e => setFormData({ ...formData, firstName: e.target.value })}
            className="h-14 rounded-xl bg-slate-50/50 text-slate-900 focus:bg-white border-slate-200"
          />
        </div>
        <div className="space-y-2">
          <Label className="text-[11px] font-black uppercase text-slate-400 tracking-widest ml-1">Last name</Label>
          <Input
            placeholder="Smith"
            value={formData.lastName}
            onChange={e => setFormData({ ...formData, lastName: e.target.value })}
            className="h-14 rounded-xl bg-slate-50/50 text-slate-900 focus:bg-white border-slate-200"
          />
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label className="text-[11px] font-black uppercase text-slate-400 tracking-widest ml-1">Email address</Label>
          <Input
            type="email"
            placeholder="jane@example.com"
            value={formData.email}
            onChange={e => setFormData({ ...formData, email: e.target.value })}
            className="h-14 rounded-xl bg-slate-50/50 text-slate-900 focus:bg-white border-slate-200"
          />
        </div>
        <div className="space-y-2">
          <Label className="text-[11px] font-black uppercase text-slate-400 tracking-widest ml-1">Mobile number</Label>
          <Input
            type="tel"
            placeholder="07700 900000"
            value={formData.phone}
            onChange={e => setFormData({ ...formData, phone: e.target.value })}
            onBlur={onPhoneBlur}
            className={`h-14 rounded-xl bg-slate-50/50 text-slate-900 focus:bg-white ${phoneError ? "border-red-400" : "border-slate-200"}`}
          />
          {phoneError && (
            <p className="text-[10px] text-red-500 font-bold uppercase tracking-wide flex items-center gap-1 ml-1">
              <AlertCircle className="h-3 w-3" /> {phoneError}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-[11px] font-black uppercase text-slate-400 tracking-widest ml-1">Pickup address</Label>
        <Input
          placeholder="123 High Street, Anytown, AB1 2CD"
          value={formData.location}
          onChange={e => setFormData({ ...formData, location: e.target.value })}
          className="h-14 rounded-xl bg-slate-50/50 text-slate-900 focus:bg-white border-slate-200"
        />
      </div>

      {/* Practical test question */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-5">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-indigo-400" />
          <p className="text-[11px] font-black uppercase tracking-widest text-slate-600">
            Have you booked your practical driving test?
          </p>
        </div>

        <div className="flex gap-2">
          {(["yes", "no"] as const).map(opt => (
            <button
              key={opt}
              type="button"
              onClick={() => setFormData({ ...formData, hasPracticalTest: opt, practicalTestDate: opt === "no" ? "" : formData.practicalTestDate })}
              className={`flex-1 h-11 rounded-xl border text-[11px] font-black uppercase tracking-widest transition-all ${
                formData.hasPracticalTest === opt
                  ? "border-indigo-600 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600"
                  : "border-slate-200 bg-white text-slate-400 hover:border-indigo-300 hover:text-slate-600"
              }`}
            >
              {opt === "yes" ? "Yes — I have a test date" : "No — not yet"}
            </button>
          ))}
        </div>

        {formData.hasPracticalTest === "yes" && (
          <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
            <Label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">Test date</Label>
            <Input
              type="date"
              value={formData.practicalTestDate}
              min={new Date().toISOString().split("T")[0]}
              onChange={e => setFormData({ ...formData, practicalTestDate: e.target.value })}
              className="h-12 rounded-xl bg-white border-indigo-200 text-slate-800 focus:border-indigo-400 focus:ring-indigo-100"
            />
            {formData.practicalTestDate && (
              <p className="text-[10px] text-indigo-600 font-bold uppercase tracking-wide ml-1">
                ✓ We'll make sure you're test-ready by{" "}
                {new Date(formData.practicalTestDate + "T00:00:00").toLocaleDateString("en-GB", {
                  weekday: "long", day: "numeric", month: "long", year: "numeric",
                })}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Step 4: Payment ──────────────────────────────────────────────────────────

function PaymentStep({
  selected,
  onSelect,
  total,
  cardDetails,
  setCardDetails,
}: {
  selected:       string | null
  onSelect:       (id: string) => void
  total:          string
  cardDetails:    CardDetails
  setCardDetails: (d: CardDetails) => void
}) {
  const formatCardNumber = (v: string) => {
    const digits = v.replace(/\D/g, "").slice(0, 16)
    return digits.replace(/(.{4})/g, "$1 ").trim()
  }

  const formatExpiry = (v: string) => {
    const digits = v.replace(/\D/g, "").slice(0, 4)
    if (digits.length >= 3) return `${digits.slice(0, 2)}/${digits.slice(2)}`
    return digits
  }

  return (
    <div className="space-y-6 lg:space-y-8 animate-in fade-in slide-in-from-bottom-4">
      <SectionHeader step={5} title="Payment" sub={`Total: ${total}`} />

      <div className="grid grid-cols-2 gap-3">
        {PAYMENT_METHODS.map(({ id, label, icon: Icon, description }) => (
          <button
            key={id}
            onClick={() => onSelect(id)}
            className={`p-5 rounded-2xl border text-left transition-all group active:scale-[0.97] ${
              selected === id
                ? "border-indigo-600 bg-indigo-50 shadow-md ring-1 ring-indigo-600"
                : "border-slate-100 bg-slate-50 hover:border-indigo-300 hover:bg-white hover:shadow-md"
            }`}
          >
            <div
              className={`h-10 w-10 rounded-xl flex items-center justify-center mb-3 transition-colors ${
                selected === id
                  ? "bg-indigo-600 text-white"
                  : "bg-white text-slate-400 group-hover:text-indigo-600 border border-slate-100"
              }`}
            >
              <Icon className="h-5 w-5" />
            </div>
            <p className={`text-sm font-black uppercase tracking-widest ${selected === id ? "text-indigo-600" : "text-slate-900"}`}>
              {label}
            </p>
            <p className="text-[10px] text-slate-400 font-bold mt-1">{description}</p>
          </button>
        ))}
      </div>

      {selected === "cash" && (
        <StatusBanner variant="success">
          Cash payment is due before or at the start of your lesson. Your booking will be confirmed immediately.
        </StatusBanner>
      )}

      {/* Card form (test / dummy) */}
      {selected === "card" && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-5 space-y-4 animate-in fade-in slide-in-from-bottom-2">
          <div className="flex items-center gap-2 mb-1">
            <Lock className="h-3.5 w-3.5 text-slate-400" />
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Card Details</p>
            <span className="ml-auto text-[9px] font-black uppercase tracking-widest text-amber-600 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
              Test mode — no charges
            </span>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">Card number</Label>
              <div className="relative">
                <Input
                  placeholder="4242 4242 4242 4242"
                  value={cardDetails.number}
                  onChange={e => setCardDetails({ ...cardDetails, number: formatCardNumber(e.target.value) })}
                  className="h-12 rounded-xl bg-white border-slate-200 text-slate-800 font-mono tracking-wider pl-4 pr-10 focus:border-indigo-400"
                  maxLength={19}
                />
                <CreditCard className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-300" />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">Cardholder name</Label>
              <Input
                placeholder="Jane Smith"
                value={cardDetails.name}
                onChange={e => setCardDetails({ ...cardDetails, name: e.target.value })}
                className="h-12 rounded-xl bg-white border-slate-200 text-slate-800 focus:border-indigo-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">Expiry</Label>
                <Input
                  placeholder="MM/YY"
                  value={cardDetails.expiry}
                  onChange={e => setCardDetails({ ...cardDetails, expiry: formatExpiry(e.target.value) })}
                  className="h-12 rounded-xl bg-white border-slate-200 text-slate-800 font-mono focus:border-indigo-400"
                  maxLength={5}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">CVC</Label>
                <div className="relative">
                  <Input
                    placeholder="123"
                    value={cardDetails.cvc}
                    onChange={e => setCardDetails({ ...cardDetails, cvc: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                    className="h-12 rounded-xl bg-white border-slate-200 text-slate-800 font-mono focus:border-indigo-400"
                    maxLength={4}
                  />
                  <Shield className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-300" />
                </div>
              </div>
            </div>
          </div>

          <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wide">
            Use 4242 4242 4242 4242 / 12/28 / 123 to test a successful payment.
          </p>
        </div>
      )}
    </div>
  )
}

// ─── Success screen ───────────────────────────────────────────────────────────

function SuccessScreen({
  bookingRef, total, email, pkg, sessionDate, sessionTime,
}: {
  bookingRef:  string
  total:       string
  email:       string
  pkg:         LessonPackage
  sessionDate: Date | undefined
  sessionTime: string
}) {
  return (
    <div className="rounded-[3rem] bg-indigo-600 p-12 lg:p-16 text-center shadow-2xl shadow-indigo-200 animate-in zoom-in duration-500">
      <div className="mx-auto h-24 w-24 bg-white rounded-full flex items-center justify-center mb-10 shadow-xl">
        <CheckCircle2 className="h-12 w-12 text-indigo-600" />
      </div>
      <h3 className="text-4xl lg:text-5xl font-[950] uppercase tracking-tighter text-white">
        Booking Confirmed.
      </h3>
      <p className="text-indigo-100 mt-4 uppercase text-[11px] tracking-[0.2em] font-bold max-w-sm mx-auto leading-relaxed">
        {pkg.name} — {pkg.hours}h package
        {sessionDate && ` · First session: ${formatShortDate(sessionDate)} at ${sessionTime}`}
      </p>
      <div className="mt-6 inline-block px-6 py-2 rounded-xl bg-white/10 border border-white/20">
        <p className="text-[10px] text-indigo-200 font-black uppercase tracking-widest">Total: {total}</p>
      </div>
      <div className="mt-4 inline-block px-8 py-4 rounded-2xl bg-white/10 border border-white/20">
        <p className="text-[10px] text-indigo-200 font-black uppercase tracking-widest mb-1">Booking Reference</p>
        <p className="text-2xl font-black tracking-widest text-white">{bookingRef}</p>
      </div>
      <p className="mt-6 text-[10px] text-indigo-200 font-bold uppercase tracking-wide">
        Confirmation sent to {email}
      </p>
      <div className="mt-8">
        <Button
          variant="outline"
          onClick={() => window.location.reload()}
          className="h-14 rounded-2xl border-white/30 bg-white/10 text-white hover:bg-white hover:text-indigo-600 uppercase text-[11px] font-black tracking-widest px-10"
        >
          Book Another Lesson
        </Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function BookingForm() {
  const [step, setStep]                 = useState(0)
  const [gdprConsent, setGdprConsent]   = useState(false)
  const [selectedGroup, setSelectedGroup] = useState<LicenceGroup | null>(null)
  const [selectedPkg, setSelectedPkg]   = useState<LessonPackage | null>(null)

  // Scheduling
  const [selectedDate, setSelectedDate]     = useState<Date | undefined>()
  const [selectedTime, setSelectedTime]     = useState("")
  const [busySlots, setBusySlots]           = useState<string[]>([])
  const [checkingAvail, setCheckingAvail]   = useState(false)
  const [availableOnDay, setAvailableOnDay] = useState(true)
  const [noInstructors, setNoInstructors]   = useState(false)
  const [assignedInstructor, setAssignedInstructor] = useState<AssignedInstructor | null>(null)

  const [formData, setFormData] = useState<FormData>({
    firstName: "", lastName: "", email: "", phone: "",
    location: "", practicalTestDate: "", hasPracticalTest: "",
  })
  const [phoneError, setPhoneError]     = useState("")
  const [paymentMethod, setPaymentMethod] = useState<string | null>(null)
  const [cardDetails, setCardDetails]   = useState<CardDetails>({ number: "", name: "", expiry: "", cvc: "" })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitted, setSubmitted]       = useState(false)
  const [bookingRef, setBookingRef]     = useState("")

  const abortRef = useRef<AbortController | null>(null)

  const total = selectedPkg ? `£${selectedPkg.price.toLocaleString("en-GB")}` : "£0"

  // Availability check when date changes
  useEffect(() => {
    if (!selectedDate || !selectedPkg || !selectedGroup) return
    if (abortRef.current) abortRef.current.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setCheckingAvail(true)
    setBusySlots([])
    setSelectedTime("")
    setAssignedInstructor(null)
    setAvailableOnDay(false)
    setNoInstructors(false)

    if (!selectedGroup) return
    getBatchAvailability([toDateStr(selectedDate)], AIRTABLE_CATEGORY[selectedGroup])
      .then(results => {
        if (ctrl.signal.aborted) return
        const r = results[0]
        if (!r) return
        setBusySlots(r.busySlots)
        setAvailableOnDay(r.availableOnDay)
        setNoInstructors(!r.hasInstructors)
        if (r.assignedInstructor) setAssignedInstructor(r.assignedInstructor)
      })
      .catch(() => {})
      .finally(() => { if (!ctrl.signal.aborted) setCheckingAvail(false) })

    return () => ctrl.abort()
  }, [selectedDate, selectedPkg])

  const handlePhoneBlur = () => {
    if (formData.phone && !isValidUKPhone(formData.phone))
      setPhoneError("Enter a valid UK mobile number: 07700 900000")
    else setPhoneError("")
  }

  const isCardValid = () => {
    if (paymentMethod !== "card") return true
    const digits = cardDetails.number.replace(/\s/g, "")
    return digits.length === 16 && cardDetails.name.trim().length > 1 &&
      /^\d{2}\/\d{2}$/.test(cardDetails.expiry) && cardDetails.cvc.length >= 3
  }

  const canProceed = (): boolean => {
    if (step === 0) return gdprConsent
    if (step === 1) return !!selectedGroup
    if (step === 2) return !!selectedPkg
    if (step === 3) return !!selectedDate && !!selectedTime && availableOnDay && !noInstructors
    if (step === 4) {
      const baseValid = !!formData.firstName && !!formData.lastName &&
        !!formData.email && isValidUKPhone(formData.phone) && !!formData.location &&
        formData.hasPracticalTest !== ""
      const testDateValid = formData.hasPracticalTest === "no" ||
        (formData.hasPracticalTest === "yes" && !!formData.practicalTestDate)
      return baseValid && testDateValid
    }
    if (step === 5) return !!paymentMethod && isCardValid()
    return true
  }

  const handleSubmit = async () => {
    if (!selectedPkg || !selectedDate) return
    setIsSubmitting(true)
    const ref = generateRef()
    setBookingRef(ref)
    const normalisedPhone = normaliseUKPhone(formData.phone) ?? formData.phone

    const payload = {
      package:           selectedPkg.name,
      licenceCategory:   selectedGroup ? AIRTABLE_CATEGORY[selectedGroup] : "",
      totalHours:        selectedPkg.hours,
      firstName:         formData.firstName,
      lastName:          formData.lastName,
      email:             formData.email,
      phone:             normalisedPhone,
      pickupAddress:     formData.location,
      paymentMethod:     paymentMethod,
      paid:              paymentMethod === "card" ? 1 : 0,
      hasPracticalTest:  formData.hasPracticalTest,
      practicalTestDate: formData.practicalTestDate || null,
      sessions: [{
        date:                toDateStr(selectedDate),
        formattedDate:       selectedDate.toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "short" }),
        time:                selectedTime,
        duration:            `${selectedPkg.hours}h`,
        instructorFirstName: assignedInstructor?.firstName ?? "",
        instructorLastName:  assignedInstructor?.lastName  ?? "",
        instructorPhone:     assignedInstructor?.phone     ?? "",
      }],
      bookingRef: ref,
      timestamp:  new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
    }

    try {
      const res = await fetch(BOOKING_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (res.ok) {
        setSubmitted(true)
      } else {
        alert("Booking failed. Please try again.")
      }
    } catch {
      alert("Booking failed. Please check your connection.")
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleNext = () => {
    if (step === TOTAL_STEPS - 1) handleSubmit()
    else setStep(s => s + 1)
  }

  if (submitted) return (
    <SuccessScreen
      bookingRef={bookingRef}
      total={total}
      email={formData.email}
      pkg={selectedPkg!}
      sessionDate={selectedDate}
      sessionTime={selectedTime}
    />
  )

  return (
    <div className="flex flex-col gap-10">
      <div className="bg-white border border-slate-200 rounded-[2rem] shadow-xl shadow-slate-100 p-5 lg:p-12">
        <StepBar step={step} />

        {step === 0 && <ConsentStep agreed={gdprConsent} onAgree={setGdprConsent} />}

        {step === 1 && (
          <CategoryStep
            selected={selectedGroup}
            onSelect={g => { setSelectedGroup(g); setSelectedPkg(null); setSelectedDate(undefined); setSelectedTime("") }}
          />
        )}

        {step === 2 && selectedGroup && (
          <PackageStep
            group={selectedGroup}
            selected={selectedPkg}
            onSelect={p => { setSelectedPkg(p); setSelectedDate(undefined); setSelectedTime("") }}
          />
        )}

        {step === 3 && selectedPkg && (
          <ScheduleStep
            pkg={selectedPkg}
            selectedDate={selectedDate}
            setSelectedDate={d => { setSelectedDate(d); setSelectedTime("") }}
            selectedTime={selectedTime}
            setSelectedTime={setSelectedTime}
            busySlots={busySlots}
            checkingAvail={checkingAvail}
            availableOnDay={availableOnDay}
            noInstructors={noInstructors}
          />
        )}

        {step === 4 && (
          <PersonalDetailsStep
            formData={formData}
            setFormData={setFormData}
            phoneError={phoneError}
            onPhoneBlur={handlePhoneBlur}
          />
        )}

        {step === 5 && (
          <PaymentStep
            selected={paymentMethod}
            onSelect={setPaymentMethod}
            total={total}
            cardDetails={cardDetails}
            setCardDetails={setCardDetails}
          />
        )}

        {/* Navigation */}
        <div className="mt-8 lg:mt-16 flex items-center justify-between border-t border-slate-100 pt-6 lg:pt-10">
          <Button
            variant="ghost"
            onClick={() => setStep(s => s - 1)}
            disabled={step === 0 || isSubmitting}
            className="text-slate-400 hover:text-slate-900 uppercase text-[10px] font-black tracking-widest"
          >
            <ArrowLeft className="mr-2 h-4 w-4" /> Back
          </Button>

          <Button
            onClick={handleNext}
            disabled={!canProceed() || isSubmitting}
            className="h-16 rounded-2xl bg-indigo-600 px-12 text-[11px] font-black uppercase tracking-[0.2em] text-white hover:bg-indigo-700 shadow-xl shadow-indigo-100 disabled:opacity-20 transition-all"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                {step === TOTAL_STEPS - 1 ? "Confirm Booking" : "Next Step"}{" "}
                <ArrowRight className="ml-2 h-4 w-4" />
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Summary strip */}
      {selectedGroup && step >= 1 && (
        <div className="rounded-[2rem] border border-slate-100 bg-slate-50/50 p-5 lg:p-8 flex flex-wrap gap-6 justify-between animate-in fade-in">
          <div>
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-1">Category</p>
            <p className="text-sm font-black uppercase text-slate-900">{LICENCE_CATEGORIES.find(c => c.id === selectedGroup)?.label}</p>
          </div>
          {selectedPkg && (
            <>
              <div>
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-1">Package</p>
                <p className="text-sm font-black uppercase text-slate-900">{selectedPkg.name} — {selectedPkg.hours}h</p>
              </div>
              <div>
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-1">Total</p>
                <p className="text-sm font-black uppercase text-indigo-600">{total}</p>
              </div>
            </>
          )}
          {selectedDate && selectedTime && (
            <div>
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-1">First Session</p>
              <p className="text-sm font-black uppercase text-slate-900">{formatShortDate(selectedDate)} @ {selectedTime}</p>
            </div>
          )}
          {paymentMethod && (
            <div>
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-1">Payment</p>
              <p className="text-sm font-black uppercase text-slate-900">
                {PAYMENT_METHODS.find(m => m.id === paymentMethod)?.label}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}