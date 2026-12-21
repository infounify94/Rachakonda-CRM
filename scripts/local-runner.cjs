// On Windows hosts without child-process pipes, run the same tools with
// thread workers. Normal Linux, CI and unrestricted Windows use their CLIs.
const { spawnSync } = require("node:child_process");
const limited = process.platform === "win32" &&
  spawnSync(process.execPath, ["-v"], {windowsHide:true}).error?.code === "EPERM";
const test = process.argv[2] === "test";
const args = process.argv.slice(3);

if (!limited || !test) {
  const tool = test ? require("node:path").join(require("node:path").dirname(require.resolve("vitest/package.json")),"vitest.mjs") : require.resolve("next/dist/bin/next");
  const options = limited ? ["--require",require.resolve("./next-thread-config.cjs")] : [];
  const child = spawnSync(process.execPath,[...options,tool,test?"run":"build",...args],{
    stdio:"inherit",env:limited ? {...process.env,CRM_THREAD_BUILD:"1"} : process.env
  });
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
} else {
  runVitest().catch(error=>{console.error(error);process.exitCode=1});
}

async function runVitest(){
  const {startVitest}=await import("vitest/node");
  const ts=require("typescript");
  const file=require.resolve("../vitest.config.ts");
  const cfg=ts.transpileModule(require("node:fs").readFileSync(file,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}
  });
  const mod=new module.constructor(file,module);
  mod.filename=file;
  mod.paths=module.paths;
  mod._compile(cfg.outputText,file);
  const config=mod.exports.default;
  const ctx=await startVitest("test",args,{
    ...config.test,run:true,config:false,pool:"threads",maxWorkers:1,minWorkers:1,
  },{
    resolve:{...config.resolve,preserveSymlinks:true},
    esbuild:false,
    plugins:[{name:"typescript-no-child-process",enforce:"pre",transform(code,id){
      if(!id.endsWith(".ts")||id.includes("node_modules"))return;
      return ts.transpileModule(code.replaceAll("process.env.NODE_ENV","process.env['NODE_ENV']"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
    }}]
  });
  if (!ctx) throw Error("Vitest did not start");
  await ctx.close();
}
