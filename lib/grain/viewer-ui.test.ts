import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// 公糧表畫面：「扣」是打勾；「只能看」沒有任何可以改的東西
vi.mock("@/app/actions/grain", () => ({}));
vi.mock("@/app/actions/scan", () => ({}));
// next/* 平常由 vinext 外掛提供，測試裡換成假的
vi.mock("next/navigation", () => ({}));
vi.mock("next/link", () => ({ default: () => null }));

import { GrainCards } from "@/app/(app)/grain/grain-cards";
import { GrainGrid } from "@/app/(app)/grain/grain-grid";
import { calcGrain } from "@/lib/calc";
import type { GrainRecordDto } from "@/lib/grain/fields";

const record: GrainRecordDto = {
  id: 1, seq: 1, farmerId: null, fileNo: null, code: null, name: "王小明", phone: null, address: null,
  kg: 1000, planKg: null, guideKg: null, fen: 0.5, deposit: null, collectOverride: "5/24扣", roundingMode: null,
};

const html = (canEdit: boolean, empty = false, filtered = false) =>
  renderToStaticMarkup(
    createElement(GrainGrid, {
      rows: empty ? [] : [{ record, calc: calcGrain(record), saving: false }],
      canEdit,
      filtered,
      save: async () => null,
      add: async () => null,
      adding: false,
      remove: async () => false,
      focusId: null,
      onFocused: () => {},
    }),
  );

const cards = {
  rows: [],
  canEdit: true,
  save: async () => null,
  add: async () => null,
  adding: false,
  remove: async () => false,
  preview: calcGrain,
};

describe("公糧表", () => {
  it("扣是打勾的格子，旁邊顯示原文字", () => {
    const out = html(true);
    const box = out.match(/<input type="checkbox"[^>]*>/)![0];
    expect(box).toContain('aria-label="第 1 列 王小明 扣"');
    expect(box).toContain("checked");
    expect(box).toContain('data-r="0"');
    expect(out).toContain("5/24扣</span>");
    expect(out).toContain("新增一筆");
  });

  it("沒有資料時寫清楚；搜尋不到不算", () => {
    for (const canEdit of [true, false]) expect(html(canEdit, true)).toContain("這個收購點還沒有資料");
    expect(html(true, true, true)).not.toContain("這個收購點還沒有資料");
    expect(renderToStaticMarkup(createElement(GrainCards, { ...cards, filtered: false }))).toContain("這個收購點還沒有資料");
    expect(renderToStaticMarkup(createElement(GrainCards, { ...cards, filtered: true }))).not.toContain("這個收購點還沒有資料");
  });

  it("只能看：沒有輸入框、新增、刪除，打勾不能按", () => {
    const out = html(false);
    expect(out.match(/<input[^>]*>/g)).toHaveLength(1);
    expect(out).toMatch(/<input type="checkbox"[^>]*disabled/);
    expect(out).not.toContain("<button");
    expect(out).toContain("王小明");
  });
});
