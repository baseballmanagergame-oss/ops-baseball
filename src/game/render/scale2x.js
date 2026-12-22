// Scale2x (EPX): doubles the image and rounds stair-step diagonals while keeping edges crisp.
export function scale2x(src, sw, sh, dst) {
  const dw = sw * 2
  for (let y = 0; y < sh; y++) {
    const up = (y > 0 ? y - 1 : y) * sw, row = y * sw, dn = (y < sh - 1 ? y + 1 : y) * sw
    for (let x = 0; x < sw; x++) {
      const l = x > 0 ? x - 1 : x, r = x < sw - 1 ? x + 1 : x
      const P = src[row + x], A = src[up + x], B = src[row + r], C = src[row + l], D = src[dn + x]
      const o = y * 2 * dw + x * 2
      dst[o] = C === A && C !== D && A !== B ? A : P
      dst[o + 1] = A === B && A !== C && B !== D ? B : P
      dst[o + dw] = D === C && D !== B && C !== A ? C : P
      dst[o + dw + 1] = B === D && B !== A && D !== C ? D : P
    }
  }
  return dst
}
