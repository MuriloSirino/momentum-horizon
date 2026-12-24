# MOMENTUM · HORIZON

Puzzle de física 2D: você desenha a pista, o carrinho faz o resto. O universo é synthwave e 100% procedural: sem imagens nem sons externos, só a fonte Orbitron via `@fontsource/orbitron`.

```bash
npm install && npm run dev   # jogar (http://localhost:5173/dev.html)
npm test                     # testes (Vitest)
npm run build                # checagem de tipos + build de produção
npm run playloop             # build + atualiza o jogo pronto na raiz, lido pelo Playloop
```

## Playloop

O Playloop lê a branch main e não compila nada. Por isso `index.html` e `jogo/` são **gerados**: não edite à mão. Mudou algo em `src/`? Rode `npm run playloop`, faça o commit e importe de novo em `/admin`. A página de desenvolvimento é `dev.html`.

No Playloop, o save tem limite de 100 KB: se encher, os fantasmas e depois os rascunhos das fases são descartados; estrelas, recordes e Sandbox ficam.

## Estado: as 4 fases de desenvolvimento estão concluídas

### O jogo
- **Menu principal**:
  - logo MOMENTUM / HORIZON;
  - **Jogar** continua da primeira fase não completada;
  - **Selecionar mundo**, com estrelas e cadeados;
  - **Sandbox**, **Configurações** e **Créditos**;
  - ao fundo roda uma demonstração da fase 1-3 com a solução de referência.
- **Campanha**: 3 mundos e 12 fases, com desbloqueio progressivo, introdução visual a cada fase e fade de transição.
  - **Sunset Hills**: pista, salto, loop, combinação com impulso.
  - **Neon City**: boosters, paredes, portas e lasers com timing, ímã e portal, barreira de energia e serra.
  - **Cosmic Playground**: gravidade baixa, inversão de gravidade, plataformas elásticas e gangorras, e um final com loop, vento, plataforma que some, trilho magnético e ponte que quebra.
  - **Laboratório**: 7 fases curtas, uma por elemento, sempre abertas.
- **Tutoriais interativos** nas fases 1-1 e 1-3: os passos avançam com as ações do jogador e o botão da vez pulsa. Também há dicas de texto em todas as fases.
- **Construção**:
  - caneta, linha, arco, loop (com transições em clotoide), borracha e seleção (mover/remover);
  - desfazer e refazer ilimitados, grade com snap, zoom e pan;
  - previsão de trajetória com a mesma simulação.
- **Física própria em trilhos**, determinística (passo fixo de 1/120 s). Veja [src/physics/README.md](src/physics/README.md).
- **Estrelas e 3 objetivos** por fase: completar, pegar todas as estrelas, gastar material ≤ meta.
  - Pontuação com bônus de loops, saltos, velocidade, aterrissagens perfeitas e sequências.
  - Recordes ficam salvos.
- **Impulso** com combustível limitado.
- **Diagnóstico de falha**: por exemplo "Faltaram 5 km/h para completar o loop", com um marcador onde o carro saiu.
- **Replay** com controle de velocidade e **ghost** da melhor tentativa.
- **Sandbox**:
  - física e combustível do impulso ajustáveis;
  - 14 elementos + plataformas móveis e elásticas;
  - pausar, 0,25×, 0,5×, 1× e 2×;
  - salvar e carregar com nome, salvamento automático, exportar e importar JSON.
- **Polimento (Fase 4)**:
  - **Partículas** (pool, limitadas pela qualidade): faíscas de atrito, poeira na aterrissagem, explosões de impulso/booster/mola/portal, estrelas, explosão na falha, confete na vitória.
  - **Na pista e no carro**: rastro de luz do carro, partículas de energia correndo pela pista, linhas de velocidade.
  - **Na tela**: distorção sutil em alta velocidade, bloom no brilho da pista, vinheta.
  - **Câmera cinematográfica**: abre em alta velocidade e em grandes quedas, fecha em loops, câmera lenta no meio dos saltos, close nas aterrissagens.
  - **Áudio sintetizado**: motor com altura proporcional à velocidade, impulso, whoosh nos saltos, aterrissagem, clique ao desenhar, estrela, vitória, derrota e mais 8 efeitos. A música synthwave tem baixo, arpejo e bateria num sequenciador próprio. Volumes de música e efeitos são independentes.
  - **Painel avançado de física** (opcional):
    - barra de energia (rosa = potencial, ciano = cinética);
    - velocímetro, aceleração, força G e indicador de contato;
    - gráficos de altura e de velocidade no percurso;
    - vetores de velocidade e gravidade sobre o carro.
  - **Qualidade gráfica** alta, média ou baixa; contador de FPS opcional.

