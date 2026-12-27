// Networks, wallets and the CIP-113 instance. Test networks only: there is no
// mainnet entry here, and `connect` refuses any chain that is not a test network.
import { Address, Assets, Bytes, Client, Credential, Data, preview, PrivateKey, TransactionHash, TransactionInput } from "@evolution-sdk/evolution";
import { createStandardScripts, parameterizeScript, computeScriptHash, scriptCredential, stringToHex } from "@easy1staking/cip113-sdk-ts";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const here = (p) => new URL(p, import.meta.url);
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
export const standard = json(createRequire(import.meta.url).resolve("@easy1staking/cip113-sdk-ts").replace(/dist\/index\.js$/, "blueprints/standard/v0.0.1/plutus.json"));
const ours = json(here("../contracts/plutus.json"));

// Midnight's own test NIGHT on Cardano's Preview and Preprod. Its policy lets
// anyone mint. The local network uses the same script, so it has the same id.
export const NIGHT_SCRIPT = "585501010029800aba2aba1aab9eab9cab9a4888896600330013371e6e50dd99802180298019baa006488100a50a514005149a2a660049211856616c696461746f722072657475726e65642066616c7365001365640041";
export const NIGHT = { policy: "d2dbff622e509dda256fedbd31ef6e9fd98ed49ad91d5c0e07f68af1", name: "" };
export const COIN_NAME = stringToHex("tNEXUS");

export const HOME = homedir() + "/.nexus-currency";
// The testers and payers are for public.mjs and fee.mjs, so that its tests leave the agents' coins and delegations alone.
const names = ["Operator", "Agent 1", "Agent 2", "Agent 3", "Mallory", "Tester 1", "Tester 2", "Tester 3", "Tester 4", "Tester 5", "Payer 1", "Payer 2"];

function chainOf(network) {
  if (network === "preview") return preview;
  if (network !== "local") throw new Error(`"${network}" is refused: only "local" and "preview" are allowed.`);
  return null;
}

export async function connect(network) {
  let chain = chainOf(network), attach, mnemonic, deployment;
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  if (network === "local") {
    const d = await (await fetch("http://localhost:10000/local-cluster/api/admin/devnet")).json();
    chain = { id: 0, name: "Local", networkMagic: d.protocolMagic, epochLength: d.epochLength,
      slotConfig: { zeroTime: BigInt(d.startTime) * 1000n, zeroSlot: 0n, slotLength: d.slotLength * 1000 } };
    renameNewField();
    attach = (c) => c.withKupmios({ kupoUrl: "http://localhost:1442", ogmiosUrl: "http://localhost:1337" });
    // Yaci DevKit's published wallet. Everybody knows it, so it is worth nothing.
    mnemonic = "test ".repeat(23) + "sauce";
    const f = HOME + `/local-${d.startTime}.json`;
    deployment = existsSync(f) ? json(f) : undefined;
    var deploymentFile = f;
  } else {
    attach = (c) => c.withKoios({ baseUrl: "https://preview.koios.rest/api/v1" });
    const f = HOME + "/preview.json";
    if (!existsSync(f)) writeFileSync(f, JSON.stringify({ network, operator: PrivateKey.generateMnemonic(256) }), { mode: 0o600, flag: "wx" });
    mnemonic = json(f).operator;
    deployment = json(here("vendor/cip113-preview.json"))[0];
  }
  if (chain.id !== 0) throw new Error("Refused: not a test network.");
  const wallets = {};
  for (const [i, name] of names.entries()) {
    const client = attach(Client.make(chain).withSeed({ mnemonic, accountIndex: i }));
    wallets[name] = { name, client, address: Address.toBech32(await client.address()) };
  }
  return { network, chain, wallets, read: attach(Client.make(chain)), deployment, deploymentFile, mnemonic: network === "local" ? mnemonic : undefined };
}

const KOIOS = "https://preview.koios.rest/api/v1";

/**
 * Every output at an address, or under a script hash, that holds a token of `policy`.
 * Anyone can send anything to a public address. So other outputs are left out before
 * they are decoded, and all pages are read: the index gives at most 1,000 rows a page.
 */
