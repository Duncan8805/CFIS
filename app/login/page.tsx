import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { ClearPageCache } from "@/components/clear-page-cache";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "登入" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const { next } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-chrome px-4">
      <ClearPageCache />
      <div className="w-full max-w-sm rounded-2xl bg-white p-7 shadow-[0_12px_40px_rgba(0,0,0,0.25)]">
        <div className="mb-6 flex items-center gap-3">
          <img src="/icons/icon-192.png" alt="" className="size-14 rounded-xl" />
          <div>
            <h1 className="text-[22px] font-bold">長富整合平台</h1>
            <p className="text-[15px] text-muted">請登入</p>
          </div>
        </div>
        <LoginForm next={next ?? ""} />
      </div>
    </main>
  );
}
