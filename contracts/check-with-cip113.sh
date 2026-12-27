#!/bin/sh
# Runs our contract together with the Cardano Foundation's CIP-113 v0.0.1, the same
# version that is live on Preview. Needs git and Aiken 1.1.23 (set AIKEN if it is not on the path).
set -e
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
git clone -q https://github.com/cardano-foundation/cip113-programmable-tokens "$work"
git -C "$work" checkout -q 6b75ba3286b4692ca23059ff51285db357fb09c6
cp "$here/validators/volt.ak" "$here"/with-cip113/*.test.ak "$work/validators/"
cd "$work" && ${AIKEN:-aiken} check
