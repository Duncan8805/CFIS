// 登入鎖定：同一個帳號密碼連續錯太多次，就鎖一段時間。
// 鎖到幾點、還剩幾秒都由資料庫用自己的時鐘算（見 app/actions/auth.ts），這裡只放規則。

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

/** 剩下的秒數換成要顯示的分鐘（無條件進位）；沒有鎖定或已經過了就是 0 */
export function lockRemainingMinutes(remainingSeconds: number | null): number {
  return remainingSeconds && remainingSeconds > 0 ? Math.ceil(remainingSeconds / 60) : 0;
}

/** 又錯一次之後要不要鎖定；failedLogins 是這次失敗「之前」的次數 */
export function shouldLock(failedLogins: number): boolean {
  return failedLogins + 1 >= MAX_FAILED_LOGINS;
}
