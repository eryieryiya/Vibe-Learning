const TOUR_STORAGE_KEY = "vibe-tour-done";

/** 是否还没看过向导（首次进入自动播放） */
export function shouldAutoPlayTour(): boolean {
  try {
    return window.localStorage.getItem(TOUR_STORAGE_KEY) !== "1";
  } catch {
    return false;
  }
}

/** 标记向导已看过（跳过或走完都算） */
export function markTourDone(): void {
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, "1");
  } catch {
    /* 隐私模式下写不进去，本次会话不重复弹即可 */
  }
}
