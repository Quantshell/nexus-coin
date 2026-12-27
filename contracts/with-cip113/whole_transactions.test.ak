//// Independent review: whole transactions, run through EVERY script the ledger would run.
use aiken/builtin
use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use cardano/assets.{Value}
use cardano/certificate.{RegisterCredential, RegisterAndDelegateCredential, UnregisterCredential, DelegateCredential, DelegateBlockProduction}
use cardano/transaction.{
  InlineDatum, Input, Mint, NoDatum, Output, OutputReference, ScriptPurpose,
  Spend, Transaction, Withdraw,
}
use issuance_logic
use issuance_mint
use programmable_logic/params.{ProtocolParams}
use programmable_logic_base
use programmable_logic_global
use protocol_params
use registry
use registry_node.{RegistryNode, empty_vkey, sentinel_next_key, origin_node}
use third_party
use transfer
use types.{
  BaseSpendRedeemer, IssuanceCborHex, IssuanceLogicRedeemer, IssuanceMintRedeemer, OutputIndex,
  ProgrammableLogicGlobalRedeemer, ProtocolParamsRedeemer, ProtocolUpgrade,
  RefInput, RegistryInsert, RegistryRedeemer, ThirdPartyAct,
  ThirdPartyRedeemer, TokenDoesNotExist, TokenExists, TransferAct,
  TransferRedeemer, UnfrackingAct, UnfrackingRedeemer,
}
use unfracking
use volt

const max_d = 1024
const plb = #"10000000000000000000000000000000000000000000000000000001"
const plg = #"20000000000000000000000000000000000000000000000000000001"
const tra = #"30000000000000000000000000000000000000000000000000000001"
const thi = #"40000000000000000000000000000000000000000000000000000001"
const unf = #"50000000000000000000000000000000000000000000000000000001"
const isl = #"60000000000000000000000000000000000000000000000000000001"
const vlt = #"70000000000000000000000000000000000000000000000000000001"
const nev = #"80000000000000000000000000000000000000000000000000000001"
// attacker controlled scripts: always succeed
const evil = #"90000000000000000000000000000000000000000000000000000001"
const upg = #"91000000000000000000000000000000000000000000000000000001"
const reg = #"a0000000000000000000000000000000000000000000000000000001"
const par = #"b0000000000000000000000000000000000000000000000000000001"
const cbr = #"c0000000000000000000000000000000000000000000000000000001"
const night = #"d2dbff622e509dda256fedbd31ef6e9fd98ed49ad91d5c0e07f68af1"
const junk = #"e0000000000000000000000000000000000000000000000000000001"
// X: a programmable token of the attacker, sorted just below NIGHT
const xpol = #"d2dbff0000000000000000000000000000000000000000000000000a"
const alice = #"01000000000000000000000000000000000000000000000000000001"
const bob = #"02000000000000000000000000000000000000000000000000000001"
const nm = "tVOLT"
const pre = #"5801"
const post = #"0001"

