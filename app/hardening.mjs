// node hardening.mjs local : can a stranger stop our program? Run after demo.mjs, with
// EPOCH=60 ./reset.sh. The cases come from the internal review (see SECURITY.md).
// Each fix has a twin without the fix, which must fail: so the test really tests it.
import { Address, Data, InlineDatum, KeyHash, ScriptHash } from "@evolution-sdk/evolution";
import * as PoolKeyHash from "@evolution-sdk/evolution/PoolKeyHash";
import * as PoolParams from "@evolution-sdk/evolution/PoolParams";
import * as RewardAccount from "@evolution-sdk/evolution/RewardAccount";
import * as UnitInterval from "@evolution-sdk/evolution/UnitInterval";
import * as VrfKeyHash from "@evolution-sdk/evolution/VrfKeyHash";
import { decodeRegistryNode, getInlineDatum, outputAssets, stakingCredentialHash } from "@easy1staking/cip113-sdk-ts";
import { connect } from "./net.mjs";
import { ownedByKey, Volt } from "./ops.mjs";

const net = await connect(process.argv[2] ?? "local");
if (net.network !== "local") throw new Error("This runs on the local network only.");
const v = new Volt(net), M = 1_000_000n, addr = Address.fromBech32, mallory = net.wallets.Mallory;
let failed = 0;
const check = (name, good) => { console.log(good ? "ok    " : "FAILED", name); if (!good) failed++; };
const works = (f) => f().then(() => true, (e) => ((works.why = e), false));
const build = async (tx) => v.send(await tx.build({ changeAddress: addr(mallory.address), availableUtxos: await v.purse(mallory) }));
const send = async () => v.send(await v.transfer("Agent 1", "Agent 2", M));

console.log("Junk at the registry address");
await build(mallory.client.newTx().payToAddress({ address: addr(v.registryAddress), assets: outputAssets(2n * M, new Map()), datum: new InlineDatum.InlineDatum({ data: Data.bytearray("42") }) }));
const all = await net.read.getUtxos(addr(v.registryAddress));
check("twin: reading every output fails", !(await works(async () => all.map((u) => decodeRegistryNode(getInlineDatum(u))))));
check("a send works", await works(send));

console.log("Money pushed into the reward account of our script");
const stake = stakingCredentialHash(mallory.address), signer = { keyHash: KeyHash.fromHex(stake) };
await build(mallory.client.newTx().registerPool({ poolParams: new PoolParams.PoolParams({
  operator: PoolKeyHash.fromHex(stake), vrfKeyhash: VrfKeyHash.fromHex("11".repeat(32)), pledge: 0n, cost: 340n * M, margin: new UnitInterval.UnitInterval({ numerator: 0n, denominator: 1n }),
  rewardAccount: new RewardAccount.RewardAccount({ networkId: 0, stakeCredential: ScriptHash.fromHex(v.s.volt.hash) }), poolOwners: [KeyHash.fromHex(stake)], relays: [] }) }).addSigner(signer));
const epoch = async () => (await (await fetch("http://localhost:8080/api/v1/blocks/latest")).json()).epoch;
await build(mallory.client.newTx().retirePool({ poolKeyHash: PoolKeyHash.fromHex(stake), epoch: BigInt((await epoch()) + 1) }).addSigner(signer));
for (let i = 0; i < 200 && (await v.rewards(v.s.volt.hash)) === 0n; i++) await new Promise((r) => setTimeout(r, 1000));
const owed = await v.rewards(v.s.volt.hash);
check(`the deposit arrived: ${owed / M} ADA`, owed === 500n * M);
const old = new Volt(net);
old.rewards = async () => 0n;
check("twin: withdrawing 0 fails", !(await works(async () => old.send(await old.transfer("Agent 1", "Agent 2", M)))));
check("a send works", await works(send));
check("the account is empty again", (await v.rewards(v.s.volt.hash)) === 0n);

console.log("Coins for an owner that is a script");
const custody = ScriptHash.fromHex(v.dep.programmableLogicBase.scriptHash);
for (const [name, hash] of [["our own rule", v.s.volt.hash], ["the never script", v.s.never.hash], ["the shared transfer script", v.dep.transfer.scriptHash]])
  check(`refused: ${name}`, await works(async () => ownedByKey(Address.toBech32(new Address.Address({ networkId: 0, paymentCredential: custody, stakingCredential: ScriptHash.fromHex(hash) })))).then((x) => !x));
check("refused: an address with no staking key", !(await works(async () => ownedByKey(Address.toBech32(new Address.Address({ networkId: 0, paymentCredential: custody }))))));
check("allowed: a normal wallet", await works(async () => ownedByKey(mallory.address)));

if (failed) console.log(works.why);
console.log(failed ? `\n${failed} PROBLEMS` : "\nThe program keeps working in every case.");
process.exit(failed ? 1 : 0);
