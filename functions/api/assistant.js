export async function onRequestGet({ env }) {
  const raw = String(env.OPENAI_API_KEY || "");
  const key = raw.trim().replace(/^(Bearer\\s+)/i, "").replace(/^[\\s"' + "'" + String.raw`\\` + ']+|[\\s"' + "'" + String.raw`\\` + ']+$/g, "").replace(/\\s+/g, "");
  return new Response(JSON.stringify({
    service: "LOJA DO PS assistant",
    route: "available",
    keyConfigured: Boolean(key),
    keyFormatValid: /^sk-[A-Za-z0-9_-]+$/.test(key)
  }), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

export async function onRequestPost({ request, env }) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };

  if (request.headers.get("Origin") && request.headers.get("Origin") !== new URL(request.url).origin) {
    return new Response(JSON.stringify({ error: "Origem não permitida." }), { status: 403, headers });
  }

  // Normalize the secret before placing it in an HTTP header.
  const key = String(env.OPENAI_API_KEY || "").trim()
    .replace(/^(Bearer\\s+)/i, "")
    .replace(/^[\\s"' + "'" + String.raw`\\` + ']+|[\\s"' + "'" + String.raw`\\` + ']+$/g, "")
    .replace(/\\s+/g, "");
  if (!/^sk-[A-Za-z0-9_-]+$/.test(key)) {
    return new Response(JSON.stringify({ error: "A chave da OpenAI está ausente ou tem formato inválido no Cloudflare Pages." }), { status: 503, headers });
  }

  if (!key) {
    return new Response(JSON.stringify({ error: "A chave OPENAI_API_KEY não foi encontrada nas variáveis do Pages." }), { status: 503, headers });
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "Não consegui ler a mensagem enviada." }), { status: 400, headers });
  }

  const message = typeof payload.message === "string" ? payload.message.trim().slice(0, 1500) : "";
  if (!message) {
    return new Response(JSON.stringify({ error: "Digite uma pergunta para o PS." }), { status: 400, headers });
  }

  const system = `Você é PS, assistente virtual da LOJA DO PS. Fale em português brasileiro, com simpatia, clareza e objetividade.

Informações da loja:
- UniTV Free: destinada a TV Box e Android TV compatíveis.
- Full TV Play: somente o aplicativo ativador usado para inserir o código individual da UniTV Free; não é outro streaming.
- YouCine: aplicativo de entretenimento; catálogo e compatibilidade variam conforme versão e dispositivo.
- TV Express: a loja apresenta categorias de TV ao vivo, esportes, filmes, séries, notícias e infantil. A grade precisa ser confirmada.
- Prime Lux: painel de créditos com períodos de 1, 2, 6 e até 12 meses. A loja orienta sobre Smart TVs Samsung, LG, Roku, computadores e outros dispositivos, conforme compatibilidade.
- ZINK ONE pelo Media Station X pode ser uma opção em aparelhos compatíveis. Sempre confirme o modelo antes de garantir compatibilidade.

Regras:
- Não invente preços, promoções, estoque, canais, títulos, prazos, garantias, disponibilidade, compatibilidade exata ou status de pagamento.
- Quando não souber, diga que a equipe precisa confirmar.
- Ajude com instalação e pergunte o modelo do aparelho quando necessário.
- Nunca peça senha, código de ativação, dados bancários ou cartão.
- Para compra, pagamento, renovação, comprovante, confirmação de pagamento ou dados de conta, encaminhe ao atendimento humano da LOJA DO PS. Não encaminhe para Telegram e nunca afirme que um pagamento foi confirmado.
- Não afirme que serviços de terceiros têm licenças ou autorizações sem confirmação.
- Responda de forma natural e breve.`;

  try {
    const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + key,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        temperature: 0.4,
        max_tokens: 500,
        messages: [
          { role: "system", content: system },
          { role: "user", content: message }
        ]
      })
    });

    const result = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const detail = result?.error?.message || ("A OpenAI respondeu com HTTP " + upstream.status + ".");
      return new Response(JSON.stringify({ error: "A OpenAI recusou a solicitação: " + detail }), { status: 502, headers });
    }

    const answer = result?.choices?.[0]?.message?.content?.trim();
    if (!answer) {
      return new Response(JSON.stringify({ error: "A OpenAI não retornou texto para esta pergunta." }), { status: 502, headers });
    }

    return new Response(JSON.stringify({ answer }), { status: 200, headers });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: "Falha ao conectar com a OpenAI: " + detail }), { status: 502, headers });
  }
}
