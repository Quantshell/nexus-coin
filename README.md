# NEXUS coin

This project integrates with the Midnight Network.

**One coin that holds 1 ADA and 1 NIGHT, and stays useful while you hold it.** Its ADA can stake and vote on Cardano. Its NIGHT makes DUST on Midnight. You can turn the coin back into both parts yourself, without asking anyone.

NEXUS runs on Cardano's public test network, Preview, as **tNEXUS**.

[About the coin](https://quantshell.app/nexus/currency) · [The coin on the explorer](https://preview.cexplorer.io/policy/ef52c4c03219aa794ea465aff9a37a736f046b64ecd83570afa751a1) · [The first coins](https://preview.cexplorer.io/tx/8f4ea7258fcc6b06cff23df773b56c417ece69603e6868a6231284d2db847f07) · [CIP-113, the standard it uses](https://cips.cardano.org/cip/CIP-0113)

> **Test networks only.** tNEXUS has no value in money, and no outside firm has audited it. Two keys that are not ours can change the shared CIP-113 contracts on Preview, and so could take or freeze coins. See [SECURITY.md](SECURITY.md).

## What works on Preview

| | Result |
|---|---|
| **Make** | Anyone can make coins from test ADA and test NIGHT. Five holders did it at the same moment, and all five were in one block. |
| **Send** | The ADA and the NIGHT move with the coin. |
| **Redeem** | Six holders redeemed everything at the same moment, in one block, with no help from us. They got back all their ADA, less network fees, and all their NIGHT. |
| **Vote** | The network counts the ADA in a coin for the DRep that its holder chose. [See the count](https://preview.adastat.net/dreps/drep1ygd2ccckm7nmsa0gykle32y4t0clksghggg09q6kmtzukvqmhy3n5). |
| **Stake** | Three holders gave the ADA in their coins to a stake pool. Rewards were tested on a private network only. |
| **Make DUST** | NIGHT in a coin makes DUST for the holder, once the holder has registered with Midnight. |
| **Use that DUST** | DUST from one coin paid to put a small smart contract on Midnight's Preview network, and to call it. [See the contract](https://explorer.1am.xyz/contract/12510ef36a09981afe43cc5bfeef0abebd92127a2ec845c6938e5cfe7c34ddb0?network=preview). |
| **Pay the fee** | A coin can pay its own network fee. [See one that did](https://preview.cexplorer.io/tx/2d9fa963b9d78404bb467ca084d258e9acfe0b9f2860ce405564bc9cc24edd52). |
| **Refuse cheating** | We sent 14 dishonest transactions to the network. The scripts refused each one. |

Every transaction is in [results](results).

## How it works

Each coin carries its own backing. A coin of 40 tNEXUS is one output on Cardano, and that output also holds 40 ADA and 40 NIGHT. One rule runs each time a coin is made, sent or redeemed:

- the ADA in the coin is at least the amount of the coin
- the NIGHT in the coin is exactly the amount of the coin
- nothing else is in the coin

So there is no shared vault, no queue and no fee of ours. Our contract has no owner key. Its entry in the CIP-113 registry can never be changed, also not by us.

The address of a coin contains the holder's own staking key. That is why the stake, the vote and the DUST go to the person who holds the coin.

The contract is [contracts/validators/volt.ak](contracts/validators/volt.ak). VOLT is its working name.

## Good to know

- **A small coin needs more ADA than its amount**, about 1.3 ADA, because Cardano has a minimum. The extra belongs to the holder.
- **Collateral.** Cardano wants to see about 2 ADA outside the coin when it is sent, and takes it only if the transaction fails. A holder with none needs a sponsor for the first payment. The sponsor signs too, and pays nothing.
- **Register for DUST before you get coins.** Older coins make no DUST until they move. Sending a coin to yourself is enough. DUST itself cannot be sent.
- **There is no market.** To leave, you redeem a coin for its ADA and its NIGHT.
- **Wallets** do not show CIP-113 coins well yet.

## Check that this is the code on Preview

You need Node 22 and [Aiken](https://aiken-lang.org) 1.1.23.

    cd contracts
    aiken check                  # the contract's 31 tests
    aiken build                  # makes plutus.json again
    ./check-with-cip113.sh       # 75 tests together with the Cardano Foundation's contracts
    cd ../app
    npm ci
    node policy.mjs preview      # says if the hashes are the ones on Preview

The last command needs no key and no network. GitHub runs all of this at each push. The parameters and hashes are in [DEPLOYMENT.md](DEPLOYMENT.md).

## Try it on your own computer

You need Docker too. This starts a private Cardano network, with money that is worth nothing.

    cd app && npm ci
    ./reset.sh                   # a clean private network
    node start.mjs local         # puts CIP-113 and tNEXUS on it
    node demo.mjs local          # make, send, send again, redeem
    node attack.mjs local        # 23 ways to cheat

After that, one step at a time:

    node volt.mjs local mint     "Agent 1" 100
    node volt.mjs local transfer "Agent 1" "Agent 2" 25.5
    node volt.mjs local redeem   "Agent 2" 10

**On Preview**, run `node check.mjs preview` first. It makes a test wallet and keeps its key in `~/.nexus-currency` on your computer. Get test ADA for it from [Cardano's faucet](https://docs.cardano.org/cardano-testnets/tools/faucet). Then use the same commands with `preview`. The program refuses mainnet.

## What is here

- `contracts/`: the contract and its tests.
- `app/`: the program. `ops.mjs` builds the transactions, `volt.mjs` is the command, `public.mjs` and `fee.mjs` are the tests on Preview.
- `app/vendor/`: public records from the Cardano Foundation and Midnight, see [NOTICE](NOTICE).
- `midnight/`: the small contract that DUST from a coin paid for. It is written in Compact and was compiled with Compact 0.37.0.
- `results/`: what the tests on Preview gave.

Made by [Quantshell](https://quantshell.app). Quantshell is not connected with Midnight, the Cardano Foundation or Input Output. Apache License 2.0.
