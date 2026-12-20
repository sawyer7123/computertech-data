// Minimal BOLT11 reader: we only need the payment hash (tag "p") and amount.
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

export function decodeBolt11(pr) {
  const s = String(pr).toLowerCase().trim().replace(/^lightning:/, "");
  const sep = s.lastIndexOf("1");
  if (!s.startsWith("ln") || sep < 4) throw new Error("not a bolt11 invoice");
  const hrp = s.slice(0, sep);
  const words = [];
  for (const c of s.slice(sep + 1)) {
    const v = CHARSET.indexOf(c);
    if (v < 0) throw new Error("bad bech32 char");
    words.push(v);
  }
  // drop 6-word checksum, 104-word signature, 7-word timestamp
  const data = words.slice(0, -6);
  let i = 7;
  const end = data.length - 104;
  let paymentHash = null;
  while (i + 3 <= end) {
    const tag = data[i];
    const len = data[i + 1] * 32 + data[i + 2];
    const field = data.slice(i + 3, i + 3 + len);
    if (tag === 1 && len === 52) paymentHash = toHex(fromWords(field).slice(0, 32));
    i += 3 + len;
  }
  if (!paymentHash) throw new Error("invoice has no payment hash");
  return { paymentHash, amountMsat: hrpAmountMsat(hrp) };
}

function fromWords(words) {
  let acc = 0, bits = 0;
  const out = [];
  for (const w of words) {
    acc = (acc << 5) | w;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
    acc &= (1 << bits) - 1;
  }
  return new Uint8Array(out);
}

function hrpAmountMsat(hrp) {
  const m = hrp.match(/^ln(?:bc|tb|bcrt|tbs|sb)(\d+)([munp]?)$/);
  if (!m) return null;
  const n = BigInt(m[1]);
  const mult = { "": 100000000000n, m: 100000000n, u: 100000n, n: 100n, p: 0n }[m[2]];
  if (m[2] === "p") return Number(n / 10n);
  return Number(n * mult);
}

export function toHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
