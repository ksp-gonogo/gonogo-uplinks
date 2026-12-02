globalThis.__GONOGO_PILOT_SOURCES__ = Object.assign(globalThis.__GONOGO_PILOT_SOURCES__ ?? {}, {"realantennas":"// src/raUnity.ts\nvar f = Math.fround;\nvar PI_F = f(Math.PI);\nvar EPSILON = f(1e-5);\nvar fromD = (d) => [f(d[0]), f(d[1]), f(d[2])];\nvar mag = (v) => f(Math.sqrt(f(f(f(v[0] * v[0]) + f(v[1] * v[1])) + f(v[2] * v[2]))));\nvar div = (v, d) => [f(v[0] / d), f(v[1] / d), f(v[2] / d)];\nvar cross = (l, r) => [\n  f(f(l[1] * r[2]) - f(l[2] * r[1])),\n  f(f(l[2] * r[0]) - f(l[0] * r[2])),\n  f(f(l[0] * r[1]) - f(l[1] * r[0]))\n];\nfunction axisAngle(n, radians, v) {\n  const s = f(Math.sin(radians));\n  const c = f(Math.cos(radians));\n  const xx = f(n[0] * n[0]);\n  const yy = f(n[1] * n[1]);\n  const zz = f(n[2] * n[2]);\n  const xy = f(n[0] * n[1]);\n  const yz = f(n[1] * n[2]);\n  const zx = f(n[2] * n[0]);\n  const xs = f(n[0] * s);\n  const ys = f(n[1] * s);\n  const zs = f(n[2] * s);\n  const oc = f(1 - c);\n  const m00 = f(f(oc * xx) + c);\n  const m10 = f(f(oc * xy) - zs);\n  const m20 = f(f(oc * zx) + ys);\n  const m01 = f(f(oc * xy) + zs);\n  const m11 = f(f(oc * yy) + c);\n  const m21 = f(f(oc * yz) - xs);\n  const m02 = f(f(oc * zx) - ys);\n  const m12 = f(f(oc * yz) + xs);\n  const m22 = f(f(oc * zz) + c);\n  return [\n    f(f(f(m00 * v[0]) + f(m10 * v[1])) + f(m20 * v[2])),\n    f(f(f(m01 * v[0]) + f(m11 * v[1])) + f(m21 * v[2])),\n    f(f(f(m02 * v[0]) + f(m12 * v[1])) + f(m22 * v[2]))\n  ];\n}\nfunction rotateTowards(from, to, maxRadians) {\n  const fromMag = mag(from);\n  const toMag = mag(to);\n  if (!(fromMag > EPSILON) || !(toMag > EPSILON)) return from;\n  const a = div(from, fromMag);\n  const b = div(to, toMag);\n  const dot3 = f(f(f(a[0] * b[0]) + f(a[1] * b[1])) + f(a[2] * b[2]));\n  if (dot3 > f(1 - EPSILON) || dot3 < f(-1 + EPSILON)) return from;\n  const angle = f(Math.acos(dot3));\n  const c = cross(a, b);\n  const crossMag = mag(c);\n  const axis = crossMag > EPSILON ? div(c, crossMag) : [0, 0, 0];\n  const turned = axisAngle(axis, Math.min(maxRadians, angle), a);\n  return [\n    f(turned[0] * fromMag),\n    f(turned[1] * fromMag),\n    f(turned[2] * fromMag)\n  ];\n}\nfunction angleAxis(degrees, axis) {\n  const m = mag(axis);\n  if (!(m > f(1e-6))) return [0, 0, 0, 1];\n  const half = f(f(degrees * f(PI_F / 180)) * 0.5);\n  const s = f(f(Math.sin(half)) / m);\n  return [f(s * axis[0]), f(s * axis[1]), f(s * axis[2]), f(Math.cos(half))];\n}\nfunction rotate(r, p) {\n  const [rx, ry, rz, rw] = r;\n  const n1 = f(rx * 2);\n  const n2 = f(ry * 2);\n  const n3 = f(rz * 2);\n  const n4 = f(rx * n1);\n  const n5 = f(ry * n2);\n  const n6 = f(rz * n3);\n  const n7 = f(rx * n2);\n  const n8 = f(rx * n3);\n  const n9 = f(ry * n3);\n  const n10 = f(rw * n1);\n  const n11 = f(rw * n2);\n  const n12 = f(rw * n3);\n  const [x, y, z] = p;\n  return [\n    f((1 - (n5 + n6)) * x + (n7 - n12) * y + (n8 + n11) * z),\n    f((n7 + n12) * x + (1 - (n4 + n6)) * y + (n9 - n10) * z),\n    f((n8 - n11) * x + (n9 + n10) * y + (1 - (n4 + n5)) * z)\n  ];\n}\nvar toD = (v) => [v[0], v[1], v[2]];\nfunction azimuthElevation(north, up, azimuth, elevation) {\n  const u = fromD(up);\n  let v = rotateTowards(u, fromD(north), f(PI_F / 2));\n  v = rotate(angleAxis(azimuth, u), v);\n  return toD(rotateTowards(v, u, f(f(elevation * PI_F) / 180)));\n}\nfunction orbitRelative(velocity, up, forward, elevation) {\n  const vel = fromD(velocity);\n  const axis = cross(vel, fromD(up));\n  const v = rotate(angleAxis(forward, axis), vel);\n  return toD(rotateTowards(v, axis, f(f(elevation * PI_F) / 180)));\n}\n\n// src/raPrecompute.ts\nvar f2 = Math.fround;\nvar PI_F2 = f2(Math.PI);\nvar NO_DIRECTION = {\n  tx: null,\n  rx: null,\n  dataRate: 0,\n  maxDataRate: 0,\n  rateSteps: 0,\n  maxSteps: 0,\n  modulationBits: 0,\n  symbolRate: 0,\n  rxPower: 0\n};\nvar CMB = f2(2.725);\nvar sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];\nvar add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];\nvar scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];\nvar dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];\nvar length = (a) => Math.sqrt(dot(a, a));\nvar asFloat3 = (a) => [f2(a[0]), f2(a[1]), f2(a[2])];\nvar distanceSq = (a, b) => {\n  const d = sub(b, a);\n  return dot(d, d);\n};\nvar cross2 = (x, y) => {\n  const t = [\n    x[0] * y[1] - x[1] * y[0],\n    x[1] * y[2] - x[2] * y[1],\n    x[2] * y[0] - x[0] * y[2]\n  ];\n  return [t[1], t[2], t[0]];\n};\nvar log2 = (x) => f2(Math.log(x) / Math.log(2));\nvar log10 = (x) => f2(Math.log10(x));\nvar pow = (x, y) => f2(x ** y);\nvar floor = (x) => f2(Math.floor(x));\nvar sqrt = (x) => f2(Math.sqrt(x));\nvar sin = (x) => f2(Math.sin(x));\nvar cos = (x) => f2(Math.cos(x));\nvar acos = (x) => f2(Math.acos(x));\nvar atan2 = (y, x) => f2(Math.atan2(y, x));\nvar radiansF = (x) => f2(x * f2(f2(Math.PI) / f2(180)));\nvar radiansD = (x) => x * (Math.PI / 180);\nvar degreesF = (x) => f2(x * f2(57.29578));\nvar maxF = (x, y) => !Number.isNaN(y) && !(x > y) ? y : x;\nvar minF = (x, y) => !Number.isNaN(y) && !(x < y) ? y : x;\nvar clampF = (x, a, b) => maxF(a, minF(b, x));\nvar remap = (a, b, c, d, x) => {\n  const s = f2(f2(x - a) / f2(b - a));\n  return f2(c + f2(s * f2(d - c)));\n};\nvar mathfLerp = (a, b, t) => f2(a + f2(f2(b - a) * f2(Math.max(0, Math.min(1, t)))));\nvar linearScale = (x) => pow(10, f2(x / 10));\nvar logScale = (x) => f2(10 * log10(x));\nfunction pathLoss(distance, frequency) {\n  const n = maxF(f2(distance * frequency), f2(0.1));\n  return f2(f2(20 * log10(n)) + f2(-147.55243));\n}\nfunction pointingLoss(angle, beamwidth2) {\n  const n = f2(angle / beamwidth2);\n  if (n > 1) return 200;\n  const steps = [\n    [0, 0.14, 0, 0.25],\n    [0.14, 0.2, 0.25, 0.5],\n    [0.2, 0.29, 0.5, 1],\n    [0.29, 0.41, 1, 2],\n    [0.41, 0.5, 2, 3],\n    [0.5, 0.57, 3, 4],\n    [0.57, 0.61, 4, 4.5],\n    [0.61, 0.64, 4.5, 5],\n    [0.64, 0.7, 5, 6],\n    [0.7, 0.76, 6, 7],\n    [0.76, 0.81, 7, 8],\n    [0.81, 0.86, 8, 9]\n  ];\n  for (const [a, b, c, d] of steps) {\n    if (n < f2(b)) return remap(f2(a), f2(b), f2(c), f2(d), n);\n  }\n  return remap(f2(0.86), 1, 9, 10, n);\n}\nvar starRadioTemp = (surfaceTemp, frequency) => f2(surfaceTemp * pow(f2(f2(2998e8) / frequency), f2(0.24517)));\nfunction atmosphereZenithAttenuation(cd, frequency) {\n  if (frequency < 3e9) return f2(0.035);\n  if (frequency < 1e10) return mathfLerp(f2(0.4), f2(0.6), cd);\n  return frequency < 27e9 ? mathfLerp(f2(0.121), f2(0.384), cd) : mathfLerp(f2(0.084), f2(0.373), cd);\n}\nfunction atmosphereAttenuation(cd, elevationAngle2, frequency) {\n  const n = f2(1 / sin(radiansF(Math.abs(elevationAngle2))));\n  return f2(atmosphereZenithAttenuation(cd, frequency) * n);\n}\nfunction atmosphereNoiseTemperature(elevationAngle2, frequency) {\n  const loss = linearScale(\n    atmosphereAttenuation(f2(0.5), elevationAngle2, frequency)\n  );\n  return f2(f2(255 + f2(25 * f2(0.5))) * f2(1 - f2(1 / loss)));\n}\nvar beamwidth = (gain) => sqrt(f2(f2(52525) / linearScale(gain)));\nvar circleCircleIntersectionOffsetD = (bigR, r, d) => (d * d - r * r + bigR * bigR) / (2 * d);\nvar circleCircleIntersectionOffsetF = (bigR, r, d) => f2(f2(f2(f2(d * d) - f2(r * r)) + f2(bigR * bigR)) / f2(2 * d));\nfunction circleCircleIntersectionArea(bigR, r, d) {\n  const n = f2(\n    f2(\n      f2(\n        f2(r * r) * acos(f2(f2(f2(f2(d * d) + f2(r * r)) - f2(bigR * bigR)) / f2(f2(2 * d) * r)))\n      )\n    ) + f2(\n      f2(bigR * bigR) * acos(\n        f2(f2(f2(f2(d * d) + f2(bigR * bigR)) - f2(r * r)) / f2(f2(2 * d) * bigR))\n      )\n    )\n  );\n  const a = f2(f2(f2(0 - d) + r) + bigR);\n  const b = f2(f2(d + r) - bigR);\n  const c = f2(f2(d - r) + bigR);\n  const e = f2(f2(d + r) + bigR);\n  return f2(n - f2(sqrt(f2(f2(f2(a * b) * c) * e)) / 2));\n}\nfunction angle2(a, b) {\n  const u = scale(a, length(b));\n  const v = scale(b, length(a));\n  return 2 * Math.atan2(length(sub(u, v)), length(add(u, v))) * (180 / Math.PI);\n}\nfunction elevationAngle(position, surfaceNormal, origin) {\n  const angle = f2(angle2(surfaceNormal, sub(origin, position)));\n  return maxF(0, f2(90 - angle));\n}\nfunction angularRadiusD(radius, distance) {\n  const far = [0 + distance * 1, 0 + distance * 0, 0 + distance * 0];\n  const x = circleCircleIntersectionOffsetD(radius, distance / 2, distance / 2);\n  const y = Math.sqrt(Math.max(0, radius * radius - x * x));\n  return angle2(sub([0, 0, 0], far), sub([x, y, 0], far));\n}\nfunction angularRadiusF(radius, distance) {\n  const farX = f2(0 + f2(distance * 1));\n  const x = circleCircleIntersectionOffsetF(\n    radius,\n    f2(distance / 2),\n    f2(distance / 2)\n  );\n  const y = sqrt(Math.max(0, f2(f2(radius * radius) - f2(x * x))));\n  const a = [f2(0 - farX), 0, 0];\n  const b = [f2(x - farX), f2(y - 0), 0];\n  return f2(angle2(a, b));\n}\nfunction bodyNoiseTempOmni(antPos, bodyPos, bodyRadius, bodyTemp) {\n  const n = f2(\n    radiansD(angularRadiusD(bodyRadius, length(sub(bodyPos, antPos))))\n  );\n  const share = n > f2(PI_F2 / 4) ? f2(f2(1 - cos(n)) / 2) : f2(f2(n * n) / 4);\n  return f2(bodyTemp * share);\n}\nfunction bodyNoiseTemp(antPos, gain, dir, bodyPos, bodyRadius, bodyTemp, beamwidthIn) {\n  if (gain < 5) return bodyNoiseTempOmni(antPos, bodyPos, bodyRadius, bodyTemp);\n  if (bodyTemp < f2(14e-46)) return 0;\n  const toBody = sub(bodyPos, antPos);\n  const angle = f2(angle2(toBody, dir));\n  const distance = f2(length(toBody));\n  const width = beamwidthIn < 0 ? beamwidth(gain) : beamwidthIn;\n  const bodyAngle = distance > f2(10 * bodyRadius) ? atan2(bodyRadius, distance) : radiansF(angularRadiusF(bodyRadius, distance));\n  const bodyDegrees = degreesF(bodyAngle);\n  if (width < f2(angle - bodyDegrees)) return 0;\n  const d = radiansF(angle);\n  const beam = radiansF(width);\n  let area;\n  let x;\n  if (width < f2(bodyDegrees - angle)) {\n    area = f2(f2(PI_F2 * beam) * beam);\n    x = 0;\n  } else if (width > f2(bodyDegrees + angle)) {\n    area = f2(f2(PI_F2 * bodyAngle) * bodyAngle);\n    x = f2(0 - pointingLoss(angle, width));\n  } else {\n    area = circleCircleIntersectionArea(beam, bodyAngle, d);\n    x = f2(\n      0 - pointingLoss(\n        f2(\n          degreesF(\n            f2(circleCircleIntersectionOffsetF(beam, bodyAngle, d) + beam)\n          ) / 2\n        ),\n        width\n      )\n    );\n  }\n  const beamArea = f2(f2(PI_F2 * beam) * beam);\n  return f2(f2(bodyTemp * f2(area / beamArea)) * linearScale(x));\n}\nfunction noiseFromOccluders(position, gain, dir, freq, width, occluders) {\n  let total = 0;\n  for (const o of occluders) {\n    const bodyTemp = o.isStar ? starRadioTemp(o.temp, freq) : o.temp;\n    total = f2(\n      total + bodyNoiseTemp(\n        position,\n        gain,\n        dir,\n        o.position,\n        o.radius,\n        bodyTemp,\n        width\n      )\n    );\n  }\n  return total;\n}\nfunction occluded(a, b, occluders) {\n  if (distanceSq(a, b) < 1) return false;\n  const ab = sub(b, a);\n  let blocked = false;\n  for (let i = 0; !blocked && i < occluders.length; i++) {\n    const p = occluders[i].position;\n    const pa = sub(p, a);\n    const pb = sub(p, b);\n    let d;\n    if (dot(pa, ab) < 0) d = length(pa);\n    else\n      d = !(dot(pb, ab) > 0) ? length(cross2(ab, pa)) / length(ab) : length(pb);\n    blocked = blocked || d <= occluders[i].radius;\n  }\n  return blocked;\n}\nfunction direction(txEnd, tx, txToTarget, rxEnd, rx, rxToTarget, occluders) {\n  const txPos = txEnd.position;\n  const rxPos = rxEnd.position;\n  const txDir = tx.isTracking ? asFloat3(sub(rxPos, txPos)) : asFloat3(txToTarget);\n  const rxDir = rx.isTracking ? asFloat3(sub(txPos, rxPos)) : asFloat3(rxToTarget);\n  const rxBodyNoise = rx.isTracking ? noiseFromOccluders(\n    rxPos,\n    rx.gain,\n    rxDir,\n    rx.frequency,\n    rx.beamwidth,\n    occluders\n  ) : noiseFromOccluders(\n    rxPos,\n    rx.gain,\n    asFloat3(rxToTarget),\n    rx.frequency,\n    rx.beamwidth,\n    occluders\n  );\n  const txKeeps = tx.encoderTechLevel <= rx.encoderTechLevel;\n  const codingRate = txKeeps ? tx.codingRate : rx.codingRate;\n  const requiredEbN0 = txKeeps ? tx.requiredEbN0 : rx.requiredEbN0;\n  let maxSymbol = minF(tx.maxSymbolRate, rx.maxSymbolRate);\n  let minSymbol = maxF(tx.minSymbolRate, rx.minSymbolRate);\n  const maxBits = tx.modulationBits >= rx.modulationBits ? rx.modulationBits : tx.modulationBits;\n  if (minSymbol > maxSymbol) {\n    minSymbol = 0;\n    maxSymbol = 0;\n  }\n  const maxDataRate = f2(f2(maxSymbol * codingRate) * f2(1 << maxBits - 1));\n  const minDataRate = f2(minSymbol * codingRate);\n  const maxSteps = minDataRate > 0 ? Math.trunc(floor(log2(f2(maxDataRate / minDataRate)))) : 0;\n  const distance = f2(length(sub(rxPos, txPos)));\n  const loss = pathLoss(distance, tx.frequency);\n  const txAngle = angle2(sub(rxPos, txPos), txDir);\n  const rxAngle = angle2(sub(txPos, rxPos), rxDir);\n  const pointing = f2(\n    pointingLoss(txAngle, tx.beamwidth) + pointingLoss(rxAngle, rx.beamwidth)\n  );\n  const rxPower = f2(\n    f2(f2(f2(f2(tx.gain + tx.txPower) + rx.gain) - pointing) - loss)\n  );\n  const elevation = elevationAngle(rxPos, rxEnd.surfaceNormal, txPos);\n  const atmoNoise = rxEnd.isGroundStation ? atmosphereNoiseTemperature(elevation, rx.frequency) : 0;\n  const noiseTemp = f2(f2(f2(rxBodyNoise + rx.microwaveTemp) + atmoNoise) + CMB);\n  const n0 = f2(f2(-198.59917) + f2(10 * log10(noiseTemp)));\n  const minEb = f2(requiredEbN0 + n0);\n  const maxBitRate = linearScale(f2(rxPower - minEb));\n  let symbolRate = 0;\n  let bits = 0;\n  if (!(maxBitRate < minSymbol)) {\n    if (maxBitRate <= maxSymbol) {\n      const down = floor(log2(f2(maxBitRate / maxSymbol)));\n      symbolRate = f2(maxSymbol * pow(2, down));\n      bits = 1;\n    } else {\n      let spare = f2(f2(rxPower - minEb) - logScale(maxSymbol));\n      spare = clampF(spare, 0, 100);\n      const upTo = 1 + Math.trunc(floor(f2(spare / 3)));\n      bits = maxBits >= upTo ? upTo : maxBits;\n      symbolRate = maxSymbol;\n    }\n  }\n  const dataRate = f2(f2(symbolRate * codingRate) * f2(1 << bits - 1));\n  const rateSteps = dataRate > 0 ? Math.trunc(floor(log2(f2(maxDataRate / dataRate)))) : 0;\n  return {\n    tx,\n    rx,\n    dataRate,\n    maxDataRate,\n    rateSteps,\n    maxSteps,\n    modulationBits: bits,\n    symbolRate,\n    rxPower\n  };\n}\nfunction best(from, to, occluders, pairs) {\n  let chosen = NO_DIRECTION;\n  let bestRate = -1;\n  let any = false;\n  for (const { antenna: tx, toTarget: txTarget } of from.antennas) {\n    for (const { antenna: rx, toTarget: rxTarget } of to.antennas) {\n      if (tx.band !== rx.band || pairs && !pairs(tx, rx)) continue;\n      const d = direction(from, tx, txTarget, to, rx, rxTarget, occluders);\n      if (d.dataRate > bestRate) {\n        bestRate = d.dataRate;\n        chosen = d;\n        any = true;\n      }\n    }\n  }\n  return any ? chosen : NO_DIRECTION;\n}\nfunction link(a, b, occluders, pairs) {\n  const paired = !(a.isGroundStation && b.isGroundStation) && a.canComm && b.canComm;\n  const blocked = paired && occluded(a.position, b.position, occluders);\n  if (!paired || blocked)\n    return {\n      connected: false,\n      ...blocked ? { occluded: true } : {},\n      forward: NO_DIRECTION,\n      reverse: NO_DIRECTION\n    };\n  const forward = best(a, b, occluders, pairs);\n  const reverse = best(b, a, occluders, pairs);\n  const connected = forward.tx !== null && reverse.tx !== null && forward.dataRate > 0 && reverse.dataRate > 0;\n  return { connected, forward, reverse };\n}\nfunction directionMetric(d) {\n  return 1 - f2(d.rateSteps / (d.maxSteps + 1));\n}\nfunction linkStrength(outcome) {\n  return outcome.connected ? Math.min(\n    directionMetric(outcome.forward),\n    directionMetric(outcome.reverse)\n  ) : 0;\n}\n\n// src/raLinkState.ts\nfunction routeCost(bitsPerSecond) {\n  return bitsPerSecond > 0 ? (1e5 / bitsPerSecond) ** 2 : null;\n}\nvar none = {\n  known: false,\n  connected: false,\n  reason: null,\n  rateBitsPerSecond: 0,\n  strength: null,\n  routeCost: null,\n  receiverTechLevel: null\n};\nfunction raLinkAnswer(outcome) {\n  if (outcome === null) return none;\n  const crossed = outcome.forward;\n  return {\n    known: true,\n    connected: outcome.connected,\n    reason: outcome.connected ? null : outcome.occluded ? \"blocked\" : outcome.forward.tx === null && outcome.reverse.tx === null ? null : \"range\",\n    rateBitsPerSecond: outcome.connected ? crossed.dataRate : 0,\n    strength: linkStrength(outcome),\n    routeCost: outcome.connected ? routeCost(crossed.dataRate) : null,\n    receiverTechLevel: crossed.rx?.techLevel ?? null\n  };\n}\n\n// src/raCommsModel.ts\nvar f3 = Math.fround;\nvar sub2 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];\nvar add2 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];\nvar scale2 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];\nvar dot2 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];\nvar unit = (a) => scale2(a, 1 / Math.sqrt(dot2(a, a)));\nvar ksp = (v) => [v[0], v[2], v[1]];\nfunction bodyBaseTemperature(body, squaredDistanceToSun) {\n  if (body.hasAtmosphere) return f3(body.atmosphereTemperature);\n  let equilibrium;\n  if (body.isSun) equilibrium = 5e6;\n  else {\n    const flux = f3(\n      body.solarLuminosity / (12.566370964050293 * squaredDistanceToSun) * (1 - body.albedo) / (4 * body.stefanBoltzmann)\n    );\n    equilibrium = f3(Math.pow(flux, f3(0.25)));\n  }\n  return f3(equilibrium + f3(body.coreTemperatureOffset));\n}\nfunction turn(q, v) {\n  const [qx, qy, qz, qw] = q;\n  const tx = 2 * (qy * v[2] - qz * v[1]);\n  const ty = 2 * (qz * v[0] - qx * v[2]);\n  const tz = 2 * (qx * v[1] - qy * v[0]);\n  return [\n    v[0] + qw * tx + (qy * tz - qz * ty),\n    v[1] + qw * ty + (qz * tx - qx * tz),\n    v[2] + qw * tz + (qx * ty - qy * tx)\n  ];\n}\nvar RaPlanFrames = class {\n  constructor(ends, frames) {\n    this.ends = ends;\n    this.frames = frames;\n  }\n  ends;\n  frames;\n  nodeAt(nodeId, ut) {\n    const end = this.ends.find((e) => e.id === nodeId);\n    if (end !== void 0) return end.position;\n    return this.frames.nodePosition?.(nodeId, ut) ?? null;\n  }\n  bodyAt(bodyIndex, ut) {\n    return this.frames.bodyPosition(bodyIndex, ut);\n  }\n  nodeVelocityAt(nodeId) {\n    return this.ends.find((e) => e.id === nodeId)?.velocity ?? null;\n  }\n  surfacePointAt(bodyIndex, latitude, longitude, altitude, ut) {\n    const orientation = this.frames.bodyOrientation(bodyIndex, ut);\n    const radius = this.frames.bodyRadius(bodyIndex);\n    if (orientation === void 0 || radius === void 0) return null;\n    const lat = latitude * (Math.PI / 180);\n    const lon = longitude * (Math.PI / 180);\n    const fixedOnBody = scale2(\n      [\n        Math.cos(lat) * Math.cos(lon),\n        Math.cos(lat) * Math.sin(lon),\n        Math.sin(lat)\n      ],\n      radius + altitude\n    );\n    return add2(this.bodyAt(bodyIndex, ut), turn(orientation, fixedOnBody));\n  }\n  northPoleAt(bodyIndex, ut) {\n    const orientation = this.frames.bodyOrientation(bodyIndex, ut);\n    return orientation === void 0 ? null : turn(orientation, [0, 0, 1]);\n  }\n};\nfunction toTarget(antenna, selfNodeId, selfBodyIndex, self, ut, frames) {\n  const aim = antenna.aim ?? \"Untargeted\";\n  if (!antenna.steerable || aim === \"Untargeted\") return [0, 0, 0];\n  switch (aim) {\n    case \"Vessel\": {\n      if (antenna.aimNodeId == null) return null;\n      const node = frames.nodeAt(antenna.aimNodeId, ut);\n      return node === null ? null : sub2(node, self);\n    }\n    case \"BodyCentre\":\n      return antenna.aimBodyIndex == null ? null : sub2(frames.bodyAt(antenna.aimBodyIndex, ut), self);\n    case \"SurfacePoint\": {\n      if (antenna.aimBodyIndex == null || antenna.aimLatitude == null || antenna.aimLongitude == null || antenna.aimAltitude == null)\n        return null;\n      const point = frames.surfacePointAt(\n        antenna.aimBodyIndex,\n        antenna.aimLatitude,\n        antenna.aimLongitude,\n        antenna.aimAltitude,\n        ut\n      );\n      return point === null ? null : sub2(point, self);\n    }\n    case \"AzimuthElevation\": {\n      const north = selfBodyIndex === null ? null : frames.northPoleAt(selfBodyIndex, ut);\n      if (selfBodyIndex === null || antenna.aimAzimuth == null || antenna.aimElevation == null || north === null)\n        return null;\n      const aimed = azimuthElevation(\n        ksp(unit(north)),\n        ksp(unit(sub2(self, frames.bodyAt(selfBodyIndex, ut)))),\n        f3(antenna.aimAzimuth),\n        f3(antenna.aimElevation)\n      );\n      return scale2(ksp(aimed), 1e6);\n    }\n    case \"OrbitRelative\": {\n      const velocity = selfNodeId === null ? null : frames.nodeVelocityAt(selfNodeId);\n      if (selfNodeId === null || selfBodyIndex === null || antenna.aimForward == null || antenna.aimElevation == null || velocity === null)\n        return null;\n      const aimed = orbitRelative(\n        ksp(unit(velocity)),\n        ksp(unit(sub2(self, frames.bodyAt(selfBodyIndex, ut)))),\n        f3(antenna.aimForward),\n        f3(antenna.aimElevation)\n      );\n      return scale2(ksp(aimed), 1e6);\n    }\n    default:\n      return null;\n  }\n}\nfunction linkAntenna(a) {\n  const ebN0 = a.encoderRequiredEbN0Db ?? a.requiredEbN0Db;\n  if (a.band == null || a.txPowerDbm == null || a.gainDbi == null || a.frequencyHz == null || a.symbolRateHz == null || a.minSymbolRateHz == null || a.modulationBits == null || a.codingRate == null || ebN0 == null || a.noiseTemperatureKelvin == null || a.encoderTechLevel == null)\n    return null;\n  const gain = f3(a.gainDbi);\n  const degrees = a.beamwidthDegrees ?? (a.beamwidthRadians == null ? null : a.beamwidthRadians * (180 / Math.PI));\n  return {\n    id: a.id,\n    band: a.band,\n    txPower: f3(a.txPowerDbm),\n    frequency: f3(a.frequencyHz),\n    gain,\n    beamwidth: degrees === null ? beamwidth(gain) : f3(degrees),\n    isTracking: a.steerable && (a.aim ?? \"Untargeted\") === \"Untargeted\",\n    microwaveTemp: f3(a.noiseTemperatureKelvin),\n    techLevel: a.techLevel ?? null,\n    encoderTechLevel: a.encoderTechLevel,\n    codingRate: f3(a.codingRate),\n    requiredEbN0: f3(ebN0),\n    maxSymbolRate: f3(a.symbolRateHz),\n    minSymbolRate: f3(a.minSymbolRateHz),\n    modulationBits: Math.trunc(a.modulationBits)\n  };\n}\nfunction linkEnd(antennas, end, nodeBodyIndex, ut, frames) {\n  let groundBody = null;\n  for (const a of antennas)\n    if (a.groundBodyIndex != null) groundBody = a.groundBodyIndex;\n  const bodyIndex = end.isGroundStation ? groundBody ?? nodeBodyIndex : end.bodyIndex ?? nodeBodyIndex;\n  let surfaceNormal = [0, 0, 0];\n  if (end.isGroundStation) {\n    if (bodyIndex === null) return null;\n    const up = sub2(end.position, frames.bodyAt(bodyIndex, ut));\n    const length2 = Math.sqrt(dot2(up, up));\n    if (!(length2 > 0)) return null;\n    surfaceNormal = scale2(up, 1 / length2);\n  }\n  const placed = [];\n  for (const a of antennas) {\n    const figures = linkAntenna(a);\n    if (figures === null) return null;\n    if (a.aim === \"Unplaced\") return null;\n    const aimed = toTarget(\n      a,\n      end.id,\n      bodyIndex ?? groundBody,\n      end.position,\n      ut,\n      frames\n    );\n    if (aimed === null) return null;\n    placed.push({ antenna: figures, toTarget: aimed });\n  }\n  return {\n    position: end.position,\n    surfaceNormal,\n    isGroundStation: end.isGroundStation,\n    canComm: true,\n    antennas: placed\n  };\n}\nfunction occluderFacts(occluders, frames, ut) {\n  let sun = null;\n  for (const o of occluders)\n    if (o.isStar) {\n      sun = frames.bodyAt(o.bodyIndex, ut);\n      break;\n    }\n  const facts = [];\n  for (const o of occluders) {\n    if (o.temperatureInQuestion) return null;\n    const position = frames.bodyAt(o.bodyIndex, ut);\n    let temperature = f3(o.temperatureKelvin);\n    if (o.thermal != null) {\n      if (!o.thermal.hasAtmosphere && sun === null) return null;\n      const apart = sun === null ? [0, 0, 0] : sub2(position, sun);\n      temperature = bodyBaseTemperature(o.thermal, dot2(apart, apart));\n    }\n    facts.push({\n      position,\n      radius: f3(o.radiusMeters),\n      temp: temperature,\n      isStar: o.isStar\n    });\n  }\n  return facts;\n}\nfunction solveLink(data, from, to, ut, frames) {\n  const fromNode = data.nodes[from.id];\n  const toNode = data.nodes[to.id];\n  if (fromNode === void 0 || toNode === void 0) return null;\n  const plan = new RaPlanFrames([from, to], frames);\n  const a = linkEnd(fromNode.antennas, from, fromNode.bodyIndex ?? null, ut, plan);\n  const b = linkEnd(toNode.antennas, to, toNode.bodyIndex ?? null, ut, plan);\n  if (a === null || b === null) return null;\n  const facts = occluderFacts(data.occluders, plan, ut);\n  if (facts === null) return null;\n  const minimum = data.minRelayTechLevel ?? 0;\n  const gated = minimum > 0 && !from.isGroundStation && !to.isGroundStation;\n  const pairs = gated ? (tx, rx) => tx.techLevel == null || rx.techLevel == null || Math.max(tx.techLevel, rx.techLevel) >= minimum : void 0;\n  return link(a, b, facts, pairs);\n}\nvar raCommsModel = {\n  id: \"realantennas\",\n  configure(data) {\n    const input = data;\n    return {\n      /* Null where the capture states no minimum, which gates nothing; the game's own figure otherwise. */\n      minRelayTechLevel: input.minRelayTechLevel ?? null,\n      /* A craft with no antenna passes nothing on, so it is not one a route can go through. */\n      relayIds: Object.entries(input.nodes).flatMap(\n        ([id, node]) => id.startsWith(\"vessel:\") && node.antennas.length > 0 ? [id] : []\n      ),\n      linkAt(from, to, ut, frames) {\n        return raLinkAnswer(solveLink(input, from, to, ut, frames));\n      }\n    };\n  }\n};\nexport {\n  raCommsModel\n};\n"});
// src/lastValue.ts
function lastValue(reading) {
  return reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
}