### Critérios de aceite da Fase 4
- **README completo**: decisões, controles e pendências estão abaixo.
- **60 fps no modo médio em celular intermediário**: **não foi possível medir num celular real** nesta sessão. O que foi medido no navegador (desktop) com a fase mais pesada (3-4: loop, vento, plataformas especiais, partículas e distorção ativos), tempo de CPU por quadro (atualização + envio do render) em 600 quadros:

  | Qualidade | Média | p95 |
  |---|---|---|
  | Alta | 0,59 ms | 1,0 ms |
  | Média | 0,39 ms | 0,70 ms |
  | Baixa | 0,25 ms | 0,50 ms |

  Mesmo com um celular intermediário 5 a 10 vezes mais lento em JavaScript, o modo médio ficaria em torno de 2–4 ms de CPU, bem abaixo dos 16,7 ms de um quadro.
  - **Ainda não medido**: o custo de GPU. Blur e distorção dependem da taxa de preenchimento, e por isso o modo médio usa resolução até 1,5× e blur de qualidade 1.
  - **Custo de editar**: cada edição recalcula a previsão (~8 ms no desktop na fase 3-4). Durante a borracha e o arrasto, a previsão fica limitada a ~7 por segundo para não travar no celular.
- **Testes**: `npm test` roda 76 testes, entre eles física, impulso no loop, todos os elementos, editor, as 19 soluções de referência, Sandbox, câmera, tutorial, configurações e sequenciador.

## Controles

| Ação | Mouse / teclado | Toque |
|---|---|---|
| Menu principal | clicar no logo (topo esquerdo) | tocar no logo |
| Usar a ferramenta ativa | botão esquerdo | um dedo |
| Ferramentas | barra lateral ou teclas 1–6 (caneta, linha, arco, loop, borracha, seleção) | barra lateral |
| Arco | arraste A→B e clique para definir a curva | arraste A→B e toque |
| Loop | arraste a partir de uma ponta: a distância define o raio | idem |
| Remover pista selecionada | Delete / Backspace ou botão Remover | botão |
| Desfazer / refazer | Ctrl+Z / Ctrl+Y (ou Ctrl+Shift+Z) | botões |
| Grade com snap / previsão | G / P (ao editar), ou botões da barra lateral | botões |
| Mover câmera | botão do meio, ou espaço + arrastar | dois dedos |
| Zoom | roda | pinça |
| Iniciar / voltar a editar | Enter (Esc também volta) | botões |
| Reiniciar tentativa (instantâneo) | R | botão |
| Impulso (durante a simulação) | Espaço | tocar na tela ou no botão IMPULSO |
| Fases / Sandbox | botão com o nome da fase (topo) | idem |
| Sandbox: colocar elemento | escolher na paleta e clicar no cenário | tocar |
| Sandbox: pausar / velocidade | P (durante a corrida); botões ⏸ 0,25× 0,5× 1× 2× | botões |

## Decisões tomadas

### Física e construção
- **Unidades**: 1 m = 50 px, g = 9,8 m/s², passo fixo de 1/120 s com 4 subpassos. Todos os parâmetros estão em `src/config.ts`.
- **Largada**: toda fase tem uma rampa fixa (`fixedTracks[0]`).
- **Meta**: um retângulo, que vale em pista ou em voo.
- **Emendas**: pontas a até 0,3 m se unem. O editor também cola o início e o fim das peças numa ponta a até 22 px de tela.
- **Tremor da mão**: o traço é simplificado em escala de tela e suavizado (σ ≈ 0,5 m). A curvatura é a média sobre a distância entre eixos.
- **Loop**: segue a direção da ponta onde começa, ou fica horizontal no sentido do arraste. Sempre sobe em relação ao mundo. O perfil de curvatura é reta, clotoide, arco, clotoide, reta, com raio de 1,5 a 9 m.
- **Borracha**: corta o traço em pedaços, que passam a ser formas já lisas.
- **Seleção**: translada o traço; ao soltar, a ponta que cair perto de outra ponta encaixa nela.
- **Material**: a soma do comprimento das pistas do jogador. A caneta é cortada no limite; uma linha, arco ou loop que não cabe é recusado.
- **Impulso**: cada toque dá 0,3 s de 14 m/s² na direção do movimento. Os toques são gravados como índices de passo, então replay e ghost são exatos.
- **Previsão**: a mesma simulação, sem impulsos, com 20 s de horizonte, síncrona.
- **Ghost**: a melhor tentativa (maior pontuação entre as vitórias; sem vitória, a que foi mais longe). O ghost de recorde fica salvo por fase.
- **Replay**: a última tentativa; são guardadas as 5 últimas.
- **3ª estrela**: material ≤ `materialPar`. O limite duro é `material`.
- **Plataformas especiais são pistas** (`platforms`), com propriedades combináveis: `motion` (translação e/ou rotação em torno de `pivot`), `blink`, `breakAfter`, `bounce`, `magnetic`.
- **Obstáculos**: testam o círculo do corpo do carro. A barreira de energia exige `minSpeed`.
- **Inversor**: troca o sinal da gravidade; o carro entra em voo e reconecta pela aterrissagem normal, então um teto vira pista.

