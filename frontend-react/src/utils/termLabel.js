const SEM_NAMES = { 1: '1st Semester', 2: '2nd Semester', 3: 'Summer' }

// Label for the dashboard header, taken from the most recent schedule run.
// No run yet (new system, or runs cleared) -> "No semester yet".
export function termLabel(run) {
  if (!run || !SEM_NAMES[run.semester]) return 'No semester yet'
  const m = /^(\d{4})-(\d{2})/.exec(String(run.created_at || ''))
  if (!m) return SEM_NAMES[run.semester]
  const year = +m[1], month = +m[2]
  // School year runs roughly June -> May; a Summer term held in June/July still belongs to the year that just ended.
  const startYear = (month >= 6 && !(run.semester === 3 && month <= 7)) ? year : year - 1
  return `${SEM_NAMES[run.semester]} – SY ${startYear}-${startYear + 1}`
}