// src/topics.ts
import {
  registerUplinkTopic,
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits
} from "@ksp-gonogo/sitrep-sdk";

// src/units.ts
import { registerUnit } from "@ksp-gonogo/sitrep-sdk";
var REALANTENNAS_UNIT_SYMBOLS = ["W/m\xB2/K\u2074"];
registerUnit({
  symbol: "W/m\xB2/K\u2074",
  kind: "radiantExitancePerTemperature",
  dimension: { kg: 1, s: -3, K: -4 },
  ratio: 1
});

// src/__generated__/units.ts
var GENERATED_TYPE_UNITS = {
  "CommsDataRate": {
    downBitsPerSec: "bit/s",
    upBitsPerSec: "bit/s"
  },
  "CommsLinkMargin": {
    closesLink: "flag",
    decibelMargin: "dB",
    quality: "ratio"
  },
  "RealAntennasAntennaArgs": {
    antennaId: "id"
  },
  "RealAntennasAntennaChain": {
    activeStep: "count",
    antennaId: "id",
    carrying: "flag",
    connected: "flag",
    detail: "text",
    laps: "count",
    lastAppliedUt: "ut",
    settleSeconds: "s",
    walkPhase: "text"
  },
  "RealAntennasAntennaState": {
    antennaId: "id",
    availableTargetModes: "text",
    band: "text",
    beamwidth: "\xB0",
    condition: "text",
    cone10Db: "\xB0",
    cone3Db: "\xB0",
    gain: "dB",
    idlePowerDrawEc: "units/s",
    index: "count",
    minimumDistance: "m",
    name: "text",
    powerDrawEc: "units/s",
    steerable: "flag",
    targetAltitude: "m",
    targetAzimuth: "\xB0",
    targetBodyName: "text",
    targetElevation: "\xB0",
    targetForward: "\xB0",
    targetKind: "text",
    targetLabel: "text",
    targetLatitude: "\xB0",
    targetLongitude: "\xB0",
    targetVesselId: "id",
    targeted: "flag",
    techLevel: "count",
    txPowerDbm: "dB"
  },
  "RealAntennasBorrowedDish": {
    dishId: "id",
    dishName: "text",
    peerId: "id",
    previousAim: "text",
    sinceUt: "ut"
  },
  "RealAntennasCommsModel": {
    minRelayTechLevel: "count"
  },
  "RealAntennasEditorAntenna": {
    condition: "text",
    idlePowerDrawEc: "units/s",
    partId: "id"
  },
  "RealAntennasFleetRow": {
    bestBand: "text",
    bitsPerSecToHome: "bit/s",
    dishCount: "count",
    vesselId: "id"
  },
  "RealAntennasHopExt": {
    band: "text",
    beamwidth: "\xB0",
    codingRate: "ratio",
    encoder: "text",
    modulationBits: "count",
    powerDrawEc: "units/s",
    requiredEbN0: "dB",
    reverseBitsPerSec: "bit/s",
    rxAntennaId: "id",
    techLevel: "count",
    txAntennaId: "id"
  },
  "RealAntennasHopRate": {
    bitsPerSec: "bit/s",
    fromNodeId: "id",
    toNodeId: "id"
  },
  "RealAntennasLastBorrow": {
    endedUt: "ut",
    outcome: "text",
    peerId: "id",
    turnedUt: "ut"
  },
  "RealAntennasModelAntenna": {
    aim: "enum",
    aimAltitude: "m",
    aimAzimuth: "\xB0",
    aimBodyIndex: "count",
    aimElevation: "\xB0",
    aimForward: "\xB0",
    aimLabel: "text",
    aimLatitude: "\xB0",
    aimLongitude: "\xB0",
    aimNodeId: "id",
    band: "text",
    beamwidthDegrees: "\xB0",
    beamwidthRadians: "rad",
    codingRate: "ratio",
    dishId: "id",
    encoderName: "text",
    encoderRequiredEbN0Db: "dB",
    encoderTechLevel: "count",
    frequencyHz: "Hz",
    gainDbi: "dB",
    groundBodyIndex: "count",
    id: "id",
    minSymbolRateHz: "Hz",
    modulationBits: "count",
    noiseTemperatureKelvin: "K",
    powerDrawEc: "units/s",
    requiredEbN0Db: "dB",
    steerable: "flag",
    symbolRateHz: "Hz",
    techLevel: "count",
    txPowerDbm: "dB"
  },
  "RealAntennasModelBody": {
    bodyIndex: "count",
    isStar: "flag",
    radiusMeters: "m",
    temperatureInQuestion: "flag",
    temperatureKelvin: "K"
  },
  "RealAntennasModelNode": {
    bodyIndex: "count",
    id: "id",
    isGroundStation: "flag"
  },
  "RealAntennasModelThermal": {
    albedo: "ratio",
    atmosphereTemperature: "K",
    coreTemperatureOffset: "K",
    hasAtmosphere: "flag",
    isSun: "flag",
    solarLuminosity: "W",
    stefanBoltzmann: "W/m\xB2/K\u2074"
  },
  "RealAntennasPlanAntenna": {
    antennaId: "id",
    band: "text",
    beamwidth: "\xB0",
    codingRate: "ratio",
    encoderName: "text",
    encoderRequiredEbN0: "dB",
    encoderTechLevel: "count",
    frequency: "Hz",
    gain: "dB",
    microwaveTemperature: "K",
    minSymbolRate: "Hz",
    modulationBits: "count",
    partId: "id",
    powerDrawEc: "units/s",
    steerable: "flag",
    symbolRate: "Hz",
    techLevel: "count",
    txPowerDbm: "dB"
  },
  "RealAntennasSetAutoRetargetArgs": {
    allow: "flag",
    vessel: "id"
  },
  "RealAntennasStationExt": {
    antennaCount: "count",
    techLevel: "count"
  },
  "RealAntennasStationFigures": {
    bodyName: "text",
    id: "id",
    name: "text"
  },
  "RealAntennasTargetArgs": {
    altitude: "m",
    antennaId: "id",
    azimuth: "\xB0",
    bodyName: "text",
    elevation: "\xB0",
    forward: "\xB0",
    latitude: "\xB0",
    longitude: "\xB0",
    mode: "text",
    vesselId: "id"
  },
  "RealAntennasTargetChainArgs": {
    antennaId: "id",
    settleSeconds: "s"
  },
  "RealAntennasTargetStep": {
    altitude: "m",
    azimuth: "\xB0",
    bodyName: "text",
    elevation: "\xB0",
    forward: "\xB0",
    latitude: "\xB0",
    longitude: "\xB0",
    mode: "text",
    vesselId: "id"
  },
  "RealAntennasTargetStepArgs": {
    altitude: "m",
    azimuth: "\xB0",
    bodyName: "text",
    elevation: "\xB0",
    forward: "\xB0",
    latitude: "\xB0",
    longitude: "\xB0",
    mode: "text",
    vesselId: "id"
  },
  "RealAntennasVesselRetargeting": {
    allowed: "flag",
    vesselId: "id"
  }
};
var GENERATED_TOPIC_UNITS = {
  "comms.dataRate": {
    downBitsPerSec: "bit/s",
    upBitsPerSec: "bit/s"
  },
  "comms.linkMargin": {
    closesLink: "flag",
    decibelMargin: "dB",
    quality: "ratio"
  },
  "realantennas.antennaChains": {
    activeStep: "count",
    antennaId: "id",
    carrying: "flag",
    connected: "flag",
    detail: "text",
    laps: "count",
    lastAppliedUt: "ut",
    settleSeconds: "s",
    walkPhase: "text"
  },
  "realantennas.antennas": {
    antennaId: "id",
    availableTargetModes: "text",
    band: "text",
    beamwidth: "\xB0",
    condition: "text",
    cone10Db: "\xB0",
    cone3Db: "\xB0",
    gain: "dB",
    idlePowerDrawEc: "units/s",
    index: "count",
    minimumDistance: "m",
    name: "text",
    powerDrawEc: "units/s",
    steerable: "flag",
    targetAltitude: "m",
    targetAzimuth: "\xB0",
    targetBodyName: "text",
    targetElevation: "\xB0",
    targetForward: "\xB0",
    targetKind: "text",
    targetLabel: "text",
    targetLatitude: "\xB0",
    targetLongitude: "\xB0",
    targetVesselId: "id",
    targeted: "flag",
    techLevel: "count",
    txPowerDbm: "dB"
  },
  "realantennas.commsModel": {
    minRelayTechLevel: "count"
  },
  "realantennas.fleet": {
    bestBand: "text",
    bitsPerSecToHome: "bit/s",
    dishCount: "count",
    vesselId: "id"
  },
  "realantennas.hopRates": {
    bitsPerSec: "bit/s",
    fromNodeId: "id",
    toNodeId: "id"
  },
  "realantennas.retargeting": {
    allowed: "flag",
    vesselId: "id"
  }
};
var GENERATED_TYPE_SHAPES = {
  "RealAntennasAntennaChain": {
    steps: "RealAntennasTargetStep[]"
  },
  "RealAntennasCommsModel": {
    nodes: "RealAntennasModelNode[]",
    occluders: "RealAntennasModelBody[]"
  },
  "RealAntennasEditorAntennaFigures": {
    antennas: "RealAntennasPlanAntenna[]"
  },
  "RealAntennasEditorPower": {
    antennas: "RealAntennasEditorAntenna[]"
  },
  "RealAntennasModelBody": {
    thermal: "RealAntennasModelThermal"
  },
  "RealAntennasModelNode": {
    antennas: "RealAntennasModelAntenna[]"
  },
  "RealAntennasStationAntennaFigures": {
    stations: "RealAntennasStationFigures[]"
  },
  "RealAntennasStationFigures": {
    antennas: "RealAntennasPlanAntenna[]"
  },
  "RealAntennasTargetChainArgs": {
    steps: "RealAntennasTargetStepArgs[]"
  },
  "RealAntennasVesselAntennaFigures": {
    antennas: "RealAntennasPlanAntenna[]"
  },
  "RealAntennasVesselRetargeting": {
    borrowed: "RealAntennasBorrowedDish",
    last: "RealAntennasLastBorrow"
  }
};
var GENERATED_TOPIC_SHAPES = {
  "realantennas.antennaChains": {
    steps: "RealAntennasTargetStep[]"
  },
  "realantennas.commsModel": {
    nodes: "RealAntennasModelNode[]",
    occluders: "RealAntennasModelBody[]"
  },
  "realantennas.editor.antennaFigures": {
    antennas: "RealAntennasPlanAntenna[]"
  },
  "realantennas.editor.power": {
    antennas: "RealAntennasEditorAntenna[]"
  },
  "realantennas.retargeting": {
    borrowed: "RealAntennasBorrowedDish",
    last: "RealAntennasLastBorrow"
  },
  "realantennas.stations.antennaFigures": {
    stations: "RealAntennasStationFigures[]"
  },
  "realantennas.vessel.antennaFigures": {
    antennas: "RealAntennasPlanAntenna[]"
  }
};
var GENERATED_TYPE_ENUMS = {
  "RealAntennasModelAntenna": {
    aim: null
  }
};
var GENERATED_TOPIC_ENUMS = {};
var GENERATED_TYPE_STATICS = {};
var GENERATED_TOPIC_STATICS = {};
var GENERATED_ENUM_MEMBERS = {};
var GENERATED_CONTRACT_TAGS = {
  topics: {},
  names: {},
  reckonable: []
};

