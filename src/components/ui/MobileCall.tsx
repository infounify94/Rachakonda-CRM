import { PhoneCall } from "lucide-react";

export function MobileCall({ number, blocked, dial }: { number: string; blocked?: boolean; dial?:(phone:string)=>string }) {
  const phone = number.replace(/\s/g, "");
  if (blocked || !/^\+?[0-9]{8,15}$/.test(phone)) {
    return <span className="text-xs font-semibold">Calling unavailable</span>;
  }
  return <a onClick={e=>{if(dial)e.currentTarget.href=dial(phone)}} href={`tel:${phone}`} className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">
    <PhoneCall className="size-4"/>Call
  </a>;
}
