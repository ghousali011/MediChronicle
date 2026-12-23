// Leave 25 seconds of the 120-second API route for uploads, database work and cleanup.
export const generationBudget = 95_000;
export function attemptLimit(task: string) {
  switch (task) {
    case "Lab":
    case "Summary":
    case "Specialty":
      return 60_000;
    case "Prescription":
      return 45_000;
    default:
      return 30_000;
  }
}
export function remainingAttempt(task: string, deadline: number) {
  return Math.min(attemptLimit(task), deadline - Date.now());
}
