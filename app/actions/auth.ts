"use server";

import { eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { createSession, destroySession } from "@/lib/auth/session";
import { LOCK_MINUTES, MAX_FAILED_LOGINS, lockRemainingMinutes, shouldLock } from "@/lib/auth/lockout";

export interface LoginState {
  error: string | null;
  /** 登入失敗時保留帳號，表單重設後不用重打 */
  username?: string;
}

/** 只允許站內路徑，避免登入後被導到外部網站 */
function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export async function login(_prev: LoginState, form: FormData): Promise<LoginState> {
  const username = String(form.get("username") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!username || !password) return { error: "請輸入帳號和密碼", username };

  const [user] = await getDb()
    .select({
      id: schema.users.id,
      passwordHash: schema.users.passwordHash,
      active: schema.users.active,
      failedLogins: schema.users.failedLogins,
      // 還要鎖幾秒，用資料庫的時鐘算，不受伺服器時區影響
      lockSeconds: sql<number | null>`timestampdiff(second, now(), ${schema.users.lockedUntil})`,
    })
    .from(schema.users)
    .where(eq(schema.users.username, username))
    .limit(1);

  // 連續錯太多次的帳號先鎖一段時間，擋掉一直試密碼的人（鎖定期間不驗密碼）
  const remaining = user ? lockRemainingMinutes(user.lockSeconds === null ? null : Number(user.lockSeconds)) : 0;
  if (remaining > 0) return { error: `密碼連續錯太多次，這個帳號暫時鎖住了。請 ${remaining} 分鐘後再試，或請管理員重設密碼。`, username };

  // 帳號不存在時也算一次雜湊，讓回應時間一致
  const ok = user
    ? await verifyPassword(password, user.passwordHash)
    : await verifyPassword(password, "pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
  if (user && !ok) {
    const lock = shouldLock(user.failedLogins);
    await getDb()
      .update(schema.users)
      .set(
        lock
          ? { failedLogins: 0, lockedUntil: sql`date_add(now(), interval ${LOCK_MINUTES} minute)` }
          : // 次數在資料庫裡加一，同時送出的多次嘗試不會互相蓋掉
            { failedLogins: sql`${schema.users.failedLogins} + 1` },
      )
      .where(eq(schema.users.id, user.id));
    if (lock) {
      return { error: `密碼連續錯了 ${MAX_FAILED_LOGINS} 次，這個帳號先鎖 ${LOCK_MINUTES} 分鐘。`, username };
    }
  }
  if (!user || !ok || !user.active) return { error: "帳號或密碼錯誤", username };

  if (user.failedLogins > 0 || user.lockSeconds !== null) {
    await getDb().update(schema.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, user.id));
  }
  await createSession(user.id);
  redirect(safeNext(form.get("next")));
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/login");
}
