// Everything the currency can do: start, mint, send, redeem, read.
//
// `compose` builds any transaction that touches VOLT, honest or not. The honest
// operations below pass it honest outputs. attack.mjs passes it dishonest ones.
import { Address, Assets, Bytes, Credential, Data, InlineDatum, KeyHash } from "@evolution-sdk/evolution";
import {
  baseAddress, baseSpendRedeemer, buildEvoScript, decodeRegistryNode, getInlineDatum, issuanceLogicRedeemer,
  issuanceRedeemer, mintAssetsFromMap, mintingProofOutputIndex, mintingProofRefInput, outputAssets, programmableLogicGlobalRedeemer,
  referenceInputIndexOf, registryInsertRedeemer, registryNodeDatum, rewardAddress, scriptAddress, stakingCredentialHash, paymentCredentialHash,
  stringToHex, locateUpgradeMultisig, transferRedeemer, upgradeMultisigAddress, voidData, withdrawalIndexOf, minUtxoAtLeast, thirdPartyRedeemer, unfrackingRedeemer,
} from "@easy1staking/cip113-sdk-ts";
import { existsSync, readFileSync } from "node:fs";
import { NIGHT, NIGHT_SCRIPT, COIN_NAME, rewardBalance, utxosWith, voltScripts } from "./net.mjs";

const addr = (a) => Address.fromBech32(a);
export const refOf = (u) => ({ txHash: Buffer.from(u.transactionId.hash).toString("hex"), outputIndex: Number(u.index) });
export const same = (a, b) => a.txHash === b.txHash && a.outputIndex === b.outputIndex;
export const qty = (u, unit) => Assets.getByUnit(u.assets, unit) ?? 0n;
export const ada = (u) => Assets.lovelaceOf(u.assets);
const inline = (data) => new InlineDatum.InlineDatum({ data });
const script = (s) => buildEvoScript(s.compiledCode);
const scriptCredential = (hash) => Credential.makeScriptHash(Bytes.fromHex(hash));
export const NIGHT_UNIT = NIGHT.policy + NIGHT.name;

export class Volt {
  constructor(net, name = COIN_NAME) {
    this.net = net;
    this.dep = net.deployment;
    this.s = voltScripts(this.dep, name);
    this.unit = this.s.policy + name;
    this.registryAddress = scriptAddress(0, this.dep.registry.scriptHash);
  }

  who(name) {
    const w = this.net.wallets[name];
    if (!w) throw new Error(`No wallet is named "${name}".`);
    return w;
  }

  /** The key that owns the wallet's plain outputs. */
  keyOf(name) { return KeyHash.fromHex(paymentCredentialHash(this.who(name).address)); }

  /** Where a holder's VOLT lives: the shared script, with the holder's own staking key. */
  holding(name) {
    ownedByKey(this.who(name).address);
    return baseAddress(0, this.dep.programmableLogicBase.scriptHash, this.who(name).address);
  }

  coins(address) {
    return utxosWith(this.net, { address }, this.s.policy).then((us) => us.filter((u) => qty(u, this.unit) > 0n));
  }

  purse(w) {
    // Never spend an output that carries a reference script.
    return w.client.getUtxos(addr(w.address)).then((us) => us.filter((u) => !u.scriptRef));
  }

  async registry() {
    // Only the registry itself can make its marker token. Anything else here is junk.
    const nodes = (await utxosWith(this.net, { address: this.registryAddress }, this.dep.registry.scriptHash))
      .map((u) => ({ u, node: decodeRegistryNode(getInlineDatum(u)) }));
    return {
      nodes,
      own: nodes.find((n) => n.node.key === this.s.policy),
      covering: (key) => nodes.find((n) => n.node.key < key && key < n.node.next),
    };
  }

  async at(policy, name, address) {
    const u = (await utxosWith(this.net, { address }, policy)).find((x) => qty(x, policy + stringToHex(name)) > 0n);
    if (!u) throw new Error(`${name} was not found on chain.`);
    return u;
  }