// src/topics.ts
var REALANTENNAS_AVAILABLE_TOPIC = "realantennas.available";
var COMMS_DATA_RATE_TOPIC = "comms.dataRate";
var COMMS_LINK_MARGIN_TOPIC = "comms.linkMargin";
var REALANTENNAS_HOP_RATES_TOPIC = "realantennas.hopRates";
var REALANTENNAS_ANTENNAS_TOPIC = "realantennas.antennas";
var REALANTENNAS_EDITOR_POWER_TOPIC = "realantennas.editor.power";
var REALANTENNAS_CHAINS_TOPIC = "realantennas.antennaChains";
var REALANTENNAS_RETARGETING_TOPIC = "realantennas.retargeting";
var REALANTENNAS_FLEET_TOPIC = "realantennas.fleet";
var REALANTENNAS_COMMS_MODEL_TOPIC = "realantennas.commsModel";
var REALANTENNAS_EDITOR_FIGURES_TOPIC = "realantennas.editor.antennaFigures";
registerUplinkTopic(REALANTENNAS_AVAILABLE_TOPIC);
registerUplinkTopic(COMMS_DATA_RATE_TOPIC);
registerUplinkTopic(COMMS_LINK_MARGIN_TOPIC);
registerUplinkTopic(REALANTENNAS_HOP_RATES_TOPIC);
registerUplinkTopic(REALANTENNAS_ANTENNAS_TOPIC);
registerUplinkTopic(REALANTENNAS_EDITOR_POWER_TOPIC);
registerUplinkTopic(REALANTENNAS_CHAINS_TOPIC);
registerUplinkTopic(REALANTENNAS_RETARGETING_TOPIC);
registerUplinkTopic(REALANTENNAS_FLEET_TOPIC);
registerUplinkTopic(REALANTENNAS_COMMS_MODEL_TOPIC);
registerUplinkTopic(REALANTENNAS_EDITOR_FIGURES_TOPIC);
for (const topic of /* @__PURE__ */ new Set([
  ...Object.keys(GENERATED_TOPIC_UNITS),
  ...Object.keys(GENERATED_TOPIC_SHAPES)
])) {
  registerTopicUnits(
    topic,
    GENERATED_TOPIC_UNITS[topic] ?? {},
    GENERATED_TOPIC_SHAPES[topic] ?? {},
    GENERATED_TOPIC_STATICS[topic] ?? [],
    GENERATED_TOPIC_ENUMS[topic] ?? {}
  );
}
for (const [typeName, units] of Object.entries(GENERATED_TYPE_UNITS)) {
  registerTypeUnits(
    typeName,
    units,
    GENERATED_TYPE_SHAPES[typeName] ?? {},
    GENERATED_TYPE_STATICS[typeName] ?? [],
    GENERATED_TYPE_ENUMS[typeName] ?? {}
  );
}
for (const [enumName, members] of Object.entries(GENERATED_ENUM_MEMBERS)) {
  registerEnumMembers(enumName, members);
}

