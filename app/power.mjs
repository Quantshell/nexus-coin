// node power.mjs local : who has the vote and the stake of the ADA inside a coin?
// Agent 2 and Agent 3 give their stake to the local pool, and their votes to "always
// abstain" and "no confidence". After the epoch ends we ask the node what it counted.
// Yaci DevKit gives each wallet 10,000 ADA in the first block. Kupo cannot see it, but
// the node counts it, so it is added here.
import { Address, Credential, DRep, KeyHash, PoolKeyHash } from "@evolution-sdk/evolution";
import { stakingCredentialHash } from "@easy1staking/cip113-sdk-ts";
import { askNode as node, connect } from "./net.mjs";
import { ada, Volt } from "./ops.mjs";
const net = await connect("local"), v = new Volt(net);
const choices = { "Agent 2": ["alwaysAbstain", DRep.alwaysAbstain()], "Agent 3": ["alwaysNoConfidence", DRep.alwaysNoConfidence()] };

if (process.argv[3] !== "read") {
  const [pool] = Object.keys(node("stake-snapshot --all-stake-pools").pools);
  for (const [name, [, drep]] of Object.entries(choices)) {
    const w = net.wallets[name], stakeCredential = Credential.makeKeyHash(KeyHash.fromHex(stakingCredentialHash(w.address)).hash);
    console.log(name, "delegates", await v.send(await w.client.newTx().registerAndDelegateTo({ stakeCredential, poolKeyHash: PoolKeyHash.fromHex(pool), drep })
      .build({ changeAddress: Address.fromBech32(w.address), availableUtxos: await v.purse(w) })));
  }
  const start = node("tip").epoch;
  while (node("tip").epoch === start) await new Promise((r) => setTimeout(r, 1000));
  await new Promise((r) => setTimeout(r, 3000));
}

async function held(name) {
  const wallet = (await net.read.getUtxos(Address.fromBech32(net.wallets[name].address))).reduce((s, u) => s + ada(u), 0n);
  const inCoins = (await v.coins(v.holding(name))).reduce((s, u) => s + ada(u), 0n);
  return { wallet, inCoins, total: wallet + inCoins + 10_000_000_000n };
}
const votes = node("drep-stake-distribution --all-dreps"), state = node("ledger-state").stateBefore;
for (const [name, [choice]] of Object.entries(choices)) {
  const key = "keyHash-" + stakingCredentialHash(net.wallets[name].address), h = await held(name);
  // Rewards that were paid to the holder count too.
  const rewards = BigInt(state.esLState.delegationState.dstate.accounts[key].balance), expected = h.total + rewards;
  const says = (n) => (n === undefined ? "not counted yet: read again after the epoch ends" : BigInt(n) === expected ? "MATCHES to the last unit" : `DIFFERENT: ${n}`);
  console.log(name, { wallet: String(h.wallet), inCoins: String(h.inCoins), rewards: String(rewards), expected: String(expected) });
  console.log("  vote ", says(votes[`drep-${choice}`] ?? votes[choice]));
  console.log("  stake", says(state.esSnapshots.pstakeMark.activeStake[key]?.swdStake));
}
