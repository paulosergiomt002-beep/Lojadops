# Configuração do painel administrativo

O painel está em `/admin.html` e usa uma Pages Function em `/functions/api/[[path]].js`.

## Antes de publicar
1. No projeto Cloudflare Pages `lojadops`, abra **Settings > Functions > D1 database bindings**.
2. Adicione o binding com variável **DB** e selecione o banco existente **lojadops-clientes**.
3. Em **Settings > Variables and Secrets**, configure:
   - `ADMIN_EMAIL`: e-mail do administrador.
   - `ADMIN_PASSWORD`: crie uma senha forte e exclusiva; não a coloque no GitHub nem envie por mensagem.
   - `SESSION_SECRET`: gere um segredo aleatório longo (pelo menos 32 bytes) e cadastre como Secret.
4. Salve e faça um novo deploy do Pages após as configurações.

A sessão é assinada no servidor, usa cookie HttpOnly/Secure/SameSite=Strict e expira em 8 horas. A API exige sessão para acessar os dados.

## Funcionalidades incluídas nesta etapa
- Login administrativo.
- Consulta e cadastro/edição de clientes no D1.
- Consulta de atendimentos e atualização do status.

Produtos, pedidos, pagamentos, exclusão de clientes e abertura pública de chamados ainda precisam ser implementados e testados antes de uso operacional.
