// Lógica compartilhada do quadro de infectados (usada pelo quadro.html e pelo background.html).
// Tudo que muda os dados passa por aplicarOp(), que também decide o que cada pessoa pode fazer.

export const KEY_PESSOAS = "com.cris.infectados/pessoas";
export const KEY_LIGACOES = "com.cris.infectados/ligacoes";
export const KEY_PAGINAS = "com.cris.infectados/paginas";   // quantos quadros de árvore existem
export const MAX_PAGINAS = 6;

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
const numPagina = v => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= 1 && n <= MAX_PAGINAS ? n : 1; };

// ---------- normalização ----------
// arv: em quais quadros da árvore a pessoa aparece e onde ({ "1": { tx, ty }, "2": ... }).
// Dados antigos (tx/ty soltos) viram a posição no quadro 1.
export function normalizarPessoa(p) {
  const arv = {};
  if (p.arv && typeof p.arv === "object") {
    for (const [k, v] of Object.entries(p.arv)) {
      const n = Math.trunc(Number(k));
      if (n >= 1 && n <= MAX_PAGINAS && v) arv[n] = { tx: num01(v.tx, 0.5), ty: num01(v.ty, 0.5) };
    }
  } else if (p.tx != null || p.ty != null) {
    arv[1] = { tx: num01(p.tx, 0.5), ty: num01(p.ty, 0.5) };
  }
  return {
    id: String(p.id),
    nome: texto(p.nome, 40),
    foto: fotoValida(p.foto) ?? "",
    estagio: ESTAGIOS.includes(p.estagio) ? p.estagio : "",
    regiao: REGIOES[p.regiao] ? p.regiao : "",
    assinatura: texto(p.assinatura, 40),
    fx: num01(p.fx, 0.5), fy: num01(p.fy, 0),      // posição da ficha no quadro de fotos
    arv
  };
}
// ---------- formato compacto guardado na sala ----------
// O Owlbear limita o tamanho dos dados da sala (~16 KB). Por isso tudo é guardado em listas curtas:
//   pessoa  = [id, nome, foto, estagio(0-4), regiao, assinatura, fx, fy, [quadro, tx, ty, quadro, tx, ty...]]
//   ligação = [índice de quem mordeu, índice de quem foi mordido, quadro]
// Os formatos antigos (objetos) continuam sendo lidos e viram compactos no próximo salvamento.
const arred = n => Math.round(n * 1000) / 1000;
const idLigacao = (pg, de, para) => `${pg}:${de}>${para}`;

function empacotarPessoa(p) {
  const arv = [];
  for (const [pg, v] of Object.entries(p.arv)) arv.push(Number(pg), arred(v.tx), arred(v.ty));
  return [p.id, p.nome, p.foto, Math.max(0, ESTAGIOS.indexOf(p.estagio)), p.regiao, p.assinatura, arred(p.fx), arred(p.fy), arv];
}
function desempacotarPessoa(a) {
  const arv = {}, l = Array.isArray(a[8]) ? a[8] : [];
  for (let i = 0; i + 2 < l.length; i += 3) arv[l[i]] = { tx: l[i + 1], ty: l[i + 2] };
  return { id: a[0], nome: a[1], foto: a[2], estagio: ESTAGIOS[a[3]] ?? "", regiao: a[4], assinatura: a[5], fx: a[6], fy: a[7], arv };
}
export function empacotar(est) {
  const idx = new Map(est.pessoas.map((p, i) => [p.id, i]));
  return {
    [KEY_PESSOAS]: est.pessoas.map(empacotarPessoa),
    [KEY_LIGACOES]: est.ligacoes.filter(l => idx.has(l.de) && idx.has(l.para)).map(l => [idx.get(l.de), idx.get(l.para), l.pagina]),
    [KEY_PAGINAS]: est.paginas
  };
}
export const tamanhoGravado = est => JSON.stringify(empacotar(est)).length;

export const normalizarPessoas = l => (Array.isArray(l) ? l : [])
  .map(e => (Array.isArray(e) ? desempacotarPessoa(e) : e))
  .filter(p => p && p.id != null)
  .map(normalizarPessoa);
// pessoas = lista já normalizada (as ligações compactas apontam para a posição de cada pessoa na lista)
export const normalizarLigacoes = (l, pessoas = []) => (Array.isArray(l) ? l : [])
  .map(x => {
    if (!Array.isArray(x)) return x;
    const de = pessoas[x[0]]?.id, para = pessoas[x[1]]?.id;
    return de == null || para == null ? null : { id: idLigacao(numPagina(x[2]), de, para), de, para, pagina: x[2] };
  })
  .filter(x => x && x.id != null && x.de != null && x.para != null)
  .map(x => ({ id: String(x.id), de: String(x.de), para: String(x.para), pagina: numPagina(x.pagina) }));
