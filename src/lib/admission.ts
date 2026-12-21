export const admissionCourses=["EAPCET","NEET","POLYCET","JEE","ECET"] as const;
export function readyForForm(l:{stage:string; latestInterest?:string|null}){
  return !["ADMITTED","CLOSED_NOT_CONVERTED"].includes(l.stage) &&
    (l.stage==="COUNSELLING_BOOKED" || ["INTERESTED","HIGHLY_INTERESTED","WANTS_COUNSELLING"].includes(l.latestInterest ?? ""));
}
