export const SUCCESS_HOLD_MS = 1600;

export function decideDismiss(jobs) {
  if (!jobs.length) return "wait";
  if (jobs.every((job) => job.status === "done" && job.dismissDue)) {
    return "panel";
  }
  if (jobs.some((job) => job.status !== "done")) return "row";
  return "wait";
}
