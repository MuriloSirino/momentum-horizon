# Física do Momentum

Nada de engine de corpos rígidos: o carrinho anda **em trilhos** sobre curvas paramétricas, com matemática própria (`sim.ts`). Todos os parâmetros estão em `src/config.ts` (`PHYS`, `TRACK`).

## Unidades e passo
- Mundo em **metros**, y para cima. Render: 1 m = 50 px (`PX_PER_M`), com o y invertido no container.
- g = 9,8 m/s².
- Passo fixo de **1/120 s** com acumulador (`main.ts`), dividido em 4 subpassos (h = 1/480 s). Integração Euler semi-implícita.
- **Determinismo**: sem `Math.random`, sem tempo real dentro da simulação, iteração em ordem de inserção (Map/Set). Mesma pista ⇒ mesmas posições bit a bit (teste 6). A mesma pista dá o mesmo resultado no Node e no navegador (conferido: vitória em t = 8,06 s nos dois).

## Pista (`src/track`)
1. Pontos crus do ponteiro → **RDP** em escala de tela (`jitterPx`/zoom, mín. `rdpEpsilon`): tira o tremor da mão.
2. **Catmull-Rom centrípeta** (α = 0,5): sem cúspides nem laços falsos.
3. Reamostragem a **0,1 m** → **suavização laplaciana** (50 passes [1,2,1]/4, σ ≈ 0,5 m) → reamostragem de novo (passo uniforme exato `L/round(L/0,1)`).
4. Por amostra: tangente (diferença central), ângulo desembrulhado, **curvatura κ = dθ/ds** em média numa janela de ±0,5 m, ou seja, sobre a **distância entre eixos**. Duas rodas a 1 m de distância não sentem lombadas menores que isso.
5. **Índice espacial**: grade de 2 m com as arestas de cada segmento (`TrackWorld`).
6. **Emendas**: pontas a menos de 0,3 m (de segmentos diferentes) se unem, cada ponta com a vizinha mais próxima. O editor também cola o início e o fim do traço numa ponta a até 22 px de tela.

## Estado do carrinho
`mode` (`EM_PISTA` | `VOO`), `track`, `s`, `v` (com sinal, relativo a +s), `at` (aceleração tangencial), `nPerM` (N/m), `side`, pose cartesiana `x, y, vx, vy, angle`, `facing`.

**Duas rodas**: em pista, o ângulo do corpo vem da reta entre os pontos da pista em `s ± wheelBase/2`.

**Lado (`side`)**: +1 se o carro está à esquerda da direção +s, −1 se à direita. É definido na aterrissagem (de que lado ele chegou) e propagado nas emendas.

## Dinâmica em pista
Com tangente t = (tx, ty), normal esquerda nL = (−ty, tx) e normal do carro n_c = side·nL:

- Tangencial: `a = −g·ty − sinal(v)·(μ·max(N/m, 0) + k·v²)`. Note que −g·ty = g·sen θ na descida. O atrito é aplicado sem nunca inverter o sentido da velocidade.
- Normal: `N/m = v²·κ·side + g·n_c,y`. É o `m(v²κ ± g cosθ)` da especificação, com o sinal resolvido pela geometria. No topo de um loop dá N/m = v²/r − g, portanto o loop exige v ≥ √(g·r) no topo (teste 3).
- **Perda de contato**: se N/m < −`detachTolerance` (1 m/s²), o carro entra em VOO com a velocidade tangente. A pequena tolerância evita decolagens por ruído numérico.
- **Inversão em subida**: v passa por zero e troca de sinal naturalmente, então o carro desce de volta. Se |v| < 0,05 m/s por 1,5 s, a falha é "parou".
- **Ponta do segmento**:
  - Com emenda, segue no outro segmento, preservando o lado físico.
  - Quina **convexa** acima de 12° lança o carro em voo, como acontece numa crista de verdade.
  - Quina **côncava**: o carro segue, perdendo a componente normal (v·cos ângulo).
  - Sem emenda, o carro é lançado em VOO (rampa).
