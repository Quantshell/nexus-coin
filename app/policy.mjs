// node policy.mjs preview : builds the script hashes from contracts/plutus.json and the
// recorded CIP-113 instance, without a key and without sending anything.
import { readFileSync } from "node:fs";
import { COIN_NAME, NIGHT, voltScripts } from "./net.mjs";
if (process.argv[2] !== "preview") throw new Error("Only Preview has a fixed record.");
const dep = JSON.parse(readFileSync(new URL("vendor/cip113-preview.json", import.meta.url), "utf8"))[0];
const s = voltScripts(dep);
console.log(JSON.stringify({
  parameters: { registry_policy: dep.registry.scriptHash, custody_credential: dep.programmableLogicBase.scriptHash, never_credential: s.never.hash, coin_name: COIN_NAME, night_policy: NIGHT.policy, night_name: NIGHT.name },
  hashes: { never: s.never.hash, coin_rule: s.volt.hash, policy: s.policy },
}, null, 2));
// The hashes on Preview since 26 December 2026. A change in the contract changes them.
const live = { never: "22c9a103ed3f2fa97c982d76d6e2af50c5d54ac306983b196c8fcdab", coin_rule: "335cbe00f405406967674ac4836acf6a2627087386eac68cd97269f4", policy: "ef52c4c03219aa794ea465aff9a37a736f046b64ecd83570afa751a1" };
const same = s.never.hash === live.never && s.volt.hash === live.coin_rule && s.policy === live.policy;
console.log(same ? "These are the scripts that are live on Preview." : "These are NOT the scripts that are live on Preview.");
process.exit(same ? 0 : 1);
