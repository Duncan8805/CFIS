"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { scanNotice } from "@/app/actions/scan";
import { buttonClass } from "@/components/page-header";
import type { FarmerDto } from "@/lib/data/farmers";
import type { GrainPatch, GrainRecordDto } from "@/lib/grain/fields";
import { toHalfWidth } from "@/lib/text/halfwidth";
import { checkPatch, type Check, type NoticeReview } from "@/lib/scan/notice";

/** 照片縮到長邊這麼多像素再送出：表格的字夠清楚，檔案也不會太大 */
const MAX_EDGE = 1600;
/** 伺服器一次最多收 1 MB；照片編碼後要比這個小，留一點給其他資料 */
const MAX_DATA_URL_LENGTH = 900_000;

type Step =
  | { kind: "capture" }
  | { kind: "reading"; photo: string }
  | { kind: "review"; photo: string; review: NoticeReview }
  | { kind: "error"; photo: string | null; message: string };

/** 把照片（相機畫面或選的檔案）縮小成 JPEG，回傳 data URL */
function toJpeg(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  // 細節多的照片檔案比較大：畫質逐步降低，直到小於伺服器的上限
  let url = "";
  for (const quality of [0.85, 0.75, 0.65, 0.55]) {
    url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= MAX_DATA_URL_LENGTH) break;
  }
  return url;
}

async function fileToJpeg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    return toJpeg(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

/** 表單上的欄位：都用文字存，送出前再轉數字 */
interface Form {
  name: string;
  fileNo: string;
  code: string;
  phone: string;
  address: string;
  fen: string;
  planKg: string;
  guideKg: string;
}

const toForm = (p: GrainPatch): Form => ({
  name: p.name ?? "",
  fileNo: p.fileNo ?? "",
  code: p.code ?? "",
  phone: p.phone ?? "",
  address: p.address ?? "",
  fen: p.fen === null || p.fen === undefined ? "" : String(p.fen),
  planKg: p.planKg === null || p.planKg === undefined ? "" : String(p.planKg),
  guideKg: p.guideKg === null || p.guideKg === undefined ? "" : String(p.guideKg),
});

/** 表單轉回公糧資料；數字欄打不是數字的，回傳錯誤訊息 */
function fromForm(f: Form): { patch: GrainPatch; error: string | null } {
  const t = (s: string) => toHalfWidth(s).trim();
  const num = (s: string, label: string, int: boolean): number | null | string => {
    const v = t(s).replace(/,/g, "");
    if (!v) return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || (int && !Number.isInteger(n))) return `${label}要填${int ? "整數" : "數字"}`;
    return n;
  };
  const fen = num(f.fen, "核定面積", false);
  const planKg = num(f.planKg, "計畫收購", true);
  const guideKg = num(f.guideKg, "輔導收購", true);
  const error = [fen, planKg, guideKg].find((v): v is string => typeof v === "string") ?? null;
  const asNum = (v: number | null | string) => (typeof v === "number" ? v : null);
  return {
    error,
    patch: {
      name: t(f.name),
      fileNo: t(f.fileNo).toUpperCase() || null,
      code: t(f.code) || null,
      phone: t(f.phone) || null,
      address: t(f.address) || null,
      fen: asNum(fen),
      planKg: asNum(planKg),
      guideKg: asNum(guideKg),
    },
  };
}

/**
 * 拍照辨識核定通知單：
 *   拍照（相機）或選照片 → 交給 AI 讀欄位 → 使用者對照照片確認、修改 → 新增一筆
 * 不會自動存；一定要按「新增這一筆」。新增完可以直接拍下一張。
 */
