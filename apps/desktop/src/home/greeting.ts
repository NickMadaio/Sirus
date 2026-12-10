/** What the home screen says about the sky. Pure, so the clock and the store stay outside. */

export interface SkyCounts {
  /** Stars on the map (projects with chats, plus folders). */
  readonly projects: number
  /** Stars that are running or waiting on you. */
  readonly lit: number
  /** Chats waiting on you. */
  readonly waiting: number
}

export interface SkyStatus {
  /** The eyebrow's first part: "Evening sky". */
  readonly phase: string
  readonly headline: string
  readonly sub: string
  /** Something needs the user: the sub line turns gold. */
  readonly waiting: boolean
}

/** The sky's name for an hour of the day (0-23). */
export function skyPhase(hour: number): string {
  if (hour >= 5 && hour <= 10) return 'Dawn sky'
  if (hour >= 11 && hour <= 17) return 'Day sky'
  if (hour >= 18 && hour <= 22) return 'Evening sky'
  return 'Late sky'
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']

function litHeadline(lit: number): string {
  if (lit === 0) return 'The sky is clear.'
  const count = WORDS[lit] ?? String(lit)
  return lit === 1 ? `${count} star is lit.` : `${count} stars are lit.`
}

function waitingLine(waiting: number): string {
  if (waiting === 0) return 'Nothing needs you.'
  return waiting === 1 ? '1 is waiting on you.' : `${String(waiting)} are waiting on you.`
}

/** The headline and its second line, from what is actually going on. */
export function skyStatus(hour: number, counts: SkyCounts): SkyStatus {
  const phase = skyPhase(hour)
  if (counts.projects === 0) {
    return {
      phase,
      headline: 'A clear sky.',
      sub: 'Add a folder and SIRUS lights its first star.',
      waiting: false,
    }
  }
  return {
    phase,
    headline: litHeadline(counts.lit),
    sub: waitingLine(counts.waiting),
    waiting: counts.waiting > 0,
  }
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Evening sky · Thu 10 Dec · 3 active". The date is the user's own, in a fixed format. */
export function skyEyebrow(phase: string, date: Date, lit: number): string {
  const day = `${DAYS[date.getDay()] ?? ''} ${String(date.getDate())} ${MONTHS[date.getMonth()] ?? ''}`
  return [phase, day, ...(lit > 0 ? [`${String(lit)} active`] : [])].join(' · ')
}
