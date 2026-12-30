# Eksena

Video editor na kinakabitan ni Claude. Bawat eksena ay code, at napapanood mo habang binubuo.

## Kailangan
- [Node.js](https://nodejs.org) 20 pataas
- Google Chrome o Microsoft Edge
- Claude Code o Claude desktop app, gamit ang sarili mong account

## Pag-install
Buksan ang terminal sa folder na ito:

```bash
npm install
```

```bash
npm start
```

Bubukas ang editor sa http://127.0.0.1:4321. Pindutin ang **Connect Claude** at sundin ang nakasulat. Pagkatapos, sabihin kay Claude: "Gamitin mo ang Eksena at gawan ako ng 10 segundong video tungkol sa kapihan ko."

## Replay at full screen
- **Replay build** (o `R`), tapos `Enter`: panoorin ang crew na binubuo ang video, at magpe-play ito nang full screen pagkatapos.
- **Full screen** (o `F`): ang tapos na video lang.
- `Esc` para bumalik, `Space` para mag-play o mag-pause.

## Pag-update
```bash
git pull
```

```bash
npm install
```

Isara ang lumang takbo ng Eksena bago ito buksan ulit.

## Online na version (may login at chat)
Kapag may `EKSENA_USERS`, nagiging online na version ang Eksena: may login, hiwalay ang gawa ng bawat tao, at may chat kay Claude sa loob ng editor. May `Dockerfile` para sa Railway o anumang server na tumatanggap ng Docker. Kailangan nito ng HTTPS (kasama na sa Railway), storage na naka-mount sa `/data`, at mga 2 GB na RAM.

| Variable | Laman |
|---|---|
| `EKSENA_USERS` | `pangalan:password, pangalan:password`. Hindi bababa sa 10 character ang password, at bawal ang kuwit. |
| `ANTHROPIC_API_KEY` | API key mula sa Claude Console. Bayad ayon sa gamit. |
| `EKSENA_DAILY_LIMIT_USD` | Limit ng chat bawat araw para sa lahat. Default: `5` |
| `EKSENA_TIMEZONE` | Kung kailan nagsisimula ang bagong araw. Default: `Asia/Manila` |
| `EKSENA_MODEL`, `EKSENA_EFFORT` | Default: `claude-opus-5-6`, `medium` |

Tantiya ng app ang gastos na ipinapakita. Maglagay din ng spend limit sa Claude Console.

Gumagana rin ang chat sa sariling laptop kapag naka-set ang `ANTHROPIC_API_KEY` bago ang `npm start`.

## Nasaan ang mga gawa ko?
Nasa folder na `Eksena` sa home folder mo. Bawat project ay may `scenes`, `assets` at `exports` (nandito ang mga MP4).

## Mga setting (environment variables)
`EKSENA_PORT`, `EKSENA_HOME`, `EKSENA_CHROME`, `EKSENA_FFMPEG`

## Mga bahagi
- `src/mcp.js`: ang ginagamit ni Claude (MCP)
- `src/ops.js`: lahat ng puwedeng gawin sa project
- `src/render.js`: preview pictures at MP4 export
- `src/guide.js`: ang itinuturo kay Claude tungkol sa paggawa ng eksena
- `src/chat.js`, `src/spend.js`, `src/auth.js`: chat, gastos at login
- `web/`: ang editor (`crew.js` ang mga cursor at light trails)
- `demo/`: ang sample video at ang gumawa ng music nito

Mga test: `npm test`

## Mga gamit na gawa ng iba
Three.js, MCP SDK, Anthropic SDK at zod (MIT), Inter (OFL), Puppeteer (Apache-2.0), ffmpeg (GPL; kung ipamimigay o ibebenta ang app nang kasama ito, sundin ang lisensya nito).
