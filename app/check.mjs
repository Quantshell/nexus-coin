// node check.mjs preview : is the shared CIP-113 instance there, and is it the audited code?
import { connect } from "./net.mjs"; import { Volt } from "./ops.mjs";
import { assertDeploymentScripts, decodeProtocolParams, getInlineDatum } from "@easy1staking/cip113-sdk-ts";
import { standard } from "./net.mjs";
const v = new Volt(await connect(process.argv[2]));
try { console.log("scripts match the audited code:", assertDeploymentScripts(standard, v.dep) ?? "yes"); } catch (e) { console.log("MISMATCH", e.message); }
console.log("live wiring:", decodeProtocolParams(getInlineDatum(await v.params())));
const r = await v.registry(); console.log("registry entries:", r.nodes.length, "| tNEXUS registered:", !!r.own, "| place free:", !!r.covering(v.s.policy));
const refs = await v.refScripts(); console.log("shared scripts found:", Object.entries(refs).filter(([, u]) => u).map(([k]) => k).join(", "));
console.log("tNEXUS policy here:", v.s.policy);
// node check.mjs preview record : saves today's settings. Only after you know why they changed.
const params = await v.params();
if (process.argv[3] === "record") {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(new URL("vendor/cip113-preview-live.json", import.meta.url), JSON.stringify({ recorded: new Date().toISOString().slice(0, 10), ...(await v.sharedSettings(params)) }, null, 1) + "\n");
  console.log("recorded");
} else console.log("shared contracts since the record:", (await v.sharedChanges(params)).join(", ") || "unchanged");
