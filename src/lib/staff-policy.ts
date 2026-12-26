import type {UserRole} from "@prisma/client";

export function canDeleteStaff(actor:{id:string;role:UserRole}, target:{id:string;role:UserRole}) {
  if (!actor.id || actor.id===target.id || target.role==="SUPER_ADMIN") return false;
  return actor.role==="SUPER_ADMIN" || (actor.role==="ADMIN" && target.role!=="ADMIN");
}
