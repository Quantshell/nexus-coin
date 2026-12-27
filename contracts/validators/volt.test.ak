//// Unit tests: what the rule accepts, and every way we could think of to cheat it.
//// The same attacks run against a real node in ../app/attack.mjs.

use aiken/fuzz
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use cardano/assets.{Value}
use cardano/certificate.{
  AlwaysAbstain, DelegateCredential, DelegateVote, RegisterCredential,
  RegisterDelegateRepresentative, UnregisterCredential,
}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use volt.{RegistryNode, forbidden}

const registry = #"aa000000000000000000000000000000000000000000000000000001"

const plb = Script(#"bb000000000000000000000000000000000000000000000000000002")

const never_c =
  Script(#"cc000000000000000000000000000000000000000000000000000003")

const me = Script(#"dd000000000000000000000000000000000000000000000000000004")

const stranger =
  Script(#"dd0000000000000000000000000000000000000000000000000000ff")

const volt_p = #"ee000000000000000000000000000000000000000000000000000005"

const night_p = #"d2dbff622e509dda256fedbd31ef6e9fd98ed49ad91d5c0e07f68af1"

const junk_p = #"ff000000000000000000000000000000000000000000000000000006"

const name = "tNEXUS"

const alice =
  VerificationKey(#"01000000000000000000000000000000000000000000000000000001")

fn run(tx: Transaction) -> Bool {
  volt.volt.withdraw(registry, plb, never_c, name, night_p, "", Void, me, tx)
}

fn node() -> RegistryNode {
  RegistryNode {
    key: volt_p,
    next: #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    minting_logic_script: me,
    transfer_logic_script: me,
    third_party_logic_script: never_c,
    unfracking_logic_script: forbidden,
    global_state_cs: #"",
  }
}

fn node_output(n: RegistryNode) -> Output {
  Output {
    address: address.from_script(registry),
    value: assets.from_lovelace(3_000_000) |> assets.add(registry, n.key, 1),
    datum: InlineDatum(n),
    reference_script: None,
  }
}

fn input(o: Output) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
      output_index: 0,
    },
    output: o,
  }
}

fn held_by(custody: Credential, value: Value) -> Output {
  Output {
    address: Address {
      payment_credential: custody,
      stake_credential: Some(Inline(alice)),
    },
    value,
    datum: NoDatum,
    reference_script: None,
  }
}

fn coin(ada: Int, night: Int, volt: Int) -> Value {
  assets.from_lovelace(ada)
    |> assets.add(night_p, "", night)
    |> assets.add(volt_p, name, volt)
}

fn tx(outputs: List<Output>) -> Transaction {
  Transaction {
    ..placeholder,
    reference_inputs: [input(node_output(node()))],
    outputs,
  }
}

// --- What must work

test ok_exact_backing() {
  run(tx([held_by(plb, coin(5_000_000, 5_000_000, 5_000_000))]))
}

test ok_more_ada_than_volt() {
  run(tx([held_by(plb, coin(1_500_000, 7, 7))]))
}

test ok_everything_burned() {
  run(tx([held_by(alice, assets.from_lovelace(9_000_000))]))
}

test ok_registration() {
  run(Transaction { ..placeholder, outputs: [node_output(node())] })
}

test ok_ten_holders() {
  let o = held_by(plb, coin(5_000_000, 5_000_000, 5_000_000))
  run(tx([o, o, o, o, o, o, o, o, o, o]))
}

// Any split of any backed amount is accepted.
test prop_any_backed_amount(
  p via fuzz.both(
    fuzz.int_between(1, 24_000_000_000_000_000),
    fuzz.int_between(0, 9_000_000),
  ),
) {
  let (n, spare) = p
  run(tx([held_by(plb, coin(n + spare, n, n))]))
}

// --- Cheating on the backing

test bad_ada_one_short() fail {
  expect run(tx([held_by(plb, coin(4_999_999, 5_000_000, 5_000_000))]))
}

test bad_night_one_short() fail {
  expect run(tx([held_by(plb, coin(5_000_000, 4_999_999, 5_000_000))]))
}

test bad_no_night() fail {
  expect
    run(
      tx(
        [
          held_by(
            plb,
            assets.from_lovelace(5_000_000)
              |> assets.add(volt_p, name, 5_000_000),
          ),
        ],
      ),
    )
}

test bad_more_night_than_volt() fail {
  expect run(tx([held_by(plb, coin(5_000_000, 5_000_001, 5_000_000))]))
}

test bad_fake_night_same_name() fail {
  let v = assets.from_lovelace(5_000_000)
    |> assets.add(junk_p, "", 5_000_000)
    |> assets.add(volt_p, name, 5_000_000)
  expect run(tx([held_by(plb, v)]))
}

test bad_real_night_policy_wrong_name() fail {
  let v = assets.from_lovelace(5_000_000)
    |> assets.add(night_p, "NIGHT", 5_000_000)
    |> assets.add(volt_p, name, 5_000_000)
  expect run(tx([held_by(plb, v)]))
}

// One honest output must not cover for a second, short one.
test bad_second_output_short() fail {
  expect
    run(
      tx(
        [
          held_by(plb, coin(9_000_000, 5_000_000, 5_000_000)),
          held_by(plb, coin(2_000_000, 5_000_000, 5_000_000)),
        ],
      ),
    )
}

// One unit short is refused, whatever the amount and whichever side.
test prop_any_shortfall(
  p via fuzz.both(fuzz.int_between(2, 24_000_000_000_000_000), fuzz.bool()),
) {
  let (n, short_ada) = p
  let v = if short_ada {
    coin(n - 1, n, n)
  } else {
    coin(n, n - 1, n)
  }
  !run(tx([held_by(plb, v)]))
}

// --- Cheating on the token

test bad_other_token_name() fail {
  let v = assets.from_lovelace(5_000_000)
    |> assets.add(night_p, "", 5_000_000)
    |> assets.add(volt_p, "tNEXUS2", 5_000_000)
  expect run(tx([held_by(plb, v)]))
}

test bad_two_names_of_our_policy() fail {
  let v = coin(5_000_000, 5_000_000, 5_000_000) |> assets.add(volt_p, "x", 1)
  expect run(tx([held_by(plb, v)]))
}

test bad_third_token_beside_volt() fail {
  let v = coin(5_000_000, 5_000_000, 5_000_000) |> assets.add(junk_p, "J", 1)
  expect run(tx([held_by(plb, v)]))
}

test bad_volt_leaves_custody() fail {
  expect run(tx([held_by(alice, coin(5_000_000, 5_000_000, 5_000_000))]))
}

test bad_no_owner() fail {
  let o = held_by(plb, coin(5_000_000, 5_000_000, 5_000_000))
  expect
    run(
      tx(
        [
          Output {
            ..o,
            address: Address { payment_credential: plb, stake_credential: None },
          },
        ],
      ),
    )
}

// --- Cheating on the registry entry

fn register(n: RegistryNode) -> Bool {
  run(Transaction { ..placeholder, outputs: [node_output(n)] })
}

test bad_register_with_seizure() fail {
  expect register(RegistryNode { ..node(), third_party_logic_script: me })
}

test bad_register_with_seizure_by_key() fail {
  expect register(RegistryNode { ..node(), third_party_logic_script: alice })
}

test bad_register_with_other_transfer_rule() fail {
  expect register(RegistryNode { ..node(), transfer_logic_script: stranger })
}

test bad_register_with_unfracking() fail {
  expect register(RegistryNode { ..node(), unfracking_logic_script: alice })
}

test bad_register_with_global_state() fail {
  expect register(RegistryNode { ..node(), global_state_cs: junk_p })
}

// Even a change that changes nothing is refused.
test bad_update_registry_entry() fail {
  expect
    run(
      Transaction {
        ..placeholder,
        inputs: [input(node_output(node()))],
        outputs: [node_output(node())],
      },
    )
}

test bad_no_registry_entry() fail {
  expect
    run(
      Transaction {
        ..placeholder,
        outputs: [held_by(plb, coin(5_000_000, 5_000_000, 5_000_000))],
      },
    )
}

// A copied entry without the registry's marker token is not an entry.
test bad_forged_registry_entry() fail {
  let forged = Output {
    ..node_output(node()),
    value: assets.from_lovelace(3_000_000),
  }
  expect
    run(
      Transaction {
        ..placeholder,
        reference_inputs: [input(forged)],
        outputs: [held_by(plb, coin(5_000_000, 5_000_000, 5_000_000))],
      },
    )
}

test bad_someone_elses_registry_entry() fail {
  let other = RegistryNode {
    ..node(),
    key: junk_p,
    minting_logic_script: stranger,
  }
  expect
    run(
      Transaction {
        ..placeholder,
        reference_inputs: [input(node_output(other))],
        outputs: [held_by(plb, coin(5_000_000, 5_000_000, 5_000_000))],
      },
    )
}

// --- Switching the script off would freeze every coin

fn publish(c) -> Bool {
  volt.volt.publish(
    registry,
    plb,
    never_c,
    name,
    night_p,
    "",
    Void,
    c,
    placeholder,
  )
}

test ok_switch_on() {
  publish(RegisterCredential { credential: me, deposit: Never })
}

test bad_switch_off() {
  !publish(UnregisterCredential { credential: me, refund: Never })
}

test bad_delegate_script() {
  and {
    !publish(
      DelegateCredential {
        credential: me,
        delegate: DelegateVote { delegate_representative: AlwaysAbstain },
      },
    ),
    !publish(
      RegisterDelegateRepresentative {
        delegate_representative: me,
        deposit: 500_000_000,
      },
    ),
  }
}
