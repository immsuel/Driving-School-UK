"use server"

// ---------------------------------------------------------------------------
// Instructor availability server actions
//
// Tables:
//   Instructors — active instructors with license types and working days
//   Sessions    — booked sessions (Date: text "YYYY-MM-DD", Time: text "HH:MM",
//                 Duration: text "1h"/"2h"/…, Instructor Name: text)
// ---------------------------------------------------------------------------

import { WORKING_HOURS } from "@/app/actions/booking-constants"

const AIRTABLE_BASE_ID  = process.env.AIRTABLE_BASE_ID!
const AIRTABLE_API_KEY  = process.env.AIRTABLE_API_KEY!
const INSTRUCTORS_TABLE = process.env.AIRTABLE_INSTRUCTORS_TABLE_ID!
const SESSIONS_TABLE    = process.env.AIRTABLE_SESSIONS_TABLE_ID!

// Maps the package `category` string from the booking form to the
// "License Types" values stored in your Airtable Instructors table.
// Adjust the right-hand values to match exactly what's in Airtable.
const LICENSE_TYPE_MAP: Record<string, string> = {
  // Car
  "Category B":       "Category B",
  "Category B (Auto)":"Category B",       // same instructors can cover auto
  "Category BE":      "Category BE",
  // Motorcycle
  "Category AM":      "Category AM",
  "Category A1":      "Category A1",
  "Category A2":      "Category A2",
  "Category A":       "Category A",
  // LGV / HGV
  "Category C1":      "Category C1",
  "Category C":       "Category C",
  "Category CE":      "Category CE",
  // Bus / Coach
  "Category D1":      "Category D1",
  "Category D":       "Category D",
}

const DAY_LABELS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"]

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Instructor {
  id:           string
  name:         string
  firstName:    string
  lastName:     string
  phone:        string
  email:        string
  licenseTypes: string[]
  workingDays:  string[]
}

export interface AssignedInstructor {
  firstName: string
  lastName:  string
  phone:     string
  email:     string
}

export interface DayAvailability {
  date:               string          // "YYYY-MM-DD"
  busySlots:          string[]        // slots fully blocked across all instructors
  hasInstructors:     boolean
  availableOnDay:     boolean
  assignedInstructor: AssignedInstructor | null
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

async function hasAnySessionOnDate(
  dateStr: string,
  instructorName: string
): Promise<boolean> {
  const formula = encodeURIComponent(
    `AND({Date}="${dateStr}",{Instructor Name}="${instructorName}")`
  )
  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${SESSIONS_TABLE}?filterByFormula=${formula}&fields%5B%5D=Date`

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${AIRTABLE_API_KEY}` },
    cache: "no-store",
  })
  if (!res.ok) return false
  const data = await res.json()
  console.log(`hasAnySessionOnDate(${dateStr}, ${instructorName}):`, JSON.stringify(data))
  return (data.records ?? []).length > 0
}

async function fetchInstructors(licenseType: string): Promise<Instructor[]> {
  const formula = encodeURIComponent(
    `AND({Active}=TRUE(), FIND("${licenseType}", ARRAYJOIN({License Types},","))>0)`
  )
  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${INSTRUCTORS_TABLE}?filterByFormula=${formula}`

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${AIRTABLE_API_KEY}` },
    cache: "no-store",
  })
  if (!res.ok) return []

  const data = await res.json()
  console.log("Airtable response:", JSON.stringify(data))
  return (data.records ?? []).map((r: any) => {
    const firstName = r.fields["First Name"] ?? ""
    const lastName  = r.fields["Last Name"]  ?? ""
    return {
      id:           r.id,
      name:         `${firstName} ${lastName}`.trim(),
      firstName,
      lastName,
      phone:        String(r.fields["Phone"] ?? ""),
      email:        r.fields["Email"] ?? "",
      licenseTypes: r.fields["License Types"] ?? [],
      workingDays:  r.fields["Working Days"]  ?? [],
    }
  })
}

