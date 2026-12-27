//// tNEXUS, a CIP-113 token. 1 VOLT = 1 ADA + 1 NIGHT. TEST NETWORKS ONLY. NOT AUDITED.
////
//// The rule: an output that holds VOLT also holds the ADA and the NIGHT that
//// back it. There is no shared vault, and this contract has no owner key and no
//// operator. The shared CIP-113 contracts under it do have keys: see README.md.
////
////   lovelace >= VOLT      (the holder may keep more, for the minimum deposit)
////   NIGHT    == VOLT
////   nothing else is in the output
////
//// This one script is the token's minting logic and its transfer logic. CIP-113
//// runs it on every mint, burn and transfer. The ledger does the rest: value
//// cannot appear from nowhere, so new VOLT needs new ADA and NIGHT, and a burn
//// sets exactly that ADA and NIGHT free for the holder who signed.
////
//// "Nothing else" is a safety rule. CIP-113 lets the issuer of a token act on
//// an output that holds that token, and lets a holder split outputs with no
//// limit on ADA. A second token beside VOLT would open both paths.

use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{InlineDatum, Input, Output, Transaction}

/// The CIP-113 registry entry. The order of the fields is the standard's.
pub type RegistryNode {
  key: ByteArray,
  next: ByteArray,
  minting_logic_script: Credential,
  transfer_logic_script: Credential,
  third_party_logic_script: Credential,
  unfracking_logic_script: Credential,
  global_state_cs: ByteArray,
}

/// The CIP-113 value for "this action is forbidden".
pub const forbidden = VerificationKey(#"")

validator volt(
  /// Policy of the CIP-113 registry's entries.
  registry_policy: PolicyId,
  /// The CIP-113 address part that holds every programmable token.
  custody: Credential,
  /// The `never` script below. It fills the third-party field, so nobody can seize.
  never_cred: Credential,
  /// The only name this token may have.
  volt_name: AssetName,
  night_policy: PolicyId,
  night_name: AssetName,
) {
  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    // The registry entry can never be changed or replaced once it is made.
    expect
      !list.any(
        self.inputs,
        fn(i) {
          when own_node(i.output, registry_policy, account) is {
            Some(_) -> True
            None -> False
          }
        },
      )

    expect Some(node) = find_node(
      self.reference_inputs,
      self.outputs,
      registry_policy,
      account,
    )

    // The entry must have the only settings we accept, from its first second.
    expect node.transfer_logic_script == account
    expect node.third_party_logic_script == never_cred
    expect node.unfracking_logic_script == forbidden
    expect node.global_state_cs == #""

    list.all(
      self.outputs,
      fn(o) {
        is_backed(o, node.key, custody, volt_name, night_policy, night_name)
      },
    )
  }

  // Anyone may switch the script on. Nobody may switch it off: that would freeze
  // every coin.
  publish(_redeemer: Data, certificate: Certificate, _self: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

/// Never agrees to anything. The registry wants a third-party script, so it gets this.
validator never {
  else(_) {
    fail
  }
}

pub fn is_backed(
  output: Output,
  volt_policy: PolicyId,
  custody: Credential,
  volt_name: AssetName,
  night_policy: PolicyId,
  night_name: AssetName,
) -> Bool {
  when dict.to_pairs(assets.tokens(output.value, volt_policy)) is {
    [] -> True
    [Pair(name, amount)] -> {
      let Address { payment_credential, stake_credential } = output.address
      and {
        name == volt_name,
        payment_credential == custody,
        when stake_credential is {
          Some(Inline(_)) -> True
          _ -> False
        },
        assets.lovelace_of(output.value) >= amount,
        dict.to_pairs(assets.tokens(output.value, night_policy)) == [
          Pair(night_name, amount),
        ],
        // ADA, NIGHT and VOLT, and no fourth thing.
        list.length(assets.policies(output.value)) == 3,
      }
    }
    _ -> False
  }
}

/// The registry entry in this output, if it is this token's entry.
/// The entry's own marker token proves it is real; a copied datum proves nothing.
fn own_node(
  output: Output,
  registry_policy: PolicyId,
  account: Credential,
) -> Option<RegistryNode> {
  when dict.to_pairs(assets.tokens(output.value, registry_policy)) is {
    [] -> None
    _ -> {
      expect InlineDatum(data) = output.datum
      expect node: RegistryNode = data
      if node.minting_logic_script == account {
        Some(node)
      } else {
        None
      }
    }
  }
}

fn find_node(
  reference_inputs: List<Input>,
  outputs: List<Output>,
  registry_policy: PolicyId,
  account: Credential,
) -> Option<RegistryNode> {
  let found = list.find_map(
    reference_inputs,
    fn(i) { own_node(i.output, registry_policy, account) },
  )
  when found is {
    Some(_) -> found
    None ->
      list.find_map(outputs, fn(o) { own_node(o, registry_policy, account) })
  }
}