export async function utxosWith(net, { address, script }, policy) {
  const holds = (u) => Assets.getUnits(u.assets).some((x) => x.startsWith(policy));
  if (net.network === "local")
    return (await net.read.getUtxos(address ? Address.fromBech32(address) : Credential.makeScriptHash(Bytes.fromHex(script)))).filter(holds);
  const [path, body] = address ? ["address_utxos", { _addresses: [address] }] : ["credential_utxos", { _payment_credentials: [script] }];
  const refs = [], size = 1000;
  for (let offset = 0; ; offset += size) {
    const r = await fetch(`${KOIOS}/${path}?order=block_height.asc,tx_hash.asc,tx_index.asc&limit=${size}&offset=${offset}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, _extended: true }) });
    if (!r.ok) throw new Error(`The public index did not answer (${r.status}).`);
    const rows = await r.json();
    for (const u of rows) if (u.asset_list?.some((a) => a.policy_id === policy)) refs.push(u);
    if (rows.length < size) break;
  }
  const out = [];
  for (let i = 0; i < refs.length; i += 50)
    out.push(...(await net.read.getUtxosByOutRef(refs.slice(i, i + 50).map((u) => new TransactionInput.TransactionInput({ transactionId: TransactionHash.fromHex(u.tx_hash), index: BigInt(u.tx_index) })))));
  if (out.length !== refs.length) throw new Error("The public index changed while it was read. Try again.");
  return out.filter(holds);
}

/** One question to the local node. */
export const askNode = (query) => JSON.parse(execFileSync("docker", ["exec", "-e", "CARDANO_NODE_SOCKET_PATH=/clusters/nodes/default/node/node.sock", "nexus-devnet", "sh", "-c",
  `$(find /app/cardano-bin -name cardano-cli | head -1) conway query ${query} --testnet-magic 42`], { maxBuffer: 1 << 28 }).toString());

/**
 * The balance of a reward account. The SDK's own reader is not used: on the local
 * network it gives 0 when it knows nothing. Here no answer is an error, not a zero.
 */
export async function rewardBalance(net, account) {
  if (net.network === "local") {
    const [row] = askNode(`stake-address-info --address ${account}`);
    if (row?.rewardAccountBalance === undefined) throw new Error(`The node does not know the account ${account}.`);
    return BigInt(row.rewardAccountBalance);
  }
  const r = await fetch(`${KOIOS}/account_info`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ _stake_addresses: [account] }) });
  const [row] = r.ok ? await r.json() : [];
  if (row?.status !== "registered") throw new Error(`The public index does not know the account ${account}.`);
  return BigInt(row.rewards_available);
}

/** Our scripts for one CIP-113 instance. */
export function voltScripts(dep, name = COIN_NAME) {
  const code = (t) => ours.validators.find((v) => v.title === t).compiledCode;
  const never = { hash: computeScriptHash(code("volt.never.else")) };
  const bytes = (hex) => Data.bytearray(hex);
  const volt = parameterizeScript(code("volt.volt.withdraw"), [
    bytes(dep.registry.scriptHash),
    scriptCredential(dep.programmableLogicBase.scriptHash),
    scriptCredential(never.hash),
    bytes(name),
    bytes(NIGHT.policy),
    bytes(NIGHT.name),
  ]);
  const mint = createStandardScripts(standard).issuanceMint(volt.hash, dep.protocolParams.policyId);
  return { never, volt, mint, policy: mint.hash, unit: mint.hash + name };
}

/** The local Ogmios is newer than the SDK: one field has a new name, and the
 *  PlutusV2 prices, which nothing here uses, can be missing on a new network. */
function renameNewField() {
  if (globalThis.__renamed) return;
  globalThis.__renamed = true;
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const r = await real(input, init);
    if (!String(input?.url ?? input).startsWith("http://localhost:1337")) return r;
    const text = (await r.text()).replace('"maxReferenceScriptsSizePerTransaction"', '"maxReferenceScriptsSize"')
      .replace(/"plutusCostModels":\{(?![^}]*"plutus:v2")/, '"plutusCostModels":{"plutus:v2":[],');
    return new Response(text, { status: r.status, headers: { "content-type": "application/json" } });
  };
}