  /** The live settings of the shared contracts. Read each time, because their owners can change them. */
  async params() {
    const u = await this.at(this.dep.protocolParams.policyId, "ProtocolParams", scriptAddress(0, this.dep.protocolParams.policyId));
    await this.sharedChanges(u);
    return u;
  }

  async sharedSettings(params) {
    const at = upgradeMultisigAddress(0, this.dep);
    const { utxo } = locateUpgradeMultisig({ deployment: this.dep, networkId: 0, utxosAtAddress: await utxosWith(this.net, { address: at }, this.dep.upgradeMultisig.scriptHash) });
    return { settings: Data.toCBORHex(getInlineDatum(params)), authority: Data.toCBORHex(getInlineDatum(utxo)) };
  }

  /** Compares the shared contracts with the record we made when tNEXUS started. Warns on a change. */
  async sharedChanges(params) {
    const file = new URL("vendor/cip113-preview-live.json", import.meta.url);
    if (this.net.network !== "preview" || !existsSync(file)) return [];
    const saved = JSON.parse(readFileSync(file, "utf8")), live = await this.sharedSettings(params ?? (await this.params()));
    this.changed = ["settings", "authority"].filter((k) => saved[k] !== live[k]);
    if (this.changed.length)
      console.error(`WARNING: the ${this.changed.join(" and the ")} of the shared CIP-113 contracts changed since ${saved.recorded}. Their owners can take or freeze coins. Do not send anything before you know why.`);
    return this.changed;
  }

  /** The exact balance of a script's reward account. The ledger accepts no other amount. */
  rewards(hash) { return rewardBalance(this.net, rewardAddress(0, hash)); }

  async refScripts() {
    if (this._refs) return this._refs;
    const { TransactionInput, TransactionHash } = await import("@evolution-sdk/evolution");
    const d = this.dep;
    const refs = [d.programmableBaseRefInput, d.programmableLogicGlobalRefInput, d.transferRefInput, d.issuanceLogicRefInput, d.thirdPartyRefInput, d.unfrackingRefInput];
    const us = await this.net.read.getUtxosByOutRef(refs.map((r) => new TransactionInput.TransactionInput({ transactionId: TransactionHash.fromHex(r.txHash), index: BigInt(r.outputIndex) })));
    const [base, global, transfer, issuance, thirdParty, unfracking] = refs.map((r) => us.find((u) => same(refOf(u), r)));
    if (!base || !global || !transfer || !issuance) throw new Error("A shared CIP-113 script is missing on chain.");
    // Our own scripts, published once by `start`.
    const op = await this.net.read.getUtxos(addr(this.net.wallets.Operator.address));
    const { ScriptHash } = await import("@evolution-sdk/evolution");
    const ours = (h) => op.find((u) => u.scriptRef && ScriptHash.toHex(ScriptHash.fromScript(u.scriptRef)) === h);
    return (this._refs = { base, global, transfer, issuance, thirdParty, unfracking, volt: ours(this.s.volt.hash), mint: ours(this.s.policy) });
  }

