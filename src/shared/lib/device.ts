export interface DeviceInfo {
  isIos: boolean
  iosVersion: number | null
}

export function detectDeviceInfo(): DeviceInfo {
  const ua = navigator.userAgent
  const isIpadOs = /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1
  const isIos = /iPhone|iPad|iPod/i.test(ua) || isIpadOs
  const iosMatch = ua.match(/\bOS (\d+)[._]\d+/)
  const versionMatch = ua.match(/\bVersion\/(\d+)/)
  const iosVersion = iosMatch
    ? Number(iosMatch[1])
    : isIpadOs && versionMatch
      ? Number(versionMatch[1])
      : null

  return { isIos, iosVersion }
}
