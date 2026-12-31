const corsHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, ...extra } });

const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
const unb64 = (value) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));

async function signature(value, secret) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, enc.encode(value)));
}
async function makeSession(email, secret) {
  const payload = b64(enc.encode(JSON.stringify({ email, exp: Date.now() + 8 * 60 * 60 * 1000 })));
  return payload + "." + await signature(payload, secret);
}
async function validSession(request, env) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const token = cookieHeader.split(";").map(x => x.trim()).find(x => x.startsWith("lojadops_session="))?.slice("lojadops_session=".length);
  if (!token || !env.SESSION_SECRET) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || sig !== await signature(payload, env.SESSION_SECRET)) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(unb64(payload)));
    return data.email === env.ADMIN_EMAIL && data.exp > Date.now();
  } catch { return false; }
}
function cookie(value, maxAge) {
  return `lojadops_session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}
function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}
async function body(request) {
  try { return await request.json(); } catch { return null; }
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
  if (!sameOrigin(request)) return json({ error: "Origem não permitida." }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  const route = url.pathname.replace(/^\/api\/?/, "");

  if (route === "login" && request.method === "POST") {
    const data = await body(request);
    if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD || !env.SESSION_SECRET) return json({ error: "Configuração de acesso incompleta na Cloudflare." }, 503);
    if (!data || typeof data.email !== "string" || typeof data.password !== "string" ||
        data.email.toLowerCase() !== env.ADMIN_EMAIL.toLowerCase() || data.password !== env.ADMIN_PASSWORD) {
      return json({ error: "E-mail ou senha incorretos." }, 401);
    }
    const token = await makeSession(env.ADMIN_EMAIL, env.SESSION_SECRET);
    return json({ ok: true }, 200, { "Set-Cookie": cookie(token, 28800) });
  }
  if (route === "logout" && request.method === "POST") return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });
  if (route === "me" && request.method === "GET") return validSession(request, env) ? json({ authenticated: true, email: env.ADMIN_EMAIL }) : json({ authenticated: false }, 401);

  if (route === "assistant" && request.method === "POST") {
    if (!env.OPENAI_API_KEY) return json({ error: "O assistente inteligente ainda não foi configurado. Fale com o atendimento humano." }, 503);
    const d = await body(request);
    const message = typeof d?.message === "string" ? d.message.trim() : "";
    if (!message || message.length > 1500) return json({ error: "Envie uma mensagem de até 1.500 caracteres." }, 400);
    const system = `Você é PS, assistente da LOJA DO PS. Responda em português brasileiro, com clareza, simpatia e frases curtas. Explique apenas informações confirmadas: UniTV Free é o serviço de entretenimento usado em TV Box e Android TV compatíveis; Full TV Play é somente o aplicativo ativador usado para inserir o código individual da UniTV Free, não é um streaming; YouCine é um aplicativo de entretenimento com filmes, séries, animes e desenhos, com disponibilidade e compatibilidade variáveis; TV Express é apresentado com categorias de TV ao vivo, esportes, filmes, séries, notícias e conteúdo infantil, mas grade e disponibilidade precisam ser confirmadas; Prime Lux é um painel de créditos com períodos de 1, 2, 6 e até 12 meses, voltado especialmente a Smart TVs Samsung e LG, Roku e outros dispositivos compatíveis, além de computadores. A loja orienta sobre players e instalação, incluindo ZINK ONE pelo Media Station X quando compatível. O endereço de configuração informado pelo fornecedor para ZINK ONE é znk.gise.lat; não prometa que funciona em todos os modelos. Nunca invente canais, preços, disponibilidade, licenças, compatibilidade, códigos ou confirmação de pagamento. Não solicite senhas, tokens ou códigos de ativação no chat. Para preço, pagamento, ativação individual, falhas ou confirmação de compra, encaminhe ao atendimento humano pelo Telegram https://t.me/LojaDoPSAssistenteBot ou suporte@lojadops.com.br. Não afirme que serviços têm licenças ou direitos de transmissão sem confirmação.`;
    const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + env.OPENAI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4.1-mini", temperature: 0.3, max_tokens: 450, messages: [{ role: "system", content: system }, { role: "user", content: message }] })
    });
    if (!upstream.ok) return json({ error: "Não consegui responder agora. Tente novamente ou fale com o atendimento humano." }, 502);
    const result = await upstream.json();
    const answer = result.choices?.[0]?.message?.content?.trim();
    return answer ? json({ answer }) : json({ error: "Não recebi uma resposta. Tente novamente." }, 502);
  }

  if (!await validSession(request, env)) return json({ error: "Acesso não autorizado." }, 401);
  if (!env.DB) return json({ error: "Banco D1 ainda não está conectado ao projeto Pages." }, 503);

  if (route === "clientes" && request.method === "GET") {
    const { results } = await env.DB.prepare("SELECT id,nome,telefone,produto,data_inicio,data_validade,pedido,observacoes,status,criado_em FROM clientes ORDER BY id DESC").all();
    return json({ clientes: results || [] });
  }
  if (route === "clientes" && request.method === "POST") {
    const d = await body(request);
    if (!d || !String(d.nome || "").trim() || !String(d.produto || "").trim()) return json({ error: "Nome e produto são obrigatórios." }, 400);
    const result = await env.DB.prepare("INSERT INTO clientes (nome,telefone,produto,data_inicio,data_validade,pedido,observacoes,status) VALUES (?,?,?,?,?,?,?,?)")
      .bind(String(d.nome).trim(), d.telefone || "", String(d.produto).trim(), d.data_inicio || null, d.data_validade || null, d.pedido || "", d.observacoes || "", d.status || "ativo").run();
    return json({ ok: true, id: result.meta?.last_row_id }, 201);
  }
  const client = route.match(/^clientes\/(\d+)$/);
  if (client && request.method === "PUT") {
    const d = await body(request);
    if (!d || !String(d.nome || "").trim() || !String(d.produto || "").trim()) return json({ error: "Nome e produto são obrigatórios." }, 400);
    await env.DB.prepare("UPDATE clientes SET nome=?,telefone=?,produto=?,data_inicio=?,data_validade=?,pedido=?,observacoes=?,status=? WHERE id=?")
      .bind(String(d.nome).trim(), d.telefone || "", String(d.produto).trim(), d.data_inicio || null, d.data_validade || null, d.pedido || "", d.observacoes || "", d.status || "ativo", Number(client[1])).run();
    return json({ ok: true });
  }
  if (client && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM clientes WHERE id=?").bind(Number(client[1])).run();
    return json({ ok: true });
  }
  if (route === "atendimentos" && request.method === "GET") {
    const { results } = await env.DB.prepare("SELECT id,cliente_id,canal,assunto,descricao,status,criado_em FROM atendimentos ORDER BY id DESC").all();
    return json({ atendimentos: results || [] });
  }
  if (route === "atendimentos" && request.method === "POST") {
    const d = await body(request);
    if (!d || !String(d.assunto || "").trim()) return json({ error: "O assunto é obrigatório." }, 400);
    const result = await env.DB.prepare("INSERT INTO atendimentos (cliente_id,canal,assunto,descricao,status) VALUES (?,?,?,?,?)")
      .bind(d.cliente_id || null, d.canal || "Painel", String(d.assunto).trim(), d.descricao || "", d.status || "pendente").run();
    return json({ ok: true, id: result.meta?.last_row_id }, 201);
  }
  const ticket = route.match(/^atendimentos\/(\d+)$/);
  if (ticket && request.method === "PATCH") {
    const d = await body(request);
    if (!d || !["pendente", "em atendimento", "resolvido"].includes(d.status)) return json({ error: "Status inválido." }, 400);
    await env.DB.prepare("UPDATE atendimentos SET status=? WHERE id=?").bind(d.status, Number(ticket[1])).run();
    return json({ ok: true });
  }
  return json({ error: "Rota não encontrada." }, 404);
}