export function normalizarPaginas(v, pessoas, ligacoes) {
  const usadas = [...pessoas.flatMap(p => Object.keys(p.arv).map(Number)), ...ligacoes.map(l => l.pagina)];
  return Math.min(MAX_PAGINAS, Math.max(1, Math.trunc(Number(v)) || 1, ...usadas));
}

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
// pessoas/ligacoes = só as do quadro atual. dims = { w, h, r }. Devolve { id: { tx, ty } } em frações.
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
// est = { pessoas, ligacoes, paginas } (é alterado). mestre = true/false. Devolve { ok, motivo }.
export function aplicarOp(est, op, mestre) {
  const nao = motivo => ({ ok: false, motivo });
  if (!op || typeof op.tipo !== "string") return nao("Pedido inválido.");
  const achar = id => est.pessoas.find(p => p.id === String(id));

  switch (op.tipo) {
    case "pessoa.add": {
      if (!mestre) return nao("Só o mestre adiciona pessoas.");
      if (!op.pessoa || op.pessoa.id == null) return nao("Pessoa inválida.");
      if (achar(op.pessoa.id)) return nao("Essa pessoa já existe.");
      const p = normalizarPessoa(op.pessoa);
      if (!Object.keys(p.arv).length) p.arv[1] = { tx: 0.5, ty: 0.5 };
      est.pessoas.push(p);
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
      const p = achar(op.id), pg = numPagina(op.pagina);
      if (!p) return nao("Pessoa não encontrada.");
      if (!p.arv[pg]) return nao("Essa pessoa não está neste quadro.");
      p.arv[pg] = { tx: num01(op.tx, p.arv[pg].tx), ty: num01(op.ty, p.arv[pg].ty) };
      return { ok: true };
    }
    case "no.add": {
      const p = achar(op.id), pg = numPagina(op.pagina);
      if (!p) return nao("Pessoa não encontrada.");
      if (pg > est.paginas) return nao("Esse quadro não existe.");
      if (p.arv[pg]) return nao("Essa pessoa já está neste quadro.");
      p.arv[pg] = { tx: num01(op.tx, 0.5), ty: num01(op.ty, 0.5) };
      return { ok: true };
    }
    case "no.remove": {
      const p = achar(op.id), pg = numPagina(op.pagina);
      if (!p) return nao("Pessoa não encontrada.");
      delete p.arv[pg];
      est.ligacoes = est.ligacoes.filter(l => !(l.pagina === pg && (l.de === p.id || l.para === p.id)));
      return { ok: true };
    }
    case "arvore.posicoes": {
      const pg = numPagina(op.pagina);
      for (const [id, v] of Object.entries(op.posicoes || {})) {
        const p = achar(id);
        if (p && v && p.arv[pg]) p.arv[pg] = { tx: num01(v.tx, p.arv[pg].tx), ty: num01(v.ty, p.arv[pg].ty) };
      }
      return { ok: true };
    }
    case "ligacao.add": {
      const de = String(op.de), para = String(op.para), pg = numPagina(op.pagina);
      const a = achar(de), b = achar(para);
      if (!a || !b) return nao("Pessoa não encontrada.");
      if (!a.arv[pg] || !b.arv[pg]) return nao("As duas pessoas precisam estar neste quadro.");
      if (de === para) return nao("Ninguém morde a si mesmo.");
      const daPagina = est.ligacoes.filter(l => l.pagina === pg);
      if (daPagina.some(l => l.de === de && l.para === para)) return nao("Essa mordida já está na árvore.");
      if (alcanca(daPagina, para, de)) return nao("Isso faria um ciclo: quem foi mordido não pode ter mordido antes.");
      est.ligacoes.push({ id: idLigacao(pg, de, para), de, para, pagina: pg });
      return { ok: true };
    }
    case "ligacao.remove": {
      est.ligacoes = est.ligacoes.filter(l => l.id !== String(op.id));
      return { ok: true };
    }
    case "pagina.nova": {
      if (est.paginas >= MAX_PAGINAS) return nao(`O máximo é ${MAX_PAGINAS} quadros.`);
      est.paginas += 1;
      return { ok: true };
    }
    case "pagina.apagar": {
      const pg = numPagina(op.pagina);
      if (pg !== est.paginas || est.paginas <= 1) return nao("Só dá para apagar o último quadro.");
      if (est.pessoas.some(p => p.arv[pg]) || est.ligacoes.some(l => l.pagina === pg)) return nao("O quadro precisa estar vazio.");
      est.paginas -= 1;
      return { ok: true };
    }
    default:
      return nao("Pedido desconhecido.");
  }
}

// ---------- gravação na sala (uma de cada vez) ----------
let fila = Promise.resolve();
function erroAoSalvar(e) {
  const msg = e?.error?.message ?? e?.message ?? "";
  const tamanho = /larg|size|limit|exce|big|long|tamanho/i.test(msg);
  return "Não foi possível salvar" + (msg ? ": " + msg : ".") + (tamanho || !msg ? " (provável limite de tamanho dos dados da sala do Owlbear: remova alguém ou fotos da biblioteca)" : "");
}
export function gravar(OBR, op, mestre) {
  fila = fila.then(async () => {
    const meta = await OBR.room.getMetadata();
    const pessoas = normalizarPessoas(meta[KEY_PESSOAS]);
    const ligacoes = normalizarLigacoes(meta[KEY_LIGACOES], pessoas);
    const est = { pessoas, ligacoes, paginas: normalizarPaginas(meta[KEY_PAGINAS], pessoas, ligacoes) };
    const antes = JSON.stringify(empacotar(est));
    const r = aplicarOp(est, op, mestre);
    if (!r.ok) return r;
    const novo = empacotar(est);
    if (JSON.stringify(novo) !== antes) await OBR.room.setMetadata(novo);   // as três chaves juntas (os índices das ligações dependem da lista)
    return r;
  }).catch(e => ({ ok: false, motivo: erroAoSalvar(e) }));
  return fila;
}
