// Todos os parâmetros de física e de jogo. Unidades em metros / segundos salvo indicação.

export const PX_PER_M = 50;

export interface PhysicsParams {
  g: number; // m/s²
  dt: number; // passo fixo (s)
  substeps: number; // subpassos por passo fixo
  rollingFriction: number; // coeficiente de atrito de rolamento (× força normal)
  airDrag: number; // arrasto: a = airDrag · v² (1/m)
  wheelBase: number; // distância entre eixos (m)
  joinDist: number; // emenda automática de pontas (m)
  maxLandingAngleDeg: number; // ângulo máximo de impacto aceito
  perfectLandingDeg: number; // abaixo disso: aterrissagem perfeita
  softLandingSpeed: number; // componente normal (m/s) abaixo da qual qualquer ângulo é aceito
  convexKinkDeg: number; // quina convexa maior que isso numa emenda lança o carro em voo
  detachTolerance: number; // N/m abaixo de -tolerância => perde contato (m/s²)
  perfectMinAirTime: number; // voo mínimo (s) para contar aterrissagem perfeita
  stopSpeed: number; // abaixo disso por stopTime => "parou"
  stopTime: number;
  maxSimTime: number;
  boostAccel: number; // aceleração do impulso do jogador (m/s²)
  boostPulse: number; // duração de cada impulso (s); consome o mesmo tanto de combustível
  bodyOffset: number; // centro do corpo acima do ponto de contato (m)
  bodyRadius: number; // raio de colisão do corpo com obstáculos (m)
  starRadius: number; // raio de coleta de estrela (m, a partir do centro do corpo)
  portalCooldown: number; // s sem reentrar em portal após teleporte
  jumpMinAirTime: number; // voo mínimo (s) para contar como salto
}

export const PHYS: PhysicsParams = {
  g: 9.8,
  dt: 1 / 120,
  substeps: 4,
  rollingFriction: 0.012,
  airDrag: 0.0015,
  wheelBase: 1.0,
  joinDist: 0.3,
  maxLandingAngleDeg: 50,
  perfectLandingDeg: 10,
  softLandingSpeed: 2.5,
  convexKinkDeg: 12,
  detachTolerance: 1.0,
  perfectMinAirTime: 0.3,
  stopSpeed: 0.05,
  stopTime: 1.5,
  maxSimTime: 90,
  boostAccel: 14,
  boostPulse: 0.3,
  bodyOffset: 0.4,
  bodyRadius: 0.45,
  starRadius: 0.9,
  portalCooldown: 0.3,
  jumpMinAirTime: 0.3,
};

export const TRACK = {
  rdpEpsilon: 0.04, // simplificação Ramer-Douglas-Peucker (m)
  sampleDs: 0.1, // reamostragem (m)
  curvatureWindow: 5, // meia-janela da curvatura (amostras): ±0,5 m = média sobre a distância entre eixos
  smoothIterations: 50, // passes de suavização laplaciana [1,2,1]/4 das posições: σ = √(n/2)·ds ≈ 0,5 m
  gridCell: 2, // célula do índice espacial (m)
  minStrokeLength: 0.4, // traços menores são descartados (m)
  jitterPx: 1.5, // tolerância RDP do traço em px de tela (tremor da mão)
  pointerMinPx: 4, // distância mínima entre pontos capturados (px de tela)
  snapPx: 22, // raio de snap do início/fim do traço numa ponta existente (px de tela)
};

export const CAR = {
  wheelRadius: 0.18,
  bodyLength: 1.4,
};

export const CAMERA = {
  minZoom: 0.08,
  maxZoom: 3,
  followLerp: 4, // 1/s
  lookAhead: 0.35, // s de antecipação na direção da velocidade
  speedZoomOut: 0.35, // redução máx. de zoom em alta velocidade
  speedZoomRef: 35, // m/s para atingir a redução máxima
  slowMo: 0.6, // ritmo do relógio em saltos (câmera lenta)
  slowMoAfter: 0.35, // s no ar antes da câmera lenta
  slowMoUntil: 1.6, // s no ar em que a câmera lenta termina (voos longos não ficam lentos)
};

export const COLORS = {
  night: 0x160a33,
  violet: 0x4b1b6b,
  pink: 0xff4fa3,
  coral: 0xff8a5c,
  gold: 0xffc25e,
  warmWhite: 0xfff4e0,
  cyan: 0x4df3ff, // APENAS pista e velocidade
  star: 0xffe14d,
  sky: [0x160a33, 0x241046, 0x34135a, 0x4b1b6b, 0x7a2277, 0xc33a86, 0xff8a5c],
};

export const SCORE = {
  complete: 1000,
  star: 200,
  materialPerM: 10,
  loop: 300,
  jumpPerM: 25,
  perKmh: 3,
  perfect: 150,
  streak: 100,
  bigJumpM: 8, // mensagem "Salto incrível!"
};

export const EDITOR = {
  gridSize: 1, // m
  eraserPx: 16, // raio da borracha (px de tela)
  pickPx: 14, // distância para selecionar uma pista (px de tela)
  loopMinR: 1.5,
  loopMaxR: 9,
  previewSeconds: 20, // horizonte da previsão de trajetória
  previewEvery: 3, // grava um ponto a cada N passos
  maxAttempts: 5, // tentativas guardadas para replay
};
