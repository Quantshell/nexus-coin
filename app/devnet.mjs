// Puts the Cardano Foundation's CIP-113 contracts on the local network, unchanged.
// The public test networks already have them, so this never runs there.
import { planBootstrap, buildSeedTx, selectBootstrapSeeds, buildMultisigGenesisTx, assertMultisigConfigUtxo, buildStakeRegistrationTx, buildProtocolGenesisTx, buildReferenceScriptsTx, assembleDeploymentParams, paymentCredentialHash } from "@easy1staking/cip113-sdk-ts";
import { Address, Assets, Client } from "@evolution-sdk/evolution";
import { writeFileSync } from "node:fs";
import { standard } from "./net.mjs";

export async function deployStandard(net) {
  if (net.network !== "local") throw new Error("Only for the local network.");
  const w = net.wallets.Operator, a = Address.fromBech32(w.address);
  const all = () => w.client.getUtxos(a);
  const free = async (used = []) => (await all()).filter((u) => !u.scriptRef && !used.includes(u));
  const ctx = async () => ({ client: w.client, changeAddress: w.address, availableUtxos: await free() });
  const go = async (what, t) => {
    const h = await t._signBuilder.signAndSubmit();
    await net.read.awaitTx(h, 500, 60_000);
    console.log("  " + what, t.txHash);
    return t.txHash;
  };
  // Kupo cannot see money that was there from the first block, so move it once.
  if (!(await all()).length) {
    const first = Client.make(net.chain).withBlockfrost({ baseUrl: "http://localhost:8080/api/v1" }).withSeed({ mnemonic: net.mnemonic, accountIndex: 0 });
    let move = first.newTx();
    for (const x of Object.values(net.wallets)) if (x !== w) move = move.payToAddress({ address: Address.fromBech32(x.address), assets: Assets.fromLovelace(/Tester|Payer/.test(x.name) ? 100_000_000n : 1_500_000_000n) });
    await net.read.awaitTx(await (await (await move.build()).sign()).submit(), 500, 60_000);
  }
  const seed = await go("seeds", await buildSeedTx({ ...(await ctx()), ownerAddress: w.address, seedLovelace: 10_000_000n }));
  const { seeds, utxos } = selectBootstrapSeeds(await all(), seed);
  const seedKeys = Object.values(seeds).map((s) => `${s.txHash}#${s.outputIndex}`);
  const key = (u) => `${Buffer.from(u.transactionId.hash).toString("hex")}#${u.index}`;
  const rest = async () => ({ client: w.client, changeAddress: w.address, availableUtxos: (await free()).filter((u) => !seedKeys.includes(key(u))) });
  const plan = planBootstrap({ blueprint: standard, networkId: 0, seeds, alwaysFailNonce: "00", maxInlineDatumBytes: 1024n, unfracking: "enabled" });
  const signer = paymentCredentialHash(w.address);
  const tree = { type: "signature", keyHash: signer };
  await go("upgrade authority", await buildMultisigGenesisTx({ ...(await rest()), plan, seedUtxo: utxos.upgradeMultisig, upgradeMultisigTree: tree }));
  const cfg = assertMultisigConfigUtxo({ plan, utxosAtAddress: await net.read.getUtxos(Address.fromBech32(plan.addresses.upgradeMultisig)), expectedTree: tree });
  await go("stake registrations", await buildStakeRegistrationTx({ ...(await rest()), plan }));
  const genesis = await go("protocol", await buildProtocolGenesisTx({ ...(await rest()), plan, protocolParamsSeedUtxo: utxos.protocolParams, issuanceSeedUtxo: utxos.issuance, upgradeMultisigConfigUtxo: cfg.utxo, upgradeAuthoritySigners: [signer] }));
  const refs = await go("shared scripts", await buildReferenceScriptsTx({ ...(await rest()), plan, referenceScriptAddress: w.address, referenceScriptLovelace: 40_000_000n }));
  net.deployment = assembleDeploymentParams(plan, { protocolGenesisTxHash: genesis, referenceScriptsTxHash: refs, multisigConfigUtxo: cfg.ref });
  writeFileSync(net.deploymentFile, JSON.stringify(net.deployment, (_k, v) => (typeof v === "bigint" ? Number(v) : v), 2));
}
