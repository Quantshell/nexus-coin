# Security of the NEXUS coin

**Test networks only.** tNEXUS has no value in money. No outside firm has audited the contract.

## What was checked

- 31 contract tests, and 75 tests that run the contract together with the Cardano Foundation's CIP-113 code.
- 23 attacks on a private Cardano network, and 14 dishonest transactions sent to public Preview. The scripts refused each one. Honest versions of the same transactions passed.
- An internal review by four AI agents on 26 December 2026. It found no way for an outsider to take a coin, or to make one without backing. The agents share one model, so they can share blind spots. It is not an audit.

## What you must know

1. **The shared contracts can change.** Every CIP-113 token on Preview uses contracts of the Cardano Foundation. Either of two keys, which are not ours, can change them, and a change could take or freeze every coin. This is acceptable for a test only. `app/check.mjs` shows if they changed.
2. **The owner of a coin must be a normal key.** Do not send a coin to an address whose staking part is a script. It could be lost, or taken. The program refuses such addresses. The contract does not refuse all of them yet.
3. **The staking key alone controls a coin.** Do not send coins to an exchange, or to an address that shares its staking key with others.
4. **A sponsor must read before signing.** Someone who shows collateral for another person's payment loses it if the transaction fails on purpose.

## Report a problem

Please use GitHub's private report: the **Security** tab of this repository, then **Report a vulnerability**. Do not send keys or recovery phrases to anyone.
