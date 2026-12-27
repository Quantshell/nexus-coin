use aiken/collection/list
use aiken/primitive/bytearray
use cardano/address.{Address, Credential, Inline, Pointer, Script, VerificationKey}
use cardano/assets.{Value}
use cardano/certificate.{
  DelegateCredential, DelegateVote, AlwaysAbstain, RegisterAndDelegateCredential,
  RegisterCredential, RegisterDelegateRepresentative, UnregisterCredential,
  DelegateBlockProduction,
}
use cardano/transaction.{
  DatumHash, InlineDatum, Input, Mint, NoDatum, Output, OutputReference, Spend,
  Transaction, Withdraw,
}
use issuance_logic
use issuance_mint
use programmable_logic/params.{ProtocolParams}
use programmable_logic_base
use programmable_logic_global
use registry
use registry_node.{RegistryNode, empty_vkey}
use transfer
use types.{
  BaseSpendRedeemer, IssuanceMintRedeemer, RefInput, TokenDoesNotExist,
  TokenExists, TransferAct, TransferRedeemer,
}
use volt

const plb: Credential = Script(#"35622813d81ba2d6e068c7d52f6fdad5aa2a5d84b212ec3e28716c16")
const h_plg = #"3b212b37b1a1fb334539c42e7473376a7fc15b60c26ae0fd4d06279e"
const plg: Credential = Script(h_plg)
const h_tr = #"5fe7c82a32a69e5839e9da77e1e9992c1e55f7d372c3d58d8f744ef7"
const tr: Credential = Script(h_tr)
const iss: Credential = Script(#"621131d2df1acfdad5928a34572834cde904502441d6d41c642a10f6")
const v_acc: Credential = Script(#"30dd7c70bb928d419c024cd3cfc8b095ec4b412f6565a04e34b03bc0")
const nev: Credential = Script(#"22c9a103ed3f2fa97c982d76d6e2af50c5d54ac306983b196c8fcdab")
const reg = #"e5b339ef5b16d6c460759aca1d60e5e045a6f01da4a11b4ee0fec09a"
const par = #"1d2026310c70f07ac25e39d591055723f5f8a84ac0de229eb0525720"
const pol = #"92d8f9f5042baad13d71a248099886efe4e50f0d4eea94dd9fd99b4c"
const nxt = #"ecfe3319f2ecfe3319f2ecfe3319f2ecfe3319f2ecfe3319f2ecfe33"
const ngt = #"d2dbff622e509dda256fedbd31ef6e9fd98ed49ad91d5c0e07f68af1"
const alice = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const bob = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
const mallory = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
const tv = "tVOLT"

fn val(ada: Int, n: Int, v: Int) -> Value {
  assets.from_lovelace(ada) |> assets.add(ngt, "", n) |> assets.add(pol, tv, v)
}

fn coin(s: Credential, n: Int) -> Output {
  Output {
    address: Address(plb, Some(Inline(s))),
    value: val(n, n, n),
    datum: NoDatum,
    reference_script: None,
  }
}

fn free(who, v: Value) -> Output {
  Output { address: Address(VerificationKey(who), None), value: v, datum: NoDatum, reference_script: None }
}

fn inp(i: Int, o: Output) -> Input {
  Input { output_reference: OutputReference(#"01", i), output: o }
}

fn node() -> RegistryNode {
  RegistryNode {
    key: pol, next: nxt, minting_logic_script: v_acc, transfer_logic_script: v_acc,
    third_party_logic_script: nev, unfracking_logic_script: empty_vkey, global_state_cs: "",
  }
}

fn node_out(n: RegistryNode) -> Output {
  let d: Data = n
  Output {
    address: Address(Script(reg), None),
    value: assets.from_lovelace(3000000) |> assets.add(reg, n.key, 1),
    datum: InlineDatum(d), reference_script: None,
  }
}

fn params_in(dispatcher: Credential) -> Input {
  let d: Data = ProtocolParams {
    programmable_logic_global_cred: dispatcher, issuance_logic_cred: iss, transfer_cred: tr,
    third_party_cred: Script(#"4c601638f4ee5ad3ba71d4d1b8a0b24b9117b7b3a679c66a96dfb7c6"),
    upgrade_cred: Script(#"03322dd0912f1c36b67cce2aa5cebe8ff1dde6c7dbf365206b07e2fd"),
    pending_upgrade_cred: None,
  }
  inp(90, Output {
    address: Address(Script(par), None),
    value: assets.from_lovelace(2000000) |> assets.add(par, "ProtocolParams", 1),
    datum: InlineDatum(d), reference_script: None,
  })
}

// Real script order of the withdrawal map: 30dd(volt) 3b21(plg) 5fe7(transfer) 6211(iss)
fn tx(ins: List<Output>, outs, signers) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: list.indexed_map(ins, fn(i, o) { inp(i, o) }),
    outputs: outs,
    reference_inputs: [params_in(plg), inp(91, node_out(node()))],
    withdrawals: [Pair(v_acc, 0), Pair(plg, 0), Pair(tr, 0)],
    extra_signatories: signers,
  }
}

const proofs = TransferRedeemer { proofs: [TokenExists(1), TokenDoesNotExist(1)] }

fn r_volt(t: Transaction) { volt.volt.withdraw(reg, plb, nev, tv, ngt, "", Void, v_acc, t) }
fn r_tr(t, p) { transfer.transfer.withdraw(plb, reg, 1024, p, tr, t) }
fn r_plg(t) {
  programmable_logic_global.programmable_logic_global.withdraw(
    h_tr, #"4c601638f4ee5ad3ba71d4d1b8a0b24b9117b7b3a679c66a96dfb7c6",
    #"2798c1fcdc5f2b2b4ab9a72ce68add485d81915c5430e4ac79afc87b", TransferAct, plg, t,
  )
}
fn r_plb(t, i) {
  programmable_logic_base.programmable_logic_base.spend(
    par, None, BaseSpendRedeemer { params_idx: 0, wdrl_idx: i }, Void, t,
  )
}
fn all(t: Transaction) { r_plb(t, 1) && r_plg(t) && r_tr(t, proofs) && r_volt(t) }

test ok_transfer() {
  all(tx([coin(VerificationKey(alice), 50000000)], [coin(VerificationKey(bob), 50000000)], [alice]))
}

test other_cannot_spend_alice() fail {
  all(tx([coin(VerificationKey(alice), 50000000)], [coin(VerificationKey(mallory), 50000000)], [mallory]))
}

fn redeem() {
  let ir: Data = [Pair(pol, RefInput(1))]
  let pd: Data = proofs
  let t = tx([coin(VerificationKey(alice), 50000000)], [free(alice, assets.from_lovelace(49500000) |> assets.add(ngt, "", 50000000))], [alice])
  Transaction {
    ..t,
    mint: assets.from_asset(pol, tv, -50000000),
    withdrawals: [Pair(v_acc, 0), Pair(plg, 0), Pair(tr, 0), Pair(iss, 0)],
    redeemers: [Pair(Withdraw(tr), pd), Pair(Withdraw(iss), ir)],
  }
}
fn iss_ok(t: Transaction) {
  issuance_logic.issuance_logic.withdraw(plb, reg, par, 1024, [Pair(pol, RefInput(1))], iss, t) && issuance_mint.issuance_mint.mint(v_acc, par, IssuanceMintRedeemer { params_idx: 0 }, pol, t)
}
test ok_redeem() { let t = redeem() all(t) && iss_ok(t) }

// FINDING: coin whose staking part is one of the always-present scripts. No signature at all.
test anyone_spends_coin_staked_to_volt() {
  all(tx([coin(v_acc, 50000000)], [coin(VerificationKey(mallory), 50000000)], []))
}
test anyone_spends_coin_staked_to_plg() {
  all(tx([coin(plg, 50000000)], [coin(VerificationKey(mallory), 50000000)], []))
}
test anyone_spends_coin_staked_to_transfer() {
  all(tx([coin(tr, 50000000)], [coin(VerificationKey(mallory), 50000000)], []))
}
// Coin created with staking part = never script: accepted, but can never be spent
test coin_to_never_is_accepted() {
  all(tx([coin(VerificationKey(alice), 50000000)], [coin(nev, 50000000)], [alice]))
}

// Shapes: volt alone vs the CIP
fn shaped(d, r) { Output { ..coin(VerificationKey(bob), 50000000), datum: d, reference_script: r } }
test datum_hash_volt_accepts() { r_volt(tx([coin(VerificationKey(alice), 50000000)], [shaped(DatumHash(#"00"), None)], [alice])) }
test datum_hash_transfer_rejects() fail { r_tr(tx([coin(VerificationKey(alice), 50000000)], [shaped(DatumHash(#"00"), None)], [alice]), proofs) }
test refscript_volt_accepts() { r_volt(tx([coin(VerificationKey(alice), 50000000)], [shaped(NoDatum, Some(alice))], [alice])) }
test refscript_transfer_rejects() fail { r_tr(tx([coin(VerificationKey(alice), 50000000)], [shaped(NoDatum, Some(alice))], [alice]), proofs) }
fn mint_tx(o: Output) {
  let t = tx([free(alice, assets.from_lovelace(90000000))], [o], [alice])
  let ir: Data = [Pair(pol, RefInput(1))]
  Transaction { ..t, mint: assets.from_asset(pol, tv, 50000000), withdrawals: [Pair(v_acc, 0), Pair(iss, 0)], redeemers: [Pair(Withdraw(iss), ir)] }
}
test ok_mint() { let t = mint_tx(shaped(NoDatum, None)) r_volt(t) && iss_ok(t) }
test mint_datum_hash_rejected() fail { iss_ok(mint_tx(shaped(DatumHash(#"00"), None))) }
test mint_refscript_rejected() fail { iss_ok(mint_tx(shaped(NoDatum, Some(alice)))) }
test pointer_rejected() fail { r_volt(mint_tx(Output { ..coin(alice_c(), 5), address: Address(plb, Some(Pointer(1, 1, 1))) })) }
test no_stake_rejected() fail { r_volt(mint_tx(Output { ..coin(alice_c(), 5), address: Address(plb, None) })) }
fn alice_c() { VerificationKey(alice) }

// Reward balance: anyone can take it, no signature; each script agrees
test drain_reward_accounts_no_signature() {
  let t = Transaction { ..tx([free(mallory, assets.from_lovelace(9000000))], [free(mallory, assets.from_lovelace(4000000000))], []), withdrawals: [Pair(v_acc, 1000000000), Pair(plg, 1000000000), Pair(tr, 1000000000), Pair(iss, 1000000000)] }
  r_volt(t) && r_plg(t) && r_tr(t, TransferRedeemer { proofs: [] }) && issuance_logic.issuance_logic.withdraw(plb, reg, par, 1024, [], iss, t)
}
test transfer_with_nonzero_amount_works() {
  let t = tx([coin(VerificationKey(alice), 50000000)], [coin(VerificationKey(bob), 50000000)], [alice])
  all(Transaction { ..t, withdrawals: [Pair(v_acc, 1000000000), Pair(plg, 0), Pair(tr, 0)] })
}

// Certificates
fn cert(c) { volt.volt.publish(reg, plb, nev, tv, ngt, "", Void, c, transaction.placeholder) }
test certs() {
  cert(RegisterCredential { credential: v_acc, deposit: Never })
  && !cert(UnregisterCredential { credential: v_acc, refund: Never })
  && !cert(DelegateCredential { credential: v_acc, delegate: DelegateBlockProduction { stake_pool: alice } })
  && !cert(DelegateCredential { credential: v_acc, delegate: DelegateVote { delegate_representative: AlwaysAbstain } })
  && !cert(RegisterAndDelegateCredential { credential: v_acc, delegate: DelegateVote { delegate_representative: AlwaysAbstain }, deposit: 2000000 })
  && !cert(RegisterDelegateRepresentative { delegate_representative: v_acc, deposit: 500000000 })
}

// Registry entry of tVOLT spent by a stranger who inserts a neighbour; volt is not asked.
test stranger_respends_volt_node_by_insert() {
  let k = #"9300000000000000000000000000000000000000000000000000000f"
  let i = inp(5, node_out(node()))
  let t = Transaction { ..transaction.placeholder, inputs: [i],
    outputs: [node_out(RegistryNode { ..node(), next: k }), node_out(RegistryNode { ..node(), key: k })],
    mint: assets.from_asset(reg, k, 1), withdrawals: [Pair(Script(mallory), 0)] }
  registry.registry.spend(OutputReference(#"00", 0), par, Some(node()), Void, i.output_reference, t)
}
test volt_refuses_if_own_node_is_spent() fail {
  let t = tx([node_out(node())], [node_out(node())], [])
  r_volt(t)
}
test volt_refuses_if_own_node_spent_and_referenced() fail {
  let t = tx([node_out(node()), coin(alice_c(), 5000000)], [node_out(node()), coin(alice_c(), 5000000)], [alice])
  r_volt(t)
}
// Costs: n coins in, 1 out. Total of volt + transfer + plg + n * plb
fn big(n) { bigd(n, NoDatum) }
fn bigd(n, d) {
  let ins = list.map(list.range(1, n), fn(_) { Output { ..coin(alice_c(), 2000000), datum: d } })
  tx(ins, [coin(VerificationKey(bob), 2000000 * n)], [alice])
}
const b1 = big(1)
const b40 = big(40)
test cost_1_volt() { r_volt(b1) }
test cost_1_transfer() { r_tr(b1, proofs) }
test cost_1_plb() { r_plb(b1, 1) }
test cost_40_volt() { r_volt(b40) }
test cost_40_transfer() { r_tr(b40, proofs) }
