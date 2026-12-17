import type { Mastery, TopicRecord } from "@/types/common";

/**
 * 话题掌握度，规则与后端 store.Mastery 一致：
 * 没自测过 → 学过未测；有未决或追查中的疑点 → 巩固中（任何情况下都不判已掌握）；
 * 否则看最近三次自测的平均分：≥ 2.5 已掌握，≥ 1.5 巩固中，其余薄弱。
 */
export function masteryOfRecord(
  record: Pick<TopicRecord, "reviews" | "doubts"> | null | undefined,
): Mastery {
  const reviews = Array.isArray(record?.reviews) ? record.reviews : [];
  if (reviews.length === 0) return "new";

  const recent = reviews.slice(-3);
  let sum = 0;
  let scored = 0;
  for (const review of recent) {
    const score = review?.finalScore;
    if (typeof score === "number" && Number.isFinite(score)) {
      sum += score;
      scored += 1;
    }
  }

  const doubts = Array.isArray(record?.doubts) ? record.doubts : [];
  const unresolved = doubts.some(
    (doubt) => doubt?.status === "open" || doubt?.status === "investigating",
  );
  if (unresolved) return "learning";

  const average = scored > 0 ? sum / scored : 0;
  if (average >= 2.5) return "mastered";
  if (average >= 1.5) return "learning";
  return "weak";
}
