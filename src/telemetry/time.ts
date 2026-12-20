/**
 * Exact RFC 3339 timestamps to 64-bit integer nanoseconds via `BigInt` (decision 0053 §3).
 *
 * `timeUnixNano` is never computed via floating-point multiplication (`Date.parse(...) * 1_000_000`), which drops
 * low-order nanosecond digits.
 */

const TIME = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/

const NANOS_PER_SECOND = 1_000_000_000n
const SECONDS_PER_DAY = 86_400n
const NANOS_PER_DAY = SECONDS_PER_DAY * NANOS_PER_SECOND

const INT64_MIN = -9_223_372_036_854_775_808n
const INT64_MAX = 9_223_372_036_854_775_807n

function daysFromCivil(year: number, month: number, day: number): number {
  const shifted = year - (month <= 2 ? 1 : 0)
  const era = Math.floor(shifted / 400)
  const yearOfEra = shifted - era * 400
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146_097 + dayOfEra - 719_468
}

function civilFromDays(days: number): { year: number; month: number; day: number } {
  const shifted = days + 719_468
  const era = Math.floor(shifted / 146_097)
  const dayOfEra = shifted - era * 146_097
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1_460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365)
  const year = yearOfEra + era * 400
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const monthPart = Math.floor((5 * dayOfYear + 2) / 153)
  const day = dayOfYear - Math.floor((153 * monthPart + 2) / 5) + 1
  const month = monthPart + (monthPart < 10 ? 3 : -9)
  return { year: year + (month <= 2 ? 1 : 0), month, day }
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function daysInMonth(year: number, month: number): number {
  const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return lengths[month - 1] ?? 0
}

/** True when `time` is a valid RFC 3339 instant within the signed 64-bit nanosecond range. */
export function isEventTime(time: unknown): time is string {
  if (typeof time !== "string") return false
  try {
    parseTimeToUnixNano(time)
    return true
  } catch {
    return false
  }
}

/** Parse an RFC 3339 instant (with up to 9 fractional digits) into exact nanoseconds since the Unix epoch. */
export function parseTimeToUnixNano(time: string): bigint {
  if (typeof time !== "string") throw new TypeError("telemetry: time is not text")
  const match = TIME.exec(time)
  if (match === null) throw new TypeError(`telemetry: "${time}" is not an RFC 3339 instant`)
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6])
  const fraction = match[7] ?? ""
  const sign = match[8]
  const offsetHour = Number(match[9] ?? "0")
  const offsetMinute = Number(match[10] ?? "0")

  if (month < 1 || month > 12) throw new TypeError(`telemetry: "${time}" names a month outside 1..12`)
  if (day < 1 || day > daysInMonth(year, month)) throw new TypeError(`telemetry: "${time}" names a non-existent calendar day`)
  if (hour > 23 || minute > 59 || second > 59) throw new TypeError(`telemetry: "${time}" names a non-existent time of day`)
  if (offsetHour > 23 || offsetMinute > 59) throw new TypeError(`telemetry: "${time}" names an invalid offset`)

  const offsetSeconds = sign === undefined ? 0 : (sign === "-" ? -1 : 1) * (offsetHour * 3_600 + offsetMinute * 60)
  const seconds = BigInt(daysFromCivil(year, month, day)) * SECONDS_PER_DAY + BigInt(hour * 3_600 + minute * 60 + second - offsetSeconds)
  const nanos = BigInt(fraction.padEnd(9, "0") || "0")
  const total = seconds * NANOS_PER_SECOND + nanos
  if (total < INT64_MIN || total > INT64_MAX) throw new TypeError(`telemetry: "${time}" exceeds the signed 64-bit nanosecond range`)
  return total
}

function floorDiv(value: bigint, divisor: bigint): bigint {
  const quotient = value / divisor
  return value % divisor < 0n ? quotient - 1n : quotient
}

/** Convert an exact nanosecond epoch timestamp into canonical RFC 3339 UTC text. */
export function unixNanoToTime(nanos: bigint): string {
  const days = floorDiv(nanos, NANOS_PER_DAY)
  const rest = nanos - days * NANOS_PER_DAY
  const seconds = rest / NANOS_PER_SECOND
  const fraction = rest % NANOS_PER_SECOND
  const { year, month, day } = civilFromDays(Number(days))
  const hour = Number(seconds / 3_600n)
  const minute = Number((seconds % 3_600n) / 60n)
  const second = Number(seconds % 60n)
  const pad = (value: number, width: number) => String(value).padStart(width, "0")
  const fractionText = fraction === 0n ? "" : `.${pad(Number(fraction), 9).replace(/0+$/u, "")}`
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}T${pad(hour, 2)}:${pad(minute, 2)}:${pad(second, 2)}${fractionText}Z`
}

/** True when `value` is a canonical unsigned decimal string representing an int64 nanosecond count. */
export function isUnixNanoText(value: unknown): value is string {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]*)$/.test(value)) return false
  return BigInt(value) <= INT64_MAX
}
