// node public.mjs [report-file] : tests making, sending, redeeming and leaving on the public
// Preview network, with test holders of their own. The three agents' coins do not move.
//
// It also sends dishonest transactions to the network. attack.mjs stops when the library
// sees that a script fails, before anything is sent. Here we skip that step: a fixed script
// budget takes the place of the library's check, so the public node itself must refuse. The
// honest twins use the same fixed budget and must pass, so the budget is not the reason.
// At the end every test coin is redeemed, and each holder must have back all that they put in.
import { writeFileSync } from "node:fs";
import { Address, Bytes, Credential, Redeemer } from "@evolution-sdk/evolution";
import { buildEvoScript, mintAssetsFromMap, outputAssets, voidData, registryNodeDatum, paymentCredentialHash, rewardAddressFromKeyHash, stakingCredentialHash } from "@easy1staking/cip113-sdk-ts";
import { InlineDatum } from "@evolution-sdk/evolution";
import { Effect } from "effect";
import { connect, NIGHT_SCRIPT } from "./net.mjs";
import { Volt, ada, qty, NIGHT_UNIT } from "./ops.mjs";
import { readState } from "./state.mjs";

const net = await connect("preview"), v = new Volt(net), M = 1_000_000n, addr = (a) => Address.fromBech32(a);
const T = [1, 2, 3, 4, 5].map((n) => `Tester ${n}`), everyone = [...T, "Mallory"], op = net.wallets.Operator;
const report = { network: "preview", policy: v.s.policy, started: new Date().toISOString(), steps: [], refused: [] };
let failed = 0;
const save = () => process.argv[2] && writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + "\n");
const check = (name, good) => { console.log(good ? "ok     " : "FAILED ", name); report.steps.push({ check: name, good }); if (!good) failed++; save(); };
const done = (what, tx) => { console.log("done   ", what, tx); report.steps.push({ what, tx }); save(); return tx; };
const koios = async (path, body) => (await fetch("https://preview.koios.rest/api/v1/" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const total = (us, f) => us.reduce((s, u) => s + f(u), 0n);
/** All that a holder owns: in the wallet and in coins. */
const owns = async (n) => {
  const us = [...(await net.read.getUtxos(addr(v.who(n).address))), ...(await v.coins(v.holding(n)))];
  return { ada: total(us, ada), night: total(us, (u) => qty(u, NIGHT_UNIT)) };
};
/** Built and sent for all at the same moment: nobody waits for anybody. */
const together = async (jobs) => {
  const built = await Promise.all(jobs.map(([, make]) => make()));
  const txs = await Promise.all(built.map((b) => v.send(b, false)));
  for (const [i, [name]] of jobs.entries()) done(name, txs[i]);
  for (let i = 0; i < 60; i++) {
    const r = await koios("tx_info", { _tx_hashes: txs });
    if (r.length === txs.length) return r;
    await new Promise((x) => setTimeout(x, 5000));
  }
  throw new Error("Not every transaction arrived within five minutes.");
};
const blocks = (r) => [...new Set(r.map((t) => t.block_height))].sort();

const before = await readState(v);
console.log("supply before", before.currency.supply);
const leftover = (await Promise.all(everyone.map((n) => v.coins(v.holding(n))))).flat().length;
if (leftover) throw new Error("A tester still holds coins of an earlier run. Redeem them first.");

// --- Test money. Two plain outputs each: one to spend, one for the ledger's collateral.
{
  let tx = op.client.newTx().mintAssets({ assets: mintAssetsFromMap(new Map([[NIGHT_UNIT, 600n * M]])), redeemer: voidData() }).attachScript({ script: buildEvoScript(NIGHT_SCRIPT) });
  for (const n of everyone) for (const [a, night] of [[150n, 100n], [20n, 0n]])
    tx = tx.payToAddress({ address: addr(v.who(n).address), assets: outputAssets(a * M, night ? new Map([[NIGHT_UNIT, night * M]]) : new Map()) });
  done("test ADA and test NIGHT for six testers", await v.send(await tx.build({ changeAddress: addr(op.address), availableUtxos: await v.purse(op) })));
}
const start = Object.fromEntries(await Promise.all(everyone.map(async (n) => [n, await owns(n)])));

// --- Making
console.log("\nMaking coins: five holders at the same moment");
const small = 20;
const made = await together([
  ["Tester 1 makes 20", () => v.mint(T[0], 20n * M)],
  ["Tester 2 makes 10", () => v.mint(T[1], 10n * M)],
  ["Tester 3 makes 0.000001, the smallest amount", () => v.mint(T[2], 1n)],
  ["Tester 4 makes 5", () => v.mint(T[3], 5n * M)],
  [`Tester 5 makes ${small} coins of 1`, async () => { const c = await v.coin(v.holding(T[4]), M); return v.compose({ payer: T[4], mint: BigInt(small) * M, outputs: Array(small).fill(c) }); }],
]);
check(`all five were made, in ${blocks(made).length} block(s): ${blocks(made).join(", ")}`, made.length === 5);

// --- Sending and redeeming a part
console.log("\nSending, and redeeming a part");
done("Tester 1 redeems 7.25 of 20", await v.send(await v.redeem(T[0], 7_250_000n)));
check("Tester 1 has 12.75 left", total(await v.coins(v.holding(T[0])), (u) => qty(u, v.unit)) === 12_750_000n);
done("Tester 1 sends 2.75 to Tester 4", await v.send(await v.transfer(T[0], T[3], 2_750_000n)));

// --- Cheating, on the public node
console.log("\nDishonest transactions, sent to the public network");
const limits = await net.read.getProtocolParameters();
const fixed = { options: { evaluator: { evaluate: (tx) => {
  const r = tx.witnessSet.redeemers, list = r.value instanceof Map || r._tag === "RedeemerMap" ? [...r.value.entries()].map(([k, x]) => ({ tag: k[0] ?? k.tag, index: k[1] ?? k.index })) : [...r.value];
  const share = (n) => (BigInt(n) * 95n) / 100n / BigInt(list.length);
  return Effect.succeed(list.map((x) => ({ redeemer_tag: x.tag, redeemer_index: Number(x.index), ex_units: new Redeemer.ExUnits({ mem: share(limits.maxTxExMem), steps: share(limits.maxTxExSteps) }) })));
} } } };
const text = (e) => {
  let out = ""; const seen = new Set();
  const walk = (x) => { if (x == null || seen.has(x)) return; if (typeof x === "object") { seen.add(x); for (const k of Reflect.ownKeys(x)) if (k !== "stack") walk(x[k]); } else out += " " + String(x); };
  walk(e); if (e?.message) out += " " + e.message; return out.replace(/\s+/g, " ");
};
async function refused(name, make) {
  let built;
  try { built = await make(); } catch (e) { console.log("NOT SENT", name, text(e).slice(0, 600)); failed++; return; }
  try { const tx = await v.send(built, false); console.log("ACCEPTED !!", name, tx); report.refused.push({ name, refused: false, tx }); failed++; } catch (e) {
    // The node must give one reason only: a script that failed within its budget.
    const t = text(e), reasons = [...new Set(t.match(/ValidationTagMismatch|BadInputsUTxO|[A-Z]\w*(?:Collateral|Fee|Signator|Witness|Size|Value|Datum|Hash|Limit|Withdrawal|Outside|Network)\w*(?= ?\()/g) ?? [])];
    const good = reasons.join() === "ValidationTagMismatch" && !/overspen|exceeded the budget|out of budget/i.test(t);
    console.log(good ? "refused " : "WRONG REASON", name, good ? "" : t.slice(0, 1500));
    report.refused.push({ name, refused: true, by_script: good, reasons });
    if (!good) failed++;
  }
  save();
}
const me = v.holding("Mallory"), five = { address: me, ada: 5n * M, night: 5n * M, volt: 5n * M };
const mint = (o, more = {}) => v.compose({ payer: "Mallory", mint: 5n * M, outputs: [{ ...five, ...o }], ...fixed, ...more });
await refused("make a coin with 0.000001 ADA too little", () => mint({ ada: 5n * M - 1n }));
await refused("make a coin with 0.000001 NIGHT too little", () => mint({ night: 5n * M - 1n }));
await refused("make a coin with no NIGHT", () => mint({ night: 0n }));
await refused("make a coin without running our rule", () => mint({}, { withVolt: false }));
await refused("make a coin at an ordinary address, outside the rules", () => mint({ address: v.who("Mallory").address }));
done("twin: Mallory makes 5 honestly, with the same fixed budget", await v.send(await mint({})));

const mine = await v.coins(me), theirs = (await v.coins(v.holding(T[0]))).slice(0, 1), n1 = qty(theirs[0], v.unit);
const move = (outputs, more = {}) => v.compose({ payer: "Mallory", spend: mine, outputs, ...fixed, ...more });
await refused("keep the coin, take its ADA", () => move([{ ...five, ada: 2n * M }]));
await refused("keep the coin, take its NIGHT", () => move([{ ...five, night: 0n }]));
await refused("redeem 1, take the backing of 5", () => move([{ address: me, ada: 2n * M, night: 1n, volt: 4n * M }], { mint: -M }));
await refused("open a coin with the standard's splitting action", () => move([{ address: me, ada: 2n * M, night: 5n * M, volt: 0n }, { address: me, ada: 2n * M, night: 0n, volt: 5n * M }], { action: "UNFRACKING", withVolt: false }));
await refused("send Tester 1's coin to Mallory", () => v.compose({ payer: "Mallory", spend: theirs, outputs: [{ address: me, ada: n1, night: n1, volt: n1 }], ...fixed }));
await refused("redeem Tester 1's coin", () => v.compose({ payer: "Mallory", spend: theirs, mint: -n1, outputs: [], ...fixed }));
await refused("seize Tester 1's coin with the standard's third-party action", () => v.compose({ payer: "Mallory", spend: theirs, action: "THIRD_PARTY", withVolt: false, outputs: [{ address: v.holding(T[0]), ada: n1, night: n1, volt: 1n }, { address: me, ada: 2n * M, volt: n1 - 1n }], ...fixed }));
done("twin: Mallory splits the coin of 5 honestly, with the same fixed budget", await v.send(await move([{ ...five, ada: 2n * M, night: 2n * M, volt: 2n * M }, { ...five, ada: 3n * M, night: 3n * M, volt: 3n * M }])));

const ours = Credential.makeScriptHash(Bytes.fromHex(v.s.volt.hash)), refs = await v.refScripts();
await refused("switch our rule off, which would freeze every coin", async () => {
  const w = v.who("Mallory");
  return w.client.newTx().deregisterStake({ stakeCredential: ours, redeemer: voidData() }).readFrom({ referenceInputs: [refs.volt] })
    .build({ changeAddress: addr(w.address), availableUtxos: await v.purse(w), ...fixed.options });
});
await refused("we ourselves give the operator the power to seize coins", async () => {
  const { own } = await v.registry(), { registry } = await v.registryScript();
  return op.client.newTx().collectFrom({ inputs: [own.u], redeemer: voidData() })
    .withdraw({ stakeCredential: ours, amount: await v.rewards(v.s.volt.hash), redeemer: voidData() })
    .payToAddress({ address: addr(v.registryAddress), assets: outputAssets(3n * M, new Map([[v.dep.registry.scriptHash + v.s.policy, 1n]])),
      datum: new InlineDatum.InlineDatum({ data: registryNodeDatum({ ...own.node, thirdPartyTransferLogicScript: { type: "key", hash: paymentCredentialHash(op.address) } }) }) })
    .readFrom({ referenceInputs: [refs.volt] }).attachScript({ script: buildEvoScript(registry.compiledCode) })
    .build({ changeAddress: addr(op.address), availableUtxos: await v.purse(op), ...fixed.options });
});

// --- Leaving. Without the two scripts that we published: each holder brings a copy.
console.log("\nEverybody leaves at the same moment, without our published scripts");
const alone = new Volt(net);
alone._refs = { ...refs, volt: undefined, mint: undefined };
const out = await together(await Promise.all(everyone.map(async (n) => {
  const cs = await alone.coins(alone.holding(n)), q = total(cs, (u) => qty(u, alone.unit));
  return [`${n} redeems all: ${Number(q) / 1e6} from ${cs.length} coin(s)`, () => alone.compose({ payer: n, spend: cs, mint: -q, outputs: [] })];
})));
check(`all six left, in ${blocks(out).length} block(s): ${blocks(out).join(", ")}`, out.length === 6);
check("no redemption used an input or a signature of ours", out.every((t) => t.inputs.every((i) => i.payment_addr.bech32 !== op.address)));

// --- What each holder has, against what they started with
const fees = new Map(everyone.map((n) => [v.who(n).address, 0n]));
const sent = report.steps.filter((s) => s.tx).slice(1).map((s) => s.tx); // all but the first, which gave the test money
let own = [];
for (let i = 0; i < 60 && own.length < sent.length; i++) { // the public index can be behind
  if (i) await new Promise((x) => setTimeout(x, 5000));
  own = await koios("tx_info", { _tx_hashes: sent, _inputs: true });
}
check("the fee of every transaction is known", own.length === sent.length);
// By staking key: it is in the holder's wallet address and in their coins. A redemption can
// have a coin as its only input, and then the coin's own ADA pays the fee.
const whose = new Map(everyone.map((n) => [rewardAddressFromKeyHash(0, stakingCredentialHash(v.who(n).address)), v.who(n).address]));
for (const t of own) { const who = whose.get(t.inputs[0].stake_addr); fees.set(who, fees.get(who) + BigInt(t.fee)); }
report.exit = [];
let extra = { ada: 0n, night: 0n };
for (const n of everyone) {
  const now = await owns(n), fee = fees.get(v.who(n).address), a = now.ada - start[n].ada + fee, night = now.night - start[n].night;
  extra = { ada: extra.ada + a, night: extra.night + night };
  report.exit.push({ holder: n, fees_paid: String(fee), ada_after_fees: String(a), night: String(night) });
  console.log("       ", n, "fees", Number(fee) / 1e6, "| ADA apart from fees", Number(a) / 1e6, "| NIGHT", Number(night) / 1e6);
}
check("all ADA (less fees) and all NIGHT came back, to the last unit", extra.ada === 0n && extra.night === 0n);
check("no tester holds a coin", (await Promise.all(everyone.map((n) => v.coins(v.holding(n))))).flat().length === 0);
// Other people can make coins at the same time, so the supply itself can differ from the start.
const after = await readState(v); // stops if a coin is not backed, or if the coins and the network's count differ
report.supply = { before: before.currency.supply, after: after.currency.supply, counted_by_the_network: after.supply_on_ledger };
check(`every coin on the network is backed, and they add up to the network's own count: ${Number(after.currency.supply) / 1e6}`, after.supply_on_ledger === after.currency.supply);
report.finished = new Date().toISOString(); save();
console.log(failed ? `\n${failed} PROBLEMS` : "\nEverything passed.");
process.exit(failed ? 1 : 0);
