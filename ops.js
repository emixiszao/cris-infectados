// Lógica compartilhada do quadro de infectados (usada pelo quadro.html e pelo background.html).
// Tudo que muda os dados passa por aplicarOp(), que também decide o que cada pessoa pode fazer.

export const KEY_PESSOAS = "com.cris.infectados/pessoas";
export const KEY_LIGACOES = "com.cris.infectados/ligacoes";

export const ESTAGIOS = ["", "I", "II", "III", "IV"];
export const REGIOES = {
  centro:     { nome: "Centro",                    cor: "#e8863a", texto: "#ffffff" },
  mineradora: { nome: "Mineradora Veta de Ouro",   cor: "#c46a6a", texto: "#ffffff" },
  mata:       { nome: "Mata Alta",                 cor: "#4f9d5d", texto: "#ffffff" },
  baixio:     { nome: "Baixio de São Lázaro",      cor: "#4a7fc1", texto: "#ffffff" },
  chapadao:   { nome: "Chapadão das Três Cruzes",  cor: "#e0b93c", texto: "#2a2118" }
};

const texto = (v, max) => String(v ?? "").trim().slice(0, max);
const num01 = (v, padrao) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : padrao; };
const fotoValida = v => { const s = String(v ?? "").trim(); return s === "" || (/^https?:\/\//i.test(s) && s.length <= 400) ? s : null; };

// ---------- normalização ----------
export function normalizarPessoa(p) {
  return {
    id: String(p.id),
    nome: texto(p.nome, 40),
    foto: fotoValida(p.foto) ?? "",
    estagio: ESTAGIOS.includes(p.estagio) ? p.estagio : "",
    regiao: REGIOES[p.regiao] ? p.regiao : "",
    assinatura: texto(p.assinatura, 40),
    fx: num01(p.fx, 0.5), fy: num01(p.fy, 0),      // posição da ficha no quadro de fotos
    tx: num01(p.tx, 0.5), ty: num01(p.ty, 0.5)      // posição da bolinha na árvore
  };
}
export const normalizarPessoas = l => (Array.isArray(l) ? l : []).filter(p => p && p.id != null).map(normalizarPessoa);
export const normalizarLigacoes = l => (Array.isArray(l) ? l : [])
  .filter(x => x && x.id != null && x.de != null && x.para != null).map(x => ({ id: String(x.id), de: String(x.de), para: String(x.para) }));

// ---------- árvore ----------
function alcanca(ligacoes, origem, destino) {
  const vistos = new Set(), pilha = [origem];
  while (pilha.length) {
    const i = pilha.pop();
    if (i === destino) return true;
    if (vistos.has(i)) continue;
    vistos.add(i);
    for (const l of ligacoes) if (l.de === i) pilha.push(l.para);
  }
  return false;
}

// Organiza a árvore em níveis: quem mordeu primeiro em cima, os mordidos embaixo.
// dims = { w, h, r }: tamanho da área da árvore e raio das bolinhas (px). Devolve { id: { tx, ty } } em frações.
export function layoutArvore(pessoas, ligacoes, dims) {
  const ids = pessoas.map(p => p.id);
  const filhos = new Map(ids.map(i => [i, []])), pais = new Map(ids.map(i => [i, []]));
  for (const l of ligacoes) if (filhos.has(l.de) && filhos.has(l.para)) { filhos.get(l.de).push(l.para); pais.get(l.para).push(l.de); }
  const comLigacao = ids.filter(i => filhos.get(i).length || pais.get(i).length);
  const isolados = ids.filter(i => !comLigacao.includes(i));

  const prof = new Map();
  const visita = (i, pilha = new Set()) => {
    if (prof.has(i)) return prof.get(i);
    if (pilha.has(i)) return 0;                     // proteção contra ciclo
    pilha.add(i);
    let d = 0;
    for (const pai of pais.get(i)) d = Math.max(d, visita(pai, pilha) + 1);
    pilha.delete(i);
    prof.set(i, d);
    return d;
  };
  comLigacao.forEach(i => visita(i));
  const niveis = [];
  comLigacao.forEach(i => { (niveis[prof.get(i)] ??= []).push(i); });

  const nome = new Map(pessoas.map(p => [p.id, p.nome || "~"]));
  const margemX = dims.r + 10, topo = dims.r + 10, base = dims.h - (dims.r + 26);
  const linhas = niveis.length + (isolados.length ? 1 : 0);
  const yDe = k => (linhas <= 1 ? (topo + base) / 2 : topo + (k * (base - topo)) / (linhas - 1));
  const xs = new Map(), pos = {};

  niveis.forEach((nivel, k) => {
    const lista = [...nivel].sort((a, b) => {
      const med = i => { const ps = pais.get(i).filter(p => xs.has(p)); return ps.length ? ps.reduce((s, p) => s + xs.get(p), 0) / ps.length : dims.w / 2; };
      return k === 0 ? String(nome.get(a)).localeCompare(String(nome.get(b))) : med(a) - med(b);
    });
    lista.forEach((id, j) => {
      const x = margemX + ((j + 0.5) * (dims.w - 2 * margemX)) / lista.length;
      xs.set(id, x);
      pos[id] = { tx: x / dims.w, ty: yDe(k) / dims.h };
    });
  });
  isolados.forEach((id, j) => {
    const x = margemX + ((j + 0.5) * (dims.w - 2 * margemX)) / isolados.length;
    pos[id] = { tx: x / dims.w, ty: yDe(linhas - 1) / dims.h };
  });
  return pos;
}

// ---------- regras de edição ----------
// est = { pessoas, ligacoes } (é alterado). mestre = true/false. Devolve { ok, motivo }.
export function aplicarOp(est, op, mestre) {
  const nao = motivo => ({ ok: false, motivo });
  if (!op || typeof op.tipo !== "string") return nao("Pedido inválido.");
  const achar = id => est.pessoas.find(p => p.id === String(id));

  switch (op.tipo) {
    case "pessoa.add": {
      if (!mestre) return nao("Só o mestre adiciona pessoas.");
      if (!op.pessoa || op.pessoa.id == null) return nao("Pessoa inválida.");
      if (achar(op.pessoa.id)) return nao("Essa pessoa já existe.");
      est.pessoas.push(normalizarPessoa(op.pessoa));
      return { ok: true };
    }
    case "pessoa.remove": {
      if (!mestre) return nao("Só o mestre remove pessoas.");
      const id = String(op.id);
      est.pessoas = est.pessoas.filter(p => p.id !== id);
      est.ligacoes = est.ligacoes.filter(l => l.de !== id && l.para !== id);
      return { ok: true };
    }
    case "pessoa.editar": {
      const p = achar(op.id);
      if (!p) return nao("Pessoa não encontrada.");
      const c = op.campos || {};
      if ("nome" in c && mestre) p.nome = texto(c.nome, 40);
      if ("foto" in c && mestre) { const f = fotoValida(c.foto); if (f !== null) p.foto = f; }
      if ("estagio" in c && ESTAGIOS.includes(c.estagio)) p.estagio = c.estagio;
      if ("regiao" in c && (c.regiao === "" || REGIOES[c.regiao])) p.regiao = c.regiao;
      if ("assinatura" in c) p.assinatura = texto(c.assinatura, 40);
      return { ok: true };
    }
    case "pessoa.mover": {
      const p = achar(op.id);
      if (!p) return nao("Pessoa não encontrada.");
      p.fx = num01(op.fx, p.fx); p.fy = num01(op.fy, p.fy);
      return { ok: true };
    }
    case "no.mover": {
      const p = achar(op.id);
      if (!p) return nao("Pessoa não encontrada.");
      p.tx = num01(op.tx, p.tx); p.ty = num01(op.ty, p.ty);
      return { ok: true };
    }
    case "arvore.posicoes": {
      for (const [id, v] of Object.entries(op.posicoes || {})) {
        const p = achar(id);
        if (p && v) { p.tx = num01(v.tx, p.tx); p.ty = num01(v.ty, p.ty); }
      }
      return { ok: true };
    }
    case "ligacao.add": {
      const de = String(op.de), para = String(op.para);
      if (!achar(de) || !achar(para)) return nao("Pessoa não encontrada.");
      if (de === para) return nao("Ninguém morde a si mesmo.");
      if (est.ligacoes.some(l => l.de === de && l.para === para)) return nao("Essa mordida já está na árvore.");
      if (alcanca(est.ligacoes, para, de)) return nao("Isso faria um ciclo: quem foi mordido não pode ter mordido antes.");
      est.ligacoes.push({ id: String(op.id || `${de}>${para}`), de, para });
      return { ok: true };
    }
    case "ligacao.remove": {
      est.ligacoes = est.ligacoes.filter(l => l.id !== String(op.id));
      return { ok: true };
    }
    default:
      return nao("Pedido desconhecido.");
  }
}

// ---------- gravação na sala (uma de cada vez) ----------
let fila = Promise.resolve();
export function gravar(OBR, op, mestre) {
  fila = fila.then(async () => {
    const meta = await OBR.room.getMetadata();
    const est = { pessoas: normalizarPessoas(meta[KEY_PESSOAS]), ligacoes: normalizarLigacoes(meta[KEY_LIGACOES]) };
    const antes = { p: JSON.stringify(est.pessoas), l: JSON.stringify(est.ligacoes) };
    const r = aplicarOp(est, op, mestre);
    if (!r.ok) return r;
    const mudanca = {};
    if (JSON.stringify(est.pessoas) !== antes.p) mudanca[KEY_PESSOAS] = est.pessoas;
    if (JSON.stringify(est.ligacoes) !== antes.l) mudanca[KEY_LIGACOES] = est.ligacoes;
    if (Object.keys(mudanca).length) await OBR.room.setMetadata(mudanca);
    return r;
  }).catch(e => ({ ok: false, motivo: e?.error?.message ?? e?.message ?? "Erro ao salvar." }));
  return fila;
}
