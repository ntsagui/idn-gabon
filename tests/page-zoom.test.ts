import { expect, test } from "bun:test"
import { fitPage, positionPage } from "../apps/web/lib/company-seal/page-zoom"

test("le document tient entre les commandes, y compris en paysage", () => {
  for (const [w,h] of [[320,480],[375,560],[390,690],[430,800],[844,390]] as const) {
    const page = fitPage(w,h-104,1240,1754)
    expect(page.width).toBeLessThanOrEqual(w+0.001)
    expect(page.height).toBeLessThanOrEqual(h-104+0.001)
    expect(page.height/page.width).toBeCloseTo(1754/1240)
    if (w === 390) expect(page.width).toBeCloseTo(390)
  }
})
test("le pincement garde le texte sous les doigts et borne le glissement", () => {
  const frame = { x: 390, y: 570 }, page = { x: 390, y: 550 }
  const center = { x: 0, y: 0 }, start = { ...center, scale: 1 }
  const focus = { x: 75, y: -40 }
  const zoom = positionPage(frame,page,start,focus,focus,2)
  expect(zoom).toEqual({ x: -75, y: 40, scale: 2 })
  const edge = positionPage(frame,page,zoom,center,{ x: 999, y: -999 },1)
  expect(edge).toEqual({ x: 195, y: -265, scale: 2 })
  expect(positionPage(frame,page,edge,center,center,0.2)).toEqual(start)
  expect(positionPage(frame,page,start,center,center,10).scale).toBe(5)
})