  /**
   * payer    name of the wallet that pays the fee and signs
   * spend    VOLT coins to spend
   * mint     change in VOLT supply (negative burns)
   * outputs  [{ address, ada, night, volt, other }]
   * The remaining options exist for the attacks.
   */
  async compose({ payer, spend = [], mint = 0n, outputs, signers = [payer], extraMint, withVolt = true, action = "TRANSFER", tweak, options = {} }) {
    const w = this.who(payer), { s, dep } = this;
    const reg = await this.registry();
    if (!reg.own) throw new Error("tNEXUS is not registered on this network yet.");
    const params = await this.params(), refs = await this.refScripts();
    const refIn = [params, reg.own.u];
    const add = (u) => { if (u && !refIn.some((r) => same(refOf(r), refOf(u)))) refIn.push(u); };
    const policies = [...new Set(spend.flatMap((u) => Assets.getUnits(u.assets)).filter((x) => x !== "lovelace" && x !== "").map((x) => x.slice(0, 56)))].sort();
    const proofNodes = policies.map((p) => {
      const own = reg.nodes.find((n) => n.node.key === p);
      const n = own ?? reg.covering(p);
      add(n.u);
      return { type: own ? "exists" : "not-exists", u: n.u };
    });
    if (withVolt) add(refs.volt);
    if (spend.length) [refs.base, refs.global, { TRANSFER: refs.transfer, THIRD_PARTY: refs.thirdParty, UNFRACKING: refs.unfracking }[action]].forEach(add);
    if (mint !== 0n) [refs.issuance, refs.mint].forEach(add);
    const refIdx = (u) => referenceInputIndexOf(refIn.map(refOf), refOf(u));

    const wd = [];
    if (withVolt) wd.push({ hash: s.volt.hash, redeemer: voidData() });
    if (spend.length) {
      wd.push({ hash: dep.programmableLogicGlobal.scriptHash, redeemer: programmableLogicGlobalRedeemer(action) });
      if (action === "TRANSFER") wd.push({ hash: dep.transfer.scriptHash, redeemer: transferRedeemer(proofNodes.map((p) => ({ type: p.type, nodeIdx: refIdx(p.u) }))) });
      if (action === "THIRD_PARTY") wd.push({ hash: dep.thirdParty.scriptHash, redeemer: thirdPartyRedeemer(refIdx(reg.own.u), 0) });
      if (action === "UNFRACKING") wd.push({ hash: dep.unfracking.scriptHash, redeemer: unfrackingRedeemer(refIdx(reg.own.u), 0) });
    }
    if (mint !== 0n) wd.push({ hash: dep.issuanceLogic.scriptHash, redeemer: issuanceLogicRedeemer([{ policyId: s.policy, proof: mintingProofRefInput(refIdx(reg.own.u)) }]) });
    const keys = wd.map((x) => ({ hash: x.hash, isScript: true }));

    let tx = w.client.newTx();
    if (spend.length)
      tx = tx.collectFrom({ inputs: spend, redeemer: baseSpendRedeemer(refIdx(params), withdrawalIndexOf(keys, { hash: dep.programmableLogicGlobal.scriptHash, isScript: true })) });
    const owed = await Promise.all(wd.map((x) => this.rewards(x.hash)));
    wd.forEach((x, i) => (tx = tx.withdraw({ stakeCredential: scriptCredential(x.hash), amount: owed[i], redeemer: x.redeemer })));
    if (mint !== 0n) tx = tx.mintAssets({ assets: mintAssetsFromMap(new Map([[this.unit, mint]])), redeemer: issuanceRedeemer(refIdx(params)) });
    if (extraMint) tx = extraMint(tx);
    for (const o of outputs) {
      const m = new Map();
      if (o.night) m.set(NIGHT_UNIT, o.night);
      if (o.volt) m.set(o.voltUnit ?? this.unit, o.volt);
      for (const [k, v] of o.other ?? []) m.set(k, v);
      tx = tx.payToAddress({ address: addr(o.address), assets: outputAssets(o.ada, m) });
    }
    tx = tx.readFrom({ referenceInputs: refIn });
    if (withVolt && !refs.volt) tx = tx.attachScript({ script: script(s.volt) });
    if (mint !== 0n && !refs.mint) tx = tx.attachScript({ script: script(s.mint) });
    for (const n of spend.length ? signers : []) tx = tx.addSigner({ keyHash: KeyHash.fromHex(stakingCredentialHash(this.who(n).address)) });
    if (tweak) tx = tweak(tx, { reg, params, refs });
    return tx.build({ changeAddress: addr(w.address), availableUtxos: await this.purse(w), ...options });
  }

