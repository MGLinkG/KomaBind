import { describe, expect, it } from "vitest";
import {
  MAX_TOASTS,
  dismissToast,
  enqueueToast,
  toastMergeKey,
  type ToastLike,
} from "./toastQueue";

let seq = 0;
function toast(kind: "ok" | "err", text: string): ToastLike {
  seq += 1;
  return { id: `t${seq}`, kind, text };
}

describe("提示条队列规则", () => {
  it("上限默认为 3，超出时挤掉最旧的并返回被移除项", () => {
    expect(MAX_TOASTS).toBe(3);
    let list: ToastLike[] = [];
    for (let i = 1; i <= 4; i++) {
      const r = enqueueToast(list, toast("ok", `提示${i}`));
      list = r.list;
      if (i <= 3) expect(r.removed).toEqual([]);
      else expect(r.removed.map((x) => x.text)).toEqual(["提示1"]);
    }
    expect(list.map((x) => x.text)).toEqual(["提示2", "提示3", "提示4"]);
  });

  it("相同类型与文案合并为最新一条，并移除旧的重复项", () => {
    const first = toast("ok", "已将 1 页移入「第一话」");
    const other = toast("ok", "已重命名为「a」");
    const second = toast("ok", "已将 1 页移入「第一话」");
    const r = enqueueToast([first, other], second);
    expect(r.list.map((x) => x.id)).toEqual([other.id, second.id]);
    expect(r.removed.map((x) => x.id)).toEqual([first.id]);
  });

  it("不同类型或不同文案不会合并", () => {
    const ok = toast("ok", "操作完成");
    const err = toast("err", "操作完成");
    const other = toast("ok", "操作完成！");
    let list: ToastLike[] = [];
    for (const t of [ok, err, other]) list = enqueueToast(list, t).list;
    expect(list.map((x) => x.id)).toEqual([ok.id, err.id, other.id]);
    expect(toastMergeKey(ok)).not.toBe(toastMergeKey(err));
  });

  it("合并后仍遵守上限，且 max 至少为 1", () => {
    let list: ToastLike[] = [];
    for (let i = 1; i <= 5; i++) list = enqueueToast(list, toast("ok", `提示${i}`)).list;
    const dup = toast("ok", "提示5");
    const r = enqueueToast(list, dup, 2);
    expect(r.list.map((x) => x.text)).toEqual(["提示4", "提示5"]);
    const one = enqueueToast([], toast("ok", "a"), 0);
    expect(one.list).toHaveLength(1);
  });

  it("自动消失只移除匹配 id，已不存在的 id 返回原数组引用", () => {
    const a = toast("ok", "a");
    const b = toast("ok", "b");
    const list = [a, b];
    expect(dismissToast(list, a.id)).toEqual([b]);
    expect(dismissToast(list, "missing")).toBe(list);
  });
});
