// The command for people, and for Quantshell Nexus.
//
//   node volt.mjs local state [file]
//   node volt.mjs local mint     "Agent 1" 100
//   node volt.mjs local transfer "Agent 1" "Agent 2" 25.5
//   node volt.mjs local redeem   "Agent 2" 10
//   node volt.mjs local serve [state-file]      one JSON line in, one JSON line out
//
// On the command line amounts are whole tNEXUS, with up to 6 decimals.
// In JSON lines and in state.json they are the smallest units, as strings.
import { createInterface } from "node:readline";
import { connect } from "./net.mjs";
import { Volt } from "./ops.mjs";
import { readState, record, slotNow, writeState } from "./state.mjs";

const units = (t) => {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(t ?? "");
  if (!m) throw new Error(`"${t}" is not an amount.`);
  return BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0") || 0);
};

export async function act(v, q) {
  const amount = q.do === "state" ? 0n : /^\d+$/.test(q.amount ?? "") ? BigInt(q.amount) : (() => { throw new Error("The amount must be a whole number of units, as a string."); })();
  if (q.do === "state") return { ok: true, state: await readState(v) };
  let built, from = q.from ?? null, to = q.to ?? null;
  if (q.do === "mint") built = await v.mint(q.to, amount);
  else if (q.do === "transfer") built = await v.transfer(q.from, q.to, amount);
  else if (q.do === "redeem") built = await v.redeem(q.from, amount);
  else throw new Error(`"${q.do}" is not something this can do.`);
  const tx = await v.send(built);
  const at = (n) => (n ? v.holding(n) : null);
  record(v, { tx, slot: await slotNow(v), what: q.do, from: at(from), to: at(to), amount: String(amount) });
  return { ok: true, tx };
}

if (process.argv[1]?.endsWith("volt.mjs")) {
  const [, , network, what, a, b, c] = process.argv;
  const net = await connect(network);
  if (!net.deployment) throw new Error("Run start.mjs first.");
  const v = new Volt(net);
  if (what === "serve") {
    for await (const line of createInterface({ input: process.stdin })) {
      if (!line.trim()) continue;
      let out;
      try {
        out = await act(v, JSON.parse(line));
        // The money has moved by now, so a fault in the report must not say that it did not.
        if (a) await readState(v).then((s) => writeState(s, a)).catch((e) => (out.state_error = String(e.message ?? e).slice(0, 400)));
      } catch (e) { out = { ok: false, error: String(e.message ?? e).slice(0, 400) }; }
      console.log(JSON.stringify(out));
    }
  } else if (what === "state") {
    const s = await readState(v);
    if (a) writeState(s, a);
    console.log(JSON.stringify(s, null, 2));
  } else {
    const q = what === "transfer" ? { do: what, from: a, to: b, amount: String(units(c)) }
      : what === "mint" ? { do: what, to: a, amount: String(units(b)) } : { do: what, from: a, amount: String(units(b)) };
    console.log((await act(v, q)).tx);
  }
}
