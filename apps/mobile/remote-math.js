// Geometry of the desktop picture on the phone, kept free of React Native so it can be tested with Node.
// box: the area the picture is drawn in; rect: the letterboxed picture inside it; view: zoom (scale) and
// offset (x, y), applied around the box's centre like the transform [translate, scale].

export function fit(box, image) {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale, height = image.height * scale;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}

// A touch in the box as a fraction of the desktop screen, or null when it is beside the picture.
export function toScreen(point, box, rect, view) {
  const cx = box.width / 2, cy = box.height / 2;
  const px = cx + (point.x - cx - view.x) / view.scale, py = cy + (point.y - cy - view.y) / view.scale;
  const x = (px - rect.x) / rect.width, y = (py - rect.y) / rect.height;
  return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
}

// Zoom is 1–4× and a zoomed picture is never pushed further than its own edges.
export function clampView(view, box, rect) {
  const scale = Math.max(1, Math.min(4, view.scale));
  const maxX = Math.max(0, (rect.width * scale - box.width) / 2), maxY = Math.max(0, (rect.height * scale - box.height) / 2);
  return { scale, x: Math.max(-maxX, Math.min(maxX, view.x)), y: Math.max(-maxY, Math.min(maxY, view.y)) };
}

// Pinch by factor around a focal point (in box coordinates) while the fingers move by pan.
export function zoomAt(view, focal, factor, pan, box, rect) {
  const cx = box.width / 2, cy = box.height / 2, scale = Math.max(1, Math.min(4, view.scale * factor)), ratio = scale / view.scale;
  return clampView({ scale, x: focal.x - cx - ratio * (focal.x - cx - view.x) + pan.x, y: focal.y - cy - ratio * (focal.y - cy - view.y) + pan.y }, box, rect);
}

// Where a point of the desktop screen (fractions) is drawn in the box: the inverse of toScreen.
export function fromScreen(point, box, rect, view) {
  const cx = box.width / 2, cy = box.height / 2;
  const px = rect.x + point.x * rect.width, py = rect.y + point.y * rect.height;
  return { x: cx + (px - cx) * view.scale + view.x, y: cy + (py - cy) * view.scale + view.y };
}

// The mouse pointer moved like a trackpad: a finger's movement (box pixels) moves it relative to the picture as
// it is drawn, a little faster than the finger, and never off the screen.
export function moveCursor(cursor, delta, rect, view, speed = 1.6) {
  const clamp = (value) => Math.max(0, Math.min(1, value));
  return { x: clamp(cursor.x + (delta.x * speed) / (rect.width * view.scale)), y: clamp(cursor.y + (delta.y * speed) / (rect.height * view.scale)) };
}

// The zoom at which the picture covers the whole box (the rest is reached by moving).
export function cover(box, rect) {
  return Math.min(4, Math.max(1, box.width / rect.width, box.height / rect.height));
}

// Moves a covering or zoomed picture just enough to keep the pointer at least margin from the box's edges.
export function follow(cursor, box, rect, view, margin = 70) {
  const p = fromScreen(cursor, box, rect, view);
  const mx = Math.min(margin, box.width / 4), my = Math.min(margin, box.height / 4);
  let { x, y } = view;
  if (p.x < mx) x += mx - p.x;
  else if (p.x > box.width - mx) x -= p.x - (box.width - mx);
  if (p.y < my) y += my - p.y;
  else if (p.y > box.height - my) y -= p.y - (box.height - my);
  return clampView({ scale: view.scale, x, y }, box, rect);
}
