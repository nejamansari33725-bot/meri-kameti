/**
 * Generate dynamic year options from startYear (2024) through (currentYear + 2)
 * so new years are included automatically without manual updates.
 */
export function getYearOptions(startYear = 2024) {
  const currentYear = new Date().getFullYear()
  const endYear = Math.max(startYear, currentYear + 2)
  const years = []
  for (let y = startYear; y <= endYear; y++) {
    years.push(y)
  }
  return years
}
