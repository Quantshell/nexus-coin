// Reads every tNEXUS coin from the chain and writes state.json for Quantshell Nexus.
import { Address } from "@evolution-sdk/evolution";
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { HOME, NIGHT, COIN_NAME, utxosWith } from "./net.mjs";
import { ada, NIGHT_UNIT, qty } from "./ops.mjs";

// A new local network can give the same policy id again, so its start time is in the name.
const logFile = (v) => `${HOME}/events-${v.net.network}-${v.net.chain.slotConfig.zeroTime}-${v.s.policy.slice(0, 12)}.json`;
const readLog = (v) => (existsSync(logFile(v)) ? JSON.parse(readFileSync(logFile(v), "utf8")) : []);

export function record(v, event) {
  writeFileSync(logFile(v), JSON.stringify([...readLog(v), event], null, 1));
}

export async function slotNow(v) {
  if (v.net.network === "preview") return (await (await fetch("https://preview.koios.rest/api/v1/tip")).json())[0].abs_slot;
  return (await (await fetch("http://localhost:8080/api/v1/blocks/latest")).json()).slot;
}

/** The ledger's own count of what was ever made, to compare with the coins we found. */
async function madeSupply(v) {
  if (v.net.network !== "preview") return null;
  const r = await (await fetch(`https://preview.koios.rest/api/v1/asset_info?_asset_policy=${v.s.policy}&_asset_name=${COIN_NAME}`)).json();
  return r[0]?.total_supply ?? null; // the index can be minutes behind: unknown is not zero
}

export async function readState(v) {
  await v.params(); // warns if the shared contracts changed
  const total = (us) => us.reduce((s, u) => s + qty(u, v.unit), 0n);
  let coins, made;
  // The index counts coins and supply at slightly different times, so give it two minutes to agree.
  for (let i = 0; ; i++) {
    coins = (await utxosWith(v.net, { script: v.dep.programmableLogicBase.scriptHash }, v.s.policy)).filter((u) => qty(u, v.unit) > 0n);
    made = await madeSupply(v);
    if (made === null || BigInt(made) === total(coins)) break;
    if (i === 12) throw new Error(`The coins add up to ${total(coins)}, but the network counts ${made}. Nothing was written.`);
    await new Promise((r) => setTimeout(r, 10_000));
  }
  const label = new Map(Object.keys(v.net.wallets).map((n) => [v.holding(n), n]));
  const holders = new Map();
  let supply = 0n, a = 0n, n = 0n;
  for (const u of coins) {
    const address = Address.toBech32(u.address);
    const h = holders.get(address) ?? { address, label: label.get(address) ?? null, amount: 0n, ada: 0n };
    h.amount += qty(u, v.unit); h.ada += ada(u);
    supply += qty(u, v.unit); a += ada(u); n += qty(u, NIGHT_UNIT);
    // Each coin must be backed by itself, not only the total.
    if (ada(u) < qty(u, v.unit) || qty(u, NIGHT_UNIT) !== qty(u, v.unit)) throw new Error("A coin is not backed. This must be impossible: stop and look.");
    holders.set(address, h);
  }
  return {
    version: 1, network: v.net.network, read_at: new Date().toISOString().replace(/\.\d+Z/, "Z"), slot: await slotNow(v),
    currency: { name: "tNEXUS", title: "NEXUS (test)", policy_id: v.s.policy, asset_name: COIN_NAME, decimals: 6, supply: String(supply) },
    reserves: { ada: String(a), night: String(n) },
    holders: [...holders.values()].sort((x, y) => (y.amount > x.amount ? 1 : -1)).map((h) => ({ ...h, amount: String(h.amount), ada: String(h.ada) })),
    events: readLog(v),
    // Anyone can make and send tNEXUS on a public network, and this program logs only its own actions.
    events_partial: v.net.network !== "local",
    night_policy_id: NIGHT.policy, supply_on_ledger: made, coins: coins.length,
    // The parts of the shared CIP-113 contracts that changed since the start. Empty is good.
    shared_contracts_changed: v.changed ?? [],
  };
}

export function writeState(state, file) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + ".new", JSON.stringify(state, null, 2) + "\n");
  renameSync(file + ".new", file);
}