- **Cruzamentos e autointerseções**: em pista o carro só conhece o próprio segmento, então passa reto por cima de outras pistas.

## Voo
- Gravidade com arrasto quadrático. A rotação continua com a velocidade angular do momento da saída.
- Ao sair da pista, o carro é afastado **1 mm** para o seu lado, para não reencontrar a pista no próprio ponto de saída.
- **Anti-túnel**: a cada subpasso, o segmento posição-anterior→posição-nova é varrido contra a grade (interseção exata de segmentos). Não atravessa pista em velocidade alguma.
- **Aterrissagem**: no cruzamento, o carro é projetado na pista. A componente tangencial da velocidade é mantida e a normal é absorvida.
  - Ângulo de impacto > 50° com componente normal > 2,5 m/s: **falha (crash)**.
  - Ângulo < 10° depois de pelo menos 0,3 s no ar: "aterrissagem perfeita".
  - Se o mesmo subpasso cruza vários trechos (ex.: entrada e saída sobrepostas na base de um loop), vale o trecho do segmento de origem mais próximo do ponto de saída.
- **Inversor de gravidade** (Fase 3, regra decidida): o inversor troca o sinal de g e coloca o carro em VOO. Ele reconecta pelo mecanismo normal de aterrissagem, com `side` definido pelo lado de onde chega. Assim o carro passa a andar "por baixo" da pista com N/m = v²κ·side + g'·n_c,y, onde g' é o g invertido.

## Campo externo, plataformas móveis e elementos (Fase 2)
- **Campo F(x, y)** = gravidade (0, −g) + ímãs. Cada ímã contribui com `strength` m/s² apontando para o centro, dentro do raio. Em pista, as fórmulas gerais são:
  - `a = F·t + propulsão`
  - `N/m = v²·κ·lado − F·n_c`
  - Com só a gravidade, voltam às fórmulas acima. Um ímã do lado oposto ao carro aumenta N (o carro gruda); do mesmo lado, diminui. O ímã também injeta energia potencial, puxando o carro para ele.
- **Plataformas móveis** são pistas com deslocamento (ax, ay)·sen(2πt/T + φ). Tudo é calculado no referencial da plataforma:
  - em cima dela, F recebe −a_plataforma;
  - na varredura de aterrissagem, o movimento do carro é transformado pelo deslocamento da plataforma nos tempos t0 e t1 (movimento relativo exato para translação);
  - ao sair, a velocidade de mundo = tangente·v + v_plataforma.
  - Plataformas móveis não fazem emenda com outras pistas.
- **Propulsão** (na direção do movimento):
  - boosters: `power` m/s² enquanto o ponto de contato está no retângulo;
  - impulso do jogador: 14 m/s² por 0,3 s a cada toque.
- **Mola**: ao entrar na placa, remove a componente normal da velocidade, soma `strength`·n e passa para voo. Só dispara na entrada.
- **Portal**: entrar a menos de `r` do centro leva o carro para (tx, ty) com a mesma velocidade escalar, na direção `exitAngle`, em voo. Depois há 0,3 s sem reentrar.
- **Espinhos**: um círculo do corpo (raio 0,45 m, centro 0,4 m acima do contato) tocando o retângulo é falha (`hazard`).
- **Estrelas**: coletadas quando o centro do corpo passa a menos de 0,9 m.
- **Gatilhos** são checados a cada subpasso, então não há "túnel" em alta velocidade.
- **Diagnóstico** de perda de contato numa curva por dentro (κ·lado > 0):
  - calcula, sem atrito, o v² exigido em todo o trecho curvo à frente: `max(F·n/(κ·lado) + 2g·Δy)`;
  - converte o que falta para a entrada da curva (o ponto mais baixo para trás);
  - resultado: "Faltaram X km/h". Numa crista, o texto é "decolou".
