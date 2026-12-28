# Avalon table

A phone-first Avalon game for 5 to 10 people in the same room. Players enter a name and nothing else.

## Put it online (Cloudflare Workers, free plan)

You need Node.js 22 or newer and a Cloudflare account.

    npm install
    npx wrangler login
    npm run deploy

The last command prints the address, such as `https://avalon-table.<your-name>.workers.dev`. A new account is asked once to choose the `<your-name>` part. Run `npm run deploy` again after any change.

## Play on your own Wi-Fi, no account

    npm install
    npm run dev

Open `http://<your computer's IP address>:8787` on every phone. Some school and guest networks block phones from reaching a computer.

## Good to know

- Everyone who opens the address sits at the same table. For a second table, add `?room=blue` (letters, digits, hyphens).
- A phone keeps its seat key in the browser. In another browser, the same name takes the seat back once the old page has been closed for about 30 seconds. The table is told when this happens during a game.
- A table that nobody uses for 12 hours clears itself.
- Rules: `src/game.js`. Server: `src/worker.js`. Page: `public/index.html`. Card art: `public/cards.js`. Tests: `npm test`.
