// 公糧存檔前的畫面邏輯：從名冊、面積自動帶入，以及手機版「下次要再送」的欄位。

import type { FarmerDto } from "@/lib/data/farmers";
import { suggestPlanGuide, type EditableField, type GrainPatch, type GrainRecordDto } from "./fields";

export interface AutoFillSources {
  byFileNo: Map<string, FarmerDto>;
  byName: Map<string, FarmerDto>;
  planKgPerHa: number | null;
  guideKgPerHa: number | null;
}

/**
 * 在使用者改的欄位上，加上可以自動帶入的欄位。只有值真的和目前不同才帶：
 * 沒存到之後把原值再送一次時，不可以順便改到別的欄位。
 */
export function autoFill(
  current: GrainRecordDto,
  input: GrainPatch,
  { byFileNo, byName, planKgPerHa, guideKgPerHa }: AutoFillSources,
): { patch: GrainPatch; message: string | null } {
  let patch = { ...input };
  let message: string | null = null;
  const blank = (k: "name" | "phone" | "address") => patch[k] === undefined && !current[k];

  // 打了檔號 → 從名冊帶出姓名、電話、地址（只補空白的，不蓋掉已經填的）
  if (patch.fileNo && patch.fileNo !== current.fileNo) {
    const f = byFileNo.get(patch.fileNo);
    if (f) {
      if (blank("name") && f.name) patch.name = f.name;
      if (blank("phone") && f.phone) patch.phone = f.phone;
      if (blank("address") && f.address) patch.address = f.address;
      const name = patch.name ?? current.name;
      if (name && f.name && name !== f.name) message = `名冊上 ${patch.fileNo} 是「${f.name}」，這一筆寫的是「${name}」，請確認`;
    } else {
      message = `名冊還沒有 ${patch.fileNo}，存檔後會自動加進名冊`;
    }
  }
  // 打了姓名、電話地址又是空的 → 從名冊帶出來
  if (patch.name && patch.name !== current.name && blank("phone") && blank("address")) {
    const f = byName.get(patch.name);
    if (f) patch = { ...patch, phone: f.phone, address: f.address };
  }
  // 打了核定面積、計畫輔導都還空著 → 依這一期每公頃的收購量先算出建議數量
  if (
    patch.fen &&
    patch.fen !== current.fen &&
    current.planKg === null &&
    current.guideKg === null &&
    patch.planKg === undefined &&
    patch.guideKg === undefined
  ) {
    patch = { ...patch, ...suggestPlanGuide(patch.fen, planKgPerHa, guideKgPerHa) };
  }
  return { patch, message };
}

/**
 * 手機編輯視窗存檔失敗後，哪些欄位下次一定要再送。
 * - uncertain（不知道有沒有存到，例如網路斷了）：這次送的欄位都記下來
 * - 伺服器明確拒絕或格式錯誤：不記；改回原值的欄位也不用再送
 */
export function markUnsure(
  unsure: Set<EditableField>,
  sent: [EditableField, string][],
  initial: Record<EditableField, string>,
  uncertain: boolean,
): void {
  for (const [field, value] of sent) {
    if (uncertain) unsure.add(field);
    else if (value === initial[field]) unsure.delete(field);
  }
}