async function fetchBusySlotsForInstructor(
  dateStr: string,
  instructorName: string
): Promise<string[]> {
  const formula = encodeURIComponent(
    `AND({Date}="${dateStr}",{Instructor Name}="${instructorName}")`
  )
  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${SESSIONS_TABLE}?filterByFormula=${formula}&fields%5B%5D=Time&fields%5B%5D=Duration`

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${AIRTABLE_API_KEY}` },
    cache: "no-store",
  })
  if (!res.ok) return []

  const data  = await res.json()
  const busy  = new Set<string>()

  for (const record of data.records ?? []) {
    const startTime   = String(record.fields["Time"]     ?? "")
    const durationRaw = String(record.fields["Duration"] ?? "1h")
    const hours       = parseInt(durationRaw.replace(/\D/g, ""), 10) || 1
    const startIndex  = WORKING_HOURS.indexOf(startTime)
    if (startIndex === -1) continue
    WORKING_HOURS.slice(startIndex, startIndex + hours).forEach((s) => busy.add(s))
  }

  return Array.from(busy)
}

/** Core logic shared between single-date and batch queries */
async function resolveDayAvailability(
  dateStr: string,
  instructors: Instructor[]
): Promise<DayAvailability> {
  if (instructors.length === 0) {
    return { date: dateStr, busySlots: [], hasInstructors: false, availableOnDay: false, assignedInstructor: null }
  }

  const dayLabel       = DAY_LABELS[new Date(dateStr + "T00:00:00").getDay()]
  const availableToday = instructors.filter(
    (i) => i.workingDays.length === 0 || i.workingDays.includes(dayLabel)
  )

  if (availableToday.length === 0) {
    return { date: dateStr, busySlots: [], hasInstructors: true, availableOnDay: false, assignedInstructor: null }
  }

  const perInstructor = await Promise.all(
  availableToday.map(async (instructor) => ({
    instructor,
    busy: await fetchBusySlotsForInstructor(dateStr, instructor.name),
  }))
  )

  const busySlots = WORKING_HOURS.filter((slot) =>
    perInstructor.every(({ busy }) => busy.includes(slot))
  )

  const allInstructorsBooked = perInstructor.every(({ busy }) =>
  busy.length >= WORKING_HOURS.length
  )

  const sorted = [...perInstructor].sort((a, b) => a.busy.length - b.busy.length)
  const { instructor: assigned } = sorted[0]

  return {
    date: dateStr,
    busySlots,
    hasInstructors:     true,
    availableOnDay:     !allInstructorsBooked,
    assignedInstructor: {
      firstName: assigned.firstName,
      lastName:  assigned.lastName,
      phone:     assigned.phone,
      email:     assigned.email,
    },
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Single-date availability — used when the user picks a date on the calendar.
 */
export async function getAvailableSlots(
  dateStr: string,
  packageCode: string
): Promise<DayAvailability> {
  const licenseType = LICENSE_TYPE_MAP[packageCode] ?? "Category B"
  const instructors = await fetchInstructors(licenseType)
  return resolveDayAvailability(dateStr, instructors)
}

/**
 * Batch availability — used by the auto-fill feature.
 *
 * Fetches instructors once, then resolves each date in parallel.
 * Returns one DayAvailability per requested date, in the same order.
 */
export async function getBatchAvailability(
  dates: string[],   // "YYYY-MM-DD"[]
  packageCode: string
): Promise<DayAvailability[]> {
  if (dates.length === 0) return []

  const licenseType = LICENSE_TYPE_MAP[packageCode] ?? "Category B"
  const instructors = await fetchInstructors(licenseType)   // single fetch for all dates

  // Resolve all dates concurrently
  const results = await Promise.all(
    dates.map((dateStr) => resolveDayAvailability(dateStr, instructors))
  )

  return results
}