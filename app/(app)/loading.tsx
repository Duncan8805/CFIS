// 換頁時，在資料從資料庫讀回來之前先顯示這個畫面。
// 沒有它的話，點了選單要等資料全部讀完畫面才會動，看起來像沒按到。
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="flex max-w-[1280px] flex-col gap-4">
      <div className="flex items-center gap-3 py-1 text-[16px] text-ink-2">
        <span aria-hidden="true" className="size-5 shrink-0 animate-spin rounded-full border-2 border-line border-t-brand-600" />
        讀取資料中…
      </div>
      <div aria-hidden="true" className="flex animate-pulse flex-col gap-3">
        <div className="h-11 rounded-[4px] bg-head" />
        <div className="h-64 rounded-[4px] border border-line bg-white" />
      </div>
    </div>
  );
}
