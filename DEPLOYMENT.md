# What is on Preview, and how to build it again

Test network only. Written 27 December 2026.

## Our scripts

| Script | Source | Hash on Preview |
|---|---|---|
| Coin rule (minting logic and transfer logic) | `contracts/validators/volt.ak`, `volt`, with the parameters below | `335cbe00f405406967674ac4836acf6a2627087386eac68cd97269f4` |
| `never` (third-party logic) | `contracts/validators/volt.ak`, `never`, no parameters | `22c9a103ed3f2fa97c982d76d6e2af50c5d54ac306983b196c8fcdab` |
| Policy of tNEXUS | CIP-113 `issuance_mint`, with the coin rule's hash and the protocol parameters policy | `ef52c4c03219aa794ea465aff9a37a736f046b64ecd83570afa751a1` |

Before parameters, `volt` has the hash `ceac4cc799747e40f308398a17095d71a772f01165308014d50281cd`.

Parameters of `volt`, in order:

1. registry policy: `e5b339ef5b16d6c460759aca1d60e5e045a6f01da4a11b4ee0fec09a`
2. custody credential, a script: `35622813d81ba2d6e068c7d52f6fdad5aa2a5d84b212ec3e28716c16`
3. never credential, a script: `22c9a103ed3f2fa97c982d76d6e2af50c5d54ac306983b196c8fcdab`
4. coin name: `744e45585553` ("tNEXUS")
5. NIGHT policy: `d2dbff622e509dda256fedbd31ef6e9fd98ed49ad91d5c0e07f68af1` (Midnight's test NIGHT)
6. NIGHT name: empty

Parameters of `issuance_mint`: the coin rule's hash, and the protocol parameters policy `1d2026310c70f07ac25e39d591055723f5f8a84ac0de229eb0525720`.

## The shared CIP-113 contracts

Cardano Foundation, `cip113-programmable-tokens`, tag v0.0.1, commit `6b75ba3286b4692ca23059ff51285db357fb09c6`, Aiken v1.1.23. We did not deploy them. The full record of the Preview instance is `app/vendor/cip113-preview.json`.

## Build and check

    cd contracts && rm plutus.json && aiken build && aiken check      # Aiken v1.1.23
    cd ../app && npm ci                                               # Node 22
    node policy.mjs preview       # the three hashes, compared with Preview: no key, no network
    node check.mjs preview        # compares the shared contracts with the chain

A build from a clean copy gave the same code and the same three hashes on 26 December 2026.
`check.mjs` makes a test key in `~/.nexus-currency` if there is none.

## Transactions

| Step | Transaction |
|---|---|
| Our scripts published | [`75d66bbde7a4…`](https://preview.cexplorer.io/tx/75d66bbde7a45955c80bd65630a067377e93755d2a3528b8a0fc7b56fbf1e43b) |
| Coin rule switched on | [`85081b9c1c06…`](https://preview.cexplorer.io/tx/85081b9c1c06c1106bcafd126663f5be361d670dfd1e062ce25ab622cd7f3905) |
| Registry entry | [`6a55ce22a70d…`](https://preview.cexplorer.io/tx/6a55ce22a70d116db443182c99444662a2b46f51cf748ce4d83d80d4c12fb63e) |
| 100 made | [`8f4ea7258fcc…`](https://preview.cexplorer.io/tx/8f4ea7258fcc6b06cff23df773b56c417ece69603e6868a6231284d2db847f07) |
| 40 sent | [`e0a65e72c8ee…`](https://preview.cexplorer.io/tx/e0a65e72c8ee0a2cf643468662dbc1ba401d503d3e0f59bacfb547a903f7f78f) |
| 12.5 sent | [`5aa9ec45b2dd…`](https://preview.cexplorer.io/tx/5aa9ec45b2ddb94bcfd0ce204e18d56bbba10f28d2d6c7118bde0c97badecd93) |
| 7.5 redeemed | [`0f31640dd59d…`](https://preview.cexplorer.io/tx/0f31640dd59d0d00fae09f68f830e566300000037cf02adf132a4dc7764ec8cb) |
| Our test DRep registered | [`f24ad1255d6b…`](https://preview.cexplorer.io/tx/f24ad1255d6bc8bcccb1dd1f4af47e605cb77aa60bfc01e11ba31ec415c695c1) |
| Agent 1: stake to a pool, vote to our DRep | [`6cca3d3de9a8…`](https://preview.cexplorer.io/tx/6cca3d3de9a899011144f83aa3ea94b066d9578541413990517f897181717029) |
| Agent 2: the same | [`153bcfe60391…`](https://preview.cexplorer.io/tx/153bcfe60391329f625fded9b38237d360dda1e665906703b1ddeafc435ef616) |
| Agent 3: the same | [`bc0a15eac443…`](https://preview.cexplorer.io/tx/bc0a15eac4431d9fb19ae8b49e03275f365c8c09b57c3c13eb600ab5075ac087) |

`node delegate.mjs read` shows what the public record says about the last four.

The tests of 27 December, with every transaction: [results/public-tests.json](results/public-tests.json) and [results/fee-tests.json](results/fee-tests.json).
