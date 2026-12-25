/**
 * 名称重名判定与自动后缀：
 * - 比较前去除首尾空白并忽略大小写；
 * - 未重名时原样返回去空白后的名称；
 * - 重名时自动追加 ` (2)`、` (3)`…，并跳过已占用名称；
 * - 若输入本身已是 `名称 (n)`（n 为 2–999）形式，则从 n+1 继续递增，避免生成 `X (2) (2)`。
 */

/** 归一化用于比较的名称键：去首尾空白并转小写。 */
export function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** 在已有名称中查找与 candidate 重复的名称（忽略首尾空白与大小写）；无重复返回 null。 */
export function findNameConflict(
  existingNames: readonly string[],
  candidate: string,
): string | null {
  const key = normalizeNameKey(candidate);
  if (!key) return null;
  for (const existing of existingNames) {
    if (normalizeNameKey(existing) === key) return existing;
  }
  return null;
}

/** 是否存在重名。 */
export function hasNameConflict(
  existingNames: readonly string[],
  candidate: string,
): boolean {
  return findNameConflict(existingNames, candidate) !== null;
}

/**
 * 为未改名时生成不重复的名称：
 * - 不与已有名称冲突时返回去空白后的原名；
 * - 冲突时按 `原名 (2)`、`原名 (3)`… 递增，直到不重复。
 */
export function uniqueNameWithSuffix(
  base: string,
  existingNames: readonly string[],
): string {
  const trimmed = base.trim();
  if (!trimmed) return "";
  if (!hasNameConflict(existingNames, trimmed)) return trimmed;
  const trailing = trimmed.match(/^(.*?) \((\d{1,3})\)$/);
  const trailingNumber = trailing ? Number(trailing[2]) : NaN;
  const hasSequenceSuffix =
    trailing !== null &&
    trailing[1].length > 0 &&
    Number.isInteger(trailingNumber) &&
    trailingNumber >= 2;
  const stem = hasSequenceSuffix ? trailing[1] : trimmed;
  let n = hasSequenceSuffix ? trailingNumber + 1 : 2;
  let candidate = `${stem} (${n})`;
  while (hasNameConflict(existingNames, candidate)) {
    n += 1;
    candidate = `${stem} (${n})`;
  }
  return candidate;
}
