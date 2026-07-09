# ⏱ DevTime Manager

Gerenciador de tempo para desenvolvedores: rastreie horas por tarefa e projeto, use a técnica Pomodoro, acompanhe metas diárias e exporte relatórios — tudo direto no navegador, sem instalar nada.

![Dashboard do DevTime Manager](docs/screenshot-dashboard.png)

## Funcionalidades

- **Timer de trabalho** — inicie/pare o cronômetro vinculado a uma tarefa (ou avulso), com anotações. O timer sobrevive a recarregamentos da página.
- **Tarefas e projetos** — organize tarefas com projeto, estimativa em minutos e tags; acompanhe o status (*A fazer → Fazendo → Concluída*) e o tempo total gasto vs. estimado.
- **Pomodoro** — ciclos configuráveis de foco, pausa curta e pausa longa. Cada sessão de foco concluída é registrada automaticamente no histórico, com aviso sonoro opcional.
- **Registro manual** — adicione blocos de tempo retroativos (data, hora de início e duração).
- **Dashboard** — total de hoje e da semana, progresso da meta diária, pomodoros do dia, gráfico dos últimos 7 dias e distribuição de tempo por projeto.
- **Relatórios** — filtre por período (hoje/semana/mês/tudo) e por projeto; veja totais, dias ativos e média por dia; exporte para **CSV** (compatível com Excel em pt-BR, separador `;`).
- **Backup** — exporte e importe todos os dados em JSON; opção de apagar tudo.

## Como usar

Não há dependências nem build. Basta abrir o `index.html` no navegador:

```bash
# opção 1: abrir direto
xdg-open index.html        # Linux
open index.html            # macOS

# opção 2: servir localmente
python3 -m http.server 8000
# e acessar http://localhost:8000
```

## Onde ficam os dados

Todos os dados são salvos no **localStorage do navegador** (chave `devtime-manager:v1`). Nada sai da sua máquina. Como o armazenamento é por navegador/perfil, use o backup em JSON (em *Configurações → Dados*) para migrar entre máquinas ou navegadores.

## Estrutura do projeto

```
index.html          # layout e telas (dashboard, timer, pomodoro, relatórios, configurações)
css/styles.css      # tema escuro, responsivo
js/utils.js         # formatação de datas/durações e helpers
js/storage.js       # estado da aplicação + persistência em localStorage
js/pomodoro.js      # máquina de estados do Pomodoro
js/app.js           # renderização, navegação e eventos
```

Vanilla JavaScript (ES2020), sem frameworks — os arquivos são carregados como scripts simples, então o app funciona inclusive aberto via `file://`.

## Ideias futuras

- Atalhos de teclado (espaço para iniciar/parar o timer)
- Notificações do navegador ao fim de cada fase do Pomodoro
- Sincronização opcional com backend
- Metas por projeto e relatórios semanais por e-mail
