import { BusyOverlay } from "@/components/busy";

// 換頁時，在資料從資料庫讀回來之前先顯示這個畫面。
// 沒有它的話，點了選單要等資料全部讀完畫面才會動，看起來像沒按到。
export default function Loading() {
  return (
    <>
      <div aria-hidden="true" className="flex max-w-[1280px] animate-pulse flex-col gap-3">
        <div className="h-11 rounded-lg bg-head" />
        <div className="h-64 rounded-xl border border-line bg-white" />
      </div>
      <BusyOverlay label="讀取資料中…" block={false} />
    </>
  );
}
