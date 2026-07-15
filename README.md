# ⏱ DevTime Manager

Gerenciador de tempo para desenvolvedores. Roda em **dois modos a partir do mesmo código**:

- **Web** — abra o `index.html` no navegador. Rastreamento manual (timer, tarefas, Pomodoro, relatórios), dados no `localStorage`. Sem instalação.
- **Desktop (Electron)** — além de tudo acima, **rastreia automaticamente** qual aplicativo/janela está em foco, detecta ociosidade, captura screenshots opcionais e usa o Claude para gerar relatórios de uso. Dados 100% locais em SQLite.

> **Automonitoramento consentido.** Este app observa o *seu próprio* computador, no modelo de RescueTime/ActivityWatch/ManicTime. Nada sai da sua máquina sem uma ação explícita sua. Não é uma ferramenta para vigiar terceiros.

## Modo web (sem instalação)

```bash
# duplo clique no index.html, ou:
python3 -m http.server 8000   # e acesse http://localhost:8000
```

## Modo desktop (Electron)

Requer Node.js ≥ 18.18.

```bash
npm install          # instala deps e recompila módulos nativos (install-app-deps)
npm start            # roda o app
```

Habilite a IA opcional definindo a chave **antes** de abrir o app:

```bash
export ANTHROPIC_API_KEY="sk-ant-..."   # macOS/Linux
npm start
```

O app funciona 100% sem chave — a aba **Insights** apenas fica desabilitada.

### Gerar instaladores

```bash
npm run dist          # plataforma atual
npm run dist:mac      # dmg + zip
npm run dist:win      # nsis
npm run dist:linux    # AppImage
```

## O que o modo desktop adiciona

| Aba | O quê |
|-----|-------|
| **📡 Atividade** | Tempo por app hoje, linha do tempo, e regras regex `app/título → projeto` aplicadas na leitura (recategoriza o histórico retroativamente). |
| **✨ Insights** | Resumo do dia em linguagem natural (Claude Haiku, a partir dos eventos **agregados em texto** — nenhuma imagem enviada) e análise sob demanda de **um** screenshot (Claude Sonnet, visão). |
| **🔒 Privacidade** | Captura de tela opt-in (desligada por padrão), denylist de apps sensíveis checada **antes** de capturar, blur irreversível, retenção configurável, e inicialização automática. |

Um ícone na bandeja indica se está gravando ou pausado; **Ctrl/Cmd + Shift + P** pausa tudo globalmente.

## Como o Claude é usado (e como não é)

- O rastreamento é **100% local e gratuito** — janela ativa + regras.
- A IA entra por cima, **sob demanda**: o resumo diário manda só texto agregado (custo de centavos com Haiku); a visão sobre screenshots roda só quando você aciona.
- Screenshots **nunca** são enviados automaticamente. O resumo noturno agendado usa a **Batch API** (50% mais barato).

## Permissões e limites por sistema operacional

| Plataforma | Janela ativa | Captura de tela | Observações |
|------------|--------------|-----------------|-------------|
| **Windows** | sem permissão | sem permissão | Recomendado assinar (Azure Trusted Signing) para evitar o aviso do SmartScreen. |
| **macOS** | exige **Gravação de Tela** para ler títulos | exige **Gravação de Tela** (TCC) | É a **mesma** permissão. Conceda em *Ajustes → Privacidade e Segurança → Gravação de Tela*. Assinatura Developer ID + notarização é praticamente obrigatória: sem assinatura estável, o macOS re-pede a permissão a cada build (o TCC vincula a permissão à assinatura). No Sequoia o sistema re-confirma mensalmente. |
| **Linux (X11)** | funciona (via `xprop`/`xwininfo`) | funciona | Instale `x11-utils`. |
| **Linux (Wayland)** | **não exposto** pelo compositor | passa pelo portal (diálogo) | Sem API genérica de janela ativa. O app **degrada para rastrear só a ociosidade**. Use X11/XWayland para captação completa. |

## Assinatura de código (opcional, ativa quando há credenciais)

- **macOS — notarização:** adicione `"notarize": true` em `build.mac` no `package.json` e exporte `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` e `APPLE_TEAM_ID`. Requer certificado *Developer ID Application* (Apple Developer Program, US$99/ano).
- **Windows — Azure Trusted Signing:** adicione `azureSignOptions` em `build.win` e exporte as credenciais Azure. Builds sem credenciais saem sem assinatura (funcionam, mas o SmartScreen alerta).
- **Linux:** AppImage não requer assinatura.

## Estrutura do projeto

```
index.html            # UI (renderer no desktop; app completo na web)
css/styles.css        # tema escuro, responsivo, + estilos das abas desktop
js/                   # app web: utils, storage, pomodoro, app  +  desktop.js (cola do Electron)
main.js               # processo main do Electron (janela, bandeja, single-instance, IPC)
preload.js            # ponte segura renderer ↔ main (contextBridge)
electron/
  tracker.js          # get-windows (polling 1s) + powerMonitor (ociosidade)
  db.js               # better-sqlite3 (WAL) — eventos, idle, shots, meta
  merge.js            # mesclagem pura de heartbeats (testável)
  categorize.js       # regras regex app/título → projeto (puro, testável)
  screenshots.js      # desktopCapturer + sharp + denylist + retenção
  ai.js               # SDK do Claude — resumo (Haiku), visão (Sonnet), Batch
  tray.js, autostart.js
build/                # ícones (gerados por gen-icons.js) + entitlements mac
test/logic.test.js    # teste da lógica de dados (merge + categorização + SQLite)
```

## Testes

```bash
npm test    # exercita merge de heartbeats, categorização e o schema SQLite
```

## Dados & privacidade

Modo web: `localStorage`. Modo desktop: SQLite em `app.getPath('userData')` e screenshots (se ativados) em `userData/screenshots/AAAA-MM-DD/`. Nada é transmitido sem uma ação sua; a IA é opt-in por variável de ambiente.
