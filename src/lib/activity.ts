export function periodBounds(day:string,period:string){
  const date=new Date(day+"T00:00:00Z");
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day||!["day","week","month"].includes(period))return null;
  if(period==="week")date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
  if(period==="month")date.setUTCDate(1);
  const gte=new Date(date.getTime()-19800000);
  if(period==="month")date.setUTCMonth(date.getUTCMonth()+1);
  else date.setUTCDate(date.getUTCDate()+(period==="week"?7:1));
  return {gte,lt:new Date(date.getTime()-19800000)};
}
export function canCreateEmployee(role:string,target:string){
  if(role==="COUNSELLOR")return ["TELECALLER","SUPERVISOR"].includes(target);
  if(role==="SUPERVISOR")return target==="TELECALLER";
  return ["ADMIN","SUPER_ADMIN"].includes(role)&&target!=="SUPER_ADMIN";
}
