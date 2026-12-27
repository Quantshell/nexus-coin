// node fee.mjs [report-file] : can a coin pay the network fee? On public Preview.
// "Payer 1" gets a coin and nothing else: no plain ADA at all.
import { writeFileSync } from "node:fs";
import { Address } from "@evolution-sdk/evolution";
import { outputAssets } from "@easy1staking/cip113-sdk-ts";
import { connect } from "./net.mjs";
import { Volt, ada, qty, NIGHT_UNIT } from "./ops.mjs";

const v = new Volt(await connect("preview")), M = 1_000_000n, addr = (a) => Address.fromBech32(a);
const op = v.who("Operator"), P = "Payer 1", Q = "Payer 2";
const report = { network: "preview", policy: v.s.policy, steps: [] };
let failed = 0;
const note = (x) => { report.steps.push(x); if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + "\n"); };
const check = (name, good) => { console.log(good ? "ok     " : "FAILED ", name); note({ check: name, good }); if (!good) failed++; };
const plain = (n) => v.purse(v.who(n));
const sum = (us, f) => us.reduce((s, u) => s + f(u), 0n), night = (u) => qty(u, NIGHT_UNIT);
const coinsOf = async (n) => sum(await v.coins(v.holding(n)), (u) => qty(u, v.unit));
const info = async (tx) => {
  for (let i = 0; i < 60; i++) {
    const [t] = await (await fetch("https://preview.koios.rest/api/v1/tx_info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ _tx_hashes: [tx], _inputs: true }) })).json();
    if (t) return t;
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error("The public index does not know " + tx);
};
const show = async (what, tx) => { const t = await info(tx); console.log("done   ", what, tx, "fee", Number(t.fee) / 1e6); note({ what, tx, fee: t.fee }); return t; };
const onlyFrom = (t, a) => t.inputs.every((i) => i.payment_addr.bech32 !== a);

for (const n of [P, Q]) if ((await plain(n)).length || (await coinsOf(n))) throw new Error(`${n} must be empty at the start.`);

// The coin comes from the operator. The sponsor's plain output is 2 ADA, all of it collateral.
if (sum(await plain("Operator"), night) < 20n * M) await v.send(await v.testNight("Operator", 200n * M));
await show("the operator makes a coin of 20 for Payer 1", await v.send(await v.compose({ payer: "Operator", mint: 20n * M, outputs: [await v.coin(v.holding(P), 20n * M)] })));
const side = await v.send(await op.client.newTx().payToAddress({ address: addr(op.address), assets: outputAssets(2n * M) }).build({ changeAddress: addr(op.address), availableUtxos: await v.purse(op) }));
const collateral = (await plain("Operator")).find((u) => Buffer.from(u.transactionId.hash).toString("hex") === side && ada(u) === 2n * M);
check("Payer 1 has a coin and no plain ADA", (await plain(P)).length === 0 && (await coinsOf(P)) === 20n * M);

console.log("\n1. The first payment: the coin pays the fee, a sponsor only shows collateral");
const alone = await v.transferPaidByCoin(P, Q, 5n * M).then(() => null, (e) => String(e.cause?.message ?? e.message));
check(`without a sponsor it cannot be built: ${alone}`, !!alone && /collateral/i.test(alone));
const one = await show("Payer 1 sends 5 to Payer 2", await v.sendSignedBy([P, "Operator"], await v.transferPaidByCoin(P, Q, 5n * M, { sponsor: { name: "Operator", collateral } })));
let own = await plain(P);
check("the sponsor put in nothing, and still has the 2 ADA", onlyFrom(one, op.address) && (await plain("Operator")).some((u) => ada(u) === 2n * M && u.index === collateral.index && Buffer.from(u.transactionId.hash).toString("hex") === side));
check("Payer 2 received exactly 5, Payer 1 keeps 12", (await coinsOf(Q)) === 5n * M && (await coinsOf(P)) === 12n * M);
check("the 3 redeemed came back as 3 NIGHT, and 3 ADA less the fee", sum(own, night) === 3n * M && sum(own, ada) === 3n * M - BigInt(one.fee));

console.log("\n2. After that, Payer 1 needs nobody: the change of the first payment is the collateral");
const had = sum(own, ada);
const two = await show("Payer 1 sends 4 to Payer 2, alone", await v.send(await v.transferPaidByCoin(P, Q, 4n * M, { options: { setCollateral: 900_000n } })));
own = await plain(P);
check("the coin paid the fee, the plain output was not spent", onlyFrom(two, v.who(P).address) && sum(own, ada) === had + 3n * M - BigInt(two.fee));
check("Payer 2 has 9, Payer 1 has 5", (await coinsOf(Q)) === 9n * M && (await coinsOf(P)) === 5n * M);

console.log("\n3. No redemption at all: spare ADA inside a coin pays the fee");
const spare = await v.compose({ payer: "Operator", mint: 5n * M, outputs: [{ ...(await v.coin(v.holding(P), 5n * M)), ada: 7n * M }] });
await show("a coin of 5 with 2 ADA extra in it, for Payer 1", await v.send(spare));
const tank = (await v.coins(v.holding(P))).filter((u) => ada(u) === 7n * M);
const three = await show("Payer 1 sends that coin of 5, and the extra ADA pays", await v.send(await v.compose({ payer: P, spend: tank, outputs: [await v.coin(v.holding(Q), 5n * M)], options: { setCollateral: 900_000n } })));
check("nothing was redeemed: Payer 2 has 14, and no plain ADA went in", (await coinsOf(Q)) === 14n * M && onlyFrom(three, v.who(P).address));

console.log("\n4. Everybody redeems");
for (const n of [Q, P]) {
  const cs = await v.coins(v.holding(n)), q = sum(cs, (u) => qty(u, v.unit)), has = (await plain(n)).length > 0;
  const sponsor = has ? {} : { tweak: (tx) => tx.addSigner({ keyHash: v.keyOf("Operator") }), options: { availableUtxos: [collateral], setCollateral: 2n * M } };
  const b = await v.compose({ payer: n, spend: cs, mint: -q, outputs: [], ...sponsor });
  await show(`${n} redeems ${Number(q) / 1e6}, fee from the coin`, has ? await v.send(b) : await v.sendSignedBy([n, "Operator"], b));
  check(`${n} has no coin left, and plain ADA`, (await coinsOf(n)) === 0n && sum(await plain(n), ada) > 0n);
}
console.log(failed ? `\n${failed} PROBLEMS` : "\nEverything passed.");
process.exit(failed ? 1 : 0);