  async send(built, wait = true) {
    const signed = await built.sign();
    const h = await signed.submit();
    const hash = typeof h === "string" ? h : Buffer.from(h.hash ?? h).toString("hex");
    if (wait) await this.net.read.awaitTx(h, this.net.network === "local" ? 500 : 5000, 300_000);
    return hash;
  }

  /** A coin that holds `volt` VOLT, with its backing and enough ADA to exist. */
  async coin(address, volt) {
    this._cpb ??= (await this.net.read.getProtocolParameters()).coinsPerUtxoByte;
    const m = new Map([[NIGHT_UNIT, volt], [this.unit, volt]]);
    const min = minUtxoAtLeast(1_000_000n, { address, assets: outputAssets(0n, m), coinsPerUtxoByte: this._cpb });
    return { address, ada: volt > min ? volt : min, night: volt, volt };
  }

  async take(name, amount) {
    const picked = [];
    let sum = 0n;
    for (const u of (await this.coins(this.holding(name))).sort((a, b) => Number(qty(b, this.unit) - qty(a, this.unit)))) {
      if (sum >= amount) break;
      picked.push(u);
      sum += qty(u, this.unit);
    }
    if (sum < amount) throw new Error(`${name} has ${sum} units of tNEXUS, and ${amount} are needed.`);
    return { picked, change: sum - amount };
  }

  async mint(name, amount) {
    positive(amount);
    return this.compose({ payer: name, mint: amount, outputs: [await this.coin(this.holding(name), amount)] });
  }

  async transfer(from, to, amount) {
    positive(amount);
    const { picked, change } = await this.take(from, amount);
    const outputs = [await this.coin(this.holding(to), amount)];
    if (change) outputs.push(await this.coin(this.holding(from), change));
    return this.compose({ payer: from, spend: picked, outputs });
  }

  async redeem(name, amount) {
    positive(amount);
    const { picked, change } = await this.take(name, amount);
    const outputs = change ? [await this.coin(this.holding(name), change)] : [];
    return this.compose({ payer: name, spend: picked, mint: -amount, outputs });
  }

  /**
   * A transfer whose network fee comes out of the coin. `sliver` is redeemed in the same
   * transaction: its ADA pays the fee, and the rest goes to the holder's wallet with the NIGHT.
   *
   * Cardano also wants collateral in plain ADA when a script runs. It is taken only if a
   * script fails. A holder with no plain ADA needs a `sponsor`, who shows one plain output
   * and signs. The sponsor pays nothing, but must check the transaction before signing.
   */
  async transferPaidByCoin(from, to, amount, { sliver = 3_000_000n, sponsor, options = {} } = {}) {
    positive(amount); positive(sliver);
    const { picked, change } = await this.take(from, amount + sliver);
    const outputs = [await this.coin(this.holding(to), amount)];
    if (change) outputs.push(await this.coin(this.holding(from), change));
    return this.compose({
      payer: from, spend: picked, mint: -sliver, outputs,
      tweak: sponsor && ((tx) => tx.addSigner({ keyHash: this.keyOf(sponsor.name) })),
      options: sponsor ? { availableUtxos: [sponsor.collateral], setCollateral: ada(sponsor.collateral), ...options } : options,
    });
  }

  /** Signs with several wallets, then sends. */
  async sendSignedBy(names, built) {
    const tx = await built.toTransaction();
    const signed = await built.assemble(await Promise.all(names.map((n) => this.who(n).client.signTx(tx))));
    return this.send({ sign: async () => signed });
  }

  /** Test NIGHT. The test policy lets anyone make it, so this is not a power of ours. */
  async testNight(name, amount) {
    const w = this.who(name);
    const assets = mintAssetsFromMap(new Map([[NIGHT_UNIT, amount]]));
    return w.client.newTx().mintAssets({ assets, redeemer: voidData() }).attachScript({ script: buildEvoScript(NIGHT_SCRIPT) })
      .payToAddress({ address: addr(w.address), assets: outputAssets(2_000_000n, new Map([[NIGHT_UNIT, amount]])) })
      .build({ changeAddress: addr(w.address), availableUtxos: await this.purse(w) });
  }

