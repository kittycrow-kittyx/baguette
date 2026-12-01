/** Evaluate the arithmetic fixture through a native exported function. */
export function add(left: number, right: number): number {
  return left + right;
}

/** Exercise direct synchronous catches without a host exception or trap. */
export function localCatch(value: number): number {
  let result = 10;
  try {
    if (value < 0) throw 7;
    if (value === 0) return 42;
    result += value;
  } catch {
    result = 99;
  }
  return result + 1;
}

/** Preserve a numeric thrown value in a statically closed catch. */
export function localCaughtValue(value: number): number {
  try {
    if (value < 0) throw 17;
    return value + 1;
  } catch (error) {
    if (typeof error === "number") return error + 3;
    return -1;
  }
  return -2;
}
