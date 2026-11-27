# Kobo

A quiet money book for one person. What you spend, what you save, what you owe and what comes round every month — kept on your own device and in **your own Google Drive**.

- **No server.** Kobo is plain files on GitHub Pages and runs entirely in your browser. No account, no database, no analytics, nobody else's copy of your figures.
- **Naira first.** ₦ is the default, amounts are written the Nigerian way, and you can type `5k` or `2.5m` the way you say it. Other currencies convert at rates you control.
- **Your data, your Drive.** Everything lives on your device (it works offline) and in a `Kobo` folder in your Drive. Kobo can only see the files it made.
- **Your AI, if you want it.** Bring your own free Gemini key to have receipts read; calls go straight from your device to Google.

Live: https://peteradepoju.github.io/kobo/

## What's in it

| Area | What you get |
| --- | --- |
| Recording | Money out and money in: a big amount box, tap-to-pick categories, how it was paid, the day (and the time if you want it). “Save + another” for a run of them. Repeat a recent entry in one tap |
| Typing | Several at once, the way you'd say them: `fuel 15k yesterday`, `salary 450k`, `nepa 20k transfer`. Parsed on the device; AI only for the ones it can't place |
| Receipts | Photograph a receipt onto an entry. It's shrunk, kept on the device and in your Drive. With a Gemini key it's read for you — the total, the date, the shop |
| Overview | The month at a glance, what you have available across all time, where the money went, day by day, the last six months, and plain-English lines about what changed |
| Entries | Every entry by day, filtered by kind, category, method or a search; the month's net at the top; CSV out |
| Budgets | A monthly limit per category, repeating every month, with how much is left and what blew past it |
| Bills | Rent, DStv, data, school fees: Kobo works out each due date and you tick it off, which records the expense. Missed ones keep asking |
| Loans & owing | Money borrowed (with interest worked out and a repayment schedule), money lent, and money owed that isn't a loan — the tailor, the mechanic. Pay in parts; each payment records itself |
| Savings | Where the money actually is — bank, PiggyVest, fixed deposit, T-bills, ajo, dollars, cash — with every deposit, withdrawal and interest payment, goals, and a line of how it's grown |
| Reports | Six or twelve months side by side, where it went over the whole span, what you're worth, print or PDF, and an AI write-up of the month if you've added a key |
| Bringing it in | Your Selah money backup, a bank statement CSV (it guesses the columns and remembers your bank), or `…/kobo/add?amount=5000&note=fuel` from any other app |
| Keeping it safe | An optional PIN with idle re-locking and fingerprint unlock, a full JSON backup whenever you want one |
| Everywhere | Installs as an app on phone and desktop, works offline, light and dark, keyboard shortcuts |

## How sync works

Each device keeps its own file in `Kobo/sync/` in your Drive and reads the others. Only one device ever writes a given file, so devices can't overwrite each other. Every field of every record carries a timestamp (a hybrid logical clock), and merging keeps the newest value of each field — so adding an expense on your phone while renaming a savings place on your laptop keeps both. Deletes are remembered, so nothing deleted comes back from an older copy. See [src/lib/crdt.ts](src/lib/crdt.ts) and [src/lib/sync.ts](src/lib/sync.ts).

## Bills and repayments, when Kobo is closed

Kobo has no server, so nothing can be pushed to a closed app. Two things cover it:

- **While it's open or installed**, Kobo reminds you itself about bills and repayments coming up.
- **The plan feed**: turn it on under Settings → Google Drive and Kobo writes a small JSON document of what's due into its Drive folder, in the shape [Cadence](https://peteradepoju.github.io/cadence/)'s hub reads from any app. Your planner then does the nudging. The file never leaves your Drive.

## Where Kobo came from

The money side of [Selah](https://github.com/peteradepoju/selah) grew up enough to want its own place, and Selah is better as a dedicated app for spiritual growth. Kobo is that money side, rebuilt without a server: Selah's figures come across with **Budget → Settings → Money backup**, which writes the same JSON file Kobo's importer reads. Importing it twice is harmless.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173/kobo/
npm test
npm run build      # dist/, ready for GitHub Pages
```

Without a Google client ID, Kobo runs in device-only mode — everything works, it just doesn't sync. To connect Google, see [SETUP.md](SETUP.md).

## Keyboard

`n` money out · `i` money in · `/` or `⌘K` search · `g` then `o` overview, `e` entries, `b` bills, `l` loans, `s` savings, `u` budgets, `r` reports, `c` settings.
