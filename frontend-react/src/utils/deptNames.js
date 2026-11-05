// Canonical department code -> full college name (mirrors backend/routers/dev_router.py's DEPARTMENTS).
export const DEPT_NAMES = {
  CAFA: 'College of Architecture and Fine Arts',
  CAS: 'College of Arts and Sciences',
  CBA: 'College of Business and Accountancy',
  CCMS: 'College of Computing and Multimedia Studies',
  CCJC: 'College of Criminal Justice and Criminology',
  CED: 'College of Education',
  CENG: 'College of Engineering',
  CIHTM: 'College of International Hospitality and Tourism Management',
  CME: 'College of Maritime Education',
  CNAHS: 'College of Nursing and Allied Health Sciences',
}

export function getDeptName(code) {
  if (!code) return ''
  return DEPT_NAMES[code.toUpperCase()] || code.toUpperCase()
}
