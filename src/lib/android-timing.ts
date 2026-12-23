export type DeviceTiming = {start:number; seconds:number; end:number};

export function validTiming(t:DeviceTiming, now = Date.now()) {
  return [t.start,t.seconds,t.end].every(Number.isSafeInteger)
    && t.start > 0 && t.start <= now && now-t.start <= 86400000
    && t.seconds >= 0 && t.seconds <= 14400
    && (t.end===0 || (t.end>=t.start && t.end<=now && t.end-t.start<=14700000))
    && t.start + t.seconds*1000 <= (t.end || now)+1000;
}

export function readTiming(data:unknown, token:string, now=Date.now()): DeviceTiming|null {
  if (!token || typeof data!=="string" || data.length>512) return null;
  try {
    const t=JSON.parse(data);
    if(t?.type!=="rscrm.call" || t.token!==token || !validTiming(t,now)) return null;
    return {start:t.start, seconds:t.seconds, end:t.end};
  } catch { return null; }
}

export function isAndroidCrm() {
  return typeof navigator!=="undefined" && navigator.userAgent.includes("RachakondaAndroid/1");
}