// src/uplink.ts
import { defineUplinkClient } from "@ksp-gonogo/sitrep-sdk";
var UPLINK_VERSION = "1.1.0-rc.2";
var REALANTENNAS = defineUplinkClient({
  id: "realantennas",
  version: UPLINK_VERSION,
  name: "RealAntennas",
  description: "Integrates RealAntennas' model into Gonogo. Antenna data is shown in the CommNet widget.",
  tags: GENERATED_CONTRACT_TAGS
});

// src/CommSignal/hopRates.ts
function computeRealAntennasHopRates(wire, held) {
  if (!wire) return [];
  const entries = [];
  for (const hop of wire) {
    const bits = hop.bitsPerSec?.magnitude;
    if (bits === void 0 || !Number.isFinite(bits)) continue;
    entries.push({
      fromNodeId: hop.fromNodeId,
      toNodeId: hop.toNodeId,
      bitsPerSec: bits,
      ...held === void 0 ? {} : { held }
    });
  }
  return entries;
}
REALANTENNAS.registerContribution({
  id: "comm-signal-hop-rates",
  contributes: "comm-signal.hop-rates",
  requires: "realantennas",
  deps: [REALANTENNAS_HOP_RATES_TOPIC],
  compute: (topics) => computeRealAntennasHopRates(
    lastValue(topics[REALANTENNAS_HOP_RATES_TOPIC]),
    topics[REALANTENNAS_HOP_RATES_TOPIC]
  )
});

