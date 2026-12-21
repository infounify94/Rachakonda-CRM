type Person={id:string;name:string};
type Touch={agent:Person;connectivityDisposition:string|null};
export function effort(calls:Touch[],visits:{bookedBy:Person;status:string}[],tasks:{assignedTo:Person;status:string}[]){
  const rows=new Map<string,{name:string;attempts:number;connected:number;results:Record<string,number>;visits:number;attended:number;followUps:number}>();
  function person(p:Person){
    if(!rows.has(p.id))rows.set(p.id,{name:p.name,attempts:0,connected:0,results:{},visits:0,attended:0,followUps:0});
    return rows.get(p.id)!;
  }
  for(const call of calls){
    const outcome=call.connectivityDisposition;
    if(!outcome)continue;
    const r=person(call.agent);r.attempts++;
    if(outcome==="CONNECTED")r.connected++;
    else r.results[outcome]=(r.results[outcome]??0)+1;
  }
  for(const v of visits){const r=person(v.bookedBy);r.visits++;if(v.status==="ATTENDED")r.attended++}
  for(const task of tasks)if(task.status==="COMPLETED")person(task.assignedTo).followUps++;
  return Array.from(rows.values());
}
