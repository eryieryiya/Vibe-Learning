import type { Mastery } from "@/types/common";

/** 掌握度顺序：与后端 store.Mastery 的取值一致 */
export const MASTERY_ORDER: readonly Mastery[] = ["none", "new", "weak", "learning", "mastered"];

/** 掌握度文案：灰未学 / 蓝学过未测 / 红薄弱 / 黄巩固中 / 绿已掌握 */
export const MASTERY_LABEL: Record<Mastery, string> = {
  none: "未学",
  new: "学过未测",
  weak: "薄弱",
  learning: "巩固中",
  mastered: "已掌握",
};

/** 掌握度前景色 token（边框、圆点、文字） */
export const MASTERY_COLOR_VAR: Record<Mastery, string> = {
  none: "var(--mastery-none)",
  new: "var(--mastery-new)",
  weak: "var(--mastery-weak)",
  learning: "var(--mastery-learning)",
  mastered: "var(--mastery-mastered)",
};

/** 掌握度底色 token（徽章、节点底） */
export const MASTERY_SOFT_VAR: Record<Mastery, string> = {
  none: "var(--mastery-none-soft)",
  new: "var(--mastery-new-soft)",
  weak: "var(--mastery-weak-soft)",
  learning: "var(--mastery-learning-soft)",
  mastered: "var(--mastery-mastered-soft)",
};