// src/CommSignalRaAugment/index.tsx
import {
  registerAugment,
  useTelemetry
} from "@ksp-gonogo/sitrep-sdk";
import { Badge, Grid, Stack, Text, Unit } from "@ksp-gonogo/ui-kit";

// src/hopExt.ts
import {
  PROVIDER_EXTENSIONS_FIELD,
  registerProviderExtensionShape
} from "@ksp-gonogo/sitrep-sdk";
var REALANTENNAS_PROVIDER_ID = "realantennas";
var COMMS_HOP_TYPE = "CommsHop";
var REALANTENNAS_HOP_EXT_TYPE = "RealAntennasHopExt";
registerProviderExtensionShape(
  COMMS_HOP_TYPE,
  REALANTENNAS_PROVIDER_ID,
  REALANTENNAS_HOP_EXT_TYPE
);
function readRealAntennasHopExt(hop) {
  const bag = hop?.[PROVIDER_EXTENSIONS_FIELD];
  if (bag === void 0 || bag === null) return void 0;
  const namespaced = bag[REALANTENNAS_PROVIDER_ID];
  if (namespaced === null || typeof namespaced !== "object") return void 0;
  return namespaced;
}

// src/CommSignalRaAugment/index.tsx
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
function primaryHop(hops) {
  return hops && hops.length > 0 ? hops[0] : void 0;
}
function useLinkDown() {
  const link = useTelemetry("comms.link");
  return link.state === "observed" && link.value.connected === false;
}
var LABEL_STYLE = {
  letterSpacing: "0.1em",
  textTransform: "uppercase"
};
function CommSignalRaBadges() {
  const path = useTelemetry("comms.path");
  const linkDown = useLinkDown();
  const ext = readRealAntennasHopExt(
    primaryHop(path.state === "observed" ? path.value.hops : void 0)
  );
  if (linkDown || !ext?.band) return null;
  return /* @__PURE__ */ jsxs(Badge, { tone: "info", children: [
    ext.band,
    "-band"
  ] });
}
function CommSignalRaSection() {
  const marginReading = useTelemetry("comms.linkMargin");
  const path = useTelemetry("comms.path");
  const linkDown = useLinkDown();
  const margin = marginReading.state === "observed" ? marginReading.value : void 0;
  const ext = readRealAntennasHopExt(
    primaryHop(path.state === "observed" ? path.value.hops : void 0)
  );
  const hasMargin = margin?.decibelMargin !== void 0;
  const hasExt = ext !== void 0 && (!!ext.band || ext.techLevel != null || ext.modulationBits != null || !!ext.encoder || ext.requiredEbN0 != null || ext.beamwidth != null || ext.reverseBitsPerSec != null);
  if (linkDown || !hasMargin && !hasExt) return null;
  return (
    // Labelled "LINK BUDGET", not "RealAntennas": the operator gets the link
    // data this section presents, not which mod computed it.
    /* @__PURE__ */ jsxs(Stack, { gap: "caption", "aria-label": "Link budget detail", children: [
      /* @__PURE__ */ jsx(Text, { size: "xs", level: "muted", style: LABEL_STYLE, children: "Link budget" }),
      /* @__PURE__ */ jsxs(
        Grid,
        {
          cols: "auto 1fr",
          gap: "label-value",
          rowGap: "readout-row",
          align: "baseline",
          children: [
            hasMargin ? /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsx(Text, { size: "xs", level: "muted", style: LABEL_STYLE, children: "Margin" }),
              /* @__PURE__ */ jsxs(Text, { size: "sm", tone: margin?.closesLink ? "go" : "nogo", children: [
                /* @__PURE__ */ jsx(Unit, { value: margin?.decibelMargin }),
                margin?.closesLink === false ? " (open)" : null
              ] })
            ] }) : null,
            ext?.band ? /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsx(Text, { size: "xs", level: "muted", style: LABEL_STYLE, children: "Band" }),
              /* @__PURE__ */ jsxs(Text, { size: "sm", children: [
                ext.band,
                "-band"
              ] })
            ] }) : null,
            ext?.encoder ? /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsx(Text, { size: "xs", level: "muted", style: LABEL_STYLE, children: "Encoder" }),
              /* @__PURE__ */ jsx(Text, { size: "sm", children: ext.encoder })
            ] }) : null,
            ext?.modulationBits != null ? /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsx(Text, { size: "xs", level: "muted", style: LABEL_STYLE, children: "Modulation" }),
              /* @__PURE__ */ jsxs(Text, { size: "sm", children: [
                ext.modulationBits.magnitude,
                " bit",
                ext.modulationBits.magnitude === 1 ? "" : "s",
                " per symbol"
              ] })
            ] }) : null,
            ext?.techLevel != null ? /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsx(Text, { size: "xs", level: "muted", style: LABEL_STYLE, children: "Tech level" }),
              /* @__PURE__ */ jsx(Text, { size: "sm", children: /* @__PURE__ */ jsx(Unit, { value: ext.techLevel }) })
            ] }) : null,
            ext?.requiredEbN0 != null ? /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsx(Text, { size: "xs", level: "muted", style: LABEL_STYLE, children: "Req Eb/N0" }),
              /* @__PURE__ */ jsx(Text, { size: "sm", children: /* @__PURE__ */ jsx(Unit, { value: ext.requiredEbN0 }) })
            ] }) : null,
            ext?.reverseBitsPerSec != null ? /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsx(Text, { size: "xs", level: "muted", style: LABEL_STYLE, children: "Uplink rate" }),
              /* @__PURE__ */ jsx(Text, { size: "sm", children: /* @__PURE__ */ jsx(Unit, { value: ext.reverseBitsPerSec }) })
            ] }) : null
          ]
        }
      )
    ] })
  );
}
registerAugment({
  id: "realantennas-comm-signal-badge",
  augments: "comm-signal.badges",
  requires: "realantennas",
  channels: ["comms.path", "comms.link"],
  component: CommSignalRaBadges,
  owner: REALANTENNAS
});
registerAugment({
  id: "realantennas-comm-signal-section",
  augments: "comm-signal.sections",
  requires: "realantennas",
  channels: ["comms.linkMargin", "comms.path", "comms.link"],
  component: CommSignalRaSection,
  owner: REALANTENNAS
});

// src/commands.ts
import { registerUplinkCommand } from "@ksp-gonogo/sitrep-sdk";

// src/__generated__/command-map.ts
var GENERATED_COMMAND_RAIL = {
  "realantennas.antenna.target": { replies: true, delayed: true },
  "realantennas.antenna.targetChain": { replies: true, delayed: true },
  "realantennas.antenna.targetHome": { replies: true, delayed: true },
  "realantennas.vessel.setAutoRetarget": { replies: true, delayed: true }
};
var GENERATED_COMMAND_IDS = [
  "realantennas.antenna.target",
  "realantennas.antenna.targetChain",
  "realantennas.antenna.targetHome",
  "realantennas.vessel.setAutoRetarget"
];

// src/commands.ts
for (const id of GENERATED_COMMAND_IDS) {
  registerUplinkCommand(id, GENERATED_COMMAND_RAIL[id]);
}

// src/stationExt.ts
import {
  PROVIDER_EXTENSIONS_FIELD as PROVIDER_EXTENSIONS_FIELD2,
  registerProviderExtensionShape as registerProviderExtensionShape2
} from "@ksp-gonogo/sitrep-sdk";
var COMMS_GROUND_STATION_TYPE = "CommsGroundStation";
var REALANTENNAS_STATION_EXT_TYPE = "RealAntennasStationExt";
registerProviderExtensionShape2(
  COMMS_GROUND_STATION_TYPE,
  REALANTENNAS_PROVIDER_ID,
  REALANTENNAS_STATION_EXT_TYPE
);
function readRealAntennasStationExt(station) {
  const bag = station?.[PROVIDER_EXTENSIONS_FIELD2];
  if (bag === void 0 || bag === null) return void 0;
  const namespaced = bag[REALANTENNAS_PROVIDER_ID];
  if (namespaced === null || typeof namespaced !== "object") return void 0;
  return namespaced;
}

// src/predictionPower.ts
import {
  registerPredictionModel
} from "@ksp-gonogo/sitrep-sdk";
var MODEL_ID = "realantennas.idle";
var conditionNames = (condition) => (condition ?? "").split(",").map((name) => name.trim());
var drawsIdle = (kerbalism, condition) => {
  if (kerbalism) return true;
  const names = conditionNames(condition);
  return !names.includes("Disabled") && !names.includes("PermanentShutdown");
};
var partOfAntennaId = (antennaId) => {
  const part = antennaId.split("/")[0];
  return /^\d+$/.test(part) ? part : null;
};
var realAntennasIdlePower = {
  id: MODEL_ID,
  requires: "realantennas",
  deps: [
    "spaceCenter.scene",
    "system.uplinks",
    "realantennas.editor.power",
    "realantennas.antennas"
  ],
  build: (topics) => {
    const scene = topics["spaceCenter.scene"]?.scene;
    const kerbalism = (topics["system.uplinks"]?.uplinks ?? []).some(
      (uplink) => uplink.id === "kerbalism" && uplink.available
    );
    const rows = [];
    if (scene === "Editor") {
      for (const antenna of topics["realantennas.editor.power"]?.antennas ?? []) {
        rows.push({
          partId: antenna.partId,
          draw: antenna.idlePowerDrawEc,
          condition: antenna.condition
        });
      }
    } else if (scene === "Flight") {
      for (const antenna of topics["realantennas.antennas"] ?? []) {
        const partId = partOfAntennaId(antenna.antennaId);
        if (partId === null) continue;
        rows.push({
          partId,
          draw: antenna.idlePowerDrawEc,
          condition: antenna.condition
        });
      }
    }
    const resources = [];
    for (const row of rows) {
      if (row.draw == null) continue;
      const perSecond = Number(row.draw);
      if (!(perSecond > 0) || !drawsIdle(kerbalism, row.condition)) continue;
      resources.push({
        partId: row.partId,
        resource: "ElectricCharge",
        perSecond: -perSecond
      });
    }
    if (resources.length === 0) return null;
    return { id: MODEL_ID, resources };
  }
};
registerPredictionModel(realAntennasIdlePower);