- **Loops** são contados por giro acumulado de 2π do corpo enquanto está em pista. O contador zera em voo.
- **Saltos** contam a partir de 0,3 s no ar (distância horizontal). Aterrissagem perfeita: < 10° após ≥ 0,3 s no ar; perfeitas seguidas formam uma sequência.

## Plataformas especiais e elementos da Fase 3
- **Referencial da plataforma** (`Track.worldAt`):
  - translação o(t) + rotação θ(t) em torno de `pivot`, com θ = spin·t + swing·sen(2πt/T + φ);
  - velocidade do ponto: v_o + ω×r; aceleração do ponto: a_o + α×r − ω²r;
  - em pista: `F_rel = F − a_ponto − 2ω×v_rel` (Coriolis, que só afeta a normal);
  - a varredura de aterrissagem converte o movimento do carro para o referencial local nos tempos t0 e t1 (`toLocal`).
- **Some/volta** (`blink`): sólida durante `on` a cada `on+off` s. Fora disso, a varredura ignora a plataforma, e um carro em cima entra em voo (evento `vanish`).
- **Quebrável** (`breakAfter`): o primeiro contato (largada, emenda ou aterrissagem) marca `breakAt = t + breakAfter`; depois disso, deixa de ser sólida para sempre.
- **Elástica** (`bounce` = e): na aterrissagem, a componente normal relativa vira −e·n e o carro segue em voo. Não há "crash" em plataforma elástica; abaixo de 1 m/s de rebote, aterrissa normalmente.
- **Trilho magnético**: o carro nunca descola, e o atrito usa |N|.
- **Inversor**: gravSign = −1 em todo o campo. Se o carro está em pista, vai para voo e reconecta pela aterrissagem normal (lado = de onde chega). O diagnóstico de loop usa g com sinal.
- **Vento**: aceleração constante (fx, fy) no retângulo. **Gravidade baixa**: g × `scale` no retângulo (zonas se multiplicam).
- **Freio**: desacelera `power` m/s² sem inverter o sentido. Em voo, reduz o módulo da velocidade.
- **Laser** (ciclo on/off), **porta** (fecha, desliza 0,4 s, abre, desliza; a persiana recolhe para cima), **serra** (vaivém senoidal) e **parede**: todos testam o círculo do corpo; tocar é falha, com o tipo em `state.hazard`.
- **Barreira de energia**: na entrada, se |v| < `minSpeed`, é falha (`hazard: barrier`, com a velocidade exigida).
- **Limites**: sair por baixo, pelos lados, ou mais de 10 m acima de `maxY` (gravidade invertida) é falha.

## Testes (`tests/physics.test.ts`)
1. Energia constante (< 0,5% de erro) sem atrito num vale.
2. Queda de altura h: v = √(2gh).
3. Loop de raio r com entrada de 1,04·√(5gr) completa sem descolar, e v no topo ≥ √(gr).
4. Com 0,85·√(5gr), descola na metade de cima.
5. Salto de uma rampa e aterrissagem em outro segmento.
6. Determinismo bit a bit.

Outros testes:
- `tests/levels.test.ts`: um traço à mão livre capturado no navegador (com tremor) completa o loop.
- `tests/entities.test.ts`: cada elemento, impulso e replay pelos inputs, diagnóstico em km/h, previsão idêntica à execução.
- `tests/editor.test.ts`: arco, loop (curvatura contínua e percorrível), borracha, histórico.
- `tests/elements3.test.ts`: freio, vento, gravidade baixa, inversor (reconecta por baixo do teto), laser, porta, serra, parede, barreira, plataformas que somem, quebram, rebatem, magnéticas e giratórias, e determinismo com todos.
- `tests/solutions.test.ts`: as 12 fases + 7 labs vencem com 3 estrelas; cobertura de todos os elementos; desbloqueio progressivo.
- `tests/sandbox.test.ts`: salvar/carregar com ida e volta exata, parâmetros de física, validação de importação.