export function ScanNotice({
  open,
  onClose,
  siteName,
  records,
  farmers,
  create,
}: {
  open: boolean;
  onClose: () => void;
  siteName: string;
  /** 這個收購點目前的資料：檢查是不是已經有同一位農民 */
  records: GrainRecordDto[];
  farmers: FarmerDto[];
  /** 新增一筆；回傳錯誤訊息（成功時為 null） */
  create: (patch: GrainPatch) => Promise<string | null>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ kind: "capture" });
  const [camera, setCamera] = useState<"starting" | "on" | "unavailable">("starting");
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [zoom, setZoom] = useState(false);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    if (streamRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) return setCamera("unavailable");
    setCamera("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // 手機用後鏡頭；解析度要求高一點，表格的小字才拍得清楚
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCamera("on");
    } catch {
      // 沒有相機、或使用者不允許：改用「選擇照片」
      setCamera("unavailable");
    }
  }, []);

  // 打開／關閉對話框
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setStep({ kind: "capture" });
      setAdded([]);
    }
    if (!open && dialog.open) dialog.close();
    if (!open) stopCamera();
  }, [open, stopCamera]);

  // 在拍照那一步才開相機，其他步驟關掉（省電，也不會一直亮著相機燈）
  useEffect(() => {
    if (open && step.kind === "capture") void startCamera();
    else stopCamera();
  }, [open, step.kind, startCamera, stopCamera]);

  useEffect(() => stopCamera, [stopCamera]);

  const read = useCallback(async (photo: string) => {
    setStep({ kind: "reading", photo });
    setSaveError(null);
    const base64 = photo.slice(photo.indexOf(",") + 1);
    const r = await scanNotice(base64, "image/jpeg").catch(() => ({
      ok: false as const,
      error: "連不到伺服器，請檢查網路後再試",
    }));
    if (!r.ok) return setStep({ kind: "error", photo, message: r.error });
    setForm(toForm(r.data.patch));
    setStep({ kind: "review", photo, review: r.data });
  }, []);

  const snap = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    void read(toJpeg(video, video.videoWidth, video.videoHeight));
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      void read(await fileToJpeg(file));
    } catch {
      setStep({ kind: "error", photo: null, message: "這個檔案打不開，請選一般的照片（JPG、PNG）" });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const parsed = useMemo(() => (form ? fromForm(form) : null), [form]);
  const checks: Check[] = useMemo(() => {
    if (step.kind !== "review" || !parsed) return [];
    return [...step.review.photoChecks, ...checkPatch(parsed.patch, step.review.perHa)];
  }, [step, parsed]);

  // 名冊、這個收購點裡有沒有同一位農民
  const fileNo = parsed?.patch.fileNo ?? null;
  const inRoster = fileNo ? farmers.find((f) => f.fileNo === fileNo) : undefined;
  const duplicate = fileNo ? records.find((r) => r.fileNo === fileNo) : undefined;

  const save = async () => {
    if (!parsed || parsed.error) return;
    if (checks.some((c) => c.severity === "error") && !confirm("還有紅色的問題沒處理，確定要新增嗎？")) return;
    if (duplicate && !confirm(`這個收購點已經有檔號 ${fileNo}（${duplicate.name || "沒有姓名"}）了，還是要再新增一筆嗎？`)) return;
    setSaving(true);
    setSaveError(null);
    const error = await create(parsed.patch);
    setSaving(false);
    if (error) return setSaveError(error);
    setAdded((a) => [...a, parsed.patch.name || "（沒有姓名）"]);
    setForm(null);
    setStep({ kind: "capture" });
  };

  const field = (key: keyof Form, label: string, opts: { wide?: boolean; numeric?: boolean } = {}) =>
    form && (
      <label className={`flex min-w-0 flex-col gap-1 text-[14px] text-ink-2 ${opts.wide ? "sm:col-span-2" : ""}`}>
        {label}
        <input
          value={form[key]}
          inputMode={opts.numeric ? "decimal" : undefined}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          className={`min-h-11 rounded-[4px] border border-field bg-white px-3 text-[16px] text-ink focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30 ${opts.numeric ? "tabular text-right" : ""}`}
        />
      </label>
    );

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="scan-h"
      className="m-auto w-[min(1100px,calc(100vw-16px))] max-w-none rounded-[4px] border border-line bg-white p-0 text-ink backdrop:bg-black/50"
    >
      <header className="flex items-center gap-3 border-b border-line bg-head px-4 py-2.5">
        <h2 id="scan-h" className="flex-1 text-[17px] font-bold">
          拍照辨識核定通知單・{siteName}
        </h2>
        {added.length > 0 && <span className="text-[14px] text-brand-700">已新增 {added.length} 筆</span>}
        <button type="button" onClick={onClose} className="min-h-11 rounded-[4px] border border-field bg-white px-3 text-[15px] hover:border-brand-600">
          {added.length ? "完成" : "關閉"}
        </button>
      </header>

      <div className="max-h-[calc(100dvh-120px)] overflow-y-auto p-4">
        {step.kind === "capture" && (
          <div className="flex flex-col gap-3">
            {added.length > 0 && (
              <p role="status" className="rounded-[4px] border border-brand-600 bg-brand-50 px-3 py-2 text-[15px]">
                已新增「{added[added.length - 1]}」。可以拍下一張。
              </p>
            )}
            <p className="text-[15px] text-ink-2">
              單子放平、光線充足，整張表格都要入鏡；橡皮筋先拿掉，字比較不會被壓到。
            </p>
            {camera !== "unavailable" && (
              <div className="relative overflow-hidden rounded-[4px] bg-black">
                <video ref={videoRef} playsInline muted className="mx-auto max-h-[60dvh] w-full object-contain" />
                {camera === "starting" && (
                  <p className="absolute inset-0 flex items-center justify-center text-[15px] text-white">開啟相機中…（瀏覽器問要不要允許相機時，請按允許）</p>
                )}
              </div>
            )}
            {camera === "unavailable" && (
              <p className="rounded-[4px] border border-warn-line bg-warn-50 px-3 py-2 text-[15px]">
                這台裝置沒有相機，或沒有允許使用相機。可以按「選擇照片」，用手機拍好的照片。
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {camera === "on" && (
                <button type="button" onClick={snap} className={buttonClass.primary}>
                  拍照
                </button>
              )}
              <button type="button" onClick={() => fileRef.current?.click()} className={buttonClass.secondary}>
                選擇照片
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void pickFile(e.target.files?.[0])}
              />
            </div>
          </div>
        )}

        {step.kind === "reading" && (
          <div className="flex flex-col items-center gap-3 py-6">
            <img src={step.photo} alt="拍到的單子" className="max-h-[50dvh] rounded-[4px] border border-line" />
            <p role="status" className="flex items-center gap-2 text-[16px] text-ink-2">
              <span aria-hidden="true" className="size-5 animate-spin rounded-full border-2 border-line border-t-brand-600" />
              辨識中…大約要幾秒鐘
            </p>
          </div>
        )}

        {step.kind === "error" && (
          <div className="flex flex-col gap-3">
            {step.photo && <img src={step.photo} alt="拍到的單子" className="mx-auto max-h-[40dvh] rounded-[4px] border border-line" />}
            <p role="alert" className="rounded-[4px] border border-red-700 bg-red-50 px-3 py-2 text-[15px] text-red-800">
              {step.message}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setStep({ kind: "capture" })} className={buttonClass.primary}>
                重拍
              </button>
              {step.photo && (
                <button type="button" onClick={() => void read(step.photo!)} className={buttonClass.secondary}>
                  同一張再試一次
                </button>
              )}
            </div>
          </div>
        )}

        {step.kind === "review" && form && parsed && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => setZoom((z) => !z)} className="block" aria-label={zoom ? "縮小照片" : "放大照片"}>
                <img
                  src={step.photo}
                  alt="拍到的單子"
                  className={`w-full rounded-[4px] border border-line ${zoom ? "" : "max-h-[60dvh] object-contain"}`}
                />
              </button>
              <p className="text-[13px] text-muted">點照片可以放大。請對照照片，確認右邊每一格都對。</p>
            </div>

            <div className="flex flex-col gap-3">
              {checks.length > 0 && (
                <ul className="flex flex-col gap-1 text-[14px]">
                  {checks.map((c, i) => (
                    <li
                      key={i}
                      className={`rounded-[4px] border px-3 py-1.5 ${c.severity === "error" ? "border-red-700 bg-red-50 text-red-800" : "border-warn-line bg-warn-50 text-ink"}`}
                    >
                      {c.message}
                    </li>
                  ))}
                </ul>
              )}
              {checks.length === 0 && (
                <p className="rounded-[4px] border border-brand-600 bg-brand-50 px-3 py-1.5 text-[14px]">
                  面積和計畫、輔導數量驗算對得上。還是請看一下姓名、檔號、地址有沒有讀錯。
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {field("name", "姓名")}
                {field("fileNo", "檔號")}
                {field("code", "編號（預定清冊編號）")}
                {field("phone", "電話（手寫，請特別確認）")}
                {field("address", "地址", { wide: true })}
                {field("fen", "核定面積（稉，公頃）", { numeric: true })}
                <div />
                {field("planKg", "計畫收購（公斤）", { numeric: true })}
                {field("guideKg", "輔導收購（公斤）", { numeric: true })}
              </div>

              {inRoster && (
                <p className="text-[14px] text-ink-2">
                  名冊上已有檔號 {fileNo}：{inRoster.name}
                  {inRoster.name !== parsed.patch.name && <b className="text-warn-700">（姓名跟單子不同，請確認）</b>}
                  。新增後會連到這位農民。
                </p>
              )}
              {fileNo && !inRoster && <p className="text-[14px] text-ink-2">名冊還沒有檔號 {fileNo}，新增後會自動加進名冊。</p>}
              {duplicate && (
                <p className="rounded-[4px] border border-warn-line bg-warn-50 px-3 py-1.5 text-[14px]">
                  這個收購點已經有檔號 {fileNo} 的資料（{duplicate.name || "沒有姓名"}），可能重複了。
                </p>
              )}
              {parsed.error && <p role="alert" className="text-[14px] text-red-700">{parsed.error}</p>}
              {saveError && <p role="alert" className="text-[14px] text-red-700">{saveError}</p>}

              <div className="flex flex-wrap gap-2 border-t border-line-soft pt-3">
                <button type="button" onClick={save} disabled={saving || !!parsed.error} className={buttonClass.primary}>
                  {saving ? "新增中…" : "新增這一筆"}
                </button>
                <button type="button" onClick={() => setStep({ kind: "capture" })} disabled={saving} className={buttonClass.secondary}>
                  不要這張，重拍
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
