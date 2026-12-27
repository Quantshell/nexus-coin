// Does NIGHT inside a tNEXUS coin make DUST for the coin's holder? Preview only.
//
//   node dust.mjs register "Agent 1"        links the holder's staking key to a DUST key
//   node dust.mjs refresh "Agent 1"         sends the holder's coins to the holder again
//   node dust.mjs status                    what Midnight itself reports for each holder
//
// Midnight counts a coin only if it was made after its holder registered. That is
// why `refresh` exists: coins that are older than the registration earn nothing.
import { Address, Assets, Bytes, Data, InlineDatum, KeyHash } from "@evolution-sdk/evolution";
import { buildEvoScript, computeScriptHash, mintAssetsFromMap, outputAssets, rewardAddressFromKeyHash, scriptAddress, stakingCredentialHash, voidData } from "@easy1staking/cip113-sdk-ts";
import { DustSecretKey } from "@midnight-ntwrk/ledger-v8";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { connect, HOME } from "./net.mjs";
import { Volt, qty } from "./ops.mjs";

const mapping = JSON.parse(readFileSync(new URL("vendor/midnight-dust-preview.json", import.meta.url), "utf8"));
if (computeScriptHash(mapping.compiledCode) !== mapping.hash) throw new Error("Midnight's registration script does not match its record.");
const INDEXER = "https://indexer.preview.midnight.network/api/v4/graphql";

/** A test DUST key for each holder, kept with the other test keys. */
function dustKey(name) {
  const f = HOME + "/preview-dust.json";
  const all = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
  if (!all[name]) {
    all[name] = randomBytes(32).toString("hex");
    writeFileSync(f, JSON.stringify(all), { mode: 0o600 });
  }
  return DustSecretKey.fromSeed(Buffer.from(all[name], "hex")).publicKey;
}

/** SCALE compact form of a large number: a length byte, then the bytes, lowest first. */
export function compact(n) {
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const le = Buffer.from(hex, "hex").reverse();
  if (le.length < 4 || le.length > 32) throw new Error("Not a DUST public key.");
  return Buffer.concat([Buffer.from([((le.length - 4) << 2) | 3]), le]).toString("hex");
}

export async function register(volt, name) {
  const w = volt.who(name), key = stakingCredentialHash(w.address);
  const at = scriptAddress(0, mapping.hash);
  const taken = (await volt.net.read.getUtxosWithUnit(Address.fromBech32(at), mapping.hash)).some((u) => u.datumOption && JSON.stringify(Data.toCBORHex(u.datumOption.data)).includes(key));
  // Two registrations for one staking key cancel each other on Midnight.
  if (taken) throw new Error(`${name} is already registered.`);
  const datum = Data.constr(0n, [Data.constr(0n, [Data.bytearray(key)]), Data.bytearray(compact(dustKey(name)))]);
  const token = new Map([[mapping.hash, 1n]]);
  return w.client.newTx()
    .mintAssets({ assets: mintAssetsFromMap(token), redeemer: voidData() })
    .attachScript({ script: buildEvoScript(mapping.compiledCode) })
    .payToAddress({ address: Address.fromBech32(at), assets: outputAssets(2_000_000n, token), datum: new InlineDatum.InlineDatum({ data: datum }) })
    .addSigner({ keyHash: KeyHash.fromHex(key) })
    .build({ changeAddress: Address.fromBech32(w.address), availableUtxos: await volt.purse(w) });
}

export async function refresh(volt, name) {
  const all = (await volt.coins(volt.holding(name))).reduce((s, u) => s + qty(u, volt.unit), 0n);
  return volt.transfer(name, name, all);
}

export async function status(volt, names = ["Agent 1", "Agent 2", "Agent 3"]) {
  const of = Object.fromEntries(names.map((n) => [rewardAddressOf(volt.who(n).address), n]));
  // Not dustGenerationStatus: it shows only the holder's newest NIGHT output, not the total.
  const query = `query($a:[CardanoRewardAddress!]!){ block{height timestamp} dustGenerations(cardanoRewardAddresses:$a){cardanoRewardAddress registrations{valid nightBalance generationRate maxCapacity currentCapacity}} }`;
  const r = await (await fetch(INDEXER, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query, variables: { a: Object.keys(of) } }) })).json();
  if (r.errors) throw new Error(JSON.stringify(r.errors));
  return { midnight_block: r.data.block, holders: r.data.dustGenerations.map((g) => ({ holder: of[g.cardanoRewardAddress], registrations: g.registrations })) };
}

function rewardAddressOf(address) {
  return rewardAddressFromKeyHash(0, stakingCredentialHash(address));
}

if (process.argv[1]?.endsWith("dust.mjs")) {
  const [, , what, name] = process.argv;
  const volt = new Volt(await connect("preview"));
  if (what === "register") console.log(name, "registered", await volt.send(await register(volt, name)));
  else if (what === "refresh") console.log(name, "refreshed", await volt.send(await refresh(volt, name)));
  else if (what === "status") console.log(JSON.stringify(await status(volt), null, 2));
  else throw new Error("Use: register NAME, refresh NAME or status.");
}
