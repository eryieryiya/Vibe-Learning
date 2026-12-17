import { describe, expect, it } from "vitest";
import { masteryOfRecord } from "@/features/topics/mastery";
import type { Doubt, DoubtStatus, ReviewEntry } from "@/types/common";

function review(finalScore: number): ReviewEntry {
  return {
    at: 0,
    qIndex: 0,
    answer: "",
    round: 1,
    auto: null,
    selfScore: null,
    override: false,
    finalScore,
    source: "self",
  };
}

function doubt(status: DoubtStatus): Doubt {
  return {
    id: `d-${status}`,
    text: "",
    source: "user",
    page: null,
    term: "",
    status,
    at: 0,
    resolution: "",
    by: "user",
  };
}

describe("掌握度判定", () => {
  it("没有自测记录 → 学过未测", () => {
    expect(masteryOfRecord({ reviews: [], doubts: [doubt("open")] })).toBe("new");
    expect(masteryOfRecord(null)).toBe("new");
  });

  it("有未决或追查中的疑点 → 巩固中，不判已掌握", () => {
    expect(masteryOfRecord({ reviews: [review(3), review(3)], doubts: [doubt("open")] })).toBe(
      "learning",
    );
    expect(
      masteryOfRecord({ reviews: [review(3), review(3)], doubts: [doubt("investigating")] }),
    ).toBe("learning");
  });

  it("已关闭的疑点不影响判定", () => {
    expect(
      masteryOfRecord({ reviews: [review(3), review(3)], doubts: [doubt("resolved")] }),
    ).toBe("mastered");
  });

  it("最近三次平均分：≥ 2.5 已掌握，≥ 1.5 巩固中，其余薄弱", () => {
    expect(masteryOfRecord({ reviews: [review(3), review(2)] })).toBe("mastered");
    expect(masteryOfRecord({ reviews: [review(3), review(2), review(3)] })).toBe("mastered");
    expect(masteryOfRecord({ reviews: [review(2), review(2)] })).toBe("learning");
    expect(masteryOfRecord({ reviews: [review(1), review(2)] })).toBe("learning");
    expect(masteryOfRecord({ reviews: [review(1), review(1)] })).toBe("weak");
    expect(masteryOfRecord({ reviews: [review(0)] })).toBe("weak");
  });

  it("只取最近三次", () => {
    const reviews = [review(0), review(0), review(0), review(3), review(3), review(3)];

    expect(masteryOfRecord({ reviews })).toBe("mastered");
  });
});
