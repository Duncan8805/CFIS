import { describe, expect, it } from "vitest";
import { MAX_FAILED_LOGINS, lockRemainingMinutes, shouldLock } from "./lockout";

describe("登入鎖定", () => {
  it("沒有鎖定、或鎖定時間已過，都可以登入", () => {
    expect(lockRemainingMinutes(null)).toBe(0);
    expect(lockRemainingMinutes(0)).toBe(0);
    expect(lockRemainingMinutes(-30)).toBe(0);
  });

  it("還在鎖定時回傳剩下幾分鐘（無條件進位）", () => {
    expect(lockRemainingMinutes(1)).toBe(1);
    expect(lockRemainingMinutes(60)).toBe(1);
    expect(lockRemainingMinutes(61)).toBe(2);
    expect(lockRemainingMinutes(900)).toBe(15);
  });

  it("前 4 次錯不鎖，第 5 次錯就鎖", () => {
    for (let n = 0; n < MAX_FAILED_LOGINS - 1; n++) expect(shouldLock(n)).toBe(false);
    expect(shouldLock(MAX_FAILED_LOGINS - 1)).toBe(true);
  });
});