  // --- Done once for each network

  async publishScripts() {
    const w = this.net.wallets.Operator;
    let tx = w.client.newTx();
    for (const x of [this.s.volt, this.s.mint]) {
      const sc = script(x);
      tx = tx.payToAddress({ address: addr(w.address), assets: outputAssets(BigInt(x.compiledCode.length / 2) * 4400n + 1_500_000n), script: sc });
    }
    return tx.build({ changeAddress: addr(w.address), availableUtxos: await this.purse(w) });
  }

  async switchOn() {
    const w = this.net.wallets.Operator;
    return w.client.newTx().registerStake({ stakeCredential: scriptCredential(this.s.volt.hash), redeemer: voidData() })
      .attachScript({ script: script(this.s.volt) })
      .build({ changeAddress: addr(w.address), availableUtxos: await this.purse(w) });
  }

  /** Put tNEXUS in the CIP-113 registry. `change` exists for the attacks. */
  async register({ payer = "Operator", change = {} } = {}) {
    const { s, dep } = this, w = this.who(payer);
    const reg = await this.registry();
    if (reg.own) throw new Error("tNEXUS is already registered.");
    const cover = reg.covering(s.policy);
    const cbor = await this.at(dep.issuance.policyId, "IssuanceCborHex", scriptAddress(0, dep.issuance.alwaysFailScriptHash));
    const own = { type: "script", hash: s.volt.hash };
    const node = {
      key: s.policy, next: cover.node.next, mintingLogicScript: own, transferLogicScript: own,
      thirdPartyTransferLogicScript: { type: "script", hash: s.never.hash },
      unfrackingLogicScript: { type: "key", hash: "" }, globalStateCs: "", ...change,
    };
    const { registry } = await this.registryScript();
    const nft = (k) => dep.registry.scriptHash + k;
    const put = (tx, n) => tx.payToAddress({ address: addr(this.registryAddress), assets: outputAssets(3_000_000n, new Map([[nft(n.key), 1n]])), datum: inline(registryNodeDatum(n)) });
    let tx = w.client.newTx()
      .collectFrom({ inputs: [cover.u], redeemer: voidData() })
      .withdraw({ stakeCredential: scriptCredential(s.volt.hash), amount: await this.rewards(s.volt.hash), redeemer: voidData() })
      .mintAssets({ assets: mintAssetsFromMap(new Map([[nft(s.policy), 1n]])), redeemer: registryInsertRedeemer(s.policy, own) });
    tx = put(put(tx, node), { ...cover.node, next: s.policy });
    return tx.readFrom({ referenceInputs: [cbor] })
      .attachScript({ script: script(registry) }).attachScript({ script: script(s.volt) })
      .build({ changeAddress: addr(w.address), availableUtxos: await this.purse(w) });
  }

  async registryScript() {
    const { createStandardScripts } = await import("@easy1staking/cip113-sdk-ts");
    const { standard } = await import("./net.mjs");
    const registry = createStandardScripts(standard).registry(this.dep.registry.txInput, this.dep.registry.issuanceScriptHash);
    if (registry.hash !== this.dep.registry.scriptHash) throw new Error("The registry script does not match the record.");
    return { registry };
  }

  rewardAddress() { return rewardAddress(0, this.s.volt.hash); }
}

/** A coin belongs to the staking key in the address. With a script there, others could take it, or nobody could. */
export function ownedByKey(address) {
  const owner = addr(address).stakingCredential;
  if (owner?._tag !== "KeyHash") throw new Error("Refused: this address has no staking key of its own, so a coin sent to it could be lost.");
}

function positive(n) {
  if (typeof n !== "bigint" || n <= 0n) throw new Error("An amount must be a whole number of units above zero.");
}
