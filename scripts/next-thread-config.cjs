// Next 15 sends the build configuration to exportPages. Process IPC
// drops functions but structured clone rejects them. Only copy this payload,
// after headers and build ID have already been resolved by the main process.
const {Worker}=require("node:worker_threads");
const post=Worker.prototype.postMessage;
Worker.prototype.postMessage=function(message,...args){
  if(Array.isArray(message) && message[2]==="exportPages" && message[3]?.[0]?.nextConfig){
    const [job,...rest]=message[3];
    const nextConfig=Object.fromEntries(Object.entries(job.nextConfig).filter(([,v])=>typeof v!=="function"));
    message=[...message];
    const options=job.options?.nextConfig ? {...job.options,nextConfig} : job.options;
    message[3]=[{...job,nextConfig,options},...rest];
  }
  return post.call(this,message,...args);
};