### Progressão e dados
- **Desbloqueio**: cada fase da campanha abre quando a anterior foi completada; o Laboratório fica sempre aberto.
- **localStorage**: estrelas, recorde, rascunho e ghost de cada fase; construções do Sandbox; configurações. Se o armazenamento falhar (aba privada, cota cheia), o jogo continua funcionando, só não salva.
- **Arquivos importados no Sandbox** são entrada não confiável: estrutura, tipos e faixas são validados e campos desconhecidos são descartados.
- **Tutorial**: aparece até a fase ser completada pela primeira vez.

### Visual e áudio
- **Cores**: o ciano #4DF3FF é exclusivo da pista e da velocidade (vetor e gráfico de velocidade, partículas de energia). Cada mundo tem paleta própria no mesmo estilo Horizon.
- **Qualidade** (`src/settings.ts`):
  - **Alta**: resolução até 2×, bloom (blur qualidade 2), distorção, 400 partículas, rastro, 24 faíscas de energia na pista.
  - **Média**: resolução até 1,5×, bloom (qualidade 1), distorção, 180 partículas, rastro, 10 faíscas.
  - **Baixa**: resolução 1×, sem bloom, sem distorção, 50 partículas, sem rastro nem faíscas.
  - O padrão é **média**.
- **Câmera lenta**: só entre 0,35 s e 1,6 s de voo, para que voos longos (gravidade baixa) não fiquem arrastados. É puramente visual: muda o ritmo do relógio, nunca a simulação.
- **Partículas**: puramente visuais, no relógio real. Usam um pool fixo de sprites e textura gerada por código.
- **Áudio**:
  - liberado no primeiro toque ou tecla (exigência dos navegadores);
  - a música usa um sequenciador com agendamento antecipado (100 ms), independente da taxa de quadros: 104 BPM, progressão Am–F–C–G;
  - o motor só toca durante a corrida.
- **Distorção**: um mapa de deslocamento procedural, ligado só acima de 65 km/h e com escala máxima de 5 px.
- **Retrato no celular**: funciona, mas a fase fica pequena; paisagem é melhor.
- **Debug**: `window.__momentum` (`load`, `level`, `sandbox`, `start`, `state`, `events`, `doc`, `prediction`, `cam`, `app`) para testes no navegador.

## Schema da fase (`src/levels/*.json`)

