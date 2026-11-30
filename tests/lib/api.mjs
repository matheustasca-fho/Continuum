// Helpers HTTP e de documentos compartilhados pelo E2E e pelo seed.

export const BASE = (process.argv[2] || "http://localhost:8000/api").replace(/\/$/, "");

export async function req(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const txt = await res.text();
  let json;
  try {
    json = JSON.parse(txt);
  } catch {
    json = { raw: txt.slice(0, 500) };
  }
  return { status: res.status, ok: res.ok, json, data: json?.data ?? json };
}

function dv(nums, pesos) {
  const s = nums.reduce((a, n, i) => a + n * pesos[i], 0) % 11;
  return s < 2 ? 0 : 11 - s;
}
// Gera CPF válido; com base (9 dígitos) o resultado é determinístico
export function gerarCpf(base) {
  const n = base ? [...String(base)].map(Number) : Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  n.push(dv(n, [10, 9, 8, 7, 6, 5, 4, 3, 2]));
  n.push(dv(n, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]));
  return n.join("");
}
export function gerarCnpj(base) {
  const n = [...(base ? [...String(base)].map(Number) : Array.from({ length: 8 }, () => Math.floor(Math.random() * 10))), 0, 0, 0, 1];
  n.push(dv(n, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]));
  n.push(dv(n, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]));
  return n.join("");
}

