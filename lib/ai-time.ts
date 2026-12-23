// Reserve 30 seconds of the API route for file handling, database work and cleanup.
export const documentBudget = 270_000;
export const generationBudget = 95_000;
export function attemptLimit(task: string) {
  switch (task) {
    case "Lab":
    case "Prescription":
      return 120_000;
    case "Summary":
    case "Specialty":
      return 60_000;

    default:
      return 30_000;
  }
}
export function remainingAttempt(task: string, deadline: number) {
  return Math.min(attemptLimit(task), deadline - Date.now());
}
