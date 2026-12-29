// Painel do Administrador do RDANotas (2ª autorização). A página fica vazia até existir a 1ª, feita no programa.
// Quem protege é o servidor: aqui não há segredo nenhum. A sessão fica só na memória: recarregar a página pede a senha.
'use strict';
(() => {
  const API = 'https://api.rdanotas.rdasoftware.com.br';
  const raiz = document.getElementById('painel');
  if (window.top !== window.self) return; // dentro de outra página: não mostra nada
  let token = null;
  let ocupado = false;

  async function pedir(rota, corpo = {}) {
    let r;
    try {
      const res = await fetch(API + rota, {
        method: 'POST', credentials: 'omit', cache: 'no-store', body: JSON.stringify(corpo),
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      });
      r = await res.json();
    } catch {
      throw new Error('Sem conexão com o servidor. Confira a internet e tente de novo.');
    }
    if (r.ok) return r;
    const e = new Error(r.message || 'Não foi possível concluir. Tente de novo.');
    e.codigo = r.error;
    throw e;
  }

  // Tudo o que vem do servidor entra como texto, nunca como HTML.
  function el(tag, props = {}, ...filhos) {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...filhos);
    return n;
  }
  const aviso = el('p', { className: 'aviso', role: 'status' });
  function avisar(texto, erro = false) {
    aviso.textContent = texto;
    aviso.classList.toggle('erro', erro);
  }

  async function fazer(acao) {
    if (ocupado) return;
    ocupado = true;
    avisar('');
    raiz.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      await acao();
    } catch (e) {
      if (e.codigo === 'PANEL_CLOSED' || (e.codigo === 'INVALID_TOKEN' && token)) {
        token = null;
        raiz.replaceChildren();
        await conferir();
        if (raiz.childElementCount) avisar('A sessão terminou. Entre de novo.', true);
      } else {
        avisar(e.message, true);
      }
    } finally {
      ocupado = false;
      raiz.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  }

  function mostrarLogin() {
    const email = el('input', { id: 'email', type: 'email', autocomplete: 'username', required: true });
    const senha = el('input', { id: 'senha', type: 'password', autocomplete: 'current-password', required: true });
    const form = el('form', { className: 'login' },
      el('h1', { textContent: 'RDANotas' }),
      el('label', { htmlFor: 'email', textContent: 'E-mail' }), email,
      el('label', { htmlFor: 'senha', textContent: 'Senha' }), senha,
      el('button', { type: 'submit', textContent: 'Entrar' }), aviso);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      fazer(async () => {
        const digitada = senha.value;
        senha.value = '';
        token = (await pedir('/panel/login', { email: email.value, password: digitada })).token;
        await mostrarContas();
      });
    });
    raiz.replaceChildren(form);
    email.focus();
  }

  const PLATAFORMAS = { linux: 'Linux', windows: 'Windows', android: 'Android' };

  function linha(a) {
    const liberada = a.stage === 'released';
    const limite = el('input', { type: 'number', min: 1, max: 50, step: 1, value: a.device_limit, id: `limite-${a.user_id}` });
    const computador = [a.request_device, PLATAFORMAS[a.request_platform]].filter(Boolean).join(', ');
    const situacao = !liberada ? (computador ? `Pedido feito em: ${computador}` : 'Conta criada pelo Administrador')
      : `${!a.active ? 'Desativada' : a.pending ? 'Liberada, falta o primeiro acesso' : 'Em uso'} · ${a.devices} de ${a.device_limit} aparelhos`;
    const botao = el('button', { type: 'button', className: liberada ? 'leve' : '', textContent: liberada ? 'Salvar' : 'Liberar primeiro acesso' });
    botao.addEventListener('click', () => fazer(async () => {
      const n = Number(limite.value);
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error('A quantidade de aparelhos vai de 1 a 50.');
      const r = await pedir('/panel/release', { user_id: a.user_id, device_limit: n });
      await mostrarContas();
      const quem = a.name || a.email;
      avisar(!r.released_now ? `Quantidade de aparelhos de ${quem} salva.`
        : r.notified ? `Primeiro acesso liberado. ${quem} vai receber um aviso por e-mail.`
          : `Primeiro acesso de ${quem} liberado, mas o aviso por e-mail não saiu. Avise a pessoa.`);
    }));
    return el('div', { className: 'conta' },
      el('div', {}, el('strong', { textContent: a.name || a.email }), el('span', { textContent: a.email }), el('span', { textContent: situacao })),
      el('div', { className: 'acoes' }, el('label', { htmlFor: limite.id, textContent: 'Aparelhos' }), limite, botao));
  }

  async function mostrarContas() {
    const { accounts } = await pedir('/panel/list');
    const esperando = accounts.filter((a) => a.stage !== 'released');
    const liberadas = accounts.filter((a) => a.stage === 'released');
    const sair = el('button', { type: 'button', className: 'leve', textContent: 'Sair e fechar o painel' });
    sair.addEventListener('click', () => fazer(async () => {
      await pedir('/panel/close');
      token = null;
      raiz.replaceChildren();
    }));
    raiz.replaceChildren(
      el('div', { className: 'topo' }, el('h1', { textContent: 'Liberações do RDANotas' }), sair), aviso,
      el('h2', { textContent: 'Aguardando a liberação' }),
      ...(esperando.length ? esperando.map(linha) : [el('p', { textContent: 'Nenhum pedido autorizado aguardando.' })]),
      el('h2', { textContent: 'Já liberados' }),
      ...(liberadas.length ? liberadas.map(linha) : [el('p', { textContent: 'Ninguém ainda.' })]));
  }

  // Sem a 1ª autorização (ou sem resposta do servidor), a página continua vazia.
  async function conferir() {
    if (token || raiz.childElementCount) return;
    const r = await pedir('/panel/state').catch(() => null);
    if (r?.open && !token && !raiz.childElementCount) mostrarLogin();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) conferir(); });
  conferir();
})();
