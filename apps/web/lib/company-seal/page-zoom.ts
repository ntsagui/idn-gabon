type Point = { x: number; y: number }
type Pose = Point & { scale: number }

export function fitPage(width: number, height: number, pageWidth: number, pageHeight: number) {
  const scale = Math.min(width / pageWidth, height / pageHeight)
  return { width: pageWidth * scale, height: pageHeight * scale }
}

// Zoom autour du centre des doigts et déplacement limité aux bords de la page.
export function positionPage(frame: Point, page: Point, current: Pose, from: Point, to: Point, ratio: number): Pose {
  const scale = Math.max(1, Math.min(5, current.scale * ratio))
  function axis(key: keyof Point) {
    const limit = Math.max(0, (page[key] * scale - frame[key]) / 2)
    const offset = to[key] - (from[key] - current[key]) * scale / current.scale
    return limit ? Math.max(-limit, Math.min(limit, offset)) : 0
  }
  return { scale, x: axis("x"), y: axis("y") }
}

export function attachZoom(host: HTMLElement, canvas: HTMLCanvasElement) {
  const fingers = new Map<number, Point>()
  let pose = { x: 0, y: 0, scale: 1 }
  let frame = { x: 0, y: 0 }, page = { x: 0, y: 0 }
  let tap: Point | undefined, previous: Point | undefined, last = 0

  function paint() {
    canvas.style.transform = "translate3d(" + pose.x + "px," + pose.y + "px,0) scale(" + pose.scale + ")"
  }
  function resize() {
    fingers.clear()
    frame = { x: host.clientWidth, y: host.clientHeight }
    const size = fitPage(frame.x, frame.y, canvas.width, canvas.height)
    page = { x: size.width, y: size.height }
    canvas.style.width = size.width + "px"
    canvas.style.height = size.height + "px"
    pose = { x: 0, y: 0, scale: 1 }
    paint()
  }
  function point(e: PointerEvent) {
    const rect = host.getBoundingClientRect()
    return { x: e.clientX - rect.left - frame.x / 2, y: e.clientY - rect.top - frame.y / 2 }
  }
  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
  function gesture() {
    const [a, b] = Array.from(fingers.values())
    if (!a) return null
    if (!b) return { center: a, span: 1 }
    return { center: { x: (a.x+b.x)/2, y: (a.y+b.y)/2 }, span: Math.max(1, distance(a,b)) }
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || fingers.size >= 2) return
    host.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, point(e))
    tap = fingers.size === 1 ? point(e) : undefined
    if (!tap) previous = undefined
  }
  function move(e: PointerEvent) {
    if (!fingers.has(e.pointerId)) return
    const before = gesture()
    const p = point(e)
    if (tap && distance(tap,p) > 8) tap = undefined
    fingers.set(e.pointerId, p)
    const after = gesture()
    if (!before || !after) return
    pose = positionPage(frame, page, pose, before.center, after.center, after.span / before.span)
    paint()
  }
  function end(e: PointerEvent) {
    if (!fingers.delete(e.pointerId)) return
    if (e.type === "pointerup" && tap && !fingers.size) {
      if (previous && e.timeStamp-last < 320 && distance(previous,tap) < 30) {
        pose = positionPage(frame, page, pose, tap, tap, pose.scale > 1 ? 1/pose.scale : 2)
        paint()
        previous = undefined
      } else {
        previous = tap
        last = e.timeStamp
      }
    }
    tap = undefined
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  host.addEventListener("pointerdown", down)
  host.addEventListener("pointermove", move)
  host.addEventListener("pointerup", end)
  host.addEventListener("pointercancel", end)
  host.addEventListener("lostpointercapture", end)
  return () => {
    observer.disconnect()
    host.removeEventListener("pointerdown", down)
    host.removeEventListener("pointermove", move)
    host.removeEventListener("pointerup", end)
    host.removeEventListener("pointercancel", end)
    host.removeEventListener("lostpointercapture", end)
  }
}
