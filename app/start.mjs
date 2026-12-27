// node start.mjs local|preview : puts tNEXUS on a test network. Safe to run again.
import { connect } from "./net.mjs";
import { Volt } from "./ops.mjs";
const net = await connect(process.argv[2]);
if (!net.deployment) { console.log("CIP-113 contracts:"); await (await import("./devnet.mjs")).deployStandard(net); }
const v = new Volt(net);
const refs = await v.refScripts().catch((e) => { throw e; });
if (!refs.volt || !refs.mint) { console.log("our scripts     ", await v.send(await v.publishScripts())); v._refs = null; }
if (!(await v.registry()).own) {
  try { console.log("switch on       ", await v.send(await v.switchOn())); }
  catch (e) { if (!/already|registered|3145/i.test(JSON.stringify(e) + e.message + e.cause)) throw e; }
  console.log("registry entry  ", await v.send(await v.register()));
}
console.log("tNEXUS policy    ", v.s.policy, "\nscript          ", v.s.volt.hash);
