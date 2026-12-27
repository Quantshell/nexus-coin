// node demo.mjs local|preview [state-file] : gives three agents test money and runs one
// full life of the currency: made, sent, sent again, redeemed. Then writes state.json.
import { Address } from "@evolution-sdk/evolution";
import { outputAssets } from "@easy1staking/cip113-sdk-ts";
import { connect } from "./net.mjs";
import { Volt, ada, qty, NIGHT_UNIT } from "./ops.mjs";
import { readState, writeState } from "./state.mjs";
import { act } from "./volt.mjs";
const net = await connect(process.argv[2]), v = new Volt(net);
const agents = ["Agent 1", "Agent 2", "Agent 3"], M = 1_000_000n;
const sum = async (n, f) => (await v.purse(net.wallets[n])).reduce((s, u) => s + f(u), 0n);

const op = net.wallets.Operator;
const poor = [];
for (const n of agents) if ((await sum(n, ada)) < 150n * M) poor.push(n);
if (poor.length) {
  let tx = op.client.newTx();
  // Two coins each: one to spend, one for the ledger's collateral.
  for (const n of poor) for (const x of [250n, 20n]) tx = tx.payToAddress({ address: Address.fromBech32(net.wallets[n].address), assets: outputAssets(x * M) });
  console.log("test ADA for", poor.join(", "), await v.send(await tx.build({ changeAddress: Address.fromBech32(op.address), availableUtxos: await v.purse(op) })));
}
if ((await sum("Agent 1", (u) => qty(u, NIGHT_UNIT))) < 100n * M) console.log("test NIGHT for Agent 1", await v.send(await v.testNight("Agent 1", 1000n * M)));
for (const q of [
  { do: "mint", to: "Agent 1", amount: "100000000" },
  { do: "transfer", from: "Agent 1", to: "Agent 2", amount: "40000000" },
  { do: "transfer", from: "Agent 2", to: "Agent 3", amount: "12500000" },
  { do: "redeem", from: "Agent 2", amount: "7500000" },
]) console.log(q.do, q.from ?? "", "->", q.to ?? "", Number(q.amount) / 1e6, (await act(v, q)).tx);
const s = await readState(v);
if (process.argv[3]) writeState(s, process.argv[3]);
console.log(`supply ${s.currency.supply}, ADA ${s.reserves.ada}, NIGHT ${s.reserves.night}, coins ${s.coins}, the ledger's own count ${s.supply_on_ledger}`);