```jsonc
{
  "id": "w1-3", "name": "Primeiro Loop", "world": 1,   // world 0 = laboratório
  "hint": "texto da dica",
  "tutorial": [{ "text": "1/3 · ...", "until": "strokes", "count": 1, "target": "[data-tool=pen]" }], // until: strokes | preview | start
  "bounds": { "minX": -5, "minY": -3, "maxX": 62, "maxY": 34 }, // sair = falha
  "start": { "v": 3 },              // velocidade inicial na rampa (m/s)
  "material": 85,                   // limite de pista (m)
  "materialPar": 71,                // 3ª estrela: usar no máximo isso
  "fuel": 0,                        // segundos de impulso
  "fixedTracks": [[[x, y], ...]],   // [0] = rampa de largada; demais = plataformas
  "movingTracks": [{ "points": [[x, y], ...], "motion": { "ax": 0, "ay": 1.5, "period": 4, "phase": 0 } }],
  "platforms": [                    // plataformas especiais (propriedades combináveis)
    { "points": [[x, y], ...], "motion": { "pivot": [x, y], "swing": 0.15, "swingPeriod": 5 } },  // gangorra (ou "spin": rad/s)
    { "points": [...], "blink": { "on": 3, "off": 1, "phase": 0 } },   // some e volta
    { "points": [...], "breakAfter": 1 },                              // quebra 1 s após o primeiro toque
    { "points": [...], "bounce": 0.9 },                                // elástica
    { "points": [...], "magnetic": true }                              // trilho magnético
  ],
  "entities": [
    { "type": "booster", "x": 14, "y": 0.5, "w": 6, "h": 3, "power": 12 },
    { "type": "brake", "x": 20, "y": 0.5, "w": 6, "h": 3, "power": 6 },
    { "type": "spring", "x": 15, "y": 1.2, "w": 2, "angle": 80, "strength": 20 },
    { "type": "spikes", "x": 11, "y": -1, "w": 21, "h": 1.9 },
    { "type": "wall", "x": 20, "y": -1, "w": 1, "h": 5 },
    { "type": "laser", "x": 31, "y": 0.5, "w": 0.3, "h": 6, "on": 1, "off": 1.2, "phase": 0 },
    { "type": "door", "x": 22, "y": 1.5, "w": 0.6, "h": 5, "closed": 2, "open": 1.6, "phase": 0 },
    { "type": "saw", "x": 42, "y": 3, "r": 1, "ay": 2, "period": 2.5 },
    { "type": "barrier", "x": 24, "y": 0, "w": 0.6, "h": 6, "minSpeed": 15 },
    { "type": "magnet", "x": 30, "y": 12, "r": 12, "strength": 10 },
    { "type": "wind", "x": 34, "y": 0, "w": 6, "h": 20, "fx": 0, "fy": 14 },
    { "type": "lowgrav", "x": 14, "y": -3, "w": 34, "h": 40, "scale": 0.22 },
    { "type": "inverter", "x": 15, "y": 2.4, "r": 0.9 },
    { "type": "portal", "x": 16, "y": 2.4, "r": 0.9, "tx": 25, "ty": 20, "exitAngle": 15 }
  ],
  "stars": [[x, y], ...],
  "goal": { "x": 50, "y": 2.5, "w": 4, "h": 4 }
}
```

Solução de referência: `src/levels/solutions/<id>.json` = `{ "level", "inputs": [passos do impulso], "strokes": [{ "smooth", "pts": [[x, y], ...] }] }`. As soluções foram construídas com as próprias ferramentas do editor, e as estrelas ficam sobre a trajetória da solução.

## Estrutura

```
src/config.ts        parâmetros de física, jogo, câmera, pontuação e editor
src/settings.ts      configurações do jogador e níveis de qualidade
src/track/           curvas (RDP, Catmull-Rom, suavização, curvatura), emendas, índice espacial, referencial de plataformas
src/physics/         simulação determinística (sim.ts) e previsão headless (predict.ts)
src/entities/        elementos do cenário (campo de força, gatilhos, obstáculos)
src/levels/          fases JSON, soluções, montagem, pontuação, tutorial
src/editor/          gestos (Pointer Events), ferramentas, histórico
src/render/          cenário por mundo, mundo, partículas, câmera cinematográfica (Pixi v8)
src/audio/           áudio sintetizado e sequenciador
src/ui/              HUD, menu, painel avançado (HTML/CSS)
src/storage/         progresso no localStorage
src/sandbox/         modelo do Sandbox, validação de importação, slots
tests/               Vitest
```

## Pendente

- **Medir 60 fps num celular intermediário real**, sobretudo o custo de GPU do bloom e da distorção. Se faltar desempenho, o próximo passo é baixar o padrão para "baixa" em telas pequenas ou reduzir a resolução da média.
- **Interpolação de render** entre passos de física, para eliminar um leve tremor em telas acima de 120 Hz.
- **Comparação de várias trajetórias simultâneas** no replay (hoje: replay da última tentativa + ghost da melhor).
- **Sandbox**: mover e editar elementos depois de colocados (hoje é apagar e colocar de novo, com tamanhos padrão).
- **Fases de laboratório** fora da progressão dos mundos (são extras sempre abertos).
- **Ajuste fino**: ninguém jogou o jogo inteiro com mouse e toque de verdade; a dificuldade e os textos das dicas podem precisar de ajustes depois de testes com jogadores.
