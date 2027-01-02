import { cache } from "react";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/lib/db";

export const SESSION_COOKIE = "cfis_session";
const SESSION_DAYS = 30;

/** admin 管理員、staff 一般、viewer 只能看 */
export type Role = "admin" | "staff" | "viewer";

export interface CurrentUser {
  id: number;
  username: string;
  displayName: string;
  role: Role;
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// 資料庫只存 token 的 SHA-256，資料庫外洩也拿不到可用的 session
async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createSession(userId: number): Promise<void> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await getDb()
    .insert(schema.sessions)
    .values({ id: await hashToken(token), userId, expiresAt });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

// 版面和頁面都會問「現在是誰」；同一個請求只查一次
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [row] = await getDb()
    .select({
      id: schema.users.id,
      username: schema.users.username,
      displayName: schema.users.displayName,
      role: schema.users.role,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
    .where(
      and(
        eq(schema.sessions.id, await hashToken(token)),
        gt(schema.sessions.expiresAt, new Date()),
        eq(schema.users.active, true),
      ),
    )
    .limit(1);
  return row ?? null;
});

/** 頁面與 server action 用：沒登入就導到登入頁 */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export const VIEWER_ERROR = "你的帳號只能看，不能修改";

/**
 * 會寫資料的 server action 用。「只能看」的帳號回 null，action 要回 { ok: false, error: VIEWER_ERROR }。
 * 不用 throw：正式環境的 server action 丟錯誤，畫面拿不到訊息。
 */
export async function requireEditor(): Promise<CurrentUser | null> {
  const user = await requireUser();
  return user.role === "viewer" ? null : user;
}

/** 只有管理員能做的事（匯入、設定） */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "admin") throw new Error("只有管理員可以做這件事");
  return user;
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await getDb()
      .delete(schema.sessions)
      .where(eq(schema.sessions.id, await hashToken(token)));
  }
  store.delete(SESSION_COOKIE);
}
