// node attack.mjs local : tries to cheat the real contracts on a real node.
// Every attack must be refused BY A SCRIPT. An error of another kind is a fault
// in the attack, not a defence, and it fails the run. Beside the attacks run
// honest twins, which must pass: they show that the attack was built correctly.
import { Bytes, Credential, Address, Data } from "@evolution-sdk/evolution";
import { registryNodeDatum, outputAssets, mintAssetsFromMap, stringToHex, voidData, buildEvoScript, paymentCredentialHash } from "@easy1staking/cip113-sdk-ts";
import { InlineDatum } from "@evolution-sdk/evolution";
import { connect, NIGHT_SCRIPT } from "./net.mjs";
import { Volt, qty, ada, NIGHT_UNIT } from "./ops.mjs";

const net = await connect(process.argv[2] ?? "local");
if (net.network !== "local") throw new Error("Attacks run on the local network only.");
const v = new Volt(net), M = 1_000_000n;
let failed = 0;

function text(e) {
  let out = "", seen = new Set();
  const walk = (x) => {
    if (x == null || seen.has(x)) return;
    if (typeof x === "object") { seen.add(x); out += " " + (x.message ?? ""); for (const k of Reflect.ownKeys(x)) if (k !== "stack") walk(x[k]); } else out += " " + String(x);
  };
  walk(e);
  return out;
}
const byScript = (t) => /3010|3117|3012|validator returned false|failed to execute|terminated|crashed|scripts? (terminated|failed)|Validation(Failure|Error)|evaluation failed/i.test(t);

async function refused(name, make) {
  try { await make(); console.log("ACCEPTED !!", name); failed++; } catch (e) {
    const t = text(e);
    if (byScript(t)) console.log("refused     ", name);
    else { console.log("WRONG REASON", name, "\n   ", t.replace(/\s+/g, " ").slice(0, 700)); failed++; }
  }
}
async function allowed(name, make) {
  try { await make(); console.log("allowed     ", name); } catch (e) { console.log("BROKEN TWIN ", name, "\n   ", text(e).replace(/\s+/g, " ").slice(0, 700)); failed++; }
}

const JUNK = buildEvoScript(NIGHT_SCRIPT);
const a1 = v.holding("Agent 1"), me = v.holding("Mallory");
for (const n of ["Agent 1", "Mallory"]) await v.send(await v.testNight(n, 1000n * M));
await v.send(await v.mint("Agent 1", 50n * M));
await v.send(await v.mint("Mallory", 50n * M));
const theirs = (await v.coins(a1)).filter((u) => qty(u, v.unit) === 50n * M).slice(0, 1);
const mine = (await v.coins(me)).filter((u) => qty(u, v.unit) === 50n * M).slice(0, 1);
const mint = (o, more = {}) => v.compose({ payer: "Mallory", mint: 50n * M, outputs: [{ address: me, ada: 50n * M, night: 50n * M, volt: 50n * M, ...o }], ...more });
const purse = net.wallets.Mallory.address;

console.log("\nMaking VOLT without paying for it");
await allowed("twin: an honest mint", () => mint({}));
await refused("mint with 1 unit of ADA too little", () => mint({ ada: 50n * M - 1n }));
await refused("mint with 1 unit of NIGHT too little", () => mint({ night: 50n * M - 1n }));
await refused("mint with no NIGHT", () => mint({ night: 0n }));
await refused("mint with a fake NIGHT", () => mint({ night: 0n, other: [[NIGHT_UNIT + stringToHex("NIGHT"), 50n * M]] }, {
  extraMint: (tx) => tx.mintAssets({ assets: mintAssetsFromMap(new Map([[NIGHT_UNIT + stringToHex("NIGHT"), 50n * M]])), redeemer: voidData() }).attachScript({ script: JUNK }) }));
await refused("mint to an ordinary address, outside the rules", () => mint({ address: purse }));
await refused("mint without running our script", () => mint({}, { withVolt: false }));
await refused("one good coin covers for a bad one", () => v.compose({ payer: "Mallory", mint: 60n * M, outputs: [
  { address: me, ada: 100n * M, night: 50n * M, volt: 50n * M }, { address: me, ada: 2n * M, night: 10n * M, volt: 10n * M }] }));