fn volt_policy() { builtin.blake2b_224(builtin.append_bytearray(#"03", builtin.append_bytearray(pre, builtin.append_bytearray(vlt, post)))) }

fn d(x: Data) -> Data { x }
fn oref(n: Int) { OutputReference { transaction_id: #"00", output_index: n } }
fn ada(n: Int) -> Value { assets.from_lovelace(n) }
fn vv(a: Int, n: Int, v: Int) -> Value {
  ada(a) |> assets.add(night, "", n) |> assets.add(volt_policy(), nm, v)
}
fn out(address: Address, value: Value) -> Output {
  Output { address, value, datum: NoDatum, reference_script: None }
}
fn hold(c: Credential) -> Address { Address { payment_credential: Script(plb), stake_credential: Some(Inline(c)) } }
fn vk(h) { address.from_verification_key(h) }
fn inp(n: Int, output: Output) -> Input { Input { output_reference: oref(n), output } }

fn volt_node(next) -> RegistryNode {
  RegistryNode {
    key: volt_policy(), next,
    minting_logic_script: Script(vlt), transfer_logic_script: Script(vlt),
    third_party_logic_script: Script(nev), unfracking_logic_script: empty_vkey,
    global_state_cs: #"",
  }
}
fn x_node() -> RegistryNode {
  RegistryNode {
    key: xpol, next: sentinel_next_key,
    minting_logic_script: Script(evil), transfer_logic_script: Script(evil),
    third_party_logic_script: Script(evil), unfracking_logic_script: Script(evil),
    global_state_cs: #"",
  }
}
fn node_out(n: RegistryNode) -> Output {
  Output {
    address: address.from_script(reg), value: ada(3000000) |> assets.add(reg, n.key, 1),
    datum: InlineDatum(n), reference_script: None,
  }
}
fn wiring(g) -> ProtocolParams {
  ProtocolParams {
    programmable_logic_global_cred: Script(g), issuance_logic_cred: Script(isl),
    transfer_cred: Script(tra), third_party_cred: Script(thi),
    upgrade_cred: Script(upg), pending_upgrade_cred: None,
  }
}
fn params_out(g) -> Output {
  Output {
    address: address.from_script(par), value: ada(3000000) |> assets.add(par, "ProtocolParams", 1),
    datum: InlineDatum(wiring(g)), reference_script: None,
  }
}
// reference inputs: 0 params, 1 volt node, 2 X node (covers NIGHT)
fn refs() -> List<Input> { [inp(100, params_out(plg)), inp(101, node_out(volt_node(xpol))), inp(102, node_out(x_node()))] }

fn proofs() {
  if builtin.less_than_bytearray(volt_policy(), night) { [TokenExists(1), TokenDoesNotExist(2)] }
  else { [TokenDoesNotExist(2), TokenExists(1)] }
}
fn wd(h: ByteArray, r: Data) -> (ByteArray, Data) { (h, r) }

/// Build with ledger redeemer map; fuel is always the last input.
fn mk(inputs, outputs, mint: Value, wds: List<(ByteArray, Data)>, extra: Pairs<ScriptPurpose, Data>, sigs) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    reference_inputs: refs(), inputs, outputs, mint, fee: 200000,
    withdrawals: list.map(wds, fn(w) { Pair(Script(w.1st), 0) }),
    redeemers: list.concat(extra, list.map(wds, fn(w) { Pair(Withdraw(Script(w.1st)), w.2nd) })),
    extra_signatories: sigs,
  }
}

fn balanced(tx: Transaction) -> Bool {
  let i = list.foldl(tx.inputs, tx.mint, fn(i, a) { assets.merge(a, i.output.value) })
  let o = list.foldl(tx.outputs, assets.from_lovelace(tx.fee), fn(o, a) { assets.merge(a, o.value) })
  i == o
}

fn red(tx: Transaction, p: ScriptPurpose) -> Data { expect Some(d) = pairs.get_first(tx.redeemers, p) d }

fn run_volt(tx: Transaction) -> Bool {
  volt.volt.withdraw(reg, Script(plb), Script(nev), nm, night, "", Void, Script(vlt), tx)
}

/// Every script the ledger runs, except the hashes in `skip`.
fn accepts(tx: Transaction, skip: List<ByteArray>) -> Bool {
  and {
    balanced(tx)?,
    list.all(tx.withdrawals, fn(w) {
      expect Script(h) = w.1st
      if list.has(skip, h) { True } else {
        let d = red(tx, Withdraw(w.1st))
        if h == plg { expect r: ProgrammableLogicGlobalRedeemer = d
          programmable_logic_global.programmable_logic_global.withdraw(tra, thi, unf, r, w.1st, tx)
        } else if h == tra { expect r: TransferRedeemer = d
          transfer.transfer.withdraw(Script(plb), reg, max_d, r, w.1st, tx)
        } else if h == thi { expect r: ThirdPartyRedeemer = d
          third_party.third_party.withdraw(Script(plb), reg, max_d, r, w.1st, tx)
        } else if h == unf { expect r: UnfrackingRedeemer = d
          unfracking.unfracking.withdraw(Script(plb), reg, max_d, r, w.1st, tx)
        } else if h == isl { expect r: IssuanceLogicRedeemer = d
          issuance_logic.issuance_logic.withdraw(Script(plb), reg, par, max_d, r, w.1st, tx)
        } else if h == vlt { run_volt(tx)
        } else if h == nev { False
        } else { h == evil || h == upg }
      }
    })?,
    list.all(tx.inputs, fn(i) {
      when i.output.address.payment_credential is {
        VerificationKey(k) -> list.has(tx.extra_signatories, k)
        Script(h) ->
          if list.has(skip, h) { True }
          else if h == plb { expect r: BaseSpendRedeemer = red(tx, Spend(oref(0)))
            programmable_logic_base.programmable_logic_base.spend(par, None, r, i.output_reference, tx)
          } else if h == reg { expect InlineDatum(d) = i.output.datum
            expect n: RegistryNode = d
            registry.registry.spend(oref(999), cbr, Some(n), Void, i.output_reference, tx)
          } else if h == par { expect InlineDatum(d) = i.output.datum
            expect n: ProtocolParams = d
            protocol_params.protocol_params.spend(oref(999), Some(n), ProtocolUpgrade, i.output_reference, tx)
          } else { False }
      }
    })?,
    list.all(assets.policies(tx.mint), fn(p) {
      if p == volt_policy() { expect r: IssuanceMintRedeemer = red(tx, Mint(p))
        issuance_mint.issuance_mint.mint(Script(vlt), par, r, p, tx)
      } else if p == reg { expect r: RegistryRedeemer = red(tx, Mint(p))
        registry.registry.mint(oref(999), cbr, r, p, tx)
      } else { p == night || p == junk }
    })?,
  }
}

fn xfer_wds() { [wd(plg, TransferAct), wd(tra, TransferRedeemer(proofs())), wd(vlt, Void)] }
fn spend_red(ix) -> Pairs<ScriptPurpose, Data> { [Pair(Spend(oref(0)), d(BaseSpendRedeemer { params_idx: 0, wdrl_idx: ix }))] }
fn mint_red() -> Pairs<ScriptPurpose, Data> { [Pair(Mint(volt_policy()), d(IssuanceMintRedeemer { params_idx: 0 }))] }
fn isl_wd() { wd(isl, [Pair(volt_policy(), RefInput(1))]) }
fn dv(n) { assets.zero |> assets.add(volt_policy(), nm, n) }
fn fuel(n, v) { inp(n, out(vk(alice), v)) }

// ---------- transfers
fn t_transfer(o1: Value, chg: Value, sigs) {
  mk([inp(0, out(hold(VerificationKey(alice)), vv(5000000, 5000000, 5000000))), fuel(1, ada(9000000))],
    [out(hold(VerificationKey(bob)), o1), out(vk(alice), chg)],
    assets.zero, xfer_wds(), spend_red(0), sigs)
}
test ok_transfer() { accepts(t_transfer(vv(5000000,5000000,5000000), ada(8800000), [alice]), []) }
// NIGHT taken out in a transfer: every CIP-113 script agrees, only volt stops it
fn strip() { t_transfer(vv(5000000,4999999,5000000), ada(8800000) |> assets.add(night, "", 1), [alice]) }
test strip_others_accept() { accepts(strip(), [vlt]) }
test strip_volt_rejects() { !run_volt(strip()) }
fn strip_ada() { t_transfer(vv(4999999,5000000,5000000), ada(8800001), [alice]) }
test strip_ada_others_accept() { accepts(strip_ada(), [vlt]) }
test strip_ada_volt_rejects() { !run_volt(strip_ada()) }
test unsigned_transfer() fail { accepts(t_transfer(vv(5000000,5000000,5000000), ada(8800000), []), [plg, vlt]) }
// two coins sharing one backing
fn share() { mk([inp(0, out(hold(VerificationKey(alice)), vv(5000000, 5000000, 5000000))), fuel(1, ada(9000000))],
    [out(hold(VerificationKey(alice)), vv(5000000,5000000,2500000)), out(hold(VerificationKey(alice)), ada(3000000) |> assets.add(volt_policy(), nm, 2500000)), out(vk(alice), ada(5800000))],
    assets.zero, xfer_wds(), spend_red(0), [alice]) }
test share_others_accept() { accepts(share(), [vlt]) }
test share_volt_rejects() { !run_volt(share()) }
// VOLT leaves custody: transfer refuses, and so does volt
test escape_volt_rejects() { !run_volt(mk([], [out(vk(alice), vv(5,5,5))], assets.zero, [], [], [])) }
test junk_beside_volt_rejects() { !run_volt(mk([], [out(hold(VerificationKey(alice)), vv(5,5,5) |> assets.add(junk, "", 1))], assets.zero, [], [], [])) }
test two_names_rejects() { !run_volt(mk([], [out(hold(VerificationKey(alice)), vv(5,5,5) |> assets.add(volt_policy(), "z", 1))], assets.zero, [], [], [])) }
test wrong_name_rejects() { !run_volt(mk([], [out(hold(VerificationKey(alice)), ada(5) |> assets.add(night, "", 5) |> assets.add(volt_policy(), "z", 5))], assets.zero, [], [], [])) }

// VOLT called "not registered", so that volt need not run
fn lie(ix) { let ps = if builtin.less_than_bytearray(volt_policy(), night) { [TokenDoesNotExist(ix), TokenDoesNotExist(2)] } else { [TokenDoesNotExist(2), TokenDoesNotExist(ix)] }
  mk([inp(0, out(hold(VerificationKey(alice)), vv(5000000, 5000000, 5000000))), fuel(1, ada(9000000))],
    [out(vk(alice), vv(13800000, 5000000, 5000000))], assets.zero,
    [wd(plg, TransferAct), wd(tra, TransferRedeemer(ps))], spend_red(0), [alice]) }
test lie_node_volt() fail { accepts(lie(1), []) }
test lie_node_x() fail { accepts(lie(2), []) }
test lie_control_others() { accepts(lie(1), [tra]) }

// ---------- mint and redeem
fn t_mint(v, chg) { mk([fuel(0, ada(20000000) |> assets.add(night, "", 5000000))],
    [out(hold(VerificationKey(alice)), v), out(vk(alice), chg)], dv(5000000), [isl_wd(), wd(vlt, Void)], mint_red(), [alice]) }
test ok_mint() { accepts(t_mint(vv(5000000,5000000,5000000), ada(14800000)), []) }
fn unbacked() { t_mint(vv(5000000,0,5000000), ada(14800000) |> assets.add(night, "", 5000000)) }
test unbacked_others_accept() { accepts(unbacked(), [vlt]) }
test unbacked_volt_rejects() { !run_volt(unbacked()) }
test mint_without_volt_script() fail { accepts(Transaction { ..t_mint(vv(5000000,5000000,5000000), ada(14800000)), withdrawals: [Pair(Script(isl), 0)] }, []) }
fn t_redeem(rest: Int) { mk([inp(0, out(hold(VerificationKey(alice)), vv(5000000, 5000000, 5000000))), fuel(1, ada(9000000))],
    if rest == 0 { [out(vk(alice), ada(13800000) |> assets.add(night, "", 5000000))] } else { [out(hold(VerificationKey(alice)), vv(rest,rest,rest)), out(vk(alice), ada(13800000-rest) |> assets.add(night, "", 5000000-rest))] },
    dv(rest - 5000000), [wd(plg, TransferAct), wd(tra, TransferRedeemer(proofs())), isl_wd(), wd(vlt, Void)],
    list.concat(spend_red(0), mint_red()), [alice]) }
test ok_redeem_all() { accepts(t_redeem(0), []) }
test ok_redeem_part() { accepts(t_redeem(2000000), []) }
// Mint more while spending an existing coin, new units kept outside custody
fn spend_mint_escape() { mk([inp(0, out(hold(VerificationKey(alice)), vv(5000000, 5000000, 5000000))), fuel(1, ada(9000000))],
    [out(hold(VerificationKey(alice)), vv(5000000,5000000,5000000)), out(vk(alice), ada(8800000) |> assets.add(volt_policy(), nm, 7))],
    dv(7), [wd(plg, TransferAct), wd(tra, TransferRedeemer(proofs())), isl_wd(), wd(vlt, Void)], list.concat(spend_red(0), mint_red()), [alice]) }
test spend_mint_escape_volt_rejects() { !run_volt(spend_mint_escape()) }

// ---------- third party / unfracking
fn seize(ix, logic) { mk([inp(0, out(hold(VerificationKey(alice)), vv(5000000, 5000000, 5000000))), inp(1, out(vk(bob), ada(9000000)))],
    [out(hold(VerificationKey(alice)), ada(5000000) |> assets.add(night, "", 5000000)), out(hold(VerificationKey(bob)), ada(3000000) |> assets.add(volt_policy(), nm, 5000000)), out(vk(bob), ada(5800000))],
    assets.zero, [wd(plg, ThirdPartyAct), wd(thi, ThirdPartyRedeemer(ix, 0)), wd(logic, Void)], spend_red(0), [bob]) }
test seize_volt_all_but_never_accept() { accepts(seize(1, nev), [nev]) }
test seize_volt_rejected() { !accepts(seize(1, nev), []) }
test seize_volt_never_absent() fail { accepts(seize(1, evil), []) }
// X's third party takes a VOLT coin
test seize_via_x() fail { accepts(seize(2, evil), []) }
fn unfrack(ix) { mk([inp(0, out(hold(VerificationKey(alice)), vv(5000000, 5000000, 5000000))), fuel(1, ada(9000000))],
    [out(hold(VerificationKey(alice)), ada(5000000) |> assets.add(night, "", 5000000)), out(hold(VerificationKey(alice)), ada(3000000) |> assets.add(volt_policy(), nm, 5000000)), out(vk(alice), ada(5800000))],
    assets.zero, [wd(plg, UnfrackingAct), wd(unf, UnfrackingRedeemer(ix, 0)), wd(evil, Void)], spend_red(0), [alice]) }
test unfrack_volt() fail { accepts(unfrack(1), []) }
test unfrack_via_x() fail { accepts(unfrack(2), []) }
test unfrack_control_if_hook_were_set() { // same tx passes if VOLT's node had a live hook
  let t = unfrack(1)
  accepts(Transaction { ..t, reference_inputs: [inp(100, params_out(plg)), inp(101, node_out(RegistryNode { ..volt_node(xpol), unfracking_logic_script: Script(evil) })), inp(102, node_out(x_node()))] }, []) }

// ---------- registration
fn t_register(node: RegistryNode, first: Bool) {
  let t = mk([inp(0, node_out(RegistryNode { ..origin_node, next: xpol })), fuel(1, ada(20000000) |> assets.add(night, "", 5000000))],
    if first { [node_out(node), node_out(RegistryNode { ..origin_node, next: volt_policy() }), out(hold(VerificationKey(alice)), vv(5000000,5000000,5000000)), out(vk(alice), ada(11800000))] }
    else { [node_out(node), node_out(RegistryNode { ..origin_node, next: volt_policy() }), out(vk(alice), ada(16800000) |> assets.add(night, "", 5000000))] },
    { let m = assets.zero |> assets.add(reg, volt_policy(), 1)
      if first { assets.merge(m, dv(5000000)) } else { m } },
    if first { [wd(isl, [Pair(volt_policy(), OutputIndex(0))]), wd(vlt, Void)] } else { [wd(vlt, Void)] },
    [Pair(Mint(reg), d(RegistryInsert { key: volt_policy(), minting_logic_script: Script(vlt) })), ..mint_red()], [alice])
  Transaction { ..t, reference_inputs: [inp(100, params_out(plg)), inp(103, Output { address: address.from_script(evil), value: ada(2000000) |> assets.add(cbr, "IssuanceCborHex", 1), datum: InlineDatum(IssuanceCborHex(pre, post)), reference_script: None })] }
}
test ok_register() { accepts(t_register(volt_node(xpol), False), []) }
test ok_register_and_first_mint() { accepts(t_register(volt_node(xpol), True), []) }
fn bads() { let n = volt_node(xpol)
  [RegistryNode { ..n, transfer_logic_script: Script(evil) }, RegistryNode { ..n, third_party_logic_script: Script(evil) },
   RegistryNode { ..n, third_party_logic_script: VerificationKey(nev) },
   RegistryNode { ..n, unfracking_logic_script: Script(evil) }, RegistryNode { ..n, global_state_cs: evil }] }
test bad_register_registry_accepts() { list.all(bads(), fn(n) { accepts(t_register(n, False), [vlt]) }) }
test bad_reg_transfer() fail { expect Some(n) = list.at(bads(), 0) run_volt(t_register(n, False)) }
test bad_reg_third() fail { expect Some(n) = list.at(bads(), 1) run_volt(t_register(n, False)) }
test bad_reg_third_key() fail { expect Some(n) = list.at(bads(), 2) run_volt(t_register(n, False)) }
test bad_reg_unfrack() fail { expect Some(n) = list.at(bads(), 3) run_volt(t_register(n, False)) }
test bad_reg_global() fail { expect Some(n) = list.at(bads(), 4) run_volt(t_register(n, False)) }

// ---------- changing the entry
fn t_update(old: RegistryNode, new: RegistryNode, logic) {
  let t = mk([inp(0, node_out(old)), fuel(1, ada(9000000))], [node_out(new), out(vk(alice), ada(8800000))], assets.zero, [wd(logic, Void)], [], [alice])
  Transaction { ..t, reference_inputs: [] } }
fn evil_update() { t_update(volt_node(xpol), RegistryNode { ..volt_node(xpol), third_party_logic_script: Script(evil) }, vlt) }
test update_registry_accepts() { accepts(evil_update(), [vlt]) }
test update_volt_rejects() fail { run_volt(evil_update()) }

// ========== FINDINGS ==========
// F2: every VOLT transfer or redeem must reference the node just below NIGHT. Its owner may re-spend it, unchanged, for ever.
test f2_noop_update_of_x_accepted() { accepts(t_update(x_node(), x_node(), evil), []) }
fn without_night_proof() { let t = t_transfer(vv(5000000,5000000,5000000), ada(8800000), [alice])
  Transaction { ..t, redeemers: list.concat(spend_red(0), [Pair(Withdraw(Script(plg)), d(TransferAct)), Pair(Withdraw(Script(tra)), d(TransferRedeemer([TokenExists(1)])))]) } }
test f2_night_proof_required() fail { accepts(without_night_proof(), []) }
fn volt_node_as_night_proof() { let ps = if builtin.less_than_bytearray(volt_policy(), night) { [TokenExists(1), TokenDoesNotExist(1)] } else { [TokenDoesNotExist(1), TokenExists(1)] }
  let t = t_transfer(vv(5000000,5000000,5000000), ada(8800000), [alice])
  Transaction { ..t, redeemers: list.concat(spend_red(0), [Pair(Withdraw(Script(plg)), d(TransferAct)), Pair(Withdraw(Script(tra)), d(TransferRedeemer(ps)))]) } }
test f2_only_x_node_works() fail { accepts(volt_node_as_night_proof(), []) }

// F3: a coin whose owner part is the volt script itself belongs to everybody.
test f3_owner_is_volt_script_anyone_takes() {
  accepts(mk([inp(0, out(hold(Script(vlt)), vv(5000000, 5000000, 5000000))), inp(1, out(vk(bob), ada(9000000)))],
    [out(hold(VerificationKey(bob)), vv(5000000,5000000,5000000)), out(vk(bob), ada(8800000))], assets.zero, xfer_wds(), spend_red(0), [bob]), []) }
// and volt lets such a coin be made
test f3_volt_allows_it() { run_volt(mk([], [out(hold(Script(vlt)), vv(5,5,5))], assets.zero, [], [], [])) }
test f3_volt_allows_never_owner() { run_volt(mk([], [out(hold(Script(nev)), vv(5,5,5))], assets.zero, [], [], [])) }

// ---------- a neighbour is inserted: volt's node is spent, only `next` moves
fn t_neighbour(n: RegistryNode) {
  let nk = builtin.blake2b_224(builtin.append_bytearray(#"03", builtin.append_bytearray(pre, builtin.append_bytearray(evil, post))))
  trace @"neighbour key": nk
  let ins = RegistryNode { ..x_node(), key: nk, next: sentinel_next_key }
  Transaction { ..mk([inp(0, node_out(low())), fuel(1, ada(9000000))],
    [node_out(ins), node_out(RegistryNode { ..n, next: nk }), out(vk(alice), ada(5800000))], assets.zero |> assets.add(reg, nk, 1), [wd(evil, Void)],
    [Pair(Mint(reg), d(RegistryInsert { key: nk, minting_logic_script: Script(evil) }))], [alice]),
    reference_inputs: [inp(103, Output { address: address.from_script(evil), value: ada(2000000) |> assets.add(cbr, "IssuanceCborHex", 1), datum: InlineDatum(IssuanceCborHex(pre, post)), reference_script: None })] } }
fn low() { volt_node(sentinel_next_key) }
test neighbour_insert_ok() { accepts(t_neighbour(low()), []) }
test neighbour_insert_cannot_edit() { !accepts(t_neighbour(RegistryNode { ..low(), third_party_logic_script: Script(evil) }), []) }

// ---------- certificates
test cert_only_register() { let p = volt.volt.publish(reg, Script(plb), Script(nev), nm, night, "", Void, _, transaction.placeholder)
  let c = Script(vlt)
  and { p(RegisterCredential { credential: c, deposit: Never }), !p(UnregisterCredential { credential: c, refund: Never }),
    !p(DelegateCredential { credential: c, delegate: DelegateBlockProduction { stake_pool: alice } }),
    !p(RegisterAndDelegateCredential { credential: c, delegate: DelegateBlockProduction { stake_pool: alice }, deposit: 2 }) } }
