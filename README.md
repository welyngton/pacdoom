# Pacdoom

Pac-Man em 3D, em terceira pessoa com a câmera quase no ombro, no clima do
[doom-runner](https://github.com/welyngton/doom-runner). Feito com [Three.js](https://threejs.org) e TypeScript,
roda só no navegador, sem backend. Texturas, modelos e sons são gerados por código.

**Jogar:** https://welyngton.github.io/pacdoom/

## Como se joga

| Ação | Computador | Celular e tablet |
| --- | --- | --- |
| Virar na próxima esquina | `←` `→` ou `A` `D` | manche para os lados |
| Dar meia-volta | `↓` ou `S` | manche para baixo |
| Olhar para trás (segure) | `Espaço` | botão vermelho |
| Pausa / som | `P` ou `Esc` / `M` | botão no canto |

- O jogador anda sozinho para a frente, e cada empurrão no manche vale uma curva.
- Bolinha vale 10 pontos e bola grande vale 50. Com a bola grande os fantasmas ficam azuis e valem 200, 400, 800 e 1600.
- A cereja aparece três vezes por fase, embaixo da casa dos fantasmas, e vale de 100 a 5000.
- São 10 fases em 5 labirintos, com túneis laterais. Vida extra a cada 10.000 pontos.
- O mapa é fixo e a seta amarela mostra para onde você vai. No celular e no tablet ele fica embaixo, ao lado do manche.

O progresso fica salvo no navegador. Para liberar todas as fases e testar, abra a página com `?fases=todas`.

## Desenvolvimento

```sh
npm install
npm run dev      # servidor local
npm test         # labirintos e regras; um robô limpa as 10 fases
npm run build    # gera index.html e assets/ na raiz
```

| Pasta | Conteúdo |
| --- | --- |
| `src/core` | labirintos, fases, fantasmas e regras, sem depender de tela |
| `src/gfx` | cena 3D: materiais, labirinto, personagens, céu, reflexos e qualidade automática |
| `src/joystick.ts` | manche do Atari em 3D e toque |
| `web` | HTML de origem |

As dificuldades estão em `src/core/levels.ts` e os desenhos dos labirintos em `src/core/mazes.ts`.

## Publicação

O GitHub Pages publica a raiz da branch `main`. Por isso `index.html` e `assets/` são gerados pelo build e
versionados: rode `npm run build` antes de enviar uma mudança.