console.log("\nTaking the backing out of a coin");
const move = (outs, more = {}) => v.compose({ payer: "Mallory", spend: mine, outputs: outs, ...more });
await allowed("twin: split one coin in two", () => move([{ address: me, ada: 20n * M, night: 20n * M, volt: 20n * M }, { address: me, ada: 30n * M, night: 30n * M, volt: 30n * M }]));
await refused("keep the VOLT, take the ADA", () => move([{ address: me, ada: 2n * M, night: 50n * M, volt: 50n * M }]));
await refused("keep the VOLT, take the NIGHT", () => move([{ address: me, ada: 50n * M, night: 0n, volt: 50n * M }]));
await allowed("twin: redeem 1 of 50", () => move([{ address: me, ada: 49n * M, night: 49n * M, volt: 49n * M }], { mint: -M }));
await refused("burn 1 VOLT, take the backing of 50", () => move([{ address: me, ada: 2n * M, night: 1n, volt: 49n * M }], { mint: -M }));
await refused("take the ADA and leave out our script", () => move([{ address: me, ada: 2n * M, night: 50n * M, volt: 50n * M }], { withVolt: false }));
await refused("move VOLT to an ordinary address", () => move([{ address: purse, ada: 50n * M, night: 50n * M, volt: 50n * M }]));
await refused("put a second token beside VOLT, to use its powers later", () => mint({ other: [[NIGHT_UNIT + stringToHex("JUNK"), 1n]] }, {
  extraMint: (tx) => tx.mintAssets({ assets: mintAssetsFromMap(new Map([[NIGHT_UNIT + stringToHex("JUNK"), 1n]])), redeemer: voidData() }).attachScript({ script: JUNK }) }));

console.log("\nTaking somebody else's VOLT");
const whole = (address) => [{ address, ada: 50n * M, night: 50n * M, volt: 50n * M }];
await allowed("twin: the owner sends it", () => v.compose({ payer: "Agent 1", spend: theirs, outputs: whole(me) }));
await refused("Mallory sends it, without the owner's signature", () => v.compose({ payer: "Mallory", spend: theirs, outputs: whole(me) }));
await refused("Mallory redeems it, without the owner's signature", () => v.compose({ payer: "Mallory", spend: theirs, mint: -50n * M, outputs: [] }));
await refused("seize it through the standard's third-party door", () => v.compose({ payer: "Mallory", spend: theirs, action: "THIRD_PARTY", withVolt: false, outputs: [{ address: a1, ada: 50n * M, night: 50n * M, volt: 1n }, { address: me, ada: 2n * M, volt: 50n * M - 1n }] }));
await refused("the owner uses the standard's splitting door to drop ADA", () => move([{ address: me, ada: 2n * M, night: 50n * M, volt: 0n }, { address: me, ada: 2n * M, night: 0n, volt: 50n * M }], { action: "UNFRACKING", withVolt: false }));

console.log("\nChanging the rules");
const { own } = await v.registry();
const op = net.wallets.Operator, addr = (x) => Address.fromBech32(x);
const reg = (await v.registryScript()).registry;
const edit = async (w, node) => {
  const refs = await v.refScripts();
  return w.client.newTx().collectFrom({ inputs: [own.u], redeemer: voidData() })
    .withdraw({ stakeCredential: Credential.makeScriptHash(Bytes.fromHex(v.s.volt.hash)), amount: 0n, redeemer: voidData() })
    .payToAddress({ address: addr(v.registryAddress), assets: outputAssets(3n * M, new Map([[v.dep.registry.scriptHash + v.s.policy, 1n]])), datum: new InlineDatum.InlineDatum({ data: registryNodeDatum(node) }) })
    .readFrom({ referenceInputs: [refs.volt] }).attachScript({ script: buildEvoScript(reg.compiledCode) })
    .build({ changeAddress: addr(w.address), availableUtxos: await v.purse(w) });
};
await refused("we ourselves give the operator the power to seize", () => edit(op, { ...own.node, thirdPartyTransferLogicScript: { type: "key", hash: paymentCredentialHash(op.address) } }));
await refused("we ourselves replace the transfer rule", () => edit(op, { ...own.node, transferLogicScript: { type: "key", hash: paymentCredentialHash(op.address) } }));
const cert = async (add) => {
  const w = net.wallets.Mallory;
  return add(w.client.newTx()).readFrom({ referenceInputs: [(await v.refScripts()).volt] }).build({ changeAddress: addr(w.address), availableUtxos: await v.purse(w) });
};
const ours = Credential.makeScriptHash(Bytes.fromHex(v.s.volt.hash));
await refused("switch the script off, which would freeze every coin", () => cert((tx) => tx.deregisterStake({ stakeCredential: ours, redeemer: voidData() })));

console.log("\nStarting a copy with worse settings");
const copy = new Volt(net, stringToHex("tCOPY" + Date.now() % 1e6));
await v.send(await copy.switchOn());
await allowed("twin: the honest settings", () => copy.register({ payer: "Mallory" }));
await refused("register with seizure by a key", () => copy.register({ payer: "Mallory", change: { thirdPartyTransferLogicScript: { type: "key", hash: paymentCredentialHash(purse) } } }));
await refused("register with another transfer rule", () => copy.register({ payer: "Mallory", change: { transferLogicScript: { type: "key", hash: paymentCredentialHash(purse) } } }));
await refused("register with the splitting door open", () => copy.register({ payer: "Mallory", change: { unfrackingLogicScript: { type: "key", hash: paymentCredentialHash(purse) } } }));

console.log(failed ? `\n${failed} PROBLEMS` : "\nEvery attack was refused by a script, and every honest twin passed.");
process.exit(failed ? 1 : 0);
