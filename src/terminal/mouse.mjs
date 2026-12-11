export function shouldCoerceShiftSelection(event, platform) {
  return platform === "mac" && event?.type === "mousedown" && event.button === 0 && !!event.shiftKey && !event.altKey;
}
export function coerceMacShiftSelection(event, platform) {
  if (!shouldCoerceShiftSelection(event, platform)) return false;
  Object.defineProperty(event, "altKey", { configurable: true, value: true });
  return true;
}
// Arrow keys that move a shell's line editor cursor to the clicked cell, like clicking in a text field.
// Only the logical line holding the cursor (including soft-wrapped rows) is reachable; anything else returns "".
export function cursorMoveSequence(buffer, target, cols, applicationCursor = false) {
  if (!buffer || buffer.type !== "normal" || !Number.isInteger(cols) || cols < 1) return "";
  const cursorRow = buffer.baseY + buffer.cursorY;
  let start = cursorRow;
  while (start > 0 && buffer.getLine(start)?.isWrapped) start -= 1;
  let end = cursorRow;
  while (buffer.getLine(end + 1)?.isWrapped) end += 1;
  if (target.row < start || target.row > end) return "";
  let column = Math.max(0, Math.min(cols - 1, target.col));
  const text = buffer.getLine(target.row)?.translateToString(true) ?? "";
  const lastRow = target.row === end;
  // Past the typed text on the last row means "end of input", not empty cells.
  if (lastRow && column > text.length) column = target.row === cursorRow ? Math.max(text.length, Math.min(column, buffer.cursorX)) : text.length;
  const delta = (target.row - cursorRow) * cols + (column - buffer.cursorX);
  if (!delta) return "";
  const step = delta > 0 ? (applicationCursor ? "\x1bOC" : "\x1b[C") : applicationCursor ? "\x1bOD" : "\x1b[D";
  return step.repeat(Math.min(Math.abs(delta), 2000));
}