// src/commsModel/register.ts
import { registerCommsModel } from "@ksp-gonogo/sitrep-sdk";

// src/commsModel/input.ts
var EDITOR_CRAFT_ID = "craft";
var plain = (v) => v == null ? null : Number(v);
var antennaOf = (a) => ({
  id: a.id,
  steerable: a.steerable,
  beamwidthDegrees: plain(a.beamwidthDegrees),
  beamwidthRadians: plain(a.beamwidthRadians),
  band: a.band ?? null,
  txPowerDbm: plain(a.txPowerDbm),
  gainDbi: plain(a.gainDbi),
  frequencyHz: plain(a.frequencyHz),
  symbolRateHz: plain(a.symbolRateHz),
  noiseTemperatureKelvin: plain(a.noiseTemperatureKelvin),
  requiredEbN0Db: plain(a.requiredEbN0Db),
  minSymbolRateHz: plain(a.minSymbolRateHz),
  modulationBits: plain(a.modulationBits),
  techLevel: plain(a.techLevel),
  encoderTechLevel: plain(a.encoderTechLevel),
  codingRate: plain(a.codingRate),
  encoderRequiredEbN0Db: plain(a.encoderRequiredEbN0Db),
  aim: a.aim,
  aimNodeId: a.aimNodeId ?? null,
  aimBodyIndex: plain(a.aimBodyIndex),
  groundBodyIndex: plain(a.groundBodyIndex),
  aimLatitude: plain(a.aimLatitude),
  aimLongitude: plain(a.aimLongitude),
  aimAltitude: plain(a.aimAltitude),
  aimAzimuth: plain(a.aimAzimuth),
  aimElevation: plain(a.aimElevation),
  aimForward: plain(a.aimForward)
});
var thermalOf = (t) => ({
  isSun: t.isSun,
  hasAtmosphere: t.hasAtmosphere,
  atmosphereTemperature: Number(t.atmosphereTemperature),
  albedo: Number(t.albedo),
  coreTemperatureOffset: Number(t.coreTemperatureOffset),
  solarLuminosity: Number(t.solarLuminosity),
  stefanBoltzmann: Number(t.stefanBoltzmann)
});
var bodyOf = (b) => ({
  bodyIndex: Number(b.bodyIndex),
  radiusMeters: Number(b.radiusMeters),
  temperatureKelvin: Number(b.temperatureKelvin),
  isStar: b.isStar,
  temperatureInQuestion: b.temperatureInQuestion,
  thermal: b.thermal ? thermalOf(b.thermal) : null
});
var editorAntennaOf = (a) => ({
  id: a.antennaId,
  steerable: a.steerable ?? false,
  beamwidthDegrees: plain(a.beamwidth),
  band: a.band ?? null,
  txPowerDbm: plain(a.txPowerDbm),
  gainDbi: plain(a.gain),
  frequencyHz: plain(a.frequency),
  symbolRateHz: plain(a.symbolRate),
  noiseTemperatureKelvin: plain(a.microwaveTemperature),
  minSymbolRateHz: plain(a.minSymbolRate),
  modulationBits: plain(a.modulationBits),
  techLevel: plain(a.techLevel),
  encoderTechLevel: plain(a.encoderTechLevel),
  codingRate: plain(a.codingRate),
  encoderRequiredEbN0Db: plain(a.encoderRequiredEbN0),
  aim: "Untargeted"
});
function raCommsInputFrom(payload, editor) {
  if (!payload) return null;
  const craft = editor?.antennas ? {
    [EDITOR_CRAFT_ID]: {
      antennas: editor.antennas.map(editorAntennaOf),
      bodyIndex: null
    }
  } : {};
  return {
    value: {
      minRelayTechLevel: plain(payload.minRelayTechLevel),
      nodes: {
        ...Object.fromEntries(
          payload.nodes.map((n) => [
            n.id,
            {
              antennas: n.antennas.map(antennaOf),
              bodyIndex: plain(n.bodyIndex)
            }
          ])
        ),
        ...craft
      },
      occluders: payload.occluders.map(bodyOf)
    }
  };
}

// src/commsModel/definition.ts
var REALANTENNAS_COMMS_MODEL = {
  id: "realantennas",
  requires: "realantennas",
  module: { export: "raCommsModel" },
  deps: ["realantennas.commsModel", "realantennas.editor.antennaFigures"],
  data: (topics) => raCommsInputFrom(
    topics["realantennas.commsModel"],
    topics["realantennas.editor.antennaFigures"]
  )
};

// src/commsModel/register.ts
registerCommsModel(REALANTENNAS_COMMS_MODEL);

// src/CommSignal/linkRate.ts
function realAntennasLinkRate(rate) {
  const bits = rate?.downBitsPerSec?.magnitude;
  if (bits === void 0 || !Number.isFinite(bits)) return null;
  return [{ bitsPerSec: bits }];
}
REALANTENNAS.registerContribution({
  id: "comm-signal-link-rate",
  contributes: "comm-signal.link-rate",
  requires: "realantennas",
  priority: 2,
  deps: [COMMS_DATA_RATE_TOPIC],
  compute: (topics) => {
    const reading = topics[COMMS_DATA_RATE_TOPIC];
    return reading.state === "observed" ? realAntennasLinkRate(reading.value) : null;
  }
});

// src/CommSignalAntennaTargets/index.tsx
import {
  registerAugment as registerAugment2,
  useCommand as useCommand3,
  useTelemetry as useTelemetry2
} from "@ksp-gonogo/sitrep-sdk";
import {
  Button as Button2,
  Card as Card2,
  Cluster as Cluster3,
  Field,
  FieldLabel,
  Grid as Grid2,
  HeldFigure as HeldFigure2,
  heldFigureOf as heldFigureOf2,
  heldMarking as heldMarking2,
  Input,
  magnitudeOf as magnitudeOf2,
  SectionTitle as SectionTitle2,
  Select,
  Stack as Stack4,
  SubjectHeading,
  Text as Text4,
  Unit as Unit4
} from "@ksp-gonogo/ui-kit";
import { useCallback, useId as useId2, useState } from "react";

