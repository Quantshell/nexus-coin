// node delegate.mjs POOL_ID : on Preview, gives each agent's stake to a pool and its vote
// to a DRep of our own. The two choices belong to the staking key, so they cover the ADA
// inside the holder's coins as well. No coin and no NIGHT is moved.
//
// node delegate.mjs read : what the public record says, and what it should say.
import { Address, Credential, DRep, KeyHash, PoolKeyHash } from "@evolution-sdk/evolution";
import { outputAssets, rewardAddressFromKeyHash, stakingCredentialHash } from "@easy1staking/cip113-sdk-ts";
import { connect } from "./net.mjs";
import { ada, NIGHT_UNIT, qty, Volt } from "./ops.mjs";

const KOIOS = "https://preview.koios.rest/api/v1/";
const post = async (path, body) => (await fetch(KOIOS + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const agents = ["Agent 1", "Agent 2", "Agent 3"];
const v = new Volt(await connect("preview"));
const op = v.who("Operator");
const key = (name) => stakingCredentialHash(v.who(name).address);
const credential = (name) => Credential.makeKeyHash(KeyHash.fromHex(key(name)).hash);
const drep = new DRep.KeyHashDRep({ keyHash: KeyHash.fromHex(key("Operator")) });
// Only plain test ADA pays, so no NIGHT changes hands.
const plain = async (w) => (await v.purse(w)).filter((u) => qty(u, NIGHT_UNIT) === 0n);
const build = async (tx, w) => tx.build({ changeAddress: Address.fromBech32(w.address), availableUtxos: await plain(w) });

if (process.argv[2]?.startsWith("pool1")) {
  const poolKeyHash = PoolKeyHash.fromBech32(process.argv[2]);
  let tx = op.client.newTx().registerDRep({ drepCredential: credential("Operator") })
    .addSigner({ keyHash: KeyHash.fromHex(key("Operator")) }); // or the fee leaves out this signature
  for (const n of agents) if ((await plain(v.who(n))).reduce((s, u) => s + ada(u), 0n) < 20_000_000n)
    tx = tx.payToAddress({ address: Address.fromBech32(v.who(n).address), assets: outputAssets(30_000_000n) });
  console.log("our DRep registered ", await v.send(await build(tx, op)));
  for (const n of agents) console.log(n, "delegates   ", await v.send(await build(v.who(n).client.newTx().registerAndDelegateTo({ stakeCredential: credential(n), poolKeyHash, drep }), v.who(n))));
}
console.log("our DRep", DRep.toBech32(drep));
const stake = Object.fromEntries(agents.map((n) => [rewardAddressFromKeyHash(0, key(n)), n]));
const [tip] = await (await fetch(KOIOS + "tip")).json();
console.log("epoch", tip.epoch_no);
for (const a of await post("account_info", { _stake_addresses: Object.keys(stake) })) {
  const n = stake[a.stake_address];
  const sum = (us) => us.reduce((s, u) => s + ada(u), 0n);
  console.log(n, { status: a.status, pool: a.delegated_pool, drep: a.delegated_drep, total_ada: a.total_balance, in_coins_on_chain: String(sum(await v.coins(v.holding(n)))), wallet_on_chain: String(sum(await v.net.read.getUtxos(Address.fromBech32(v.who(n).address)))) });
}
for (const d of await post("drep_info", { _drep_ids: [DRep.toBech32(drep)] })) console.log("DRep's voting power", d.amount, d);
