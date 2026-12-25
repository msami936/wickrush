# Wickrush

Laser tag for 2-10 people using phone cameras. Point your gun at a friend and shoot. It runs in the browser on iPhone and Android.

**Play online: https://msami936.github.io/wickrush/**

Wickrush is an original game with its own name, sounds and code. The gun photos are public-domain pictures from Wikimedia Commons, listed under [Photos](#photos).

## Play online

Open the link on every phone. One person starts a room and the others enter its code. The host's phone runs the room, so the host must keep the page open.

Phones find each other through the free public [PeerJS](https://peerjs.com) service, then connect directly where they can. Some mobile networks block this. If joining fails, put the phones on the same Wi-Fi.

Every push to `main` republishes the site through `.github/workflows/pages.yml`.

## Play from your own computer

1. Install [Node.js](https://nodejs.org) 20 or newer, then run `npm install` and `npm start`.
2. Put every phone on the same Wi-Fi as the computer and open the `https://` "Phones" address it prints.
3. The home server makes its own certificate, so each phone shows a warning the first time. Continue past it only for your own computer's address.
4. One person starts a room and the others enter its code.
5. Scan each other: tap **Scan** next to a name and hold the camera on that person, head to knees in view. One scan per player covers the whole room, and the match can't start until everyone is scanned.

The first match needs internet on each phone to fetch the person-detection model from Google. If phones can't connect, allow Node.js through the computer's firewall on private networks.

## Ammo

Ammo is always unlimited. The host picks how it works in the room, and the menu setting covers practice:

- **With reloads** (default): the last shot starts a reload by itself, and there is always another.
- **No reloading**: keep shooting without ever stopping. Fire rate limits still apply.

With reloads on:

- Tap the bullet counter to reload early.
- Tap again while the marker is on gold to finish at once. You get one try per reload, and a miss costs nothing.

The server runs the same rules as the phones and has the final say on ammo, fire rate and energy.

## Rules

- Everyone for themselves takes 2 to 10 players. Two teams takes 4 to 10, with at least one player on each side.
- 100 energy. Head hits do the most, body hits are normal, arms and legs do the least. No single hit puts anyone out.
- Last player or team standing wins. After five minutes, the most energy wins.
- Practice is 60 seconds of shooting moths by turning the phone. On a computer, drag to look, Space to shoot, R to reload, Shift to steady.
- Sparks unlock guns and are saved in the browser. There are no purchases, ads or accounts.

## Limits

- Scanning remembers clothing colours, not faces. The room shares 30 numbers per player and no pictures, and forgets them when it closes.
- Players dressed alike get a warning in the lobby, because hits between them may be missed. Rescan after changing a jacket or moving to very different light. Someone nearby in similar clothes can be mistaken for a player.
- Phones report who they hit, so a modified phone could cheat. Play with people you trust.
- Rooms live in memory and end when the server stops.

## Work on it

`npm run dev` serves plain HTTP on port 8080, where the camera only works on `localhost`. `npm test` runs the tests. `npm run build` makes the online version in `dist/`. Set `PORT` to change the port.

| Folder | What's there |
| --- | --- |
| `shared/` | Rules, aiming and rooms, used by phones and server |
| `server/` | HTTP server and live updates |
| `public/` | The game itself |

## Photos

All public domain, from [Wikimedia Commons](https://commons.wikimedia.org), with the backgrounds removed.

| In the game | Commons file | By |
| --- | --- | --- |
| Pistol | Glock 17 (transparent background).jpg | US Bureau of Alcohol, Tobacco, Firearms and Explosives (ATF) |
| Carbine | M4A1 Carbine.jpg | Jeff Johnson, Naval Surface Warfare Center |
| Revolver | Smith and Wesson Model 64.jpg | ATF |
| Assault rifle | PEO M16A4 Rifle.jpg | PEO Soldier, US Army |
| Sniper | PEO M24 SWS-01.jpg | PEO Soldier, US Army |
| Shotgun | Mossberg 590.jpg | ATF |
| Machine gun | M249 Automatic Rifle.jpg | US Air Force |
| Heavy sniper | Barrett M82.jpg | ATF |