// src/CommSignalAntennaTargets/chain.tsx
import { useCommand, value } from "@ksp-gonogo/sitrep-sdk";
import {
  Badge as Badge2,
  Button,
  Cluster,
  magnitudeOf,
  magnitudeOr,
  Stack as Stack2,
  Text as Text2,
  Unit as Unit2
} from "@ksp-gonogo/ui-kit";
import { Fragment as Fragment2, jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
var LABEL_STYLE2 = {
  letterSpacing: "0.1em",
  textTransform: "uppercase"
};
var MODE_LABELS = {
  BodyCenter: "Body centre",
  Vessel: "Vessel",
  BodyLatLonAlt: "Surface point",
  AzEl: "Azimuth / elevation",
  OrbitRelative: "Orbit relative"
};
var STATE_SEVERITY = {
  holding: "go",
  settling: "info",
  walking: "warn",
  blocked: "caution"
};
var STATE_LABELS = {
  holding: "Holding",
  settling: "Settling",
  walking: "Walking",
  blocked: "Blocked"
};
function StepLabel({ step }) {
  const mode = MODE_LABELS[step.mode] ?? step.mode;
  if (step.mode === "Vessel") {
    return /* @__PURE__ */ jsxs2(Fragment2, { children: [
      mode,
      step.vesselId ? ` \xB7 ${step.vesselId}` : ""
    ] });
  }
  if (step.mode === "BodyCenter") {
    return /* @__PURE__ */ jsx2(Fragment2, { children: `${mode} \xB7 ${step.bodyName || "home"}` });
  }
  if (step.mode === "BodyLatLonAlt") {
    return /* @__PURE__ */ jsxs2(Fragment2, { children: [
      `${mode} \xB7 ${step.bodyName || "home"} `,
      /* @__PURE__ */ jsx2(Unit2, { value: degrees(step.latitude) }),
      " / ",
      /* @__PURE__ */ jsx2(Unit2, { value: degrees(step.longitude) }),
      step.altitude != null ? /* @__PURE__ */ jsxs2(Fragment2, { children: [
        " \xB7 ",
        /* @__PURE__ */ jsx2(Unit2, { value: metres(step.altitude) })
      ] }) : null
    ] });
  }
  if (step.mode === "AzEl") {
    return /* @__PURE__ */ jsxs2(Fragment2, { children: [
      `${mode} \xB7 `,
      /* @__PURE__ */ jsx2(Unit2, { value: degrees(step.azimuth) }),
      " / ",
      /* @__PURE__ */ jsx2(Unit2, { value: degrees(step.elevation) })
    ] });
  }
  return /* @__PURE__ */ jsxs2(Fragment2, { children: [
    `${mode} \xB7 `,
    /* @__PURE__ */ jsx2(Unit2, { value: degrees(step.forward) }),
    " / ",
    /* @__PURE__ */ jsx2(Unit2, { value: degrees(step.elevation) })
  ] });
}
function degrees(quantity) {
  const magnitude = magnitudeOf(quantity);
  return magnitude === null ? void 0 : value("\xB0", magnitude);
}
function metres(quantity) {
  const magnitude = magnitudeOf(quantity);
  return magnitude === null ? void 0 : value("m", magnitude);
}
function positioned(steps) {
  return steps.map((step, position) => ({ position, step }));
}
function AntennaChain({
  antennaId,
  antennaName,
  chain,
  draft,
  onStage,
  onUnstage,
  onSent
}) {
  const setChain = useCommand("realantennas.antenna.targetChain");
  const activeStep = magnitudeOf(chain?.activeStep);
  const laps = magnitudeOr(chain?.laps, 0);
  return /* @__PURE__ */ jsxs2(Stack2, { gap: "related-dense", children: [
    /* @__PURE__ */ jsxs2(Cluster, { gap: "related-comfortable", wrap: true, align: "center", children: [
      /* @__PURE__ */ jsx2(Text2, { size: "xs", level: "muted", style: LABEL_STYLE2, children: "Fallback chain" }),
      chain ? /* @__PURE__ */ jsx2(Badge2, { tone: STATE_SEVERITY[chain.walkPhase] ?? "info", size: "sm", children: STATE_LABELS[chain.walkPhase] ?? chain.walkPhase }) : /* @__PURE__ */ jsx2(Text2, { size: "xs", level: "muted", children: "None set" }),
      laps > 0 ? /* @__PURE__ */ jsx2(Text2, { size: "xs", level: "muted", children: `${laps} full ${laps === 1 ? "pass" : "passes"} with no link` }) : null
    ] }),
    chain?.detail ? /* @__PURE__ */ jsx2(Text2, { size: "xs", level: "muted", children: chain.detail }) : null,
    chain ? /* @__PURE__ */ jsx2("ol", { "aria-label": `Fallback chain for ${antennaName}`, children: positioned(chain.steps).map(({ position, step }) => {
      const aimedHere = position === activeStep;
      return /* @__PURE__ */ jsx2("li", { children: /* @__PURE__ */ jsxs2(Text2, { size: "sm", level: aimedHere ? void 0 : "muted", children: [
        /* @__PURE__ */ jsx2(StepLabel, { step }),
        aimedHere ? " \xB7 aimed here now" : ""
      ] }) }, position);
    }) }) : null,
    chain ? /* @__PURE__ */ jsxs2(Text2, { size: "xs", level: "muted", children: [
      "Each target is given ",
      /* @__PURE__ */ jsx2(Unit2, { value: chain.settleSeconds }),
      " to produce a link before the craft tries the next."
    ] }) : null,
    draft.length > 0 ? /* @__PURE__ */ jsx2("ol", { "aria-label": `Chain being composed for ${antennaName}`, children: positioned(draft).map(({ position, step }) => /* @__PURE__ */ jsx2("li", { children: /* @__PURE__ */ jsx2(Text2, { size: "sm", children: /* @__PURE__ */ jsx2(StepLabel, { step }) }) }, position)) }) : null,
    /* @__PURE__ */ jsxs2(Cluster, { gap: "related-comfortable", wrap: true, justify: "start", children: [
      /* @__PURE__ */ jsx2(Button, { variant: "ghost", type: "button", onClick: onStage, children: "ADD TARGET ABOVE" }),
      draft.length > 0 ? /* @__PURE__ */ jsx2(Button, { variant: "ghost", type: "button", onClick: onUnstage, children: "REMOVE LAST" }) : null,
      draft.length > 0 ? /* @__PURE__ */ jsx2(
        Button,
        {
          command: setChain.with(
            { antennaId, steps: [...draft] },
            {
              label: `Set the fallback chain for ${antennaName}`,
              onConfirmed: onSent
            }
          ),
          variant: "ghost",
          size: "sm",
          confirmLabel: "CONFIRM CHAIN",
          children: "SET CHAIN"
        }
      ) : null,
      chain ? /* @__PURE__ */ jsx2(
        Button,
        {
          command: setChain.with(
            { antennaId, steps: [] },
            { label: `Clear the fallback chain for ${antennaName}` }
          ),
          variant: "ghost",
          size: "sm",
          confirmLabel: "CONFIRM CLEAR",
          children: "CLEAR CHAIN"
        }
      ) : null
    ] })
  ] });
}

// src/CommSignalAntennaTargets/retargeting.tsx
import { useCommand as useCommand2, value as value2 } from "@ksp-gonogo/sitrep-sdk";
import {
  Card,
  Cluster as Cluster2,
  HeldFigure,
  heldFigureOf,
  heldMarking,
  NULL_DISPLAY,
  SectionTitle,
  Stack as Stack3,
  Switch,
  Text as Text3,
  Unit as Unit3
} from "@ksp-gonogo/ui-kit";
import { useId } from "react";
import { jsx as jsx3, jsxs as jsxs3 } from "react/jsx-runtime";
function heldingOf(reading, words) {
  const marking = heldMarking(reading);
  return marking === null ? words : /* @__PURE__ */ jsx3(HeldFigure, { caption: marking.caption, kind: marking.kind, children: words });
}
function guidOf(nodeId) {
  return nodeId.startsWith("vessel:") ? nodeId.slice("vessel:".length) : nodeId;
}
function nameOf(nodeId, vessels, centres = []) {
  if (nodeId.startsWith("ground:")) {
    return centres.find((c) => c.id === nodeId)?.name || nodeId.slice("ground:".length);
  }
  const guid = guidOf(nodeId);
  return vessels.find((v) => v.id === guid)?.name || NULL_DISPLAY;
}
var LABEL_STYLE3 = {
  letterSpacing: "0.1em",
  textTransform: "uppercase"
};
function RetargetSwitch({ vesselId, heading, entry }) {
  const switchId = useId();
  const setAutoRetarget = useCommand2("realantennas.vessel.setAutoRetarget");
  const allowed = entry?.allowed ?? true;
  return /* @__PURE__ */ jsxs3(Cluster2, { gap: "related-comfortable", align: "center", wrap: true, justify: "start", children: [
    /* @__PURE__ */ jsx3(
      Switch,
      {
        state: allowed,
        id: switchId,
        "aria-label": `Automatic retargeting, ${heading}`,
        command: setAutoRetarget.toArgs(
          (next) => ({ vessel: vesselId, allow: next }),
          { label: `Automatic retargeting, ${heading}` }
        )
      }
    ),
    /* @__PURE__ */ jsx3("label", { htmlFor: switchId, style: { cursor: "pointer" }, children: /* @__PURE__ */ jsx3(Text3, { size: "xs", level: "muted", style: LABEL_STYLE3, children: "Automatic retargeting" }) })
  ] });
}
function BorrowedNotice({ entry, vessels, centres, reading }) {
  const borrowed = entry.borrowed;
  if (!borrowed) return null;
  return /* @__PURE__ */ jsxs3(Text3, { size: "sm", role: "status", children: [
    "Borrowed \xB7 ",
    borrowed.dishName || "a dish",
    " aimed at",
    " ",
    nameOf(borrowed.peerId, vessels, centres),
    " since",
    " ",
    /* @__PURE__ */ jsx3(Unit3, { value: heldFigureOf(borrowed.sinceUt, reading) }),
    " \xB7 turns back to",
    " ",
    borrowed.previousAim
  ] });
}
function LastNotice({ entry, vessels, centres, reading }) {
  const last = entry.last;
  if (!last || entry.borrowed) return null;
  const outcome = last.outcome === "restored" ? "put back" : last.outcome === "taken" ? "taken over by the operator" : "gone";
  return /* @__PURE__ */ jsxs3(Text3, { size: "xs", level: "muted", children: [
    "Last borrowed for ",
    nameOf(last.peerId, vessels, centres),
    ", ",
    outcome,
    ", for",
    " ",
    /* @__PURE__ */ jsx3(
      Unit3,
      {
        value: heldFigureOf(
          value2(
            "s",
            Math.max(0, last.endedUt.valueOf() - last.turnedUt.valueOf())
          ),
          reading
        )
      }
    )
  ] });
}
function Retargeting({
  vesselId,
  entries,
  reading,
  vessels,
  centres
}) {
  const own = entries.find((e) => e.vesselId === vesselId);
  const others = entries.filter(
    (e) => e.vesselId !== vesselId && (!e.allowed || e.borrowed)
  );
  return /* @__PURE__ */ jsxs3(Stack3, { gap: "related-dense", "aria-label": "Dish turning", children: [
    /* @__PURE__ */ jsx3(SectionTitle, { children: heldingOf(reading, "Dish turning") }),
    /* @__PURE__ */ jsx3(Card, { children: /* @__PURE__ */ jsxs3(Stack3, { gap: "related-dense", children: [
      /* @__PURE__ */ jsx3(Text3, { size: "xs", level: "muted", style: LABEL_STYLE3, children: "This craft" }),
      /* @__PURE__ */ jsx3(
        RetargetSwitch,
        {
          vesselId,
          heading: "This craft",
          entry: own
        }
      ),
      own ? /* @__PURE__ */ jsx3(
        BorrowedNotice,
        {
          entry: own,
          vessels,
          centres,
          reading
        }
      ) : null,
      own ? /* @__PURE__ */ jsx3(
        LastNotice,
        {
          entry: own,
          vessels,
          centres,
          reading
        }
      ) : null
    ] }) }),
    others.map((entry) => /* @__PURE__ */ jsx3(Card, { children: /* @__PURE__ */ jsxs3(Stack3, { gap: "related-dense", children: [
      /* @__PURE__ */ jsx3(Text3, { size: "xs", level: "muted", style: LABEL_STYLE3, children: nameOf(`vessel:${entry.vesselId}`, vessels) }),
      /* @__PURE__ */ jsx3(
        RetargetSwitch,
        {
          vesselId: entry.vesselId,
          heading: nameOf(`vessel:${entry.vesselId}`, vessels),
          entry
        }
      ),
      /* @__PURE__ */ jsx3(
        BorrowedNotice,
        {
          entry,
          vessels,
          centres,
          reading
        }
      )
    ] }) }, entry.vesselId))
  ] });
}

// src/CommSignalAntennaTargets/index.tsx
import { Fragment as Fragment3, jsx as jsx4, jsxs as jsxs4 } from "react/jsx-runtime";
var MODES = [
  { id: "BodyCenter", label: "Body centre" },
  { id: "Vessel", label: "Vessel" },
  { id: "BodyLatLonAlt", label: "Surface point" },
  { id: "AzEl", label: "Azimuth / elevation" },
  { id: "OrbitRelative", label: "Orbit relative" }
];
var LABEL_STYLE4 = {
  letterSpacing: "0.1em",
  textTransform: "uppercase"
};
function numberOf(text) {
  if (text.trim() === "") return void 0;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : void 0;
}
function SectionHeading({
  reading,
  children
}) {
  const marking = heldMarking2(reading);
  return /* @__PURE__ */ jsx4(SectionTitle2, { children: marking === null ? children : /* @__PURE__ */ jsx4(HeldFigure2, { caption: marking.caption, kind: marking.kind, children }) });
}
function AntennaCard({
  antenna,
  chain,
  bodies,
  vessels,
  reading
}) {
  const fieldId = useId2();
  const [mode, setMode] = useState("BodyCenter");
  const [bodyName, setBodyName] = useState("");
  const [vesselId, setVesselId] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [altitude, setAltitude] = useState("");
  const [azimuth, setAzimuth] = useState("");
  const [elevation, setElevation] = useState("");
  const [forward, setForward] = useState("");
  const target = useCommand3("realantennas.antenna.target");
  const targetHome = useCommand3("realantennas.antenna.targetHome");
  const [draft, setDraft] = useState([]);
  const composed = () => ({
    mode,
    vesselId: vesselId || void 0,
    bodyName: bodyName || void 0,
    latitude: numberOf(latitude),
    longitude: numberOf(longitude),
    altitude: numberOf(altitude),
    azimuth: numberOf(azimuth),
    elevation: numberOf(elevation),
    forward: numberOf(forward)
  });
  const stage = () => setDraft((entries) => [...entries, composed()]);
  const unstage = () => setDraft((entries) => entries.slice(0, -1));
  const clearDraft = useCallback(() => setDraft([]), []);
  const unlocked = antenna.availableTargetModes ?? [];
  const modeIsUnlocked = (id) => unlocked.includes(id);
  const antennaName = antenna.name ?? antenna.antennaId;
  const isOmni = antenna.steerable === false;
  const steerableUnread = antenna.steerable == null;
  return /* @__PURE__ */ jsx4(Card2, { children: /* @__PURE__ */ jsxs4(Stack4, { gap: "related-dense", children: [
    /* @__PURE__ */ jsx4(
      SubjectHeading,
      {
        status: isOmni ? /* @__PURE__ */ jsx4(Text4, { size: "xs", level: "muted", style: LABEL_STYLE4, children: "Omni" }) : null,
        children: /* @__PURE__ */ jsx4(Text4, { size: "sm", children: antennaName })
      }
    ),
    /* @__PURE__ */ jsxs4(
      Grid2,
      {
        cols: "auto 1fr",
        gap: "section-compact",
        rowGap: "related-dense",
        align: "baseline",
        children: [
          antenna.techLevel != null ? /* @__PURE__ */ jsxs4(Fragment3, { children: [
            /* @__PURE__ */ jsx4(Text4, { size: "xs", level: "muted", style: LABEL_STYLE4, children: "Tech level" }),
            /* @__PURE__ */ jsx4(Text4, { size: "sm", children: /* @__PURE__ */ jsx4(Unit4, { value: heldFigureOf2(antenna.techLevel, reading) }) })
          ] }) : null,
          !isOmni ? /* @__PURE__ */ jsxs4(Fragment3, { children: [
            /* @__PURE__ */ jsx4(Text4, { size: "xs", level: "muted", style: LABEL_STYLE4, children: "Aimed at" }),
            /* @__PURE__ */ jsx4(
              Text4,
              {
                size: "sm",
                level: antenna.targeted === true ? void 0 : "muted",
                children: antenna.targeted === true ? antenna.targetLabel : antenna.targeted === false ? "Not aimed" : "Could not be read"
              }
            )
          ] }) : null,
          !isOmni && antenna.cone10Db != null && magnitudeOf2(antenna.cone10Db) !== null ? /* @__PURE__ */ jsxs4(Fragment3, { children: [
            /* @__PURE__ */ jsx4(Text4, { size: "xs", level: "muted", style: LABEL_STYLE4, children: "Beam" }),
            /* @__PURE__ */ jsx4(Text4, { size: "sm", children: /* @__PURE__ */ jsx4(Unit4, { value: heldFigureOf2(antenna.cone10Db, reading) }) })
          ] }) : null
        ]
      }
    ),
    steerableUnread ? (
      /*
        No controls, and a line saying why there are none. The mod refuses
        both commands for this antenna on the same grounds, so a live AIM
        button would be a press that provably goes nowhere; an inert-looking
        card beside a stated reason is honest where a live-looking one that
        swallows the press is not.
      */
      /* @__PURE__ */ jsx4(Text4, { size: "xs", level: "muted", children: "RealAntennas would not say whether this antenna can be aimed, so the targeting controls are held." })
    ) : null,
    antenna.steerable === true ? (
      /*
        Two groups, not one run: the fields sit tight to each other and the
        actions a step further out. A press that lands as close to the last
        field as the fields do to one another reads as another field.
      */
      /* @__PURE__ */ jsxs4(Stack4, { gap: "section-compact", children: [
        /* @__PURE__ */ jsxs4(Stack4, { gap: "related-dense", children: [
          /* @__PURE__ */ jsxs4(Field, { children: [
            /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-mode`, children: "Mode" }),
            /* @__PURE__ */ jsx4(
              Select,
              {
                id: `${fieldId}-mode`,
                value: mode,
                onChange: (e) => setMode(e.target.value),
                children: MODES.map((m) => /* @__PURE__ */ jsx4(
                  "option",
                  {
                    value: m.id,
                    disabled: !modeIsUnlocked(m.id),
                    children: modeIsUnlocked(m.id) ? m.label : `${m.label} (locked)`
                  },
                  m.id
                ))
              }
            )
          ] }),
          mode === "Vessel" ? /* @__PURE__ */ jsxs4(Field, { children: [
            /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-vessel`, children: "Vessel" }),
            /* @__PURE__ */ jsxs4(
              Select,
              {
                id: `${fieldId}-vessel`,
                value: vesselId,
                onChange: (e) => setVesselId(e.target.value),
                children: [
                  /* @__PURE__ */ jsx4("option", { value: "", children: "Choose a target" }),
                  vessels.map((v) => /* @__PURE__ */ jsx4("option", { value: v.id, children: v.name }, v.id))
                ]
              }
            )
          ] }) : null,
          mode === "BodyCenter" || mode === "BodyLatLonAlt" ? /* @__PURE__ */ jsxs4(Field, { children: [
            /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-body`, children: "Body" }),
            /* @__PURE__ */ jsxs4(
              Select,
              {
                id: `${fieldId}-body`,
                value: bodyName,
                onChange: (e) => setBodyName(e.target.value),
                children: [
                  /* @__PURE__ */ jsx4("option", { value: "", children: "Home" }),
                  bodies.map((b) => /* @__PURE__ */ jsx4("option", { value: b, children: b }, b))
                ]
              }
            )
          ] }) : null,
          mode === "BodyLatLonAlt" ? /* @__PURE__ */ jsxs4(Cluster3, { gap: "related-comfortable", wrap: true, children: [
            /* @__PURE__ */ jsxs4(Field, { children: [
              /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-lat`, children: "Lat \xB0" }),
              /* @__PURE__ */ jsx4(
                Input,
                {
                  id: `${fieldId}-lat`,
                  inputMode: "decimal",
                  value: latitude,
                  onChange: (e) => setLatitude(e.target.value)
                }
              )
            ] }),
            /* @__PURE__ */ jsxs4(Field, { children: [
              /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-lon`, children: "Lon \xB0" }),
              /* @__PURE__ */ jsx4(
                Input,
                {
                  id: `${fieldId}-lon`,
                  inputMode: "decimal",
                  value: longitude,
                  onChange: (e) => setLongitude(e.target.value)
                }
              )
            ] }),
            /* @__PURE__ */ jsxs4(Field, { children: [
              /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-alt`, children: "Alt m" }),
              /* @__PURE__ */ jsx4(
                Input,
                {
                  id: `${fieldId}-alt`,
                  inputMode: "decimal",
                  value: altitude,
                  onChange: (e) => setAltitude(e.target.value)
                }
              )
            ] })
          ] }) : null,
          mode === "AzEl" ? /* @__PURE__ */ jsxs4(Cluster3, { gap: "related-comfortable", wrap: true, children: [
            /* @__PURE__ */ jsxs4(Field, { children: [
              /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-az`, children: "Az \xB0" }),
              /* @__PURE__ */ jsx4(
                Input,
                {
                  id: `${fieldId}-az`,
                  inputMode: "decimal",
                  value: azimuth,
                  onChange: (e) => setAzimuth(e.target.value)
                }
              )
            ] }),
            /* @__PURE__ */ jsxs4(Field, { children: [
              /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-el`, children: "El \xB0" }),
              /* @__PURE__ */ jsx4(
                Input,
                {
                  id: `${fieldId}-el`,
                  inputMode: "decimal",
                  value: elevation,
                  onChange: (e) => setElevation(e.target.value)
                }
              )
            ] })
          ] }) : null,
          mode === "OrbitRelative" ? /* @__PURE__ */ jsxs4(Cluster3, { gap: "related-comfortable", wrap: true, children: [
            /* @__PURE__ */ jsxs4(Field, { children: [
              /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-fwd`, children: "Prograde \xB0" }),
              /* @__PURE__ */ jsx4(
                Input,
                {
                  id: `${fieldId}-fwd`,
                  inputMode: "decimal",
                  value: forward,
                  onChange: (e) => setForward(e.target.value)
                }
              )
            ] }),
            /* @__PURE__ */ jsxs4(Field, { children: [
              /* @__PURE__ */ jsx4(FieldLabel, { htmlFor: `${fieldId}-oel`, children: "El \xB0" }),
              /* @__PURE__ */ jsx4(
                Input,
                {
                  id: `${fieldId}-oel`,
                  inputMode: "decimal",
                  value: elevation,
                  onChange: (e) => setElevation(e.target.value)
                }
              )
            ] })
          ] }) : null
        ] }),
        /* @__PURE__ */ jsxs4(Cluster3, { gap: "related-comfortable", wrap: true, justify: "start", children: [
          /* @__PURE__ */ jsx4(
            Button2,
            {
              command: target.with(
                {
                  antennaId: antenna.antennaId,
                  mode,
                  vesselId: vesselId || void 0,
                  bodyName: bodyName || void 0,
                  latitude: numberOf(latitude),
                  longitude: numberOf(longitude),
                  altitude: numberOf(altitude),
                  azimuth: numberOf(azimuth),
                  elevation: numberOf(elevation),
                  forward: numberOf(forward)
                },
                { label: `Aim ${antennaName}` }
              ),
              variant: "ghost",
              size: "sm",
              confirmLabel: "CONFIRM AIM",
              children: "AIM"
            }
          ),
          /* @__PURE__ */ jsx4(
            Button2,
            {
              command: targetHome.with(
                { antennaId: antenna.antennaId },
                { label: `Aim ${antennaName} at the home body` }
              ),
              variant: "ghost",
              size: "sm",
              confirmLabel: "CONFIRM HOME",
              children: "HOME"
            }
          )
        ] }),
        /* @__PURE__ */ jsx4(
          AntennaChain,
          {
            antennaId: antenna.antennaId,
            antennaName,
            chain,
            draft,
            onStage: stage,
            onUnstage: unstage,
            onSent: clearDraft
          }
        )
      ] })
    ) : null
  ] }) });
}
function CommSignalAntennaTargets() {
  const antennasReading = useTelemetry2("realantennas.antennas");
  const chainsReading = useTelemetry2("realantennas.antennaChains");
  const retargetingReading = useTelemetry2("realantennas.retargeting");
  const bodiesReading = useTelemetry2("trackingStation.bodies");
  const vesselsReading = useTelemetry2("trackingStation.catalog");
  const rosterReading = useTelemetry2("commandCentre.roster");
  const antennas = antennasReading.state === "observed" || antennasReading.state === "held" ? antennasReading.value : void 0;
  if (!antennas || antennas.length === 0) return null;
  const chains = new Map(
    (chainsReading.state === "observed" || chainsReading.state === "held" ? chainsReading.value : []).map((chain) => [chain.antennaId, chain])
  );
  const bodies = bodiesReading.state === "observed" || bodiesReading.state === "held" ? bodiesReading.value.bodies.map((b) => b.name).filter((n) => !!n) : [];
  const vessels = vesselsReading.state === "observed" || vesselsReading.state === "held" ? vesselsReading.value.entries.map((v) => ({
    id: v.vesselId,
    name: v.name || v.vesselId
  })) : [];
  const centres = rosterReading.state === "observed" || rosterReading.state === "held" ? rosterReading.value.flatMap(
    (c) => c.id ? [{ id: c.id, name: c.displayName ?? "" }] : []
  ) : [];
  const retargeting = retargetingReading.state === "observed" || retargetingReading.state === "held" ? retargetingReading.value : void 0;
  const source = antennas[0]?.meta?.source ?? "";
  const reportedVessel = source.startsWith("vessel:") ? source.slice("vessel:".length) : "";
  return /* @__PURE__ */ jsxs4(Stack4, { gap: "related-dense", "aria-label": "Antenna targeting", children: [
    /* @__PURE__ */ jsx4(SectionHeading, { reading: antennasReading, children: "Antenna targeting" }),
    antennas.map((antenna) => /* @__PURE__ */ jsx4(
      AntennaCard,
      {
        antenna,
        chain: chains.get(antenna.antennaId),
        bodies,
        vessels,
        reading: antennasReading
      },
      antenna.antennaId
    )),
    reportedVessel && retargeting ? /* @__PURE__ */ jsx4(
      Retargeting,
      {
        vesselId: reportedVessel,
        entries: retargeting,
        reading: retargetingReading,
        vessels,
        centres
      }
    ) : null
  ] });
}
registerAugment2({
  id: "realantennas-comm-signal-antenna-targets",
  augments: "comm-signal.sections",
  requires: "realantennas",
  channels: [
    "realantennas.antennas",
    "realantennas.antennaChains",
    "realantennas.retargeting",
    "trackingStation.bodies",
    "trackingStation.catalog",
    "commandCentre.roster"
  ],
  component: CommSignalAntennaTargets,
  owner: REALANTENNAS
});
export {
  COMMS_DATA_RATE_TOPIC,
  COMMS_LINK_MARGIN_TOPIC,
  CommSignalRaBadges,
  CommSignalRaSection,
  REALANTENNAS_ANTENNAS_TOPIC,
  REALANTENNAS_AVAILABLE_TOPIC,
  REALANTENNAS_CHAINS_TOPIC,
  REALANTENNAS_COMMS_MODEL_TOPIC,
  REALANTENNAS_EDITOR_FIGURES_TOPIC,
  REALANTENNAS_EDITOR_POWER_TOPIC,
  REALANTENNAS_FLEET_TOPIC,
  REALANTENNAS_HOP_RATES_TOPIC,
  REALANTENNAS_RETARGETING_TOPIC,
  REALANTENNAS_UNIT_SYMBOLS,
  GENERATED_COMMAND_IDS as UPLINK_COMMAND_IDS,
  computeRealAntennasHopRates,
  readRealAntennasHopExt,
  readRealAntennasStationExt
};
